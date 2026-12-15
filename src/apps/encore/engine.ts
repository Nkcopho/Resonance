// ---------------------------------------------------------------------------
// ENCORE ENGINE: a 2D canvas render loop with frame feedback. Each frame the
// last frame is redrawn slightly zoomed and turned (trails), then the scene
// draws on top. Scenes are small functions of the sound features; React only
// pushes settings in. MIDI and keys reach the engine through set()/flash().
// ---------------------------------------------------------------------------
import { getPalette, withAlpha, type Palette } from '../../shared/palettes';
import { createAnalyser, type Features } from './analysis';
import type { Params, SceneId, Settings } from './state';

interface Ctx { g: CanvasRenderingContext2D; w: number; h: number; f: Features; p: Params; pal: Palette; t: number; dpr: number; flash: number }
type Scene = (c: Ctx) => void;

const TAU = Math.PI * 2;
const colour = (c: Ctx, hot: number) => (hot > 1 - c.p.accent * 0.9 ? c.pal.accent : c.pal.ink);

/** draw fn n times around the centre */
function symmetric(c: Ctx, n: number, fn: (k: number) => void) {
  for (let k = 0; k < n; k++) {
    c.g.save();
    c.g.translate(c.w / 2, c.h / 2);
    c.g.rotate((k / n) * TAU);
    fn(k);
    c.g.restore();
  }
}

const halo: Scene = (c) => {
  const { g, f, p } = c;
  const R = Math.min(c.w, c.h);
  const r0 = R * (0.16 + 0.05 * f.pulse * p.gain);
  const n = 96;
  const span = (TAU / p.sym) * (0.35 + p.shape * 0.65);
  g.lineCap = 'round';
  symmetric(c, p.sym, () => {
    for (let i = 0; i < n; i++) {
      const v = Math.min(1, f.spec[Math.floor((i / n) * 110)] * p.gain);
      const a = (i / n) * span - span / 2 + c.t * 0.1;
      const len = R * 0.32 * v;
      g.strokeStyle = colour(c, v);
      g.lineWidth = p.weight * c.dpr * (1 + v);
      g.beginPath();
      g.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      g.lineTo(Math.cos(a) * (r0 + len + 2), Math.sin(a) * (r0 + len + 2));
      g.stroke();
    }
  });
  g.strokeStyle = f.pulse > 0.5 ? c.pal.accent : c.pal.ink;
  g.lineWidth = p.weight * c.dpr;
  g.beginPath();
  g.arc(c.w / 2, c.h / 2, r0 * 0.85, 0, TAU);
  g.stroke();
};

