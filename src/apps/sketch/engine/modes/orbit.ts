// ---------------------------------------------------------------------------
// ORBIT TRAILS
// Particles sling around slowly-moving gravity wells, leaving fading orbital
// ribbons. Newton-ish inverse-square attraction with softening; particles
// spawn on near-circular orbits and respawn when they crash into a well or
// escape the frame. Attract/Repel lets the cursor act as an extra force.
//
// Guide-shape hook: "Wells on shape" parks the gravity wells along the guide
// outline, where they slide back and forth — ribbons then weave around the
// shape itself.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { applyMouseForce } from './shared';
import { vec } from '../vector';

const TAU = Math.PI * 2;

interface Orbiter {
  x: number; y: number;
  vx: number; vy: number;
  /** fixed random value per particle, used for live accent coloring */
  r: number;
}

interface Well {
  phase: number;
  dist: number;
  /** signed speed factor relative to the orbitSpeed slider */
  sf: number;
}

let parts: Orbiter[] = [];
let wells: Well[] = [];

function spawnOne(env: Env, G: number, spin: number, jitter: number, nW: number): Orbiter {
  const ang = env.s.random(TAU);
  const rad = env.minDim * (0.12 + 0.32 * env.s.random());
  const cx = env.w / 2;
  const cy = env.h / 2;
  // circular-orbit velocity for the combined well mass, with eccentric jitter
  const v =
    Math.sqrt((G * env.minDim * env.minDim * Math.max(1, nW)) / rad) *
    spin *
    (1 + (env.s.random() - 0.5) * 2 * jitter);
  return {
    x: cx + Math.cos(ang) * rad,
    y: cy + Math.sin(ang) * rad,
    vx: -Math.sin(ang) * v,
    vy: Math.cos(ang) * v,
    r: env.s.random(1),
  };
}

function rebuildWells(env: Env, n: number) {
  wells = [];
  for (let i = 0; i < n; i++) {
    wells.push({
      phase: (i / n) * TAU + env.s.random(0.8),
      dist: env.minDim * (0.16 + env.s.random() * 0.12),
      sf: (0.6 + env.s.random() * 0.7) * (i % 2 === 0 ? 1 : -1),
    });
  }
}

/** stable per-well phase offset for the shape-sliding motion */
function wlPhaseJitter(j: number): number {
  return Math.abs(Math.sin(j * 127.1) * 43758.5) % TAU;
}

