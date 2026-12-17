// ---------------------------------------------------------------------------
// ENCORE ENGINE. Scenes are small 2D-canvas functions of the sound features;
// they draw onto a transparent layer. Feedback runs on the GPU (WebGL2):
// each frame the last frame is resampled zoomed, turned, warped, blurred,
// split into RGB and hue-shifted, faded, and the new scene layer is laid
// over it. Trails live in half-float targets, so they fade out cleanly
// instead of leaving 8-bit smudges. Without WebGL2 a 2D fallback runs the
// old copy-and-fade loop. React only pushes settings in.
// ---------------------------------------------------------------------------
import { getPalette, withAlpha, type Palette } from '../../shared/palettes';
import { fxPalette, makeRamp, rgbCss, rgbHex, type Ramp } from '../../shared/colour';
import { createGL, FULLSCREEN_VS, hexToRgb, mustCompile } from '../../shared/gl';
import { createAnalyser, type Features } from './analysis';
import { PARAMS, type Params, type SceneId, type Settings } from './state';

interface Ctx { g: CanvasRenderingContext2D; w: number; h: number; f: Features; p: Params; pal: Palette; t: number; dpr: number; flash: number; ramp: Ramp | null }
type Scene = (c: Ctx) => void;

const TAU = Math.PI * 2;
const RANGE = Object.fromEntries(PARAMS.map((d) => [d.key, d])) as Record<keyof Params, (typeof PARAMS)[number]>;
/** stroke colour for something this loud: accent on peaks, or along the ramp when colour effects are on */
const colour = (c: Ctx, hot: number) => (c.ramp ? rgbCss(c.ramp(Math.min(1, hot) * 0.5 + (hot > 1 - c.p.accent * 0.9 ? 0.5 : 0))) : hot > 1 - c.p.accent * 0.9 ? c.pal.accent : c.pal.ink);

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



function makeShock(): Scene {
  // rings: x, y unused (centre), radius 0..1, kind 0 kick 1 snare 2 hat
  const rings: { r: number; k: number; a: number }[] = [];
  return (c) => {
    const { g, f, p } = c;
    if (f.pulse === 1) rings.push({ r: 0.02, k: 0, a: 0 });
    if (f.snare === 1) rings.push({ r: 0.02, k: 1, a: Math.random() * TAU });
    if (f.hat === 1 && rings.length < 80) rings.push({ r: 0.01, k: 2, a: Math.random() * TAU });
    const R = Math.hypot(c.w, c.h) * 0.55;
    const speed = 0.006 + p.shape * 0.03;
    for (let i = rings.length - 1; i >= 0; i--) {
      const q = rings[i];
      q.r += speed * (q.k === 2 ? 1.6 : q.k === 1 ? 1.2 : 1) * (1 + f.level * p.gain);
      if (q.r > 1) { rings.splice(i, 1); continue; }
      const fade = 1 - q.r;
      g.lineWidth = p.weight * c.dpr * (q.k === 0 ? 3 : q.k === 1 ? 1.6 : 0.8) * (0.5 + fade);
      g.strokeStyle = withAlpha(q.k === 1 ? c.pal.accent : c.pal.ink, Math.min(1, fade * 1.4));
      g.beginPath();
      if (q.k === 1) {
        // snares: a jagged polygon ring
        const n = 3 + Math.max(2, p.sym) * 2;
        for (let k = 0; k <= n; k++) { const a = q.a + (k / n) * TAU; const rr = q.r * R * (k % 2 ? 0.92 : 1); const x = c.w / 2 + Math.cos(a) * rr, y = c.h / 2 + Math.sin(a) * rr; if (k) g.lineTo(x, y); else g.moveTo(x, y); }
      } else if (q.k === 2) {
        // hats: a dotted ring
        g.setLineDash([2 * c.dpr, 10 * c.dpr]);
        g.arc(c.w / 2, c.h / 2, q.r * R, q.a, q.a + TAU);
      } else g.arc(c.w / 2, c.h / 2, q.r * R, 0, TAU);
      g.stroke();
      g.setLineDash([]);
    }
  };
}

