// ---------------------------------------------------------------------------
// HARMONOGRAPH
// A damped two-frequency pendulum curve: x = A*sin(f1*t+p1)*e^-d, same for y.
// Points accumulate into a path (ring buffer). When the swing dies out the
// pen lifts and restarts with fresh phase offsets, so it never stops.
// Optional accent "ghost": a second curve with offset phases, drawn faintly.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

interface Pt { x: number; y: number }

let th = 0;          // pendulum "time" (radians)
let s1 = 0, s2 = 0;  // random phase offsets per pen pass
let path: Pt[] = [];
let ghost: Pt[] = [];

const SAMPLE = 0.045; // radians between sampled points

export const harmonograph: ModeDef = {
  id: 'harmono',
  name: 'Harmonograph',
  blurb: 'Damped pendulum curves drawn by a self-restarting pen.',
  interaction: 'view',
  schema: [
    { key: 'freqX', label: 'Freq X', type: 'slider', min: 1, max: 6, step: 0.01, default: 2, randMin: 1, randMax: 4 },
    { key: 'freqY', label: 'Freq Y', type: 'slider', min: 1, max: 6, step: 0.01, default: 3, randMin: 1, randMax: 4 },
    { key: 'phase', label: 'Phase', type: 'slider', min: 0, max: 6.28, step: 0.01, default: 1 },
    { key: 'damping', label: 'Damping', type: 'slider', min: 0, max: 0.4, step: 0.005, default: 0.08 },
    { key: 'rate', label: 'Draw speed', type: 'slider', min: 0.2, max: 3, step: 0.05, default: 1 },
    { key: 'pathPoints', label: 'Path length', type: 'slider', min: 500, max: 20000, step: 100, default: 6000 },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.3, max: 2, step: 0.05, default: 0.8 },
    { key: 'ghost', label: 'Accent ghost', type: 'toggle', default: true, hint: 'second curve in red' },
  ],

  setup(env: Env) {
    th = 0;
    s1 = env.s.random(Math.PI * 2);
    s2 = env.s.random(Math.PI * 2);
    path = [];
    ghost = [];
  },

  renderStyle() {
    return 'redraw';
  },

  step(env: Env) {
    const { params: p, dt } = env;
    const fX = p.freqX as number;
    const fY = p.freqY as number;
    const damping = p.damping as number;
    const rate = p.rate as number;
    const cap = p.pathPoints as number;
    const wantGhost = p.ghost as boolean;

    const dth = dt * 46 * rate;
    let steps = Math.max(1, Math.round(dth / SAMPLE));
    // cap work per frame to stay smooth
    steps = Math.min(steps, 200);

    for (let i = 0; i < steps; i++) {
      th += SAMPLE;
      const envelope = Math.exp(-damping * th * 0.12);
      if (envelope < 0.015) {
        // pen lifts, restarts with fresh phases
        th = 0;
        s1 = env.s.random(Math.PI * 2);
        s2 = env.s.random(Math.PI * 2);
        continue;
      }
      const A = 0.36 * env.minDim * envelope;
      path.push({
        x: env.w / 2 + A * Math.sin(fX * th + s1 + (p.phase as number)),
        y: env.h / 2 + A * Math.sin(fY * th + s2),
      });
      if (wantGhost) {
        const Ag = 0.36 * env.minDim * envelope * 1.03;
        ghost.push({
          x: env.w / 2 + Ag * Math.sin(fX * th + s1 + (p.phase as number) + 0.42),
          y: env.h / 2 + Ag * Math.sin(fY * th + s2 - 0.3),
        });
      }
      if (path.length > cap) path.shift();
      if (ghost.length > cap) ghost.shift();
    }
  },

  redraw(env: Env) {
    const { s, params: p, palette } = env;
    s.noFill();
    s.strokeWeight(p.strokeWeight as number);
    s.strokeJoin('round');

    if ((p.ghost as boolean) && ghost.length > 1) {
      s.stroke(palette.accent + '8C'); // faint accent
      s.beginShape();
      for (const pt of ghost) s.vertex(pt.x, pt.y);
      s.endShape();
    }
    if (path.length > 1) {
      s.stroke(palette.ink);
      s.beginShape();
      for (const pt of path) s.vertex(pt.x, pt.y);
      s.endShape();
    }

    // mirror the two curves as vector polylines for SVG export
    if (vec.active) {
      if ((p.ghost as boolean) && ghost.length > 1) {
        const gp: number[] = [];
        for (const pt of ghost) gp.push(pt.x, pt.y);
        vec.poly(gp, 1);
      }
      if (path.length > 1) {
        const pp: number[] = [];
        for (const pt of path) pp.push(pt.x, pt.y);
        vec.poly(pp, 0);
      }
    }
  },
};