const scope: Scene = (c) => {
  const { g, f, p } = c;
  const R = Math.min(c.w, c.h) * 0.42;
  const N = f.wave.length;
  g.lineWidth = p.weight * c.dpr;
  g.lineJoin = 'round';
  const xy = p.shape;
  symmetric(c, p.sym, (k) => {
    g.strokeStyle = k === 0 && f.pulse > 0.3 ? c.pal.accent : c.pal.ink;
    g.beginPath();
    for (let i = 0; i < N; i++) {
      const s = f.wave[i] * p.gain;
      const lx = (i / (N - 1) - 0.5) * 2 * R, ly = s * R * 0.6;
      const q = f.wave[(i + (N >> 2)) % N] * p.gain;
      const px = s * R * 0.9, py = q * R * 0.9;
      const x = lx + (px - lx) * xy, y = ly + (py - ly) * xy;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  });
};

function makeRidges(): Scene {
  const rows: Float32Array[] = [];
  let acc = 0;
  return (c) => {
    const { g, f, p } = c;
    acc += 1;
    if (acc >= 2) { acc = 0; rows.unshift(f.spec.slice(0, 96)); if (rows.length > 48) rows.pop(); }
    const W = c.w * 0.8, x0 = (c.w - W) / 2;
    const persp = p.shape;
    g.lineWidth = p.weight * c.dpr * 0.8;
    // back to front, each ridge fills below itself so nearer ridges hide farther ones
    for (let r = rows.length - 1; r >= 0; r--) {
      const z = r / 48;
      const scale = 1 - z * persp * 0.6;
      const y0 = c.h * (0.85 - z * (0.6 + persp * 0.1));
      const row = rows[r];
      const xs = (i: number) => c.w / 2 + (x0 + (i / (row.length - 1)) * W - c.w / 2) * scale;
      g.beginPath();
      g.moveTo(xs(0), y0);
      for (let i = 0; i < row.length; i++) {
        // mirror the spectrum so bass sits in the middle
        const v = row[Math.abs(Math.round((i / (row.length - 1)) * 2 * 47) - 47)] * p.gain;
        g.lineTo(xs(i), y0 - v * c.h * 0.22 * scale);
      }
      g.lineTo(xs(row.length - 1), y0);
      g.fillStyle = c.pal.bg;
      g.fill();
      g.strokeStyle = r === 0 && f.pulse > 0.4 ? c.pal.accent : withAlpha(c.pal.ink, 1 - z * 0.7);
      g.stroke();
    }
  };
}

function makeSwarm(): Scene {
  const N = 900;
  const P = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) { const a = Math.random() * TAU, r = Math.random() * 0.5; P[i * 4] = Math.cos(a) * r; P[i * 4 + 1] = Math.sin(a) * r; }
  return (c) => {
    const { g, f, p } = c;
    const R = Math.min(c.w, c.h) * 0.5;
    const kick = f.beat ? 0.012 * p.gain : 0;
    const swirl = (p.shape - 0.5) * 0.02;
    g.lineWidth = p.weight * c.dpr * 0.7;
    g.lineCap = 'round';
    g.beginPath();
    const hot: number[] = [];
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      let x = P[o], y = P[o + 1], vx = P[o + 2], vy = P[o + 3];
      const d = Math.hypot(x, y) + 1e-4;
      vx += (x / d) * kick * (0.5 + Math.random()) - x * 0.0015 + -y * swirl * (1 + f.mid * p.gain);
      vy += (y / d) * kick * (0.5 + Math.random()) - y * 0.0015 + x * swirl * (1 + f.mid * p.gain);
      vx *= 0.96; vy *= 0.96;
      x += vx; y += vy;
      if (d > 1.2) { x *= 0.2; y *= 0.2; }
      P[o] = x; P[o + 1] = y; P[o + 2] = vx; P[o + 3] = vy;
      const sx = c.w / 2 + x * R, sy = c.h / 2 + y * R;
      const sp = Math.hypot(vx, vy);
      if (sp * 60 > 1 - p.accent * 0.6 && i % 3 === 0) { hot.push(sx, sy, sx - vx * R * 3, sy - vy * R * 3); continue; }
      g.moveTo(sx, sy);
      g.lineTo(sx - vx * R * 3 - 0.5, sy - vy * R * 3);
    }
    g.strokeStyle = c.pal.ink;
    g.stroke();
    g.beginPath();
    for (let i = 0; i < hot.length; i += 4) { g.moveTo(hot[i], hot[i + 1]); g.lineTo(hot[i + 2], hot[i + 3]); }
    g.strokeStyle = c.pal.accent;
    g.stroke();
  };
}

