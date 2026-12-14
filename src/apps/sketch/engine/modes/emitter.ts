// ---------------------------------------------------------------------------
// EMITTER — PARTICLE SYSTEMS, SINGLE-INK
// processing.org's simple / smoke / multiple particle systems fused into one
// mode with a style switch. The classic look fades sprites with alpha; the
// plotter cannot fade ink, so particles instead DEPOSIT permanent stipple
// dots — young particles lay bigger dots, dying ones shrink to pin-pricks,
// and tone is carried entirely by dot size and local density.
//
// Styles:
//   0 Fountain — one emitter, ballistic arcs under gravity
//   1 Smoke    — slow buoyant plume churned by Perlin turbulence
//   2 Swarm    — several noise-driven emitters spewing in motion
// Guide shape: "Emit on shape" spawns particles along the guide outline, so
// the stipple pours out of the form itself (combine with the clip for stencils).
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { applyMouseForce } from './shared';
import { vec } from '../vector';
import { stamp } from '../affectors';

const TAU = Math.PI * 2;
const CAP = 2600;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  acc: boolean;
  /** stable 0..1 per particle (dithers affector tint and shape) */
  r: number;
}

interface Emitter {
  seed: number;
  x: number;
  y: number;
  heading: number;
}

let particles: Particle[] = [];
let emitters: Emitter[] = [];
let carry = 0; // fractional spawn accumulator
let lastFp = '';

function fp(env: Env): string {
  return `${(env.params.style as number) | 0}|${env.params.emitShape ? 1 : 0}|${env.shape ? env.shape.id : '-'}`;
}

/** clear the canvas mid-run (style / shape changed) — same pattern as dla */
function clearCanvas(env: Env) {
  const s = env.s;
  if (env.alpha) (s.drawingContext as CanvasRenderingContext2D).clearRect(0, 0, s.width, s.height);
  else s.background(env.palette.bg);
}

function makeEmitters(env: Env, n: number): Emitter[] {
  const out: Emitter[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ seed: i * 17.31 + 4.2, x: env.w / 2, y: env.h * 0.5, heading: -Math.PI / 2 });
  }
  return out;
}

function spawnOne(env: Env, vBase: number): Particle | null {
  const s = env.s;
  const p = env.params;
  const shape = env.shape;
  const style = (p.style as number) | 0;
  const spread = p.spread as number;

  // emission origin: guide outline if enabled, else style-specific origin
  let ox: number;
  let oy: number;
  let baseA: number;
  let spd: number;
  if (p.emitShape && shape && shape.pts.length) {
    const pt = shape.pts[(s.random(shape.pts.length) | 0) % shape.pts.length];
    ox = pt.x;
    oy = pt.y;
    baseA = -Math.PI / 2 + (s.random() - 0.5) * spread * 4;
    spd = vBase * (0.4 + s.random(0.8));
  } else if (style === 0) {
    ox = env.w / 2;
    oy = env.h * 0.86;
    baseA = -Math.PI / 2 + (s.random() - 0.5) * spread * 2.4;
    spd = vBase * (0.55 + s.random(0.9));
  } else if (style === 1) {
    ox = env.w / 2 + (s.random() - 0.5) * env.minDim * 0.16;
    oy = env.h * 0.92;
    baseA = -Math.PI / 2 + (s.random() - 0.5) * spread * 1.6;
    spd = vBase * (0.14 + s.random(0.22));
  } else {
    const em = emitters[(s.random(emitters.length) | 0) % Math.max(1, emitters.length)];
    ox = em.x;
    oy = em.y;
    baseA = em.heading + (s.random() - 0.5) * spread * 3;
    spd = vBase * (0.25 + s.random(0.5));
  }

  return {
    x: ox,
    y: oy,
    vx: Math.cos(baseA) * spd,
    vy: Math.sin(baseA) * spd,
    age: 0,
    life: (p.life as number) * (0.65 + s.random(0.7)),
    acc: s.random() < (p.accentShare as number),
    r: s.random(),
  };
}