export const orbit: ModeDef = {
  id: 'orbit',
  name: 'Orbit Trails',
  blurb: 'Particles sling around drifting gravity wells, weaving orbital ribbons. Cursor pulls or pushes like an extra star.',
  interaction: 'mouse',
  schema: [
    { key: 'particles', label: 'Particles', type: 'slider', min: 100, max: 2000, step: 50, default: 700, randMin: 300, randMax: 1200 },
    { key: 'gravity', label: 'Gravity', type: 'slider', min: 0.5, max: 6, step: 0.05, default: 2.2, randMin: 1, randMax: 4.5 },
    { key: 'attractors', label: 'Gravity wells', type: 'slider', min: 1, max: 3, step: 1, default: 2, randMin: 1, randMax: 3 },
    { key: 'orbitSpeed', label: 'Well drift', type: 'slider', min: 0, max: 0.8, step: 0.02, default: 0.18, randMin: 0.04, randMax: 0.45 },
    { key: 'spin', label: 'Launch spin', type: 'slider', min: 0.2, max: 2, step: 0.05, default: 1, randMin: 0.5, randMax: 1.4, hint: 'initial tangential velocity' },
    { key: 'jitter', label: 'Eccentricity', type: 'slider', min: 0, max: 0.5, step: 0.01, default: 0.12, randMin: 0.02, randMax: 0.35 },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 6, randMin: 2, randMax: 30, hint: '0 = never fade (fills the canvas)' },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1, randMin: 0.6, randMax: 1.8 },
    { key: 'accentShare', label: 'Accent share', type: 'slider', min: 0, max: 0.3, step: 0.01, default: 0.05, randMin: 0, randMax: 0.12 },
    { key: 'wellsOnShape', label: 'Wells on shape', type: 'toggle', default: false, hint: 'ride the gravity wells along the guide outline' },
    { key: 'showWells', label: 'Mark wells', type: 'toggle', default: true, hint: 'tiny crosses trace each well path' },
  ],

  setup(env: Env) {
    const p = env.params;
    const G = p.gravity as number;
    const spin = p.spin as number;
    const jitter = p.jitter as number;
    const nW = p.attractors as number;
    rebuildWells(env, nW);
    parts = Array.from({ length: p.particles as number }, () =>
      spawnOne(env, G, spin, jitter, nW),
    );
  },

  step(env: Env) {
    const { s, params: p, palette, dt, mouse, mouseMode, mouseStrength, mouseRadius, w, h, minDim } = env;
    const G = p.gravity as number;
    const spin = p.spin as number;
    const jitter = p.jitter as number;
    const nW = p.attractors as number;
    if (wells.length !== nW) rebuildWells(env, nW);

    // live population adjust (keeps continuity like Flow Field does)
    const want = p.particles as number;
    while (parts.length < want) parts.push(spawnOne(env, G, spin, jitter, nW));
    if (parts.length > want) parts.length = want;

    const cx = w / 2;
    const cy = h / 2;
    const step = Math.min(dt, 0.033);
    const Gs = G * minDim * minDim;

    // current well positions
    const wx: number[] = [];
    const wy: number[] = [];
    const shape = env.shape;
    const onShape = !!(shape && (p.wellsOnShape as boolean) && shape.pts.length > 0);
    const nPts = onShape ? shape!.pts.length : 0;
    const drift = onShape ? (p.orbitSpeed as number) * nPts * 0.08 : 0;
    for (const wl of wells) {
      const a = env.t * (p.orbitSpeed as number) * wl.sf + wl.phase;
      wx.push(cx + Math.cos(a) * wl.dist);
      wy.push(cy + Math.sin(a) * wl.dist);
    }
    // park the wells on the guide outline, sliding back and forth
    if (onShape) {
      for (let j = 0; j < wx.length; j++) {
        const base = Math.round((j / wx.length) * nPts);
        const off = Math.round(Math.sin(env.t * (p.orbitSpeed as number) * 2 + wlPhaseJitter(j)) * drift);
        const idx = ((base + off) % nPts + nPts) % nPts;
        const pt = shape!.pts[idx];
        wx[j] = pt.x;
        wy[j] = pt.y;
      }
    }

    const killR = minDim * 0.03;
    const escapeR = Math.max(w, h) * 0.75;
    const vmax = minDim * 3;
    const accentShare = p.accentShare as number;

    s.strokeWeight(p.strokeWeight as number);
    s.noFill();

    for (let i = 0; i < parts.length; i++) {
      const o = parts[i];
      let fx = 0;
      let fy = 0;
      let nearest2 = Infinity;
      for (let j = 0; j < wx.length; j++) {
        const dx = wx[j] - o.x;
        const dy = wy[j] - o.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < nearest2) nearest2 = d2;
        const softened = d2 + 900;
        const inv = Gs / (softened * Math.sqrt(softened));
        fx += dx * inv;
        fy += dy * inv;
      }

      let vx = o.vx + fx * step;
      let vy = o.vy + fy * step;
      ({ vx, vy } = applyMouseForce(vx, vy, o.x, o.y, mouse, mouseMode, mouseStrength, mouseRadius));

      // clamp speed so close passes never tunnel through a well
      const sp2 = vx * vx + vy * vy;
      if (sp2 > vmax * vmax) {
        const k = vmax / Math.sqrt(sp2);
        vx *= k;
        vy *= k;
      }

      const nx = o.x + vx * step;
      const ny = o.y + vy * step;

      s.stroke(o.r < accentShare ? palette.accent : palette.ink);
      s.line(o.x, o.y, nx, ny);
      vec.seg(o.x, o.y, nx, ny, o.r < accentShare ? 1 : 0);

      o.x = nx;
      o.y = ny;
      o.vx = vx;
      o.vy = vy;

      // respawn on crash or escape (keeps density constant)
      const dcx = o.x - cx;
      const dcy = o.y - cy;
      if (nearest2 < killR * killR || dcx * dcx + dcy * dcy > escapeR * escapeR) {
        parts[i] = spawnOne(env, G, spin, jitter, nW);
      }
    }

    // well markers: small crosses accumulate into dotted orbit paths
    if (p.showWells as boolean) {
      s.stroke(palette.accent);
      s.strokeWeight(1);
      for (let j = 0; j < wx.length; j++) {
        s.line(wx[j] - 4, wy[j], wx[j] + 4, wy[j]);
        s.line(wx[j], wy[j] - 4, wx[j], wy[j] + 4);
        vec.seg(wx[j] - 4, wy[j], wx[j] + 4, wy[j], 1);
        vec.seg(wx[j], wy[j] - 4, wx[j], wy[j] + 4, 1);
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
