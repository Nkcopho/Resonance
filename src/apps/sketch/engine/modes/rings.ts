// ---------------------------------------------------------------------------
// GEO RINGS
// Concentric rings of radial ticks. Each ring spins (alternating direction),
// breathes with a travelling sine pulse, and wobbles with Perlin noise.
// One ring, chosen by "accent ring", wears the accent color.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

export const rings: ModeDef = {
  id: 'rings',
  name: 'Geo Rings',
  blurb: 'Tick rings that spin, pulse and wobble in alternating directions.',
  interaction: 'view',
  schema: [
    { key: 'ringCount', label: 'Rings', type: 'slider', min: 3, max: 40, step: 1, default: 18 },
    { key: 'ticks', label: 'Ticks / ring', type: 'slider', min: 12, max: 360, step: 4, default: 96 },
    { key: 'pulseAmp', label: 'Pulse depth', type: 'slider', min: 0, max: 30, step: 0.5, default: 10 },
    { key: 'pulseFreq', label: 'Pulse speed', type: 'slider', min: 0.2, max: 4, step: 0.05, default: 1 },
    { key: 'rotSpeed', label: 'Spin', type: 'slider', min: -1, max: 1, step: 0.02, default: 0.15 },
    { key: 'altDir', label: 'Alternate spin', type: 'toggle', default: true },
    { key: 'wobble', label: 'Wobble', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.35 },
    { key: 'tickLen', label: 'Tick length', type: 'slider', min: 1, max: 16, step: 0.5, default: 6 },
    { key: 'thickness', label: 'Stroke', type: 'slider', min: 0.5, max: 3, step: 0.1, default: 1 },
    { key: 'accentPos', label: 'Accent ring', type: 'slider', min: 0, max: 1, step: 0.02, default: 0.66 },
  ],

  setup() {
    /* stateless: everything derives from time */
  },

  renderStyle() {
    return 'redraw';
  },

  step(env: Env) {
    /* time advances via env.t */
  },

  redraw(env: Env) {
    const { s, params: p, palette, w, h, minDim, t } = env;
    const n = p.ringCount as number;
    const ticks = p.ticks as number;
    const maxR = minDim * 0.46;
    const cx = w / 2;
    const cy = h / 2;
    const pulseAmp = p.pulseAmp as number;
    const pf = (p.pulseFreq as number) * Math.PI * 2;
    const rot = p.rotSpeed as number;
    const alt = p.altDir as boolean;
    const wobble = p.wobble as number;
    const tickLen = p.tickLen as number;
    const accentIdx = Math.round((p.accentPos as number) * (n - 1));

    s.strokeCap('round');
    s.noFill();
    for (let i = 0; i < n; i++) {
      const baseR = (maxR * (i + 1)) / n;
      const wob = (s.noise(i * 0.13, t * 0.35) - 0.5) * 2 * 60 * wobble;
      const rad = baseR + pulseAmp * Math.sin(pf * t + i * 0.42) + wob;
      const dir = alt && i % 2 === 1 ? -1 : 1;
      const offset = rot * t * dir;

      s.stroke(i === accentIdx ? palette.accent : palette.ink);
      s.strokeWeight(i === accentIdx ? (p.thickness as number) * 1.4 : (p.thickness as number));

      for (let k = 0; k < ticks; k++) {
        const ang = (k / ticks) * Math.PI * 2 + offset;
        const ca = Math.cos(ang);
        const sa = Math.sin(ang);
        s.line(
          cx + rad * ca - tickLen * ca * 0.5, // inner point
          cy + rad * sa - tickLen * sa * 0.5,
          cx + rad * ca + tickLen * ca * 0.5, // outer point
          cy + rad * sa + tickLen * sa * 0.5,
        );
        vec.seg(
          cx + rad * ca - tickLen * ca * 0.5,
          cy + rad * sa - tickLen * sa * 0.5,
          cx + rad * ca + tickLen * ca * 0.5,
          cy + rad * sa + tickLen * sa * 0.5,
          i === accentIdx ? 1 : 0,
        );
      }
    }
  },
};
