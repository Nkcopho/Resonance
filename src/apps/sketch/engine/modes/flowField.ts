// ---------------------------------------------------------------------------
// FLOW FIELD
// Classic generative-art staple: hundreds/thousands of particles read a
// direction from 3D Perlin noise (x, y, time) and paint short strokes.
// The canvas accumulates paint and is faded every frame by `trailFade`
// (0 = never fade -> dense, poster-like fields).
//
// Guide-shape hook: "Shape flow" blends particle velocity toward the guide
// outline's tangent, so streams wrap around the shape like iron filings
// and gently land on the line.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { applyMouseForce } from './shared';
import { vec } from '../vector';

interface Particle {
  x: number;
  y: number;
  /** fixed random value per particle, used for live accent coloring */
  r: number;
}

let pts: Particle[] = [];

function spawnOne(env: Env): Particle {
  return {
    x: env.s.random(env.w),
    y: env.s.random(env.h),
    r: env.s.random(1),
  };
}

function spawn(env: Env): void {
  const n = env.params.particles as number;
  pts = Array.from({ length: n }, () => spawnOne(env));
}

export const flowField: ModeDef = {
  id: 'flow',
  name: 'Flow Field',
  blurb: 'Particles drift along a Perlin-noise current, painting fading trails.',
  interaction: 'mouse',
  schema: [
    { key: 'particles', label: 'Particles', type: 'slider', min: 200, max: 4000, step: 100, default: 1200 },
    { key: 'noiseScale', label: 'Noise scale', type: 'slider', min: 0.0008, max: 0.008, step: 0.0002, default: 0.0028 },
    { key: 'flowSpeed', label: 'Flow speed', type: 'slider', min: 0.2, max: 3, step: 0.05, default: 1 },
    { key: 'curl', label: 'Curl', type: 'slider', min: 0.4, max: 2.5, step: 0.05, default: 1.15 },
    { key: 'shapeFlow', label: 'Shape flow', type: 'slider', min: 0, max: 1, step: 0.05, default: 0, hint: 'bend the field around the guide shape' },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 8, hint: '0 = never fade (fills the canvas)' },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 4, step: 0.1, default: 1.2 },
    { key: 'accentShare', label: 'Accent share', type: 'slider', min: 0, max: 0.3, step: 0.01, default: 0.07 },
  ],

  setup(env: Env) {
    spawn(env);
  },

  step(env: Env) {
    const { s, params: p, palette, dt, mouse, mouseMode, mouseStrength, mouseRadius } = env;
    // live-adjust the population when the slider moves (keep continuity)
    const want = p.particles as number;
    while (pts.length < want) pts.push(spawnOne(env));
    if (pts.length > want) pts.length = want;

    const ns = p.noiseScale as number;
    const speed = 120 * (p.flowSpeed as number);
    const curl = p.curl as number;
    const accentShare = p.accentShare as number;
    const shapeFlow = p.shapeFlow as number;
    const shape = env.shape;
    const band = env.minDim * 0.16;

    s.strokeWeight(p.strokeWeight as number);
    s.noFill();

    for (const q of pts) {
      // flow angle from 3D Perlin noise; curl widens the angle spread
      const a = s.noise(q.x * ns, q.y * ns, env.t * 0.18) * Math.PI * 2 * curl * 2;
      let vx = Math.cos(a) * speed;
      let vy = Math.sin(a) * speed;

      // guide shape: near the outline, steer along its tangent and land on it
      if (shape && shapeFlow > 0) {
        const npt = shape.nearest(q.x, q.y);
        if (npt) {
          const d = Math.sqrt(npt.d2);
          const wgt = shapeFlow * Math.exp(-d / (band * 0.45));
          if (wgt > 0.004) {
            let tx = npt.tx;
            let ty = npt.ty;
            if (tx * vx + ty * vy < 0) { tx = -tx; ty = -ty; } // keep heading
            vx += (tx * speed - vx) * wgt;
            vy += (ty * speed - vy) * wgt;
            const pull = wgt * speed * 0.45 * Math.min(1, d / 10);
            vx += ((npt.px - q.x) / (d || 1)) * pull;
            vy += ((npt.py - q.y) / (d || 1)) * pull;
          }
        }
      }

      ({ vx, vy } = applyMouseForce(vx, vy, q.x, q.y, mouse, mouseMode, mouseStrength, mouseRadius));

      const nx = q.x + vx * dt;
      const ny = q.y + vy * dt;

      s.stroke(q.r < accentShare ? palette.accent : palette.ink);
      s.line(q.x, q.y, nx, ny);
      vec.seg(q.x, q.y, nx, ny, q.r < accentShare ? 1 : 0);

      q.x = nx;
      q.y = ny;
      // wrap around edges
      if (q.x < 0) q.x += env.w;
      else if (q.x > env.w) q.x -= env.w;
      if (q.y < 0) q.y += env.h;
      else if (q.y > env.h) q.y -= env.h;
    }
  },

  redraw() {
    /* trail mode: nothing to re-render */
  },

  renderStyle(): 'trail' {
    return 'trail';
  },
};