function makeTunnel(): Scene {
  let z = 0, rot = 0;
  return (c) => {
    const { g, f, p } = c;
    z = (z + 0.004 + f.level * 0.03 * p.gain) % 1;
    rot += f.treble * 0.04 * p.gain;
    const sides = 3 + Math.round(p.shape * 9);
    const R = Math.hypot(c.w, c.h) * 0.6;
    g.lineWidth = p.weight * c.dpr;
    for (let i = 0; i < 16; i++) {
      const d = ((i + z) / 16);
      const r = R * Math.pow(d, 2.2);
      g.strokeStyle = i === 15 && f.pulse > 0.3 ? c.pal.accent : withAlpha(c.pal.ink, Math.min(1, d * 1.5));
      g.beginPath();
      for (let k = 0; k <= sides; k++) {
        const a = (k / sides) * TAU + rot + i * 0.08 * p.sym;
        const x = c.w / 2 + Math.cos(a) * r, y = c.h / 2 + Math.sin(a) * r;
        if (k) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    }
  };
}

const mirror: Scene = (c) => {
  const { g, f, p } = c;
  const R = Math.min(c.w, c.h) * 0.46;
  const n = Math.max(2, p.sym) * 2;
  const N = 200;
  g.lineWidth = p.weight * c.dpr;
  for (let k = 0; k < n; k++) {
    g.save();
    g.translate(c.w / 2, c.h / 2);
    g.rotate((Math.floor(k / 2) / (n / 2)) * TAU);
    if (k % 2) g.scale(1, -1);
    g.strokeStyle = k < 2 && f.pulse > 0.3 ? c.pal.accent : c.pal.ink;
    g.beginPath();
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const s = f.wave[Math.floor(u * 511)] * p.gain;
      const a = u * (TAU / n) * (1 + p.shape * 3) + s * 0.3;
      const r = R * (0.15 + u * 0.85) * (1 + s * 0.25);
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
    g.restore();
  }
};


/** spectrum bars from the centre line, mirrored left-right and up-down */
const bars: Scene = (c) => {
  const { g, f, p } = c;
  const n = 12 + Math.round(p.shape * 52);
  const half = c.w * 0.45;
  const bw = half / n;
  const H = c.h * 0.42;
  for (let i = 0; i < n; i++) {
    const v = Math.min(1, f.spec[Math.floor((i / n) * 100)] * p.gain);
    const hgt = Math.max(c.dpr, v * H);
    g.fillStyle = colour(c, v);
    const wbar = Math.max(1, bw * 0.62);
    for (const side of [-1, 1]) {
      const x = c.w / 2 + side * (i + 0.5) * bw - wbar / 2;
      g.fillRect(x, c.h / 2 - hgt, wbar, hgt * 2);
    }
  }
  g.fillStyle = f.pulse > 0.4 ? c.pal.accent : c.pal.ink;
  g.fillRect(c.w * 0.05, c.h / 2 - p.weight * c.dpr * 0.5, c.w * 0.9, p.weight * c.dpr);
};

function makeOrbits(): Scene {
  const ang = new Float32Array(12).map(() => Math.random() * TAU);
  return (c) => {
    const { g, f, p } = c;
    const R = Math.min(c.w, c.h) * 0.46;
    const n = 9;
    const ecc = 0.35 + p.shape * 0.65;
    g.lineWidth = p.weight * c.dpr * 0.6;
    for (let i = 0; i < n; i++) {
      const band = f.spec[Math.floor((i / n) * 110)] * p.gain;
      ang[i] += (0.004 + band * 0.05) * (i % 2 ? -1 : 1) * (1 + (n - i) * 0.1);
      const r = R * (0.15 + (i / n) * 0.85) * (1 + band * 0.12);
      const tilt = (i / n) * Math.PI;
      g.save();
      g.translate(c.w / 2, c.h / 2);
      g.rotate(tilt + c.t * 0.02);
      g.strokeStyle = withAlpha(c.pal.ink, 0.25);
      g.beginPath();
      g.ellipse(0, 0, r, r * ecc, 0, 0, TAU);
      g.stroke();
      symmetric({ ...c, w: 0, h: 0 }, Math.max(1, Math.min(4, p.sym)), () => {
        const x = Math.cos(ang[i]) * r, y = Math.sin(ang[i]) * r * ecc;
        g.fillStyle = colour(c, Math.min(1, band));
        g.beginPath();
        g.arc(x, y, (2 + band * 10) * c.dpr * (p.weight / 1.6), 0, TAU);
        g.fill();
      });
      g.restore();
    }
    g.fillStyle = f.pulse > 0.3 ? c.pal.accent : c.pal.ink;
    g.beginPath();
    g.arc(c.w / 2, c.h / 2, R * (0.05 + f.bass * 0.06 * p.gain), 0, TAU);
    g.fill();
  };
}

function makeRain(): Scene {
  const N = 400;
  const P = new Float32Array(N * 3); // x, y (0..1), speed
  for (let i = 0; i < N; i++) { P[i * 3] = Math.random(); P[i * 3 + 1] = Math.random(); P[i * 3 + 2] = 0.3 + Math.random(); }
  const splash: number[] = [];
  return (c) => {
    const { g, f, p } = c;
    const wind = (p.shape - 0.5) * 1.2;
    const live = Math.min(N, Math.floor(N * (0.15 + Math.min(1, f.treble * p.gain * 2.5))));
    const len = c.h * (0.02 + f.level * 0.12 * p.gain);
    g.lineWidth = p.weight * c.dpr * 0.7;
    g.lineCap = 'round';
    g.strokeStyle = c.pal.ink;
    g.beginPath();
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      P[o + 1] += 0.006 * P[o + 2] * (1 + f.level * 3 * p.gain);
      P[o] += 0.006 * P[o + 2] * wind;
      if (P[o + 1] > 1) {
        if (f.pulse > 0.6 && splash.length < 120) splash.push(P[o] * c.w, c.h * 0.96, 0);
        P[o + 1] -= 1; P[o] = Math.random();
      }
      P[o] = ((P[o] % 1) + 1) % 1;
      if (i >= live) continue;
      const x = P[o] * c.w, y = P[o + 1] * c.h;
      g.moveTo(x, y);
      g.lineTo(x - wind * len * P[o + 2], y - len * P[o + 2]);
    }
    g.stroke();
    // splashes: rings that widen and fade
    g.strokeStyle = c.pal.accent;
    for (let i = splash.length - 3; i >= 0; i -= 3) {
      splash[i + 2] += 0.05;
      const t = splash[i + 2];
      if (t >= 1) { splash.splice(i, 3); continue; }
      g.globalAlpha = (1 - t) * p.accent;
      g.beginPath();
      g.ellipse(splash[i], splash[i + 1], t * 40 * c.dpr, t * 10 * c.dpr, 0, 0, TAU);
      g.stroke();
    }
    g.globalAlpha = 1;
  };
}