function makePolar(): Scene {
  const rows: Float32Array[] = [];
  return (c) => {
    const { g, f, p } = c;
    rows.unshift(f.spec.slice(0, 96));
    if (rows.length > 90) rows.pop();
    const R = Math.min(c.w, c.h) * 0.47;
    const twist = (p.shape - 0.5) * 2;
    g.lineWidth = p.weight * c.dpr * 0.7;
    // each row is a ring: newest in the middle, older ones further out
    for (let r = rows.length - 1; r >= 0; r -= 2) {
      const row = rows[r];
      const rad = R * (0.12 + (r / 90) * 0.88);
      const off = r * twist * 0.05 + c.t * 0.05;
      g.strokeStyle = r < 2 && f.pulse > 0.4 ? c.pal.accent : withAlpha(c.pal.ink, 1 - r / 100);
      g.beginPath();
      const n = row.length;
      for (let i = 0; i <= n * 2; i++) {
        const k = i <= n ? i : 2 * n - i; // mirror so the ring closes
        const v = Math.min(1, row[Math.min(n - 1, k)] * p.gain);
        const a = (i / (n * 2)) * TAU + off;
        const rr = rad + v * R * 0.06 * (1 + p.sym * 0.1);
        const x = c.w / 2 + Math.cos(a) * rr, y = c.h / 2 + Math.sin(a) * rr;
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    }
  };
}

function makeStrings(): Scene {
  let ph = 0;
  return (c) => {
    const { g, f, p } = c;
    const n = 6 + Math.round(p.shape * 26);
    ph += 0.35;
    g.lineWidth = p.weight * c.dpr * 0.8;
    for (let s = 0; s < n; s++) {
      const u = (s + 0.5) / n;
      const x0 = c.w * (0.08 + u * 0.84);
      const v = Math.min(1.2, f.spec[Math.floor(u * 110)] * p.gain);
      const harm = 1 + (s % 4);
      g.strokeStyle = colour(c, v);
      g.beginPath();
      for (let k = 0; k <= 60; k++) {
        const y = (k / 60) * c.h;
        const env = Math.sin((k / 60) * Math.PI);
        const x = x0 + Math.sin((k / 60) * Math.PI * harm) * Math.sin(ph * (0.6 + u * 1.8)) * env * v * (c.w / n) * 0.9;
        if (k) g.lineTo(x, y); else g.moveTo(x, y);
      }
      g.stroke();
    }
  };
}

function makeStars(): Scene {
  const N = 600;
  const P = new Float32Array(N * 3);
  const reset = (i: number, far: boolean) => { P[i * 3] = (Math.random() - 0.5) * 2; P[i * 3 + 1] = (Math.random() - 0.5) * 2; P[i * 3 + 2] = far ? 1 : Math.random(); };
  for (let i = 0; i < N; i++) reset(i, false);
  return (c) => {
    const { g, f, p } = c;
    const sp = 0.004 + f.level * 0.04 * p.gain + f.pulse * 0.03 * p.gain;
    const fov = 0.4 + p.shape * 1.2;
    const S = Math.max(c.w, c.h) * 0.5;
    g.lineCap = 'round';
    for (let i = 0; i < N; i++) {
      const o = i * 3;
      const z0 = P[o + 2];
      P[o + 2] -= sp;
      if (P[o + 2] <= 0.02) { reset(i, true); continue; }
      // the streak reaches back a few frames so slow stars still read as lines
      const k0 = fov / Math.min(1.2, z0 + sp * 5), k1 = fov / P[o + 2];
      const x0 = c.w / 2 + P[o] * S * k0, y0 = c.h / 2 + P[o + 1] * S * k0;
      const x1 = c.w / 2 + P[o] * S * k1, y1 = c.h / 2 + P[o + 1] * S * k1;
      if (x1 < 0 || y1 < 0 || x1 > c.w || y1 > c.h) { reset(i, true); continue; }
      const near = 1 - P[o + 2];
      g.strokeStyle = i % 9 === 0 && f.hat > 0.3 ? c.pal.accent : withAlpha(c.pal.ink, Math.min(1, 0.2 + near * 1.1));
      g.lineWidth = p.weight * c.dpr * (0.8 + near * 2.2);
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    }
  };
}

/** three closed soft shapes, each pushed out by its own band of the spectrum */
const blob: Scene = (c) => {
  const { g, f, p } = c;
  const R = Math.min(c.w, c.h) * 0.42;
  const bands: [number, number, number][] = [[0, 22, 0.35], [22, 80, 0.62], [80, 128, 0.88]];
  const N = 96;
  const smooth = 1 + Math.round(p.shape * 6);
  bands.forEach(([a, b, r0], li) => {
    const pts: number[] = [];
    for (let i = 0; i < N; i++) {
      // average a few neighbours so the outline is soft
      let v = 0;
      for (let k = -smooth; k <= smooth; k++) v += f.spec[a + (((i + k) % N + N) % N) % (b - a)];
      v = Math.min(1.3, (v / (smooth * 2 + 1)) * p.gain);
      pts.push(R * r0 * (0.8 + v * 0.5));
    }
    const rot = c.t * (li - 1) * 0.15;
    g.strokeStyle = li === 1 && f.snare > 0.3 ? c.pal.accent : li === 0 && f.pulse > 0.4 ? c.pal.accent : c.pal.ink;
    g.lineWidth = p.weight * c.dpr * (2 - li * 0.5);
    g.beginPath();
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * TAU + rot;
      const r = pts[i % N];
      const x = c.w / 2 + Math.cos(a) * r, y = c.h / 2 + Math.sin(a) * r;
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    }
    g.stroke();
  });
};

