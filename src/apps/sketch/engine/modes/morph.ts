// ---------------------------------------------------------------------------
// MORPH — SHAPE DISSOLVES INTO SHAPE
// processing.org/examples/morph.html, plotter edition. Two shapes are
// resampled to matching point counts and every intermediate contour is
// printed at constant ink — the stack of translucent outlines builds nested
// moiré shells between the two forms.
//
// Sources: the platform guide shape ('guide' — circle fallback when none is
// set) plus the built-ins (circle / star / heart / spiral / wave / skull).
// Multi-contour sources (skull, text, uploaded SVG) pair their subpaths
// against the other shape's subpaths, each interpolating index-wise.
//
// A->B->A ping-pong loop builds density continuously; single-shot mode
// prints one dissolve and stops (Reset replays it).
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';
import { buildBuiltinShape, toCanvasShape, type ShapeTarget } from '../shapeTarget';

/** slider 0..6 -> shape source ('guide' = the platform-wide guide shape) */
const SHAPE_IDS = ['guide', 'circle', 'star', 'heart', 'spiral', 'wave', 'skull'];
const SHAPE_HINT = '0 guide · 1 circle · 2 star · 3 heart · 4 spiral · 5 wave · 6 skull';
const MAX_POLYS = 24;

interface Pair {
  a: number[]; // flat [x,y,...] canvas-space source points
  b: number[]; // flat [x,y,...] canvas-space target points
  closed: boolean;
}

let pairs: Pair[] = [];
let ph = 0;          // phase 0..1 within the current direction
let dir = 1;         // +1 A->B, -1 B->A (ping-pong)
let acc = 0;         // shell printing accumulator
let shellIdx = 0;
let done = false;    // single-shot finished
let lastFp = '';

function fp(env: Env): string {
  return `${(env.params.shapeA as number) | 0}|${(env.params.shapeB as number) | 0}|${(env.params.resolution as number) | 0}|${env.shape ? env.shape.id : '-'}`;
}

function flatten(pts: { x: number; y: number }[]): number[] {
  const out: number[] = [];
  for (const p of pts) out.push(p.x, p.y);
  return out;
}

function perim(src: number[], closed: boolean): number {
  const m = src.length / 2;
  const segs = closed ? m : m - 1;
  let total = 0;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % m;
    total += Math.hypot(src[j * 2] - src[i * 2], src[j * 2 + 1] - src[i * 2 + 1]);
  }
  return total;
}

/** resample a flat polyline to EXACTLY n points at uniform arc-length */
function resampleFlat(src: number[], n: number, closed: boolean): number[] {
  const m = src.length / 2;
  if (m < 2 || n < 2) return src.slice();
  const segs = closed ? m : m - 1;
  const lens: number[] = [];
  let total = 0;
  for (let i = 0; i < segs; i++) {
    const j = (i + 1) % m;
    const d = Math.hypot(src[j * 2] - src[i * 2], src[j * 2 + 1] - src[i * 2 + 1]);
    lens.push(d);
    total += d;
  }
  const out: number[] = [];
  for (let k = 0; k < n; k++) {
    const target = (k / n) * total;
    let summ = 0;
    let i = 0;
    while (i < segs - 1 && summ + lens[i] < target) { summ += lens[i]; i++; }
    const f = lens[i] > 0 ? Math.min(1, (target - summ) / lens[i]) : 0;
    const j = (i + 1) % m;
    out.push(src[i * 2] + (src[j * 2] - src[i * 2]) * f, src[i * 2 + 1] + (src[j * 2 + 1] - src[i * 2 + 1]) * f);
  }
  return out;
}

/** one morph source: guide shape (or circle fallback) / a built-in */
function sourcePolys(env: Env, slider: number): { src: number[]; closed: boolean }[] {
  const key = SHAPE_IDS[slider] ?? 'circle';
  let st: ShapeTarget | null = null;
  if (key === 'guide' && env.shape) st = env.shape;
  if (!st) {
    const id = key === 'guide' ? 'circle' : key;
    const norm = buildBuiltinShape(id) ?? buildBuiltinShape('circle');
    if (norm) st = toCanvasShape(norm, env.w, env.h);
  }
  if (!st || !st.polys.length) return [];
  return st.polys.slice(0, MAX_POLYS).map((p) => ({ src: flatten(p.pts), closed: p.closed }));
}

function buildPairs(env: Env) {
  const A = sourcePolys(env, (env.params.shapeA as number) | 0);
  const B = sourcePolys(env, (env.params.shapeB as number) | 0);
  pairs = [];
  if (!A.length || !B.length) return;
  const P = Math.max(A.length, B.length);
  const N = (env.params.resolution as number) | 0;

  // point budget per pair, proportional to the combined perimeter
  const weights: number[] = [];
  let total = 0;
  for (let j = 0; j < P; j++) {
    const wj = perim(A[j % A.length].src, A[j % A.length].closed) + perim(B[j % B.length].src, B[j % B.length].closed);
    weights.push(Math.max(1, wj));
    total += Math.max(1, wj);
  }

  for (let j = 0; j < P; j++) {
    const pa = A[j % A.length];
    const pb = B[j % B.length];
    const n = Math.max(12, Math.min(N, Math.round((N * weights[j]) / total)));
    pairs.push({
      a: resampleFlat(pa.src, n, pa.closed),
      b: resampleFlat(pb.src, n, pb.closed),
      closed: pa.closed && pb.closed,
    });
  }
}

function smooth(x: number): number {
  return x * x * (3 - 2 * x);
}

