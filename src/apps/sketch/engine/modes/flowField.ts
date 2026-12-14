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
import { stamp, type AffForm } from '../affectors';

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
  affectors: true,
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

    const sw = p.strokeWeight as number;
    const field = env.field;
    s.strokeWeight(sw);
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

      let mul = 1, size = 1, acc = q.r < accentShare, form: AffForm | null = null;
      if (field.active) {
        const fx = field.apply(q.x, q.y, vx, vy, q.r);
        vx = fx.vx; vy = fx.vy; mul = fx.speed; size = fx.size; form = fx.form;
        if (fx.tint > 0 && ((q.r * 7.31) % 1) < fx.tint) acc = true;
        // attract and swirl can trap particles for good: deep inside an
        // affector a few respawn each frame so the rest of the canvas lives on
        if (fx.w > 0.6 && s.random() < 0.004) {
          const np = spawnOne(env);
          q.x = np.x; q.y = np.y;
          continue;
        }
      }

      const nx = q.x + vx * dt * mul;
      const ny = q.y + vy * dt * mul;
      const col = acc ? palette.accent : palette.ink;

      if (form) {
        // stamp every few frames so marks stay distinct instead of smearing
        if ((env.frame + ((q.r * 997) | 0)) % 6 === 0) {
          stamp(s, nx, ny, sw * size * 3.2, form, Math.atan2(vy, vx), col, acc ? 1 : 0);
          s.noFill();
          s.strokeWeight(sw);
        }
      } else {
        s.stroke(col);
        if (size !== 1) s.strokeWeight(sw * size);
        s.line(q.x, q.y, nx, ny);
        if (size !== 1) s.strokeWeight(sw);
        vec.seg(q.x, q.y, nx, ny, acc ? 1 : 0);
      }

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