function makeArcs(): Scene {
  let bolts: { pts: [number, number][]; life: number; w: number }[] = [];
  const bolt = (c: Ctx, x0: number, y0: number, x1: number, y1: number, depth: number, w: number) => {
    const pts: [number, number][] = [[x0, y0]];
    const n = 10;
    for (let i = 1; i < n; i++) {
      const t = i / n;
      const j = Math.hypot(x1 - x0, y1 - y0) * 0.08;
      pts.push([x0 + (x1 - x0) * t + (Math.random() - 0.5) * j, y0 + (y1 - y0) * t + (Math.random() - 0.5) * j]);
    }
    pts.push([x1, y1]);
    bolts.push({ pts, life: 1, w });
    // branches
    if (depth > 0) for (let i = 2; i < n - 1; i++) {
      if (Math.random() < c.p.shape * 0.35) {
        const [bx, by] = pts[i];
        const a = Math.atan2(y1 - y0, x1 - x0) + (Math.random() - 0.5) * 1.6;
        const L = Math.hypot(x1 - x0, y1 - y0) * 0.3;
        bolt(c, bx, by, bx + Math.cos(a) * L, by + Math.sin(a) * L, depth - 1, w * 0.6);
      }
    }
  };
  return (c) => {
    const { g, f, p } = c;
    const R = Math.min(c.w, c.h) * 0.48;
    if (f.snare === 1 || f.pulse === 1) {
      const n = Math.max(1, Math.min(6, p.sym));
      for (let k = 0; k < n; k++) {
        const a = Math.random() * TAU;
        bolt(c, c.w / 2, c.h / 2, c.w / 2 + Math.cos(a) * R, c.h / 2 + Math.sin(a) * R, 2, f.pulse === 1 ? 2.2 : 1.4);
      }
    }
    if (f.hat === 1) for (let k = 0; k < 6; k++) {
      const a = Math.random() * TAU, r = R * (0.3 + Math.random() * 0.7);
      const x = c.w / 2 + Math.cos(a) * r, y = c.h / 2 + Math.sin(a) * r;
      bolts.push({ pts: [[x, y], [x + (Math.random() - 0.5) * 24 * c.dpr, y + (Math.random() - 0.5) * 24 * c.dpr]], life: 0.6, w: 0.8 });
    }
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const b of bolts) {
      g.strokeStyle = withAlpha(b.w > 1.5 ? c.pal.accent : c.pal.ink, Math.min(1, b.life * 1.3));
      g.lineWidth = p.weight * c.dpr * b.w * b.life;
      g.beginPath();
      b.pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.stroke();
      b.life -= 0.06;
    }
    bolts = bolts.filter((b) => b.life > 0).slice(-400);
    // a glowing core that breathes with the bass
    g.fillStyle = withAlpha(c.pal.ink, 0.8);
    g.beginPath(); g.arc(c.w / 2, c.h / 2, (3 + f.bass * 12 * p.gain) * c.dpr, 0, TAU); g.fill();
  };
}

/** a dot screen; distance from the centre picks the band */
const halftone: Scene = (c) => {
  const { g, f, p } = c;
  const step = (34 - p.shape * 24) * c.dpr;
  const cx = c.w / 2, cy = c.h / 2;
  const maxR = Math.hypot(cx, cy);
  for (let y = step / 2; y < c.h; y += step) {
    for (let x = step / 2; x < c.w; x += step) {
      const d = Math.hypot(x - cx, y - cy) / maxR;
      const ang = Math.atan2(y - cy, x - cx);
      const v = Math.min(1, f.spec[Math.min(110, Math.floor(d * 110))] * p.gain * (0.85 + 0.15 * Math.sin(ang * p.sym + c.t)));
      if (v < 0.04) continue;
      g.fillStyle = colour(c, v);
      g.beginPath();
      g.arc(x, y, v * step * 0.55, 0, TAU);
      g.fill();
    }
  }
};

