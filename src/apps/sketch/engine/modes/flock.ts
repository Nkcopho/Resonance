// ---------------------------------------------------------------------------
// FLOCKING SWARM
// Craig Reynolds' boids: cohesion / alignment / separation. The cursor can
// attract or repel the swarm. Toggle "trails" to let the swarm paint long
// fading ribbons instead of drawing crisp boids every frame.
//
// Guide-shape hook: "Shape pull" steers every boid toward the nearest point
// of the guide outline (with an arrive-ease), so the murmuration drapes
// itself over the shape.
// ---------------------------------------------------------------------------
import type { Env, ModeDef, Params } from '../types';
import { applyMouseForce } from './shared';
import { vec } from '../vector';
import { stamp, type AffForm } from '../affectors';

interface Boid {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number; // fixed random for accent coloring
  /** affector results from the last step, used when drawing */
  sz?: number;
  acc?: boolean;
  form?: AffForm | null;
}

let boids: Boid[] = [];

function spawnOne(env: Env): Boid {
  const a = env.s.random(Math.PI * 2);
  const sp = 20 + env.s.random(30);
  return {
    x: env.s.random(env.w),
    y: env.s.random(env.h),
    vx: Math.cos(a) * sp,
    vy: Math.sin(a) * sp,
    r: env.s.random(1),
  };
}

function spawn(env: Env): void {
  const n = env.params.count as number;
  boids = Array.from({ length: n }, () => spawnOne(env));
}