/** a mesh seen from above, rings of the spectrum pushing it out from the centre */
const grid: Scene = (c) => {
  const { g, f, p } = c;
  const n = 10 + Math.round(p.shape * 30);
  const S = Math.max(c.w, c.h) * 0.55;
  const step = (2 * S) / n;
  const maxR = Math.hypot(S, S);
  const warp = (x: number, y: number): [number, number] => {
    const r = Math.hypot(x, y) + 1e-6;
    const band = f.spec[Math.min(110, Math.floor((r / maxR) * 110))] * p.gain;
    const push = band * step * 1.6 * Math.sin(r / step - c.t * 3) * Math.min(1, r / (step * 3));
    const tw = Math.sin(r * 0.004 - c.t) * 0.04 * p.sym;
    const k = (r + push) / r;
    const cs = Math.cos(tw), sn = Math.sin(tw);
    return [c.w / 2 + (x * cs - y * sn) * k, c.h / 2 + (x * sn + y * cs) * k];
  };
  g.lineWidth = p.weight * c.dpr * 0.6;
  g.strokeStyle = c.pal.ink;
  g.beginPath();
  for (let a = 0; a <= n; a++) {
    for (let dir = 0; dir < 2; dir++) {
      for (let b = 0; b <= n * 2; b++) {
        const u = -S + a * step, v = -S + (b / 2) * step;
        const [x, y] = dir ? warp(v, u) : warp(u, v);
        if (b) g.lineTo(x, y); else g.moveTo(x, y);
      }
    }
  }
  g.stroke();
  if (f.pulse > 0.2) {
    g.strokeStyle = withAlpha(c.pal.accent, f.pulse * p.accent);
    g.lineWidth = p.weight * c.dpr * 1.4;
    g.beginPath();
    g.arc(c.w / 2, c.h / 2, (1 - f.pulse) * S, 0, TAU);
    g.stroke();
  }
};

/** rose curves r = cos(kθ), opened by the bass, layered by the mids */
const bloom: Scene = (c) => {
  const { g, f, p } = c;
  const R = Math.min(c.w, c.h) * 0.44;
  const k = Math.max(2, p.sym);
  const layers = 4;
  const sharp = 0.3 + p.shape * 2.2;
  g.lineWidth = p.weight * c.dpr;
  g.lineJoin = 'round';
  for (let l = 0; l < layers; l++) {
    const band = [f.bass, f.mid, f.treble, f.level][l] * p.gain;
    const size = R * (0.45 + l * 0.17) * (0.7 + Math.min(1.2, band) * 0.5);
    const rot = c.t * 0.15 * (l % 2 ? -1 : 1) + l * 0.4;
    g.strokeStyle = l === 0 && f.pulse > 0.3 ? c.pal.accent : withAlpha(colour(c, Math.min(1, band)), 1 - l * 0.18);
    g.beginPath();
    const N = 360;
    for (let i = 0; i <= N; i++) {
      const th = (i / N) * TAU;
      const cs = Math.cos(k * th);
      const r = size * Math.sign(cs) * Math.pow(Math.abs(cs), 1 / sharp) * (1 + f.wave[(i * 3) % 512] * 0.08 * p.gain);
      const x = c.w / 2 + Math.cos(th + rot) * r, y = c.h / 2 + Math.sin(th + rot) * r;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  }
};

function makeWeb(): Scene {
  const N = 90;
  const P = new Float32Array(N * 4);
  for (let i = 0; i < N; i++) { P[i * 4] = Math.random(); P[i * 4 + 1] = Math.random(); P[i * 4 + 2] = (Math.random() - 0.5) * 0.002; P[i * 4 + 3] = (Math.random() - 0.5) * 0.002; }
  return (c) => {
    const { g, f, p } = c;
    const sp = 1 + f.mid * 4 * p.gain;
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      P[o] += P[o + 2] * sp; P[o + 1] += P[o + 3] * sp;
      if (f.beat) { P[o + 2] += (Math.random() - 0.5) * 0.002; P[o + 3] += (Math.random() - 0.5) * 0.002; }
      P[o + 2] *= 0.995; P[o + 3] *= 0.995;
      if (Math.hypot(P[o + 2], P[o + 3]) < 0.0004) { P[o + 2] += (Math.random() - 0.5) * 0.0008; P[o + 3] += (Math.random() - 0.5) * 0.0008; }
      if (P[o] < 0 || P[o] > 1) P[o + 2] *= -1;
      if (P[o + 1] < 0 || P[o + 1] > 1) P[o + 3] *= -1;
      P[o] = Math.min(1, Math.max(0, P[o])); P[o + 1] = Math.min(1, Math.max(0, P[o + 1]));
    }
    const reach = Math.min(c.w, c.h) * (0.08 + p.shape * 0.2) * (0.6 + Math.min(1.5, f.level * p.gain) * 0.8);
    g.lineWidth = p.weight * c.dpr * 0.5;
    for (let i = 0; i < N; i++) {
      const ax = P[i * 4] * c.w, ay = P[i * 4 + 1] * c.h;
      for (let j = i + 1; j < N; j++) {
        const bx = P[j * 4] * c.w, by = P[j * 4 + 1] * c.h;
        const d = Math.hypot(ax - bx, ay - by);
        if (d > reach) continue;
        const a = 1 - d / reach;
        g.strokeStyle = withAlpha(a > 1 - p.accent * 0.4 && f.pulse > 0.2 ? c.pal.accent : c.pal.ink, a);
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      }
      g.fillStyle = c.pal.ink;
      g.beginPath(); g.arc(ax, ay, (1.5 + f.treble * 4 * p.gain) * c.dpr, 0, TAU); g.fill();
    }
  };
}

