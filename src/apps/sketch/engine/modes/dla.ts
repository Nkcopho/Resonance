// ---------------------------------------------------------------------------
// DLA — DIFFUSION-LIMITED AGGREGATION
// Random walkers drift in from the periphery; when one touches the growing
// cluster it sticks. Branching coral structures grow dot by dot, drawn once
// onto the persistent canvas (trail fade 0 = keep forever). Click plants
// extra seeds; with Attract on, walkers spawn around the cursor.
//
// Guide-shape hooks (see src/lib/shapeTarget.ts):
//   Seed on shape   -> the outline is pre-seeded, coral grows out of it
//   Shape bias      -> walkers stick much more readily near the outline
//   Confine to shape-> walkers only survive INSIDE the mask (crystal fill)
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

const TAU = Math.PI * 2;

interface Walker { x: number; y: number; age: number }

let grid = new Uint8Array(0);
let gw = 0;
let gh = 0;
let walkers: Walker[] = [];
let cx = 0;
let cy = 0;
let maxR2 = 0;
let stuckCount = 0;
let seedCount = 0; // TEMP DEBUG
/** seed-config fingerprint; a change mid-run re-seeds (see step()) */
let lastSeedKey = '';

function seedKey(env: Env): string {
  const shape = env.shape;
  return `${env.params.shapeSeeds ? 1 : 0}|${env.params.maskWalk ? 1 : 0}|${shape ? shape.id : '-'}`;
}

/**
 * Spawn one walker. With outline seeds the walker is born right next to the
 * guide outline (that's where the aggregate lives); when confined, inside
 * the mask; otherwise on the ring around the current cluster.
 */
function spawnWalker(env: Env, spawnR: number): Walker {
  const s = env.s;
  const shape = env.shape;
  // outline spawn: right at the growth front (seeds live there; the outline
  // also sits inside the mask, so confined walkers start legal)
  if (shape && shape.pts.length && ((env.params.shapeSeeds as boolean) || (shape.hasMask && (env.params.maskWalk as boolean)))) {
    const pt = shape.pts[(s.random(shape.pts.length) | 0) % shape.pts.length];
    return { x: pt.x + (s.random() - 0.5) * 20, y: pt.y + (s.random() - 0.5) * 20, age: 0 };
  }
  const a = s.random(TAU);
  const rad = spawnR + s.random(60);
  return { x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad, age: 0 };
}

