// ---------------------------------------------------------------------------
// MOIRE STRINGS
// A field of horizontal strings displaced by two (or three, with the cursor)
// travelling radial wave sources. Where the wavefronts cross, the strings
// interfere into moiré interference cells. Pure math, redrawn every frame.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

export const moire: ModeDef = {
  id: 'moire',
  name: 'Moiré',
  blurb: 'Strings warped by two travelling wave sources — the cursor is a third source.',
  interaction: 'mouse',
  schema: [
    { key: 'strings', label: 'Strings', type: 'slider', min: 40, max: 240, step: 4, default: 110, randMin: 60, randMax: 180 },
    { key: 'freq', label: 'Wave frequency', type: 'slider', min: 0.02, max: 0.12, step: 0.002, default: 0.05, randMin: 0.03, randMax: 0.09 },
    { key: 'amp', label: 'Amplitude', type: 'slider', min: 0, max: 60, step: 1, default: 14, randMin: 6, randMax: 30 },
    { key: 'drift', label: 'Source drift', type: 'slider', min: 0, max: 2, step: 0.05, default: 0.5, randMin: 0.2, randMax: 1.2 },
    { key: 'waveSpeed', label: 'Wave speed', type: 'slider', min: 0.2, max: 4, step: 0.05, default: 1.8, randMin: 0.8, randMax: 3 },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1, randMin: 0.6, randMax: 1.6 },
    { key: 'accentEvery', label: 'Accent every', type: 'slider', min: 0, max: 40, step: 1, default: 0, hint: 'every Nth string · 0 = none' },
  ],

  setup() {
    /* stateless: everything derives from time */
  },

  renderStyle() {
    return 'redraw';
  },

  step() {
    /* time advances via env.t */
  },

  redraw(env: Env) {
    const { s, params: p, palette, w, h, minDim, t } = env;
    const n = p.strings as number;
    const freq = p.freq as number;
    const amp = p.amp as number;
    const drift = p.drift as number;
    const ws = p.waveSpeed as number;
    const accentEvery = p.accentEvery as number;
    const cx = w / 2;
    const cy = h / 2;

    // two drifting wave sources
    const s1x = cx + Math.cos(t * 0.7 * drift) * minDim * 0.28;
    const s1y = cy + Math.sin(t * 0.9 * drift) * minDim * 0.2;
    const s2x = cx + Math.cos(t * 0.53 * drift + 2.1) * minDim * 0.3;
    const s2y = cy + Math.sin(t * 0.41 * drift + 1.2) * minDim * 0.24;
    const useMouse = env.mouse.inside;
    const m3x = env.mouse.x;
    const m3y = env.mouse.y;

    const pad = minDim * 0.08;
    const stepY = n > 1 ? (h - pad * 2) / (n - 1) : 0;
    const sampleStep = 8;
    const sw = p.strokeWeight as number;

    s.strokeCap('round');
    s.noFill();
    for (let i = 0; i < n; i++) {
      const baseY = pad + i * stepY;
      const acc = accentEvery > 0 && i % accentEvery === 0;
      s.stroke(acc ? palette.accent : palette.ink);
      s.strokeWeight(acc ? sw * 1.5 : sw);

      const wp: number[] = [];
      for (let x = 0; x <= w; x += sampleStep) {
        const d1 = Math.hypot(x - s1x, baseY - s1y);
        const d2 = Math.hypot(x - s2x, baseY - s2y);
        let y = baseY + amp * Math.sin(d1 * freq - t * ws * 2.1) + amp * 0.7 * Math.sin(d2 * freq * 1.27 + t * ws * 1.53);
        if (useMouse) {
          const d3 = Math.hypot(x - m3x, baseY - m3y);
          y += amp * 0.9 * Math.sin(d3 * freq * 1.6 - t * ws * 2.6);
        }
        wp.push(x, y);
      }
      // draw as connected segments
      for (let k = 0; k < wp.length - 2; k += 2) {
        s.line(wp[k], wp[k + 1], wp[k + 2], wp[k + 3]);
      }
      vec.poly(wp, acc ? 1 : 0);
    }
  },
};