/** the spectrum along an Archimedean spiral, lows at the centre */
const spiral: Scene = (c) => {
  const { g, f, p } = c;
  const R = Math.min(c.w, c.h) * 0.46;
  const turns = 2 + p.shape * 8;
  const N = 110;
  const rot = c.t * 0.3;
  g.lineCap = 'round';
  for (let i = 0; i < N; i++) {
    const u = i / N;
    const a = u * turns * TAU + rot;
    const r = R * (0.06 + u * 0.94);
    const v = Math.min(1, f.spec[i] * p.gain);
    const x = c.w / 2 + Math.cos(a) * r, y = c.h / 2 + Math.sin(a) * r;
    const L = v * R * 0.12;
    g.strokeStyle = colour(c, v);
    g.lineWidth = p.weight * c.dpr * (0.6 + v * 2.2);
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L);
    g.stroke();
  }
  g.strokeStyle = withAlpha(c.pal.ink, 0.25);
  g.lineWidth = c.dpr;
  g.beginPath();
  for (let i = 0; i <= 400; i++) { const u = i / 400; const a = u * turns * TAU + rot; const r = R * (0.06 + u * 0.94); const x = c.w / 2 + Math.cos(a) * r, y = c.h / 2 + Math.sin(a) * r; if (i) g.lineTo(x, y); else g.moveTo(x, y); }
  g.stroke();
};