export const morph: ModeDef = {
  id: 'morph',
  name: 'Morph',
  blurb: 'One shape dissolves into another; every intermediate contour prints at constant ink — nested moiré shells.',
  interaction: 'view',
  schema: [
    { key: 'shapeA', label: 'Shape A', type: 'slider', min: 0, max: 6, step: 1, default: 1, randMin: 1, randMax: 6, hint: SHAPE_HINT },
    { key: 'shapeB', label: 'Shape B', type: 'slider', min: 0, max: 6, step: 1, default: 6, randMin: 1, randMax: 6, hint: SHAPE_HINT },
    { key: 'resolution', label: 'Resolution', type: 'slider', min: 60, max: 480, step: 10, default: 220, randMin: 100, randMax: 400, hint: 'points per contour' },
    { key: 'shells', label: 'Shells / sec', type: 'slider', min: 10, max: 240, step: 5, default: 80, randMin: 30, randMax: 180 },
    { key: 'cycle', label: 'Cycle', type: 'slider', min: 1, max: 20, step: 0.5, default: 6, randMin: 2, randMax: 12, hint: 'seconds per dissolve' },
    { key: 'ease', label: 'Ease', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.7, randMin: 0, randMax: 1, hint: '0 linear -> 1 smooth' },
    { key: 'jitter', label: 'Jitter', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.2, randMin: 0, randMax: 0.5, hint: 'hand-drawn wobble' },
    { key: 'loop', label: 'Ping-pong loop', type: 'toggle', default: true, hint: 'off = one dissolve, then hold' },
    { key: 'accentEvery', label: 'Accent shell', type: 'slider', min: 0, max: 24, step: 1, default: 8, randMin: 0, randMax: 18, hint: '0 = never' },
    { key: 'inkWeight', label: 'Ink weight', type: 'slider', min: 0.3, max: 2.5, step: 0.1, default: 0.8 },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 0, randMin: 0, randMax: 4, hint: '0 = keep every shell' },
  ],

  setup(env: Env) {
    buildPairs(env);
    ph = 0;
    dir = 1;
    acc = 0;
    shellIdx = 0;
    done = false;
    lastFp = fp(env);
  },

  onShapeChange(env: Env) {
    // 'guide' sources are baked into the pairs -> rebuild (canvas is cleared)
    this.setup(env);
  },

  step(env: Env) {
    const { s, params: p, palette, dt, minDim } = env;

    // sources / resolution changed mid-run -> clear and rebuild
    const key = fp(env);
    if (key !== lastFp) {
      const ctx = s.drawingContext as CanvasRenderingContext2D;
      if (env.alpha) ctx.clearRect(0, 0, s.width, s.height);
      else s.background(env.palette.bg);
      this.setup(env);
    }
    if (!pairs.length) return;

    const loop = p.loop as boolean;
    const sps = p.shells as number;
    const cycle = p.cycle as number;
    const easeAmt = p.ease as number;
    const jitter = p.jitter as number;
    const accentEvery = (p.accentEvery as number) | 0;
    const wgt = p.inkWeight as number;
    const phStep = 1 / Math.max(1, sps * cycle);

    // how many shells this frame (fps-independent cadence, capped)
    acc += dt * sps;
    let count = Math.min(4, Math.floor(acc));
    acc -= count;
    if (!loop && (done || ph >= 1)) {
      done = true;
      count = 0;
    }

    const ctx = s.drawingContext as CanvasRenderingContext2D;
    // save/restore: the raw-ctx state (strokeStyle, lineWidth...) must never
    // leak — p5 2.x caches stroke state, and a leaked accent strokeStyle makes
    // the NEXT mode's ink lines render in accent (seen in QA)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = wgt;
    const jitAmp = jitter * minDim * 0.008;

    while (count-- > 0) {
      const e = easeAmt > 0.001 ? ph + (smooth(ph) - ph) * easeAmt : ph;
      const isAccent = accentEvery > 0 && shellIdx % accentEvery === 0;
      const color = isAccent ? palette.accent : palette.ink;
      ctx.strokeStyle = color;
      ctx.beginPath();

      for (const pair of pairs) {
        const a = pair.a;
        const b = pair.b;
        const n = a.length / 2;
        ctx.moveTo(
          a[0] + (b[0] - a[0]) * e,
          a[1] + (b[1] - a[1]) * e,
        );
        for (let i = 1; i < n; i++) {
          const ax = a[i * 2];
          const ay = a[i * 2 + 1];
          let x = ax + (b[i * 2] - ax) * e;
          let y = ay + (b[i * 2 + 1] - ay) * e;
          if (jitAmp > 0) {
            x += (s.noise(ax * 0.02, ay * 0.02, shellIdx * 0.13) - 0.5) * 2 * jitAmp;
            y += (s.noise(ax * 0.02 + 41.7, ay * 0.02 + 17.3, shellIdx * 0.13) - 0.5) * 2 * jitAmp;
          }
          ctx.lineTo(x, y);
        }
        if (pair.closed) ctx.closePath();
        // vector record: rebuild the interpolated polyline
        if (vec.active) {
          const flat: number[] = [];
          for (let i = 0; i < n; i++) {
            const ax = a[i * 2];
            const ay = a[i * 2 + 1];
            flat.push(ax + (b[i * 2] - ax) * e, ay + (b[i * 2 + 1] - ay) * e);
          }
          vec.poly(flat, isAccent ? 1 : 0);
        }
      }
      ctx.stroke();
      shellIdx++;

      // phase advance with ping-pong turnaround
      ph += phStep * dir;
      if (ph >= 1) {
        if (loop) { ph = 1 - (ph - 1); dir = -1; }
        else { ph = 1; done = true; break; }
      } else if (ph <= 0) {
        ph = -ph;
        dir = 1;
      }
    }
    ctx.restore();
  },

  redraw() {
    /* trail mode: shells accumulate on the canvas */
  },

  renderStyle(): 'trail' {
    return 'trail';
  },
};
