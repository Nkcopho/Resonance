// ---------------------------------------------------------------------------
// PHYLLOTAXIS
// The golden-angle spiral: dot i sits at radius sqrt(i) and angle i*137.5deg.
// The pattern grows outward, slowly rotates, and every dot breathes with a
// phase-shifted sine pulse. Every Nth dot wears the accent color.
//
// Guide-shape hook: "Clip to shape" hides every dot that falls outside the
// guide mask — a sunflower growing inside a skull.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

let count = 0;

export const phyllo: ModeDef = {
  id: 'phyllo',
  name: 'Phyllotaxis',
  blurb: 'Golden-angle dot spirals that grow, rotate and breathe.',
  interaction: 'view',
  schema: [
    { key: 'maxDots', label: 'Max dots', type: 'slider', min: 100, max: 3000, step: 50, default: 1400 },
    { key: 'growth', label: 'Growth / s', type: 'slider', min: 0, max: 2000, step: 10, default: 300, hint: '0 = all dots at once' },
    { key: 'spread', label: 'Spread', type: 'slider', min: 0.4, max: 1.6, step: 0.02, default: 1 },
    { key: 'angleDeg', label: 'Divergence', type: 'slider', min: 130, max: 145, step: 0.05, default: 137.5, hint: '137.5 = golden angle', randMin: 135.5, randMax: 139.5 },
    { key: 'rotation', label: 'Rotation', type: 'slider', min: -2, max: 2, step: 0.02, default: 0.3 },
    { key: 'pulse', label: 'Pulse', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.55 },
    { key: 'pulseFreq', label: 'Pulse speed', type: 'slider', min: 0.2, max: 4, step: 0.05, default: 1.2 },
    { key: 'dotSize', label: 'Dot size', type: 'slider', min: 1, max: 6, step: 0.1, default: 2.2 },
    { key: 'accentEvery', label: 'Accent every', type: 'slider', min: 2, max: 40, step: 1, default: 9 },
    { key: 'clipShape', label: 'Clip to shape', type: 'toggle', default: false, hint: 'only draw dots inside the guide shape' },
  ],

  setup(env: Env) {
    const growth = env.params.growth as number;
    count = growth > 0 ? 0 : (env.params.maxDots as number);
  },

  renderStyle() {
    return 'redraw';
  },

  step(env: Env) {
    const growth = env.params.growth as number;
    const max = env.params.maxDots as number;
    if (growth > 0) count = Math.min(max, count + growth * env.dt);
    else count = max;
  },

  redraw(env: Env) {
    const { s, params: p, palette, w, h, minDim, t } = env;
    const n = Math.floor(count);
    const spread = (p.spread as number) * 0.012 * minDim;
    const angle = ((p.angleDeg as number) * Math.PI) / 180;
    const rot = (p.rotation as number) * t;
    const pulse = p.pulse as number;
    const pf = (p.pulseFreq as number) * Math.PI * 2;
    const size = p.dotSize as number;
    const every = p.accentEvery as number;
    const shape = env.shape;
    const clip = !!(shape && shape.hasMask && p.clipShape);

    s.noStroke();
    for (let i = 0; i < n; i++) {
      const r = spread * Math.sqrt(i);
      const a = i * angle + rot;
      const breathe = pulse * Math.sin(pf * t + i * 0.31);
      const rr = r * (1 + breathe * 0.05);
      const x = w / 2 + rr * Math.cos(a);
      const y = h / 2 + rr * Math.sin(a);
      if (clip && !shape!.inside(x, y)) continue;
      const d = Math.max(0.5, size * (1 + breathe * 0.4));
      s.fill(i % every === 0 ? palette.accent : palette.ink);
      s.circle(x, y, d);
      vec.circle(x, y, d / 2, i % every === 0 ? 1 : 0, true);
    }
  },
};
