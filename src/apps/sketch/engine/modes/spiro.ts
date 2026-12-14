// ---------------------------------------------------------------------------
// SPIROGRAPH
// Hypotrochoid pen curves: a circle rolling inside a fixed ring.
//   x = (R-r)*cos(t) + d*cos(((R-r)/r)*t)
//   y = (R-r)*sin(t) - d*sin(((R-r)/r)*t)
// The ring radius is auto-fitted so the whole rosette always fills the frame.
// An optional second "echo" pen with offset phase and shorter reach draws in
// the accent color.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

const TAU = Math.PI * 2;

let t = 0;
let px = 0, py = 0; // ink pen position
let qx = 0, qy = 0; // echo pen position
let started = false;

function pen(R: number, r: number, d: number, tt: number, phase: number, cx: number, cy: number): [number, number] {
  const k = (R - r) / r;
  return [
    cx + (R - r) * Math.cos(tt + phase) + d * Math.cos(k * (tt + phase)),
    cy + (R - r) * Math.sin(tt + phase) - d * Math.sin(k * (tt + phase)),
  ];
}

export const spiro: ModeDef = {
  id: 'spiro',
  name: 'Spirograph',
  blurb: 'Hypotrochoid rosettes drawn by a pen rolling inside a ring, with an accent echo pen.',
  interaction: 'view',
  schema: [
    { key: 'rRatio', label: 'Wheel ratio', type: 'slider', min: 0.1, max: 0.9, step: 0.01, default: 0.35, randMin: 0.15, randMax: 0.7, hint: 'wheel / ring radius' },
    { key: 'dRatio', label: 'Pen offset', type: 'slider', min: 0.05, max: 1.5, step: 0.01, default: 0.85, randMin: 0.2, randMax: 1.3, hint: 'pen distance from wheel center' },
    { key: 'speed', label: 'Speed', type: 'slider', min: 0.1, max: 3, step: 0.05, default: 1, randMin: 0.3, randMax: 1.8 },
    { key: 'trailFade', label: 'Trail fade', type: 'slider', min: 0, max: 60, step: 1, default: 10, randMin: 2, randMax: 40, hint: '0 = never fade' },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1 },
    { key: 'echoPen', label: 'Echo pen', type: 'toggle', default: true, hint: 'second curve in accent' },
  ],

  setup() {
    t = 0;
    started = false;
  },

  step(env: Env) {
    const { s, params: p, palette, dt, w, h, minDim } = env;
    const rr = p.rRatio as number;
    const dr = p.dRatio as number;
    const speed = p.speed as number;
    const echo = p.echoPen as boolean;
    const cx = w / 2;
    const cy = h / 2;

    // auto-fit the ring so the rosette (extent = R*(1 - rr + dr)) fills the frame
    const R = (minDim * 0.44) / Math.max(0.05, 1 - rr + dr);
    const r = R * rr;
    const d = R * dr;

    const dTheta = Math.min(dt, 0.05) * speed * TAU;
    const steps = Math.max(1, Math.ceil(dTheta / 0.015));
    const sub = dTheta / steps;

    const sw = p.strokeWeight as number;
    if (!started) {
      [px, py] = pen(R, r, d, t, 0, cx, cy);
      [qx, qy] = pen(R, r, d * 0.8, t, 0.5, cx, cy);
      started = true;
    }

    s.strokeCap('round');
    for (let i = 0; i < steps; i++) {
      t += sub;
      const [nx, ny] = pen(R, r, d, t, 0, cx, cy);
      s.stroke(palette.ink);
      s.strokeWeight(sw);
      s.line(px, py, nx, ny);
      vec.seg(px, py, nx, ny, 0);
      px = nx;
      py = ny;

      if (echo) {
        const [mx, my] = pen(R, r, d * 0.8, t, 0.5, cx, cy);
        s.stroke(palette.accent);
        s.strokeWeight(Math.max(0.5, sw * 0.8));
        s.line(qx, qy, mx, my);
        vec.seg(qx, qy, mx, my, 1);
        qx = mx;
        qy = my;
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
