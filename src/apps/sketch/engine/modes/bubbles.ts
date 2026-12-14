// ---------------------------------------------------------------------------
// BOUNCY BUBBLES — COLLISION CONSTELLATION
// processing.org/examples/bouncybubbles.html + circlecollision.html fused:
//   - positional separation (spring) + elastic impulse with momentum exchange
//   - mass proportional to r^3, so big bubbles push small ones around
//   - gravity, friction, restitution sliders straight from the original
// The plotter twist: bubbles are GHOSTS (faint outlines + a center pin), the
// canvas never fills with their bodies. What is recorded permanently is the
// collision history — every impact etches a small accent scar onto a
// persistent layer, building a constellation of the system's past.
// Guide shape: "Shape walls" turns the guide outline into the container, so
// the swarm sloshes around inside a circle, a skull, or your uploaded SVG.
// ---------------------------------------------------------------------------
import type p5 from 'p5';
import type { Env, ModeDef } from '../types';
import { applyMouseForce } from './shared';
import { vec } from '../vector';
import { stamp, type AffForm } from '../affectors';
import { withAlpha } from '../palette';
import { CONFIG } from '../config';

const TAU = Math.PI * 2;

interface Bubble {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  m: number; // mass ∝ r^3
  flash: number; // seconds since last impact (drives the flash ring)
  /** affector results from the last step, used when drawing */
  sz?: number;
  tint?: boolean;
  form?: AffForm | null;
}

interface Scar { x: number; y: number }

let bbs: Bubble[] = [];
let scars: Scar[] = [];
let pg: p5.Graphics | null = null; // persistent scar layer
let lastFp = '';

function fp(env: Env): string {
  return `${(env.params.count as number) | 0}|${(env.params.rMin as number).toFixed(1)}|${(env.params.rMax as number).toFixed(1)}|${env.params.shapeWalls ? 1 : 0}|${env.shape ? env.shape.id : '-'}`;
}

function spawnBubbles(env: Env) {
  const s = env.s;
  const p = env.params;
  const shape = env.shape;
  const shapeWalls = !!(p.shapeWalls && shape && shape.hasMask);
  const rMin = p.rMin as number;
  let rMax = p.rMax as number;
  if (shapeWalls) rMax = Math.min(rMax, env.minDim * 0.085);
  const n = (p.count as number) | 0;

  bbs = [];
  for (let i = 0; i < n; i++) {
    let x = 0;
    let y = 0;
    let ok = false;
    for (let tries = 0; tries < 50 && !ok; tries++) {
      x = env.s.random(env.w);
      y = env.s.random(env.h);
      if (shapeWalls && shape && !shape.inside(x, y)) continue;
      // keep spawn clear of already-placed bubbles
      ok = true;
      for (const b of bbs) {
        const d = Math.hypot(b.x - x, b.y - y);
        if (d < b.r + rMax) { ok = false; break; }
      }
    }
    const r = s.random(rMin, Math.max(rMin + 2, rMax));
    const a = s.random(TAU);
    const spd = s.random(40, 130);
    bbs.push({
      x, y,
      vx: Math.cos(a) * spd,
      vy: Math.sin(a) * spd,
      r,
      m: r * r * r,
      flash: 9,
    });
  }
}

function resetScars() {
  scars = [];
  if (pg) {
    pg.clear();
  }
}

/** etch one impact scar into the persistent layer + record for SVG */
function etchScar(env: Env, x: number, y: number, power: number) {
  if (!pg) return;
  const g = pg;
  const k = Math.min(1, power / 260); // harder hits -> bigger scars
  const arm = 2.2 + k * 3.4;
  g.stroke(env.palette.accent);
  g.strokeWeight(1);
  g.noFill();
  g.line(x - arm, y, x + arm, y);
  g.line(x, y - arm, x, y + arm);
  g.fill(env.palette.accent);
  g.circle(x, y, 1.6 + k * 1.6);
  scars.push({ x, y });
  if (scars.length > 5000) scars.shift();
  vec.circle(x, y, 1 + k * 1.2, 1, true);
}

