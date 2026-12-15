// ---------------------------------------------------------------------------
// Arbor renderer. The word is rewritten and the turtle walked only when the
// recipe changes; a grown tree steps a little every frame until it is done.
// Wind sway and the grow animation are screen-only and never touch exports.
// ---------------------------------------------------------------------------
import type { Path, Pt } from '../../shared/plot';
import { getPalette } from '../../shared/palettes';
import { fxPalette, makeRamp, rgbCss } from '../../shared/colour';
import { expand, replicate, turtle, type Blossom, type Drawing, type Expanded, type Settings } from './state';
import { createTree, type Tree } from './colonize';
import { rng } from '../../shared/random';

export interface ArborInfo { segments: number; generations: number; capped: boolean; errors: string[]; growing: boolean; leavesLeft: number }

export interface ArborEngine {
  set(s: Settings): void;
  /** replay growth from the start */
  replay(): void;
  canvas(): HTMLCanvasElement;
  /** pen paths in drawing units (finish growing first) */
  paths(): Path[];
  info(): ArborInfo;
  renderAt(w: number, h: number, transparent: boolean): HTMLCanvasElement;
  destroy(): void;
}

const mix = (a: string, b: string, t: number) => {
  const p = (h: string, i: number) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const c = [0, 1, 2].map((i) => Math.round(p(a, i) + (p(b, i) - p(a, i)) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
};

interface Box { x: number; y: number; w: number; h: number }

/** one blossom shape added to the current path */
function blossom(c: CanvasRenderingContext2D, shape: Blossom, x: number, y: number, rad: number, turn: number) {
  if (shape === 'dot') { c.moveTo(x + rad, y); c.arc(x, y, rad, 0, Math.PI * 2); return; }
  if (shape === 'ring') { c.moveTo(x + rad, y); c.arc(x, y, rad, 0, Math.PI * 2); c.moveTo(x + rad * 0.55, y); c.arc(x, y, rad * 0.55, 0, Math.PI * 2, true); return; }
  if (shape === 'leaf') { c.moveTo(x + Math.cos(turn) * rad * 1.8, y + Math.sin(turn) * rad * 1.8); c.ellipse(x, y, rad * 1.8, rad * 0.75, turn, 0, Math.PI * 2); return; }
  for (let k = 0; k <= 10; k++) {
    const a = turn + (k / 10) * Math.PI * 2, rr = k % 2 ? rad * 0.45 : rad * 1.3;
    if (k === 0) c.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); else c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
}

function boundsOf(d: Drawing): Box {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < d.n; i++) {
    const k = i * 5;
    for (const [x, y] of [[d.segs[k], d.segs[k + 1]], [d.segs[k + 2], d.segs[k + 3]]]) {
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: x0, y: y0, w: Math.max(1e-6, x1 - x0), h: Math.max(1e-6, y1 - y0) };
}

const WORLD: Box = { x: 0, y: 0, w: 1000, h: 1000 };

function fit(b: Box, w: number, h: number, margin: number) {
  const k = Math.min((w - margin * 2) / b.w, (h - margin * 2) / b.h);
  return { k, ox: (w - b.w * k) / 2 - b.x * k, oy: (h - b.h * k) / 2 - b.y * k };
}

export function createEngine(host: HTMLElement): ArborEngine {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  let s: Settings | null = null;
  let lKey = '', gKey = '';
  let word: Expanded = { word: '', capped: false, generations: 0, ruleErrors: [] };
  let rest: Drawing = { segs: new Float32Array(0), n: 0, levels: 0, tips: [] };
  let box: Box = WORLD;
  let tree: Tree | null = null;
  let progress = 1, growFrom = 0;
  const GROW_MS = 2200;
  let raf = 0;
  let dirty = true;
  /** seconds, for palette spin; exports use the moment you press export */
  let fxTime = 0;

  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; dirty = true; }
    return dpr;
  };

  function paintL(c: CanvasRenderingContext2D, d: Drawing, w: number, h: number, scale: number, prog: number) {
    const st = s!;
    const pal = fxPalette(getPalette(st.pal), st.fx, fxTime);
    const ramp = st.fx.mode === 'palette' ? null : makeRamp(getPalette(st.pal), st.fx, fxTime);
    const { k, ox, oy } = fit(box, w, h, Math.min(w, h) * 0.07);
    const limit = Math.floor(d.n * prog);
    const levels = Math.max(1, d.levels);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    // one stroke per bracket level: widths and colours change by level
    for (let lv = 0; lv <= d.levels; lv++) {
      const f = Math.pow(1 - 0.55 * st.taper, lv);
      c.lineWidth = Math.max(0.35, st.weight * scale * f * (1 + st.taper * 2.5));
      c.strokeStyle = ramp ? rgbCss(ramp(lv / (levels + 1))) : st.gradient ? mix(pal.ink, pal.accent, (lv / levels) * st.gradient) : pal.ink;
      c.beginPath();
      let lx = NaN, ly = NaN;
      for (let i = 0; i < limit; i++) {
        const q = i * 5;
        if (d.segs[q + 4] !== lv) continue;
        const x1 = ox + d.segs[q] * k, y1 = oy + d.segs[q + 1] * k;
        if (Math.abs(x1 - lx) > 0.01 || Math.abs(y1 - ly) > 0.01) c.moveTo(x1, y1);
        lx = ox + d.segs[q + 2] * k; ly = oy + d.segs[q + 3] * k;
        c.lineTo(lx, ly);
      }
      c.stroke();
    }
    if (st.blossom > 0 && prog >= 1) {
      const r = rng(st.seed + 3);
      c.fillStyle = pal.accent;
      const rad = (1.5 + st.blossom * 3) * scale * st.blossomSize;
      c.beginPath();
      for (let i = 0; i < d.tips.length; i += 3) {
        if (r() > st.blossom) continue;
        const x = ox + d.tips[i] * k, y = oy + d.tips[i + 1] * k;
        blossom(c, st.blossomShape, x, y, rad, r() * Math.PI * 2);
      }
      c.fill('evenodd');
    }
  }

  function paintTree(c: CanvasRenderingContext2D, t: Tree, w: number, h: number, scale: number, time: number) {
    const st = s!;
    const pal = fxPalette(getPalette(st.pal), st.fx, fxTime);
    const ramp = st.fx.mode === 'palette' ? null : makeRamp(getPalette(st.pal), st.fx, fxTime);
    const { k, ox, oy } = fit(WORLD, w, h, Math.min(w, h) * 0.04);
    const thick = t.thick();
    const n = t.n;
    const sx = new Float32Array(n), sy = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const wob = st.sway ? Math.sin(time * 1.4 + t.y[i] * 0.01 + t.x[i] * 0.004) * st.sway * 10 * (1 - thick[i]) ** 2 : 0;
      sx[i] = ox + (t.x[i] + wob) * k; sy[i] = oy + t.y[i] * k;
    }
    c.lineCap = 'round';
    const B = 14;
    for (let b = 0; b < B; b++) {
      const lo = b / B, hi = (b + 1) / B;
      const mid = (lo + hi) / 2;
      c.lineWidth = Math.max(0.35, st.weight * scale * (0.7 + st.taper * mid * 16) * (k * 1.6));
      c.strokeStyle = ramp ? rgbCss(ramp(1 - mid)) : st.gradient ? mix(pal.accent, pal.ink, 1 - (1 - mid) * st.gradient) : pal.ink;
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const p = t.parent[i];
        if (p < 0) continue;
        const th = thick[i];
        if (th < lo || (th >= hi && b < B - 1)) continue;
        c.moveTo(sx[p], sy[p]);
        c.lineTo(sx[i], sy[i]);
      }
      c.stroke();
    }
    if (st.blossom > 0) {
      const r = rng(st.seed + 3);
      c.fillStyle = pal.accent;
      const rad = (1.5 + st.blossom * 3.5) * scale * Math.max(0.6, k * 1.4) * st.blossomSize;
      c.beginPath();
      for (const i of t.tips()) {
        if (r() > st.blossom) continue;
        blossom(c, st.blossomShape, sx[i], sy[i], rad, r() * Math.PI * 2);
      }
      c.fill('evenodd');
    }
  }

  function paint(c: CanvasRenderingContext2D, w: number, h: number, scale: number, prog: number, transparent: boolean, time: number) {
    if (!s) return;
    const pal = fxPalette(getPalette(s.pal), s.fx, fxTime);
    c.clearRect(0, 0, w, h);
    if (!transparent) { c.fillStyle = pal.bg; c.fillRect(0, 0, w, h); }
    if (s.mode === 'grow') { if (tree) paintTree(c, tree, w, h, scale, time); return; }
    const live = s.sway > 0 && time > 0 && word.word.length * s.copies * (s.mirror ? 2 : 1) < 120000;
    const d = live ? replicate(turtle(word.word, s.l, s.seed, time, s.sway), s.copies, s.mirror) : rest;
    paintL(c, d, w, h, scale, prog);
  }

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    const dpr = size();
    if (!s) return;
    if (s.mode === 'grow' && tree && !tree.done) { tree.step(Math.min(40, 10 * s.speed)); dirty = true; }
    if (s.mode === 'lsystem' && progress < 1) { progress = Math.min(1, ((now - growFrom) * s.speed) / GROW_MS); dirty = true; }
    if (s.sway > 0) dirty = true;
    if (s.fx.spin) { fxTime = now / 1000; dirty = true; }
    if (!dirty) return;
    dirty = false;
    paint(ctx, canvas.width, canvas.height, dpr, progress, false, s.sway > 0 ? now / 1000 : 0);
  };
  raf = requestAnimationFrame(frame);

  const finish = () => { while (tree && !tree.done) tree.step(200); };

  return {
    set(next) {
      s = next;
      if (next.mode === 'lsystem') {
        const k = JSON.stringify([next.l.axiom, next.l.rules, next.l.iterations, next.seed]);
        if (k !== lKey) { lKey = k; word = expand(next.l, next.seed); }
        rest = replicate(turtle(word.word, next.l, next.seed), next.copies, next.mirror);
        box = boundsOf(rest);
      } else {
        const k = JSON.stringify([next.g, next.seed]);
        if (k !== gKey) { gKey = k; tree = createTree(next.g, next.seed); }
      }
      dirty = true;
    },
    replay() {
      if (!s) return;
      if (s.mode === 'grow') { gKey = ''; this.set(s); }
      else { progress = 0; growFrom = performance.now(); }
    },
    canvas: () => canvas,
    paths() {
      if (!s) return [];
      if (s.mode === 'grow') {
        finish();
        if (!tree) return [];
        const t = tree;
        const seen = new Uint8Array(t.n);
        const out: Path[] = [];
        for (const tip of t.tips()) {
          const p: Pt[] = [];
          let i = tip;
          while (i >= 0) {
            p.push([t.x[i], t.y[i]]);
            if (seen[i]) break;
            seen[i] = 1;
            i = t.parent[i];
          }
          if (p.length > 1) out.push(p);
        }
        return out;
      }
      const d = rest;
      const out: Path[] = [];
      let cur: Pt[] = [];
      for (let i = 0; i < d.n; i++) {
        const q = i * 5;
        const a: Pt = [d.segs[q], d.segs[q + 1]], b: Pt = [d.segs[q + 2], d.segs[q + 3]];
        const last = cur[cur.length - 1];
        if (last && Math.abs(last[0] - a[0]) < 1e-6 && Math.abs(last[1] - a[1]) < 1e-6) cur.push(b);
        else { if (cur.length > 1) out.push(cur); cur = [a, b]; }
      }
      if (cur.length > 1) out.push(cur);
      return out;
    },
    info() {
      const grow = s?.mode === 'grow';
      return {
        segments: grow ? Math.max(0, (tree?.n ?? 1) - 1) : rest.n,
        generations: word.generations,
        capped: !grow && word.capped,
        errors: grow ? [] : word.ruleErrors,
        growing: grow ? !!tree && !tree.done : progress < 1,
        leavesLeft: tree?.leavesLeft() ?? 0,
      };
    },
    renderAt(w, h, transparent) {
      finish();
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      paint(c.getContext('2d')!, w, h, w / Math.max(1, canvas.clientWidth), 1, transparent, 0);
      return c;
    },
    destroy() { cancelAnimationFrame(raf); canvas.remove(); },
  };
}
