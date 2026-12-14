// ---------------------------------------------------------------------------
// BROWNIAN WALK
// The classic unbiased random walk (processing.org/examples/brownian.html),
// tuned for the plotter: one or more pens drag a continuous seismograph line
// across the page. Three ingredients shape the character of the trace:
//   jitter  -> pure per-step angle noise (the Brownian core)
//   drift   -> slow Perlin re-aiming, so the line billows instead of scruffing
//   kicks   -> rare impulses that punch an accent spike through the calm
// Guide shape: "Confine to shape" keeps the pens inside the guide outline,
// reflecting off its walls so the trace pools up inside the form.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { applyMouseForce } from './shared';
import { vec } from '../vector';
import { stamp, type AffForm } from '../affectors';

const TAU = Math.PI * 2;

interface Pen {
  x: number;
  y: number;
  heading: number;
  /** remaining kick substeps (spike is drawn in accent while > 0) */
  kick: number;
  /** frames accumulated since the last kick */
  rest: number;
}

let pens: Pen[] = [];
let lastConfKey = '';

/** fingerprint of everything that requires a full re-seed (canvas is cleared) */
function confKey(env: Env): string {
  const conf = env.params.confine && env.shape ? 1 : 0;
  return `${conf}|${env.shape ? env.shape.id : '-'}`;
}

function spawnPen(env: Env, nearShape: boolean): Pen {
  const s = env.s;
  const shape = env.shape;
  if (nearShape && shape && shape.pts.length) {
    const pt = shape.pts[(s.random(shape.pts.length) | 0) % shape.pts.length];
    return { x: pt.x, y: pt.y, heading: s.random(TAU), kick: 0, rest: 0 };
  }
  return {
    x: env.w * (0.3 + s.random(0.4)),
    y: env.h * (0.3 + s.random(0.4)),
    heading: s.random(TAU),
    kick: 0,
    rest: 0,
  };
}

function syncPenCount(env: Env) {
  const want = env.params.walkers as number;
  const nearShape = !!(env.params.confine && env.shape);
  while (pens.length < want) pens.push(spawnPen(env, nearShape));
  if (pens.length > want) pens.length = want;
}

