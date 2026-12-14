// ---------------------------------------------------------------------------
// CHLADNI PLATE
// Sand on a vibrating square plate. Particles perform gradient descent on
// F(u,v)^2 where F is the square-plate mode function
//   F = cos(n*pi*u)*cos(m*pi*v) - cos(m*pi*u)*cos(n*pi*v)
// so they settle onto the nodal lines — the shimmering patterns real plates
// sing into sand. Jitter + churn keep the sand alive.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

let us = new Float32Array(0);
let vs = new Float32Array(0);
let rr = new Float32Array(0);
let lm = 0;
let ln = 0;

function scatter(env: Env) {
  const n = env.params.particles as number;
  us = new Float32Array(n);
  vs = new Float32Array(n);
  rr = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    us[i] = env.s.random(1);
    vs[i] = env.s.random(1);
    rr[i] = env.s.random(1);
  }
}

function modeF(u: number, v: number, m: number, n: number): number {
  const PU = Math.PI * u;
  const PV = Math.PI * v;
  return Math.cos(n * PU) * Math.cos(m * PV) - Math.cos(m * PU) * Math.cos(n * PV);
}

export const chladni: ModeDef = {
  id: 'chladni',
  name: 'Chladni',
  blurb: 'Sand particles settle onto the nodal lines of a vibrating square plate.',
  interaction: 'view',
  schema: [
    { key: 'm', label: 'Mode m', type: 'slider', min: 1, max: 8, step: 1, default: 2, randMin: 1, randMax: 6 },
    { key: 'n', label: 'Mode n', type: 'slider', min: 1, max: 8, step: 1, default: 3, randMin: 1, randMax: 6 },
    { key: 'particles', label: 'Particles', type: 'slider', min: 1000, max: 20000, step: 500, default: 9000, randMin: 4000, randMax: 14000 },
    { key: 'settle', label: 'Settle force', type: 'slider', min: 2, max: 30, step: 0.5, default: 12, randMin: 6, randMax: 20 },
    { key: 'jiggle', label: 'Jitter', type: 'slider', min: 0, max: 0.03, step: 0.001, default: 0.006, randMin: 0.002, randMax: 0.012 },
    { key: 'churn', label: 'Churn', type: 'slider', min: 0, max: 3, step: 0.05, default: 0.5, randMin: 0.1, randMax: 1.5, hint: 'sand respawning per second' },
    { key: 'dotSize', label: 'Dot size', type: 'slider', min: 0.5, max: 3, step: 0.1, default: 1 },
    { key: 'accentShare', label: 'Accent share', type: 'slider', min: 0, max: 0.2, step: 0.01, default: 0.05 },
  ],

  setup(env: Env) {
    lm = env.params.m as number;
    ln = env.params.n as number;
    scatter(env);
  },

  renderStyle() {
    return 'redraw';
  },

  step(env: Env) {
    const p = env.params;
    const m = p.m as number;
    const n = p.n as number;
    // new modes -> fresh sand
    if (m !== lm || n !== ln) {
      lm = m;
      ln = n;
      scatter(env);
    }
    // live population adjust
    const want = p.particles as number;
    if (us.length !== want) {
      const nu = new Float32Array(want);
      const nv = new Float32Array(want);
      const nr = new Float32Array(want);
      const keep = Math.min(want, us.length);
      nu.set(us.subarray(0, keep));
      nv.set(vs.subarray(0, keep));
      nr.set(rr.subarray(0, keep));
      for (let i = keep; i < want; i++) {
        nu[i] = env.s.random(1);
        nv[i] = env.s.random(1);
        nr[i] = env.s.random(1);
      }
      us = nu; vs = nv; rr = nr;
    }

    const gain = p.settle as number;
    const jig = p.jiggle as number;
    const churn = p.churn as number;
    const e = 0.003;
    const dt = Math.min(env.dt, 0.05);

    for (let i = 0; i < us.length; i++) {
      if (churn > 0 && env.s.random() < churn * dt) {
        us[i] = env.s.random(1);
        vs[i] = env.s.random(1);
        continue;
      }
      const u = us[i];
      const v = vs[i];
      const f = modeF(u, v, m, n);
      const fx = (modeF(u + e, v, m, n) - f) / e;
      const fy = (modeF(u, v + e, m, n) - f) / e;
      // gradient descent on F^2/2 -> drift toward F = 0 (the nodal lines)
      let nu = u - f * fx * gain * dt;
      let nv = v - f * fy * gain * dt;
      nu += (env.s.random() - 0.5) * jig;
      nv += (env.s.random() - 0.5) * jig;
      us[i] = Math.min(1, Math.max(0, nu));
      vs[i] = Math.min(1, Math.max(0, nv));
    }
  },

  redraw(env: Env) {
    const { s, params: p, palette, w, h } = env;
    const dot = p.dotSize as number;
    const accentShare = p.accentShare as number;
    const vecStride = vec.active ? 4 : 0;

    s.strokeWeight(dot);
    for (let i = 0; i < us.length; i++) {
      const acc = rr[i] < accentShare;
      s.stroke(acc ? palette.accent : palette.ink);
      s.point(us[i] * w, vs[i] * h);
      if (vecStride && (acc || i % vecStride === 0)) {
        vec.circle(us[i] * w, vs[i] * h, Math.max(0.4, dot / 2), acc ? 1 : 0, true);
      }
    }
  },
};