const HEAD = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
`;

/** last frame, transformed and faded, with the new scene layer over it (premultiplied) */
const FEED = HEAD + `
uniform sampler2D uPrev, uScene;
uniform vec2 uTexel, uDrift;
uniform vec3 uTintCol;
uniform float uAspect, uKeep, uZoom, uSpin, uWarp, uBlur, uHue, uSplit, uTime, uBass, uMirror, uFlow, uTint;
vec3 hueTurn(vec3 c, float a) {
  // rotate about the grey axis (Rodrigues), cheap and brightness-preserving
  const vec3 k = vec3(0.57735);
  float cs = cos(a), sn = sin(a);
  return c * cs + cross(k, c) * sn + k * dot(k, c) * (1.0 - cs);
}
vec2 toUv(vec2 p) { p.x /= uAspect; return p + 0.5; }
vec4 prev(vec2 p) {
  vec4 c = texture(uPrev, toUv(p));
  if (uBlur > 0.0) {
    // motion smear: average a few steps back toward the centre, along the zoom
    float k = uBlur * 0.012;
    c = c * 0.4 + 0.2 * texture(uPrev, toUv(p * (1.0 - k))) + 0.2 * texture(uPrev, toUv(p * (1.0 - 2.0 * k))) + 0.2 * texture(uPrev, toUv(p * (1.0 + k)));
  }
  return c;
}
void main() {
  vec2 p = vUv - 0.5;
  p.x *= uAspect;
  // kaleidoscope: fold the plane into n mirrored wedges before sampling
  if (uMirror >= 2.0) {
    float sector = 6.2831853 / uMirror;
    float a = atan(p.y, p.x), r = length(p);
    a = mod(a, sector);
    a = min(a, sector - a);
    p = r * vec2(cos(a), sin(a));
  }
  float cs = cos(-uSpin), sn = sin(-uSpin);
  p = mat2(cs, sn, -sn, cs) * p / (1.0 + uZoom) - uDrift;
  if (uWarp > 0.0) {
    // layered, slowly changing ripples, harder with the bass
    vec2 w = vec2(sin(p.y * 7.0 + uTime * 1.3) + 0.5 * sin(p.y * 17.0 - p.x * 5.0 + uTime * 2.1),
                  cos(p.x * 6.0 - uTime * 1.1) + 0.5 * cos(p.x * 15.0 + p.y * 4.0 - uTime * 1.7));
    p += uWarp * 0.004 * (0.4 + uBass) * w;
  }
  if (uFlow > 0.0) {
    // trails drift along a swirling field, like smoke
    float s = 2.5;
    vec2 q = p * s + vec2(uTime * 0.11, -uTime * 0.07);
    vec2 v = vec2(sin(q.y * 1.7 + sin(q.x * 2.3 + uTime * 0.3)), cos(q.x * 1.9 + cos(q.y * 2.1 - uTime * 0.25)));
    p += uFlow * 0.006 * v;
  }
  vec2 split = normalize(p + 1e-5) * uSplit * 0.006;
  vec4 t = prev(p);
  if (uSplit > 0.0) { t.r = prev(p + split).r; t.b = prev(p - split).b; }
  t.rgb = hueTurn(t.rgb, uHue);
  // trails age toward the tint colour (premultiplied, so only where there is ink)
  t.rgb = mix(t.rgb, uTintCol * t.a, uTint);
  vec2 uv = toUv(p);
  t = clamp(t, 0.0, 1.0) * uKeep;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) t = vec4(0.0);
  vec4 sc = texture(uScene, vUv);
  o = sc + t * (1.0 - sc.a);
}`;

/** the feedback buffer over the background, then the post effects */
const SHOW = HEAD + `
uniform sampler2D uImg;
uniform vec2 uRes;
uniform vec3 uBg, uFlashCol;
uniform float uFlash, uTime, uPulse, uBloom, uPixel, uPoster, uSat, uInvert, uShake, uScan, uVignette, uGrain, uMaster;
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
vec3 comp(vec2 uv) { vec4 c = texture(uImg, uv); return c.rgb + uBg * (1.0 - clamp(c.a, 0.0, 1.0)); }
void main() {
  vec2 uv = vUv;
  if (uShake > 0.0) {
    float k = uShake * uPulse * uPulse * 0.03;
    uv += (vec2(hash(vec2(uTime, 1.7)), hash(vec2(2.3, uTime))) - 0.5) * k;
  }
  if (uPixel > 0.0) {
    vec2 cell = vec2(mix(2.0, 28.0, uPixel)) / uRes;
    uv = (floor(uv / cell) + 0.5) * cell;
  }
  vec3 col = comp(uv);
  if (uBloom > 0.0) {
    // glow: ink bleeds into its surroundings (works on dark and light paper)
    vec3 g = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 0.5236;
      vec2 d = vec2(cos(a), sin(a)) / uRes;
      g += comp(uv + d * 6.0) + comp(uv + d * 16.0);
    }
    g = g / 24.0 - uBg;
    col += g * uBloom * 1.4;
  }
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l), col, uSat);
  if (uPoster > 0.0) { float n = mix(24.0, 3.0, uPoster); col = floor(col * n + 0.5) / n; }
  col = mix(col, vec3(1.0) - col, step(0.5, uPulse) * uInvert);
  col = mix(col, uFlashCol, uFlash * 0.6);
  if (uScan > 0.0) col *= 1.0 - uScan * 0.4 * step(1.5, mod(gl_FragCoord.y, 3.0));
  if (uVignette > 0.0) col *= 1.0 - uVignette * smoothstep(0.35, 0.95, length((vUv - 0.5) * vec2(1.25, 1.0)));
  if (uGrain > 0.0) col += (hash(gl_FragCoord.xy + fract(uTime) * 97.0) - 0.5) * uGrain * 0.2;
  o = vec4(clamp(col, 0.0, 1.0) * uMaster, 1.0);
}`;

export interface EncoreEngine {
  set(s: Settings): void;
  flash(): void;
  canvas(): HTMLCanvasElement;
  features(): Features;
  /** the controls as last played, after modulation */
  live(): Params | null;
  fps(): number;
  /** true when feedback runs on the GPU */
  gpu(): boolean;
  /** render at this size (an output window) and hand each frame to draw; null to follow the stage */
  setOutput(o: { w: number; h: number; draw: (c: HTMLCanvasElement) => void } | null): void;
  /** no source: the picture settles instead of following the demo signal */
  setSilent(on: boolean): void;
  /** fade the output to black, or back; returns the new state */
  blackout(on?: boolean): boolean;
  /** clear the feedback buffers and any flash: a clean picture this frame */
  panic(): void;
  /** a tap on the tempo; returns the tapped bpm once there are two taps */
  tap(): number | null;
  /** the next beat is the first of a bar */
  resync(): void;
  clock(): Clock;
  /** render scale the performance guard has settled on, 0.5..1 */
  quality(): number;
  destroy(): void;
}

export interface Clock {
  /** bpm estimated from recent kicks, 0 when unsure */
  detected: number;
  /** beat in the bar, 1..4, and bar number from the start of the count */
  beat: number;
  bar: number;
}

interface FbTarget { tex: WebGLTexture; fb: WebGLFramebuffer; w: number; h: number }

export function createEngine(host: HTMLElement): EncoreEngine {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const glc = createGL(canvas, { antialias: false });
  const layer = document.createElement('canvas');
  const lg = layer.getContext('2d')!;
  const analyser = createAnalyser();
  const scenes: Record<SceneId, Scene> = { halo, scope, ridges: makeRidges(), swarm: makeSwarm(), tunnel: makeTunnel(), mirror, bars, orbits: makeOrbits(), rain: makeRain(), grid, bloom, web: makeWeb(), shock: makeShock(), polar: makePolar(), strings: makeStrings(), stars: makeStars(), blob, arcs: makeArcs(), halftone, spiral };
  let s: Settings | null = null;
  let raf = 0, last = performance.now(), t0 = last;
  let flash = 0;
  let turn = 0;
  let lastP: Params | null = null;
  let frames = 0, fpsAt = last, fps = 0;
  // show controls
  let output: { w: number; h: number; draw: (c: HTMLCanvasElement) => void } | null = null;
  let silent = false;
  let master = 1, masterTo = 1;
  let scale = 1, goodSecs = 0;
  // tempo
  let anchor = 0, lastN = Number.NaN, gridPulse = 0, kickN = 0, beatNow = 0, barNow = 0;
  const kicks: number[] = [];
  let taps: number[] = [];
  const now$ = () => Math.max(0, (performance.now() - t0) / 1000);
  const detect = () => {
    if (kicks.length < 5) return 0;
    const iv: number[] = [];
    for (let i = 1; i < kicks.length; i++) { const d = kicks[i] - kicks[i - 1]; if (d > 0.25 && d < 1.5) iv.push(d); }
    if (iv.length < 4) return 0;
    iv.sort((a, b) => a - b);
    let bpm = 60 / iv[Math.floor(iv.length / 2)];
    while (bpm < 80) bpm *= 2;
    while (bpm > 170) bpm /= 2;
    return Math.round(bpm * 2) / 2;
  };

  // ---- GPU feedback ----
  const gl = glc?.gl ?? null;
  let P: { feed: WebGLProgram; show: WebGLProgram } | null = null;
  let A: FbTarget | null = null, B: FbTarget | null = null;
  let sceneTex: WebGLTexture | null = null;
  const half = !!glc?.floatKind;
  if (gl) {
    P = { feed: mustCompile(gl, FEED, FULLSCREEN_VS), show: mustCompile(gl, SHOW, FULLSCREEN_VS) };
    sceneTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, sceneTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  const target = (w: number, h: number): FbTarget => {
    const g = gl!;
    const tex = g.createTexture()!;
    g.bindTexture(g.TEXTURE_2D, tex);
    // half floats filter everywhere WebGL2 runs and fade smoothly; RGBA8 if the device can't render to them
    if (half) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA16F, w, h, 0, g.RGBA, g.HALF_FLOAT, null);
    else g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
    const fb = g.createFramebuffer()!;
    g.bindFramebuffer(g.FRAMEBUFFER, fb);
    g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tex, 0);
    g.clearColor(0, 0, 0, 0);
    g.clear(g.COLOR_BUFFER_BIT);
    g.bindFramebuffer(g.FRAMEBUFFER, null);
    return { tex, fb, w, h };
  };
  const drop = (t: FbTarget | null) => { if (t && gl) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fb); } };

  // ---- 2D fallback ----
  const g2 = gl ? null : canvas.getContext('2d', { alpha: false });
  const buf = document.createElement('canvas');
  const bg2 = gl ? null : buf.getContext('2d', { alpha: false });

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    if (!s) return;
    const dpr = Math.min(1.5, window.devicePixelRatio || 1);
    // an output window sets the size (capped near 1440p); the guard scales it down when frames run late
    const capK = output ? Math.min(1, Math.sqrt((2560 * 1440) / (output.w * output.h))) : 1;
    const bw = output ? output.w * capK : canvas.clientWidth * dpr, bh = output ? output.h * capK : canvas.clientHeight * dpr;
    const w = Math.max(2, Math.round(bw * scale)), h = Math.max(2, Math.round(bh * scale));
    if (!canvas.clientWidth && !output) return;
    if (!w || !h) return;
    const resized = w !== canvas.width || h !== canvas.height;
    if (resized) { canvas.width = layer.width = buf.width = w; canvas.height = layer.height = buf.height = h; }
    // rAF time can sit a hair before performance.now() at start: never run time backwards
    const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
    const k60 = dt * 60; // per-frame rates are tuned at 60 fps
    last = now;
    const t = Math.max(0, (now - t0) / 1000);
    const f = analyser.update(t, dt, s.p.smooth, s.p.sens, s.bands, silent);
    // tempo: remember kicks for the estimate; when locked, kicks and bars come from the clock
    if (f.beat) { kicks.push(t); if (kicks.length > 24) kicks.shift(); }
    if (s.tempo.lock) {
      const n = Math.floor((t - anchor) / (60 / s.tempo.bpm));
      const hit = n !== lastN;
      lastN = n;
      gridPulse = hit ? 1 : Math.max(0, gridPulse - dt * 3.5);
      f.beat = hit;
      f.pulse = gridPulse;
      const k = ((n % 4) + 4) % 4;
      if (hit && k === 0) f.bar = 1;
      beatNow = k + 1;
      barNow = Math.floor(n / 4) + 1;
    } else if (f.beat) {
      const k = kickN++ % 4;
      if (k === 0) f.bar = 1;
      beatNow = k + 1;
      barNow = Math.floor((kickN - 1) / 4) + 1;
    }
    master += (masterTo - master) * Math.min(1, dt * 8);
    if (Math.abs(masterTo - master) < 0.002) master = masterTo;
    // modulation: each routed control moves by amount × source across its range
    let p = s.p;
    const mods = Object.entries(s.mods);
    if (mods.length) {
      p = { ...s.p };
      for (const [k, m] of mods) {
        const d = RANGE[k as keyof Params];
        if (!d || !m) continue;
        const v = m.src === 'kick' ? f.pulse : m.src === 'snare' ? f.snare : m.src === 'hat' ? f.hat : m.src === 'level' ? Math.min(1, f.level * 2.5) : f[m.src];
        p[k as keyof Params] = Math.min(d.max, Math.max(d.min, p[k as keyof Params] + m.amt * v * (d.max - d.min)));
      }
    }
    if (f.beat && p.strobe > 0) flash = Math.max(flash, p.strobe);
    const fx = s.fx;
    const base = getPalette(s.pal);
    const pal0 = fxPalette(base, fx, t);
    const ramp = fx.mode === 'palette' ? null : makeRamp(base, fx, t);
    // with a ramp on, ink and accent travel along it too, so every scene takes the colour
    const pal = ramp ? { ...pal0, ink: rgbHex(ramp(0)), accent: rgbHex(ramp(0.5)) } : pal0;

    // the scene, on a transparent layer
    lg.setTransform(1, 0, 0, 1, 0, 0);
    lg.clearRect(0, 0, w, h);
    if (!gl) {
      // 2D fallback: the old feedback, faded copy of the last frame
      const g = g2!;
      g.globalAlpha = 1;
      g.fillStyle = pal.bg;
      g.fillRect(0, 0, w, h);
      if (p.trails > 0) {
        g.globalAlpha = Math.pow(p.trails, k60);
        g.save();
        g.translate(w / 2, h / 2);
        g.rotate(p.spin * 0.03 * k60);
        const z = 1 + p.zoom * 0.04 * (1 + f.pulse * 0.5) * k60;
        g.scale(z, z);
        g.drawImage(buf, -w / 2, -h / 2);
        g.restore();
        g.globalAlpha = 1;
      }
    }
    lastP = p;
    turn += p.turn * dt * 0.8;
    const target2d = gl ? lg : g2!;
    target2d.save();
    if (p.size !== 1 || turn) {
      target2d.translate(w / 2, h / 2);
      target2d.rotate(turn);
      target2d.scale(p.size, p.size);
      target2d.translate(-w / 2, -h / 2);
    }
    scenes[s.scene]({ g: target2d, w, h, f, p, pal, t, dpr: dpr / Math.max(0.3, p.size), flash, ramp });
    target2d.restore();

    if (gl && P && sceneTex) {
      if (resized || !A || !B) { drop(A); drop(B); A = target(w, h); B = target(w, h); }
      gl.bindTexture(gl.TEXTURE_2D, sceneTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      // feedback: A (last) + scene -> B
      const U = (n: string) => gl.getUniformLocation(P!.feed, n);
      gl.useProgram(P.feed);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.tex); gl.uniform1i(U('uPrev'), 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, sceneTex); gl.uniform1i(U('uScene'), 1);
      gl.uniform2f(U('uTexel'), 1 / w, 1 / h);
      gl.uniform1f(U('uAspect'), w / h);
      gl.uniform1f(U('uKeep'), p.trails > 0 ? Math.pow(p.trails, k60) : 0);
      gl.uniform1f(U('uZoom'), p.zoom * 0.04 * (1 + f.pulse * 0.5) * k60);
      gl.uniform1f(U('uSpin'), p.spin * 0.03 * k60);
      gl.uniform1f(U('uWarp'), p.warp);
      gl.uniform1f(U('uBlur'), p.blur);
      gl.uniform1f(U('uHue'), p.hueDrift * 0.06 * k60);
      gl.uniform1f(U('uSplit'), p.split * (0.4 + f.pulse));
      gl.uniform1f(U('uTime'), t);
      gl.uniform1f(U('uBass'), Math.min(2, f.bass * p.gain));
      gl.uniform1f(U('uMirror'), Math.round(p.mirror));
      gl.uniform1f(U('uFlow'), p.flow * k60);
      gl.uniform2f(U('uDrift'), p.driftX * 0.004 * k60 * (w / h), p.driftY * -0.004 * k60);
      gl.uniform1f(U('uTint'), Math.min(1, p.tint * 0.05 * k60));
      gl.uniform3fv(U('uTintCol'), hexToRgb(pal.accent));
      gl.bindFramebuffer(gl.FRAMEBUFFER, B.fb);
      gl.viewport(0, 0, w, h);
      glc!.quad();
      [A, B] = [B, A];
      // show
      const V = (n: string) => gl.getUniformLocation(P!.show, n);
      gl.useProgram(P.show);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.tex); gl.uniform1i(V('uImg'), 0);
      gl.uniform3fv(V('uBg'), hexToRgb(pal.bg));
      gl.uniform3fv(V('uFlashCol'), hexToRgb(pal.accent));
      gl.uniform1f(V('uFlash'), flash);
      gl.uniform2f(V('uRes'), w, h);
      gl.uniform1f(V('uTime'), t);
      gl.uniform1f(V('uPulse'), f.pulse);
      gl.uniform1f(V('uBloom'), p.bloom);
      gl.uniform1f(V('uPixel'), p.pixel);
      gl.uniform1f(V('uPoster'), p.poster);
      gl.uniform1f(V('uSat'), p.sat);
      gl.uniform1f(V('uInvert'), p.invert);
      gl.uniform1f(V('uShake'), p.shake);
      gl.uniform1f(V('uScan'), p.scan);
      gl.uniform1f(V('uVignette'), p.vignette);
      gl.uniform1f(V('uGrain'), p.grain);
      gl.uniform1f(V('uMaster'), master);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      glc!.quad();
    } else if (g2) {
      if (flash > 0) {
        g2.globalAlpha = flash * 0.6;
        g2.fillStyle = pal.accent;
        g2.fillRect(0, 0, w, h);
        g2.globalAlpha = 1;
      }
      bg2!.drawImage(canvas, 0, 0);
      if (master < 1) { g2.globalAlpha = 1 - master; g2.fillStyle = '#000'; g2.fillRect(0, 0, w, h); g2.globalAlpha = 1; }
    }
    output?.draw(canvas);
    flash = Math.max(0, flash - dt * 4);
    frames++;
    if (now - fpsAt > 1000) {
      fps = Math.round((frames * 1000) / (now - fpsAt));
      frames = 0; fpsAt = now;
      // performance guard: step the resolution down fast when frames run late, back up slowly
      if (s.guard && document.visibilityState === 'visible' && now - t0 > 3000) {
        if (fps < 45 && scale > 0.5) { scale = Math.max(0.5, scale * 0.85); goodSecs = 0; }
        else if (fps >= 56 && scale < 1) { if (++goodSecs >= 4) { scale = Math.min(1, scale / 0.85); goodSecs = 0; } }
        else goodSecs = 0;
      } else if (!s.guard) scale = 1;
    }
  };
  raf = requestAnimationFrame(frame);

  return {
    set(next) { s = next; },
    flash() { flash = 1; },
    canvas: () => canvas,
    features: () => analyser.features,
    live: () => lastP,
    fps: () => fps,
    gpu: () => !!gl,
    setOutput(o) { output = o; canvas.style.objectFit = o ? 'contain' : ''; },
    setSilent(on) { silent = on; },
    blackout(on) { masterTo = (on ?? masterTo > 0.5) ? 0 : 1; return masterTo === 0; },
    panic() {
      flash = 0;
      masterTo = 1;
      if (gl) { drop(A); drop(B); A = null; B = null; }
      else if (bg2) bg2.clearRect(0, 0, buf.width, buf.height);
    },
    tap() {
      const t = now$();
      if (taps.length && t - taps[taps.length - 1] > 2) taps = [];
      taps.push(t);
      if (taps.length > 8) taps.shift();
      if (taps.length < 2) return null;
      const bpm = (60 * (taps.length - 1)) / (taps[taps.length - 1] - taps[0]);
      // the first tap of the run is beat one
      anchor = taps[0];
      lastN = Number.NaN;
      return Math.round(Math.min(220, Math.max(40, bpm)) * 10) / 10;
    },
    resync() { anchor = now$(); lastN = Number.NaN; kickN = 0; },
    clock: () => ({ detected: detect(), beat: beatNow, bar: barNow }),
    quality: () => scale,
    destroy() {
      cancelAnimationFrame(raf);
      if (gl) {
        drop(A); drop(B);
        if (sceneTex) gl.deleteTexture(sceneTex);
        if (P) { gl.deleteProgram(P.feed); gl.deleteProgram(P.show); }
        gl.getExtension('WEBGL_lose_context')?.loseContext();
      }
      canvas.remove();
    },
  };
}