export const brownian: ModeDef = {
  id: 'brownian',
  name: 'Brownian Walk',
  blurb: 'An unbiased random walk traced as a seismograph line — jitter, drift and rare accent kicks.',
  interaction: 'mouse',
  affectors: true,
  schema: [
    { key: 'walkers', label: 'Pens', type: 'slider', min: 1, max: 6, step: 1, default: 1, randMin: 1, randMax: 3 },
    { key: 'tempo', label: 'Tempo', type: 'slider', min: 0.5, max: 6, step: 0.1, default: 2.4, randMin: 1, randMax: 4, hint: 'page distance per frame (px)' },
    { key: 'substeps', label: 'Segments / frame', type: 'slider', min: 1, max: 14, step: 1, default: 7, randMin: 2, randMax: 10 },
    { key: 'jitter', label: 'Jitter', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.72, randMin: 0.3, randMax: 1, hint: 'per-step angle noise' },
    { key: 'drift', label: 'Drift', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.3, randMin: 0, randMax: 0.6, hint: 'slow Perlin re-aiming' },
    { key: 'kicks', label: 'Kicks', type: 'toggle', default: true, hint: 'sudden accent spikes' },
    { key: 'kickRate', label: 'Kick rate', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.3, randMin: 0.05, randMax: 0.7 },
    { key: 'confine', label: 'Confine to shape', type: 'toggle', default: false, hint: 'trace pools up inside the guide shape' },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1 },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 0, randMin: 0, randMax: 5, hint: '0 = keep the seismograph forever' },
  ],

  setup(env: Env) {
    pens = [];
    lastConfKey = confKey(env);
    syncPenCount(env);
  },

  onShapeChange(env: Env) {
    this.setup(env);
  },

  step(env: Env) {
    const { s, params: p, palette, dt, mouse, mouseMode, mouseStrength, mouseRadius } = env;

    // confinement/shape changed mid-run -> clear and re-seed (dla pattern)
    const key = confKey(env);
    if (key !== lastConfKey) {
      const ctx = s.drawingContext as CanvasRenderingContext2D;
      if (env.alpha) ctx.clearRect(0, 0, s.width, s.height);
      else s.background(env.palette.bg);
      this.setup(env);
    }
    syncPenCount(env);

    const tempo = p.tempo as number;
    const sub = p.substeps as number;
    const jitter = p.jitter as number;
    const drift = p.drift as number;
    const kicksOn = p.kicks as boolean;
    const kickRate = p.kickRate as number;
    const confine = !!(p.confine && env.shape);
    const shape = env.shape;
    const stepLen = tempo / sub;
    // mean frames between kicks: kickRate 0 -> ~every 15s, 1 -> ~every 0.7s
    const kickEvery = Math.round(900 * (1.05 - kickRate) + 20);

    s.strokeCap('round');
    s.noFill();

    for (const pen of pens) {
      // kick scheduling
      pen.rest++;
      if (kicksOn && pen.kick <= 0 && pen.rest > kickEvery && s.random() < 0.35) {
        pen.kick = Math.round(6 + s.random(14));
        pen.rest = 0;
      }
      const spike = pen.kick > 0;
      if (spike) pen.kick--;
      const sLen = stepLen * (spike ? 2.2 : 1);

      // cursor force (computed once per frame, applied per substep)
      const f = applyMouseForce(
        Math.cos(pen.heading) * tempo / Math.max(dt, 1e-4),
        Math.sin(pen.heading) * tempo / Math.max(dt, 1e-4),
        pen.x, pen.y, mouse, mouseMode, mouseStrength, mouseRadius,
      );

      // affectors: forces bend the walk, the rest restyle the line
      let mul = 1, size = 1, acc = spike;
      let form: AffForm | null = null;
      if (env.field.active) {
        const seed = Math.abs((pen.x * 0.0137 + pen.y * 0.0071 + env.frame * 0.618) % 1);
        const o = env.field.apply(pen.x, pen.y, f.vx, f.vy, seed);
        f.vx += (o.vx - f.vx) * 0.5;
        f.vy += (o.vy - f.vy) * 0.5;
        mul = o.speed; size = o.size; form = o.form;
        if (o.tint > 0 && seed < o.tint) acc = true;
      }

      const col = acc ? palette.accent : palette.ink;
      s.stroke(col);
      s.strokeWeight(p.strokeWeight as number * (spike ? 1.35 : 1) * size);

      for (let k = 0; k < sub; k++) {
        // drift: aim slowly at a wandering noise direction
        if (drift > 0) {
          const target = s.noise(pen.x * 0.0016, pen.y * 0.0016, env.t * 0.14) * TAU * 2;
          let da = target - pen.heading;
          while (da > Math.PI) da -= TAU;
          while (da < -Math.PI) da += TAU;
          pen.heading += da * drift * 0.16;
        }
        // jitter: the unbiased core of the walk
        pen.heading += (s.random() - 0.5) * TAU * 0.7 * jitter;

        const px = pen.x;
        const py = pen.y;
        pen.x += (Math.cos(pen.heading) * sLen + (f.vx * dt) / sub) * mul;
        pen.y += (Math.sin(pen.heading) * sLen + (f.vy * dt) / sub) * mul;

        // shape walls: reflect the heading off the guide outline
        if (confine && shape && !shape.inside(pen.x, pen.y)) {
          const npt = shape.nearest(pen.x, pen.y);
          if (npt) {
            const dx = npt.px - pen.x;
            const dy = npt.py - pen.y;
            const d = Math.hypot(dx, dy) || 1;
            const nx = dx / d;
            const ny = dy / d;
            // push back inside and mirror the heading about the wall normal
            pen.x = npt.px - nx * 2;
            pen.y = npt.py - ny * 2;
            const dot = Math.cos(pen.heading) * nx + Math.sin(pen.heading) * ny;
            pen.heading = Math.atan2(
              Math.sin(pen.heading) - 2 * dot * ny,
              Math.cos(pen.heading) - 2 * dot * nx,
            );
            s.stroke(palette.accent);
            s.point(npt.px, npt.py);
            vec.circle(npt.px, npt.py, 1.2, 1, true);
            s.stroke(col);
          }
        } else {
          // open canvas: soft bounce at the edges
          const m = 4;
          if (pen.x < m || pen.x > env.w - m) {
            pen.heading = Math.PI - pen.heading;
            pen.x = Math.min(env.w - m, Math.max(m, pen.x));
          }
          if (pen.y < m || pen.y > env.h - m) {
            pen.heading = -pen.heading;
            pen.y = Math.min(env.h - m, Math.max(m, pen.y));
          }
        }

        if (form) {
          if (k === sub - 1 && env.frame % 3 === 0) {
            stamp(s, pen.x, pen.y, (p.strokeWeight as number) * size * 3.5, form, pen.heading, col, acc ? 1 : 0);
            s.noFill();
            s.stroke(col);
            s.strokeWeight(p.strokeWeight as number * (spike ? 1.35 : 1) * size);
          }
        } else {
          s.line(px, py, pen.x, pen.y);
          vec.seg(px, py, pen.x, pen.y, acc ? 1 : 0);
        }
      }
    }
  },

  redraw() {
    /* trail mode: the trace paints itself */
  },

  renderStyle(): 'trail' {
    return 'trail';
  },
};