export const dla: ModeDef = {
  id: 'dla',
  name: 'DLA Growth',
  blurb: 'Diffusion-limited aggregation: wandering particles crystallize into coral. Click plants seeds.',
  interaction: 'mouse',
  schema: [
    { key: 'walkers', label: 'Walkers', type: 'slider', min: 100, max: 3000, step: 50, default: 700, randMin: 300, randMax: 1500 },
    { key: 'stick', label: 'Stickiness', type: 'slider', min: 0.1, max: 1, step: 0.05, default: 0.9, randMin: 0.4, randMax: 1 },
    { key: 'stepSize', label: 'Step size', type: 'slider', min: 0.5, max: 4, step: 0.1, default: 1.4, randMin: 0.8, randMax: 2.6 },
    { key: 'shapeSeeds', label: 'Seed on shape', type: 'toggle', default: false, hint: 'grow from the guide shape outline' },
    { key: 'shapeBias', label: 'Shape bias', type: 'slider', min: 0, max: 1, step: 0.05, default: 0, hint: 'extra sticky near the guide outline' },
    { key: 'maskWalk', label: 'Confine to shape', type: 'toggle', default: false, hint: 'walkers only survive inside the guide shape' },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 0, randMin: 0, randMax: 4, hint: '0 = keep the growth forever' },
    { key: 'dotSize', label: 'Dot size', type: 'slider', min: 0.5, max: 3, step: 0.1, default: 1 },
    { key: 'accentShare', label: 'Accent share', type: 'slider', min: 0, max: 0.15, step: 0.01, default: 0.04 },
  ],

  setup(env: Env) {
    gw = Math.ceil(env.w);
    gh = Math.ceil(env.h);
    grid = new Uint8Array(gw * gh);
    cx = env.w / 2;
    cy = env.h / 2;
    maxR2 = 0;
    stuckCount = 0;
    walkers = [];
    lastSeedKey = seedKey(env);
    const s = env.s;
    s.stroke(env.palette.ink);
    s.strokeWeight(1.2);
    const shape = env.shape;
    if (shape && (env.params.shapeSeeds as boolean)) {
      // seed the aggregate along the guide outline (every 2nd point)
      s.strokeWeight(1);
      for (let i = 0; i < shape.pts.length; i += 2) {
        const pt = shape.pts[i];
        const xi = pt.x | 0;
        const yi = pt.y | 0;
        if (xi <= 0 || yi <= 0 || xi >= gw - 1 || yi >= gh - 1 || grid[yi * gw + xi]) continue;
        grid[yi * gw + xi] = 1;
        seedCount++; // TEMP DEBUG
        const dx = xi - cx;
        const dy = yi - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 > maxR2) maxR2 = d2;
        s.point(xi, yi);
      }
    }
    if (maxR2 === 0) {
      // default: a small cross at the center
      const xi = cx | 0;
      const yi = cy | 0;
      grid[yi * gw + xi] = 1;
      s.point(cx, cy);
      maxR2 = 100;
    }
  },

  onShapeChange(env: Env) {
    // the shape is baked into the seeds -> re-seed (engine clears the canvas)
    this.setup(env);
  },

  step(env: Env) {
    const { s, params: p, palette, w, h } = env;
    // "Seed on shape" / "Confine to shape" / shape picks are baked into the
    // seeds -> when they change mid-run, clear the canvas and re-seed
    const key = seedKey(env);
    if (key !== lastSeedKey) {
      const ctx = s.drawingContext as CanvasRenderingContext2D;
      if (env.alpha) ctx.clearRect(0, 0, s.width, s.height);
      else s.background(env.palette.bg);
      this.setup(env);
    }
    const target = p.walkers as number;
    const stick = p.stick as number;
    const step = p.stepSize as number;
    const dot = p.dotSize as number;
    const accentShare = p.accentShare as number;
    const shapeBias = p.shapeBias as number;
    const shape = env.shape;
    const biasOn = !!(shape && shapeBias > 0);
    const confine = !!(shape && shape.hasMask && p.maskWalk);
    const spawnR = Math.sqrt(maxR2) + 14;
    const killR2 = (spawnR + 160) * (spawnR + 160);

    // keep the walker population up
    while (walkers.length < target) {
      walkers.push(spawnWalker(env, spawnR));
    }

    // extra seeds on click
    if (env.mouse.down && env.mouse.inside) {
      const xi = env.mouse.x | 0;
      const yi = env.mouse.y | 0;
      if (xi > 0 && yi > 0 && xi < gw - 1 && yi < gh - 1 && !grid[yi * gw + xi]) {
        grid[yi * gw + xi] = 1;
      }
    }
    // attract mode: walkers spawn near the cursor
    const cursorSpawn = env.mouseMode === 'attract' && env.mouse.inside;

    s.strokeWeight(dot);
    s.noFill();

    for (let wi = walkers.length - 1; wi >= 0; wi--) {
      const wk = walkers[wi];
      wk.age++;
      // brownian step (2 substeps for smoother drift)
      for (let q = 0; q < 2; q++) {
        const a = s.random(TAU);
        wk.x += Math.cos(a) * step * 0.7;
        wk.y += Math.sin(a) * step * 0.7;
      }
      const xi = wk.x | 0;
      const yi = wk.y | 0;
      const dx = wk.x - cx;
      const dy = wk.y - cy;
      const d2 = dx * dx + dy * dy;

      // confine-to-shape: teleport strays back to the growth front
      if (confine && shape && !shape.inside(wk.x, wk.y)) {
        const pts = shape.pts;
        const pt = pts[(s.random(pts.length) | 0) % pts.length];
        wk.x = pt.x;
        wk.y = pt.y;
        wk.age = 0;
        continue;
      }

      if (
        wk.age > 500 ||
        xi < 1 || yi < 1 || xi >= gw - 1 || yi >= gh - 1 ||
        (!confine && d2 > killR2)
      ) {
        // retire: respawn near the action (in place)
        const nw = spawnWalker(env, spawnR);
        wk.x = nw.x;
        wk.y = nw.y;
        wk.age = 0;
        continue;
      }

      // check the 3x3 neighbourhood for the cluster
      let near = false;
      for (let oy = -1; oy <= 1 && !near; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (grid[(yi + oy) * gw + xi + ox]) { near = true; break; }
        }
      }
      // shape bias: the closer to the guide outline, the stickier
      if (near && biasOn && shape) {
        const npt = shape.nearest(wk.x, wk.y);
        if (npt) {
          const d = Math.sqrt(npt.d2);
          const boost = 1 + shapeBias * 5 * Math.max(0, 1 - d / 140);
          if (s.random() >= Math.min(1, stick * boost)) continue;
        } else if (s.random() >= stick) {
          continue;
        }
      } else if (near && s.random() >= stick) {
        continue;
      }
      if (near) {
        // stick!
        grid[yi * gw + xi] = 1;
        if (d2 > maxR2) maxR2 = d2;
        stuckCount++;
        const acc = s.random() < accentShare;
        s.stroke(acc ? palette.accent : palette.ink);
        s.point(xi, yi);
        vec.circle(xi, yi, Math.max(0.4, dot / 2), acc ? 1 : 0, true);
        walkers.splice(wi, 1);
        continue;
      }

      // attract mode: extra spawn pressure around the cursor
      if (cursorSpawn && s.random() < 0.02) {
        const a = s.random(TAU);
        walkers.push({
          x: env.mouse.x + Math.cos(a) * s.random(30),
          y: env.mouse.y + Math.sin(a) * s.random(30),
          age: 0,
        });
      }
    }
  },

  redraw() {
    /* trail mode: the growth paints itself */
  },

  renderStyle(): 'trail' {
    return 'trail';
  },
};
