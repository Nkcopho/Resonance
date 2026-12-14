// ---------------------------------------------------------------------------
// STRANGE ATTRACTOR
// The Peter de Jong map: x' = sin(a*y) - cos(b*x), y' = sin(c*x) - cos(d*y).
// Thousands of independent walkers iterate in lockstep and drop one dot per
// frame; with trail fade at 0 the canvas fills into a dense plotter poster.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

let xs = new Float32Array(0);
let ys = new Float32Array(0);
let rr = new Float32Array(0); // fixed random per walker (accent coloring)

export const attractor: ModeDef = {
  id: 'attractor',
  name: 'Attractor',
  blurb: 'De Jong strange attractor: thousands of walkers trace a chaotic point cloud.',
  interaction: 'view',
  schema: [
    { key: 'walkers', label: 'Walkers', type: 'slider', min: 1000, max: 20000, step: 500, default: 6000, randMin: 3000, randMax: 12000 },
    { key: 'a', label: 'a', type: 'slider', min: -3, max: 3, step: 0.01, default: 1.4, randMin: -2.6, randMax: 2.6 },
    { key: 'b', label: 'b', type: 'slider', min: -3, max: 3, step: 0.01, default: -2.3, randMin: -2.6, randMax: 2.6 },
    { key: 'c', label: 'c', type: 'slider', min: -3, max: 3, step: 0.01, default: 2.4, randMin: -2.6, randMax: 2.6 },
    { key: 'd', label: 'd', type: 'slider', min: -3, max: 3, step: 0.01, default: -2.1, randMin: -2.6, randMax: 2.6 },
    { key: 'speed', label: 'Iterations / frame', type: 'slider', min: 1, max: 20, step: 1, default: 6, randMin: 2, randMax: 14 },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 0, randMin: 0, randMax: 12, hint: '0 = never fade (poster)' },
    { key: 'dotSize', label: 'Dot size', type: 'slider', min: 0.5, max: 3, step: 0.1, default: 1 },
    { key: 'accentShare', label: 'Accent share', type: 'slider', min: 0, max: 0.2, step: 0.01, default: 0.03 },
  ],

  setup(env: Env) {
    const n = env.params.walkers as number;
    xs = new Float32Array(n);
    ys = new Float32Array(n);
    rr = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      xs[i] = env.s.random(-2, 2);
      ys[i] = env.s.random(-2, 2);
      rr[i] = env.s.random(1);
    }
  },

  step(env: Env) {
    const { s, params: p, palette, w, h, minDim } = env;
    // live population adjust (keeps continuity)
    const want = p.walkers as number;
    if (xs.length !== want) {
      const nx = new Float32Array(want);
      const ny = new Float32Array(want);
      const nr = new Float32Array(want);
      const keep = Math.min(want, xs.length);
      nx.set(xs.subarray(0, keep));
      ny.set(ys.subarray(0, keep));
      nr.set(rr.subarray(0, keep));
      for (let i = keep; i < want; i++) {
        nx[i] = s.random(-2, 2);
        ny[i] = s.random(-2, 2);
        nr[i] = s.random(1);
      }
      xs = nx; ys = ny; rr = nr;
    }

    const a = p.a as number;
    const b = p.b as number;
    const c = p.c as number;
    const d = p.d as number;
    const iters = p.speed as number;
    const scale = minDim * 0.24;
    const cx = w / 2;
    const cy = h / 2;
    const dot = p.dotSize as number;
    const accentShare = p.accentShare as number;
    // decimate ink dots in vector captures so SVGs stay reasonable
    const vecStride = vec.active ? 5 : 0;

    s.strokeWeight(dot);
    s.noFill();
    for (let i = 0; i < xs.length; i++) {
      let x = xs[i];
      let y = ys[i];
      for (let k = 0; k < iters; k++) {
        const nx = Math.sin(a * y) - Math.cos(b * x);
        const ny = Math.sin(c * x) - Math.cos(d * y);
        x = nx;
        y = ny;
      }
      xs[i] = x;
      ys[i] = y;
      const sx = cx + x * scale;
      const sy = cy + y * scale;
      const acc = rr[i] < accentShare;
      s.stroke(acc ? palette.accent : palette.ink);
      s.point(sx, sy);
      if (vecStride && (acc || i % vecStride === 0)) {
        vec.circle(sx, sy, Math.max(0.4, dot / 2), acc ? 1 : 0, true);
      }
    }
  },

  redraw() {
    /* trail mode: nothing to re-render */
  },

  renderStyle(): 'trail' {
    return 'trail';
  },
};