export const flock: ModeDef = {
  id: 'flock',
  name: 'Flocking',
  blurb: 'Boids that flock, scatter and swarm around your cursor.',
  interaction: 'mouse',
  affectors: true,
  schema: [
    { key: 'count', label: 'Boids', type: 'slider', min: 50, max: 800, step: 10, default: 320 },
    { key: 'maxSpeed', label: 'Max speed', type: 'slider', min: 20, max: 160, step: 2, default: 70 },
    { key: 'view', label: 'Vision', type: 'slider', min: 12, max: 120, step: 1, default: 55 },
    { key: 'sepDist', label: 'Personal space', type: 'slider', min: 8, max: 60, step: 1, default: 24 },
    { key: 'cohesion', label: 'Cohesion', type: 'slider', min: 0, max: 2, step: 0.05, default: 0.8 },
    { key: 'alignment', label: 'Alignment', type: 'slider', min: 0, max: 2, step: 0.05, default: 1 },
    { key: 'separation', label: 'Separation', type: 'slider', min: 0, max: 3, step: 0.05, default: 1.4 },
    { key: 'shapePull', label: 'Shape pull', type: 'slider', min: 0, max: 1, step: 0.05, default: 0, hint: 'drape the swarm onto the guide shape' },
    { key: 'trails', label: 'Trails', type: 'toggle', default: false, hint: 'paint fading ribbons' },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 1, max: 60, step: 1, default: 14 },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1 },
    { key: 'accentShare', label: 'Accent share', type: 'slider', min: 0, max: 0.25, step: 0.01, default: 0.05 },
  ],

  setup(env: Env) {
    spawn(env);
  },

  renderStyle(p: Params): 'trail' | 'redraw' {
    return p.trails ? 'trail' : 'redraw';
  },

  step(env: Env) {
    const { dt, params: p, mouse, mouseMode, mouseStrength, mouseRadius } = env;
    const n = boids.length;
    // live-adjust the population when the slider moves (keep continuity)
    const want = p.count as number;
    while (boids.length < want) boids.push(spawnOne(env));
    if (boids.length > want) boids.length = want;

    const view2 = (p.view as number) ** 2;
    const sep2 = (p.sepDist as number) ** 2;
    const maxSpeed = p.maxSpeed as number;
    const wCoh = p.cohesion as number;
    const wAli = p.alignment as number;
    const wSep = p.separation as number;
    const shapePull = p.shapePull as number;
    const shape = env.shape;
    const paint = this.renderStyle(p) === 'trail';

    if (paint) env.s.strokeWeight(p.strokeWeight as number);

    // O(n^2) neighbour pass — fine up to ~800 boids
    for (let i = 0; i < n; i++) {
      const b = boids[i];
      let cx = 0, cy = 0, ax = 0, ay = 0, sx = 0, sy = 0, cnt = 0;
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const o = boids[j];
        const dx = o.x - b.x;
        const dy = o.y - b.y;
        const d2 = dx * dx + dy * dy;
        if (d2 > view2) continue;
        cnt++;
        cx += o.x; cy += o.y;
        ax += o.vx; ay += o.vy;
        if (d2 < sep2 && d2 > 0.001) {
          const d = Math.sqrt(d2);
          sx -= (dx / d) * (1 - d / Math.sqrt(sep2));
          sy -= (dy / d) * (1 - d / Math.sqrt(sep2));
        }
      }

      let fx = 0, fy = 0;
      if (cnt > 0) {
        // steer toward alignment/cohesion target velocities
        fx += ((ax / cnt) - b.vx) * wAli * 1.1;
        fy += ((ay / cnt) - b.vy) * wAli * 1.1;
        const tx = cx / cnt - b.x;
        const ty = cy / cnt - b.y;
        const td = Math.hypot(tx, ty) || 1;
        fx += (tx / td) * maxSpeed * 0.55 * wCoh - b.vx * 0.12 * wCoh;
        fy += (ty / td) * maxSpeed * 0.55 * wCoh - b.vy * 0.12 * wCoh;
      }
      fx += sx * maxSpeed * 1.6 * wSep;
      fy += sy * maxSpeed * 1.6 * wSep;

      // guide shape: steer toward the nearest outline point, easing off on arrival
      if (shape && shapePull > 0) {
        const npt = shape.nearest(b.x, b.y, 64);
        if (npt) {
          const d = Math.sqrt(npt.d2) || 1;
          const arrive = Math.min(1, d / (env.minDim * 0.3));
          const f = shapePull * maxSpeed * 2.2 * (0.3 + 0.7 * arrive);
          fx += ((npt.px - b.x) / d) * f;
          fy += ((npt.py - b.y) / d) * f;
        }
      }

      ({ vx: fx, vy: fy } = applyMouseForce(fx, fy, b.x, b.y, mouse, mouseMode, mouseStrength * 1.6, mouseRadius));

      let mul = 1;
      b.acc = b.r < (p.accentShare as number);
      b.sz = 1;
      b.form = null;
      if (env.field.active) {
        const o = env.field.apply(b.x, b.y, fx, fy, b.r);
        fx += (o.vx - fx) * 1.6;
        fy += (o.vy - fy) * 1.6;
        mul = o.speed; b.sz = o.size; b.form = o.form;
        if (o.tint > 0 && ((b.r * 7.31) % 1) < o.tint) b.acc = true;
      }

      b.vx += fx * dt;
      b.vy += fy * dt;
      // clamp speed
      const sp = Math.hypot(b.vx, b.vy);
      const minSp = maxSpeed * 0.35;
      if (sp > maxSpeed) { b.vx = (b.vx / sp) * maxSpeed; b.vy = (b.vy / sp) * maxSpeed; }
      else if (sp < minSp && sp > 0.001) { b.vx = (b.vx / sp) * minSp; b.vy = (b.vy / sp) * minSp; }

      const px = b.x, py = b.y;
      b.x += b.vx * dt * mul;
      b.y += b.vy * dt * mul;
      if (b.x < 0) b.x += env.w; else if (b.x > env.w) b.x -= env.w;
      if (b.y < 0) b.y += env.h; else if (b.y > env.h) b.y -= env.h;

      if (paint) {
        const s = env.s;
        const col = b.acc ? env.palette.accent : env.palette.ink;
        const sw = p.strokeWeight as number;
        if (b.form) {
          if ((env.frame + ((b.r * 997) | 0)) % 5 === 0) stamp(s, b.x, b.y, sw * (b.sz ?? 1) * 4, b.form, Math.atan2(b.vy, b.vx), col, b.acc ? 1 : 0);
        } else if (Math.abs(b.x - px) < env.w / 2 && Math.abs(b.y - py) < env.h / 2) {
          s.stroke(col);
          s.strokeWeight(sw * (b.sz ?? 1));
          s.line(px, py, b.x, b.y);
          vec.seg(px, py, b.x, b.y, b.acc ? 1 : 0);
        }
      }
    }
  },

  redraw(env: Env) {
    const { s, params: p, palette } = env;
    s.strokeWeight(p.strokeWeight as number);
    const sw = p.strokeWeight as number;
    for (const b of boids) {
      const acc = b.acc ?? b.r < (p.accentShare as number);
      const col = acc ? palette.accent : palette.ink;
      const sz = b.sz ?? 1;
      if (b.form) {
        stamp(s, b.x, b.y, sw * sz * 4, b.form, Math.atan2(b.vy, b.vx), col, acc ? 1 : 0);
        continue;
      }
      s.stroke(col);
      s.strokeWeight(sw * sz);
      // short tail along the heading, length grows with speed
      const k = 0.09;
      s.line(b.x - b.vx * k, b.y - b.vy * k, b.x, b.y);
      vec.seg(b.x - b.vx * k, b.y - b.vy * k, b.x, b.y, acc ? 1 : 0);
    }
  },
};