export const emitter: ModeDef = {
  id: 'emitter',
  name: 'Emitter',
  blurb: 'Fountain, smoke and swarm particle engines rendered as permanent pen stipple — density is the tone.',
  interaction: 'mouse',
  affectors: true,
  schema: [
    { key: 'style', label: 'Style', type: 'slider', min: 0, max: 2, step: 1, default: 0, randMin: 0, randMax: 2, hint: '0 fountain · 1 smoke · 2 swarm' },
    { key: 'rate', label: 'Emit rate', type: 'slider', min: 40, max: 900, step: 10, default: 320, randMin: 120, randMax: 700, hint: 'particles per second' },
    { key: 'life', label: 'Life', type: 'slider', min: 1, max: 10, step: 0.2, default: 4.5, randMin: 1.5, randMax: 7 },
    { key: 'speed', label: 'Speed', type: 'slider', min: 0.2, max: 3, step: 0.05, default: 1, randMin: 0.4, randMax: 2 },
    { key: 'spread', label: 'Spread', type: 'slider', min: 0.05, max: 1.5, step: 0.05, default: 0.5, randMin: 0.15, randMax: 1.2 },
    { key: 'gravity', label: 'Gravity', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.3, randMin: 0, randMax: 0.6, hint: 'fountain ballistics' },
    { key: 'turbulence', label: 'Turbulence', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.45, randMin: 0.1, randMax: 0.9, hint: 'smoke churn' },
    { key: 'dotSize', label: 'Dot size', type: 'slider', min: 0.4, max: 4, step: 0.1, default: 1.5, randMin: 0.6, randMax: 2.6 },
    { key: 'accentShare', label: 'Accent share', type: 'slider', min: 0, max: 0.3, step: 0.01, default: 0.06 },
    { key: 'emitShape', label: 'Emit on shape', type: 'toggle', default: false, hint: 'particles pour out of the guide outline' },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 0, randMin: 0, randMax: 6, hint: '0 = stipple accumulates forever' },
  ],

  setup(env: Env) {
    particles = [];
    carry = 0;
    emitters = makeEmitters(env, 4);
    lastFp = fp(env);
  },

  onShapeChange(env: Env) {
    clearCanvas(env);
    this.setup(env);
  },

  step(env: Env) {
    const { s, params: p, palette, dt, w, h, minDim, mouse, mouseMode, mouseStrength, mouseRadius } = env;
    const style = (p.style as number) | 0;

    // style / emission-source changed mid-run -> clear and re-seed
    const key = fp(env);
    if (key !== lastFp) {
      clearCanvas(env);
      this.setup(env);
    }

    const vBase = minDim * 0.36 * (p.speed as number);
    const rate = p.rate as number;
    const turb = p.turbulence as number;
    const grav = (p.gravity as number) * 620;
    const dotBase = p.dotSize as number;

    // ---- spawn (rate-scaled, hard-capped) ----
    carry += rate * dt;
    let n = Math.floor(carry);
    carry -= n;
    const room = CAP - particles.length;
    if (n > room) n = Math.max(0, room);
    for (let i = 0; i < n; i++) {
      const np = spawnOne(env, vBase);
      if (np) particles.push(np);
    }

    // swarm emitters wander on noise paths
    if (style === 2) {
      for (const em of emitters) {
        em.x = w * (0.16 + 0.68 * s.noise(em.seed, env.t * 0.16));
        em.y = h * (0.16 + 0.68 * s.noise(em.seed + 31.7, env.t * 0.13 + 9.1));
        const nx = s.noise(em.seed + 55.1, env.t * 0.2) * TAU * 2;
        em.heading = nx;
      }
    }

    const field = env.field;
    s.noStroke();
    s.strokeCap('round');

    // ---- integrate + deposit stipple ----
    let wi = 0; // write index (swap-remove dead particles)
    for (let i = 0; i < particles.length; i++) {
      const q = particles[i];
      q.age += dt;

      if (style === 0) {
        q.vy += grav * dt;
      } else if (style === 1) {
        // Perlin churn + buoyancy + drag
        const a = s.noise(q.x * 0.004, q.y * 0.004, env.t * 0.32) * TAU * 2;
        q.vx += Math.cos(a) * turb * 150 * dt;
        q.vy += (Math.sin(a) * turb * 150 - 46 * (0.4 + turb)) * dt;
        const drag = Math.pow(0.62, dt);
        q.vx *= drag;
        q.vy *= drag;
      } else {
        const drag = Math.pow(0.4, dt);
        q.vx *= drag;
        q.vy *= drag;
      }

      ({ vx: q.vx, vy: q.vy } = applyMouseForce(q.vx, q.vy, q.x, q.y, mouse, mouseMode, mouseStrength, mouseRadius));

      let mul = 1, size = 1, acc = q.acc;
      let fx: ReturnType<typeof field.apply> | null = null;
      if (field.active) {
        // forces here are impulses on a persistent velocity: scale by dt
        const ox = q.vx, oy = q.vy;
        fx = field.apply(q.x, q.y, q.vx, q.vy, q.r);
        q.vx = ox + (fx.vx - ox) * dt * 6;
        q.vy = oy + (fx.vy - oy) * dt * 6;
        mul = fx.speed; size = fx.size;
        if (fx.tint > 0 && ((q.r * 7.31) % 1) < fx.tint) acc = true;
      }
      const form = fx ? fx.form : null;

      q.x += q.vx * dt * mul;
      q.y += q.vy * dt * mul;

      // death: out of life, or fountains falling off the page
      const dead =
        q.age > q.life ||
        q.x < -30 || q.x > w + 30 || q.y < -30 || q.y > h + 30 ||
        (style === 0 && !p.emitShape && q.y > h - 3 && q.vy > 0);

      if (!dead) {
        // stipple deposit: dot shrinks over the life -> density shading
        const f = q.age / q.life;
        const d = Math.max(0.5, dotBase * (minDim / 900) * (1.7 - 1.35 * f) * size);
        const col = acc ? palette.accent : palette.ink;
        if (form) {
          stamp(s, q.x, q.y, d * 1.4, form, Math.atan2(q.vy, q.vx), col, acc ? 1 : 0);
          s.noStroke();
        } else {
          s.fill(col);
          s.circle(q.x, q.y, d);
          vec.circle(q.x, q.y, d / 2, acc ? 1 : 0, true);
        }
        particles[wi++] = q;
      }
    }
    particles.length = wi;
  },

  redraw() {
    /* trail mode: stipple accumulates on the canvas */
  },

  renderStyle(): 'trail' {
    return 'trail';
  },
};