export interface EncoreEngine {
  set(s: Settings): void;
  flash(): void;
  canvas(): HTMLCanvasElement;
  features(): Features;
  fps(): number;
  destroy(): void;
}

export function createEngine(host: HTMLElement): EncoreEngine {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const g = canvas.getContext('2d', { alpha: false })!;
  const buf = document.createElement('canvas');
  const bg = buf.getContext('2d', { alpha: false })!;
  const analyser = createAnalyser();
  const scenes: Record<SceneId, Scene> = { halo, scope, ridges: makeRidges(), swarm: makeSwarm(), tunnel: makeTunnel(), mirror, bars, orbits: makeOrbits(), rain: makeRain(), grid, bloom, web: makeWeb() };
  let s: Settings | null = null;
  let raf = 0, last = performance.now(), t0 = last;
  let flash = 0;
  let turn = 0;
  let frames = 0, fpsAt = last, fps = 0;

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!s) return;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (w !== canvas.width || h !== canvas.height) { canvas.width = buf.width = w; canvas.height = buf.height = h; }
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const t = (now - t0) / 1000;
    const f = analyser.update(t, dt, s.p.smooth, s.p.sens);
    if (f.beat && s.p.strobe > 0) flash = Math.max(flash, s.p.strobe);
    const pal = getPalette(s.pal);
    const p = s.p;
    // feedback: last frame, zoomed and turned, faded toward the background
    g.globalAlpha = 1;
    g.fillStyle = pal.bg;
    g.fillRect(0, 0, w, h);
    if (p.trails > 0) {
      g.globalAlpha = p.trails;
      g.save();
      g.translate(w / 2, h / 2);
      g.rotate(p.spin * 0.03);
      const z = 1 + p.zoom * 0.04 * (1 + f.pulse * 0.5);
      g.scale(z, z);
      g.drawImage(buf, -w / 2, -h / 2);
      g.restore();
      g.globalAlpha = 1;
    }
    if (flash > 0) {
      g.globalAlpha = flash * 0.6;
      g.fillStyle = pal.accent;
      g.fillRect(0, 0, w, h);
      g.globalAlpha = 1;
      flash = Math.max(0, flash - dt * 4);
    }
    turn += p.turn * dt * 0.8;
    g.save();
    if (p.size !== 1 || turn) {
      g.translate(w / 2, h / 2);
      g.rotate(turn);
      g.scale(p.size, p.size);
      g.translate(-w / 2, -h / 2);
    }
    scenes[s.scene]({ g, w, h, f, p, pal, t, dpr: dpr / Math.max(0.3, p.size), flash });
    g.restore();
    bg.drawImage(canvas, 0, 0);
    frames++;
    if (now - fpsAt > 500) { fps = Math.round((frames * 1000) / (now - fpsAt)); frames = 0; fpsAt = now; }
  };
  raf = requestAnimationFrame(frame);

  return {
    set(next) { s = next; },
    flash() { flash = 1; },
    canvas: () => canvas,
    features: () => analyser.features,
    fps: () => fps,
    destroy() { cancelAnimationFrame(raf); canvas.remove(); },
  };
}