export const bubbles: ModeDef = {
  id: 'bubbles',
  name: 'Bouncy Bubbles',
  blurb: 'Ghost bubbles swap momentum (mass ∝ r³); every impact etches a permanent accent scar.',
  interaction: 'mouse',
  affectors: true,
  schema: [
    { key: 'count', label: 'Bubbles', type: 'slider', min: 2, max: 28, step: 1, default: 12, randMin: 4, randMax: 20 },
    { key: 'rMin', label: 'Radius min', type: 'slider', min: 4, max: 30, step: 1, default: 9, randMin: 5, randMax: 16 },
    { key: 'rMax', label: 'Radius max', type: 'slider', min: 14, max: 80, step: 2, default: 38, randMin: 20, randMax: 60 },
    { key: 'gravity', label: 'Gravity', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.12, randMin: 0, randMax: 0.4 },
    { key: 'spring', label: 'Spring', type: 'slider', min: 0.1, max: 1, step: 0.02, default: 0.65, randMin: 0.3, randMax: 0.95, hint: 'positional separation' },
    { key: 'restitution', label: 'Elasticity', type: 'slider', min: 0.4, max: 1.05, step: 0.01, default: 0.92, randMin: 0.6, randMax: 1 },
    { key: 'friction', label: 'Friction', type: 'slider', min: 0.9, max: 1, step: 0.002, default: 0.996, randMin: 0.95, randMax: 1 },
    { key: 'ghost', label: 'Ghost ink', type: 'slider', min: 0.06, max: 0.6, step: 0.02, default: 0.3, randMin: 0.15, randMax: 0.45, hint: 'outline alpha' },
    { key: 'scars', label: 'Impact scars', type: 'toggle', default: true },
    { key: 'shapeWalls', label: 'Shape walls', type: 'toggle', default: false, hint: 'bounce inside the guide shape' },
  ],

  setup(env: Env) {
    if (pg) { pg.remove(); pg = null; }
    pg = env.s.createGraphics(env.w, env.h);
    pg.pixelDensity(CONFIG.pixelDensity);
    spawnBubbles(env);
    resetScars();
    lastFp = fp(env);
  },

  onShapeChange(env: Env) {
    this.setup(env);
  },

  step(env: Env) {
    const { params: p, dt, mouse, mouseMode, mouseStrength, mouseRadius } = env;
    const s60 = Math.min(3, dt * 60); // frame-rate independent damping factor

    // population / radii / walls / shape changed -> fresh system
    const key = fp(env);
    if (key !== lastFp) this.setup(env);

    const grav = (p.gravity as number) * 640;
    const spring = p.spring as number;
    const rest = p.restitution as number;
    const frict = Math.pow(p.friction as number, s60);
    const scarsOn = p.scars as boolean;
    const shapeWalls = !!(p.shapeWalls && env.shape && env.shape.hasMask);
    const shape = env.shape;

    for (const b of bbs) {
      b.flash += dt;
      b.vy += grav * dt;
      ({ vx: b.vx, vy: b.vy } = applyMouseForce(b.vx, b.vy, b.x, b.y, mouse, mouseMode, mouseStrength, mouseRadius));
      let mul = 1;
      b.sz = 1; b.tint = false; b.form = null;
      if (env.field.active) {
        const seed = (b.m * 0.0173) % 1;
        const o = env.field.apply(b.x, b.y, b.vx, b.vy, seed);
        b.vx += (o.vx - b.vx) * dt * 6;
        b.vy += (o.vy - b.vy) * dt * 6;
        mul = o.speed; b.sz = o.size; b.form = o.form; b.tint = o.tint > 0.35;
      }
      b.vx *= frict;
      b.vy *= frict;
      b.x += b.vx * dt * mul;
      b.y += b.vy * dt * mul;
    }

    // ---- pairwise collisions: positional spring + impulse exchange ----
    for (let i = 0; i < bbs.length; i++) {
      for (let j = i + 1; j < bbs.length; j++) {
        const a = bbs[i];
        const c = bbs[j];
        const dx = c.x - a.x;
        const dy = c.y - a.y;
        const dist = Math.hypot(dx, dy);
        const minDist = a.r + c.r;
        if (dist === 0 || dist >= minDist) continue;

        const nx = dx / dist;
        const ny = dy / dist;

        // positional correction (spring stiffness splits the overlap)
        const overlap = (minDist - dist) * 0.5 * spring;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        c.x += nx * overlap;
        c.y += ny * overlap;

        // elastic impulse along the collision normal (momentum exchange)
        const rvx = c.vx - a.vx;
        const rvy = c.vy - a.vy;
        const rel = rvx * nx + rvy * ny;
        if (rel < 0) {
          const jImp = (-(1 + rest) * rel) / (1 / a.m + 1 / c.m);
          a.vx -= (jImp * nx) / a.m;
          a.vy -= (jImp * ny) / a.m;
          c.vx += (jImp * nx) / c.m;
          c.vy += (jImp * ny) / c.m;
          // scar at the contact point, sized by closing speed
          if (scarsOn && -rel > 26) {
            const cx = a.x + nx * a.r;
            const cy = a.y + ny * a.r;
            etchScar(env, cx, cy, -rel);
            a.flash = 0;
            c.flash = 0;
          }
        }
      }

      const b = bbs[i];
      // ---- hard walls (only when not using shape walls) ----
      if (!shapeWalls) {
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * rest; wallHit(env, b, 0, b.y); }
        else if (b.x > env.w - b.r) { b.x = env.w - b.r; b.vx = -Math.abs(b.vx) * rest; wallHit(env, b, env.w, b.y); }
        if (b.y < b.r) { b.y = b.r; b.vy = Math.abs(b.vy) * rest; wallHit(env, b, b.x, 0); }
        else if (b.y > env.h - b.r) { b.y = env.h - b.r; b.vy = -Math.abs(b.vy) * rest; wallHit(env, b, b.x, env.h); }
      } else if (shape && !shape.inside(b.x, b.y)) {
        // ---- guide shape as container: reflect off the outline ----
        const npt = shape.nearest(b.x, b.y);
        if (npt) {
          const dx = npt.px - b.x;
          const dy = npt.py - b.y;
          const d = Math.hypot(dx, dy) || 1;
          const nx = dx / d;
          const ny = dy / d;
          b.x = npt.px - nx * (b.r * 0.35);
          b.y = npt.py - ny * (b.r * 0.35);
          const dot = b.vx * nx + b.vy * ny;
          if (dot > 0) {
            b.vx = (b.vx - 2 * dot * nx) * rest;
            b.vy = (b.vy - 2 * dot * ny) * rest;
            if (scarsOn && Math.abs(dot) > 40) {
              etchScar(env, npt.px, npt.py, Math.abs(dot));
              b.flash = 0;
            }
          }
        }
      }
    }
  },

  redraw(env: Env) {
    const { s, params: p, palette } = env;
    const ghost = p.ghost as number;
    const scarsOn = p.scars as boolean;

    // persistent scar constellation under the ghosts
    if (scarsOn && pg) s.image(pg, 0, 0, env.w, env.h);

    // ghost bodies: faint outline + center pin
    s.strokeCap('round');
    for (const b of bbs) {
      const ink = b.tint ? palette.accent : palette.ink;
      s.noFill(); // never rely on loop-carried fill state (p5 2.x caches)
      s.stroke(withAlpha(ink, ghost));
      s.strokeWeight(1.1 * (b.sz ?? 1));
      s.circle(b.x, b.y, b.r * 2);
      if (b.form) {
        stamp(s, b.x, b.y, 5 * (b.sz ?? 1), b.form, 0, withAlpha(ink, Math.min(0.9, ghost + 0.25)), b.tint ? 1 : 0);
      } else {
        s.noStroke();
        s.fill(withAlpha(ink, Math.min(0.9, ghost + 0.25)));
        s.circle(b.x, b.y, 2.4 * (b.sz ?? 1));
      }
      // recent impacts flash a bright accent ring that decays
      const fl = Math.max(0, 1 - b.flash * 2.6);
      if (fl > 0.02) {
        s.noFill();
        s.stroke(withAlpha(palette.accent, fl * 0.85));
        s.strokeWeight(1.4);
        s.circle(b.x, b.y, b.r * 2 + 5 * fl);
      }
      vec.circle(b.x, b.y, b.r, b.tint ? 1 : 0, false);
    }
    // scars recorded for the vector export too (pg blits are raster-only)
    if (scarsOn) for (const sc of scars) vec.circle(sc.x, sc.y, 1.2, 1, true);
  },

  renderStyle(): 'redraw' {
    return 'redraw';
  },
};

/** wall impacts stamp a small tick scar too (subtler than bubble hits) */
function wallHit(env: Env, b: Bubble, x: number, y: number) {
  // resting contact must not count as an impact — only energetic hits flash
  // and scar, otherwise settled bubbles wear a permanent red ring
  const v = Math.hypot(b.vx, b.vy);
  if (v <= 90) return;
  b.flash = 0;
  if (env.params.scars as boolean) {
    etchScar(env, Math.min(Math.max(x, 2), env.w - 2), Math.min(Math.max(y, 2), env.h - 2), v * 0.5);
  }
}
