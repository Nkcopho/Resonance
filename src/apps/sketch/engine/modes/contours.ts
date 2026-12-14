// ---------------------------------------------------------------------------
// CONTOURS
// Marching squares over a drifting Perlin field: smooth topographic
// iso-lines redrawn every frame — the most pen-plotter-native output there
// is. One iso-level of your choosing wears the accent color.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

/** marching-squares case table: bit 8=TL 4=TR 2=BR 1=BL, edges 0=top 1=right 2=bottom 3=left */
const CASES: number[][][] = [
  [],            // 0
  [[3, 2]],      // 1  BL
  [[2, 1]],      // 2  BR
  [[3, 1]],      // 3  BL|BR
  [[0, 1]],      // 4  TR
  [[0, 3], [1, 2]], // 5  TR|BL (saddle)
  [[0, 2]],      // 6  TR|BR
  [[0, 3]],      // 7  TR|BR|BL
  [[0, 3]],      // 8  TL
  [[0, 2]],      // 9  TL|BL
  [[0, 1], [2, 3]], // 10 TL|BR (saddle)
  [[0, 1]],      // 11 TL|BR|BL
  [[3, 1]],      // 12 TL|TR
  [[2, 1]],      // 13 TL|TR|BL
  [[3, 2]],      // 14 TL|TR|BR
  [],            // 15
];

export const contours: ModeDef = {
  id: 'contours',
  name: 'Contours',
  blurb: 'Marching-squares topographic lines over a drifting noise field — pure plotter food.',
  interaction: 'view',
  schema: [
    { key: 'cell', label: 'Cell size', type: 'slider', min: 8, max: 36, step: 1, default: 14, randMin: 9, randMax: 26 },
    { key: 'levels', label: 'Iso levels', type: 'slider', min: 2, max: 12, step: 1, default: 7, randMin: 3, randMax: 11 },
    { key: 'detail', label: 'Field detail', type: 'slider', min: 0.4, max: 4, step: 0.05, default: 1.6, randMin: 0.7, randMax: 3 },
    { key: 'drift', label: 'Drift', type: 'slider', min: 0, max: 3, step: 0.05, default: 1, randMin: 0.2, randMax: 2 },
    { key: 'accentPos', label: 'Accent level', type: 'slider', min: 0, max: 1, step: 0.05, default: 0.75 },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.4, max: 3, step: 0.1, default: 1, randMin: 0.6, randMax: 1.6 },
  ],

  setup() {
    /* stateless */
  },

  renderStyle() {
    return 'redraw';
  },

  step() {
    /* time advances via env.t */
  },

  redraw(env: Env) {
    const { s, params: p, palette, w, h, minDim, t } = env;
    const cell = p.cell as number;
    const cols = Math.ceil(w / cell);
    const rows = Math.ceil(h / cell);
    const levels = p.levels as number;
    const detail = p.detail as number;
    const nz = t * (p.drift as number) * 0.25;
    const accentIdx = Math.round((p.accentPos as number) * (levels - 1));

    // scalar field on grid corners
    const gw = cols + 1;
    const gh = rows + 1;
    const field = new Float32Array(gw * gh);
    const kx = (2.4 * detail) / minDim;
    for (let j = 0; j < gh; j++) {
      for (let i = 0; i < gw; i++) {
        field[j * gw + i] = s.noise(i * cell * kx, j * cell * kx, nz);
      }
    }

    const lerp = (a: number, b: number, th: number) => {
      const dv = b - a;
      return Math.abs(dv) < 1e-9 ? 0.5 : Math.min(1, Math.max(0, (th - a) / dv));
    };

    s.noFill();
    s.strokeCap('butt');
    s.strokeWeight(p.strokeWeight as number);

    for (let k = 0; k < levels; k++) {
      const th = (k + 0.5) / levels;
      const acc = k === accentIdx;
      s.stroke(acc ? palette.accent : palette.ink);
      s.strokeWeight(acc ? (p.strokeWeight as number) * 1.6 : (p.strokeWeight as number));

      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const a = field[j * gw + i];        // TL
          const b = field[j * gw + i + 1];    // TR
          const c = field[(j + 1) * gw + i + 1]; // BR
          const d = field[(j + 1) * gw + i];  // BL
          const idx =
            (a > th ? 8 : 0) | (b > th ? 4 : 0) | (c > th ? 2 : 0) | (d > th ? 1 : 0);
          const segs = CASES[idx];
          if (segs.length === 0) continue;

          const x0 = i * cell;
          const y0 = j * cell;
          const edgePt = (e: number): [number, number] => {
            switch (e) {
              case 0: return [x0 + cell * lerp(a, b, th), y0];              // top
              case 1: return [x0 + cell, y0 + cell * lerp(b, c, th)];       // right
              case 2: return [x0 + cell * lerp(d, c, th), y0 + cell];       // bottom
              default: return [x0, y0 + cell * lerp(a, d, th)];             // left
            }
          };
          for (const [e1, e2] of segs) {
            const [ax, ay] = edgePt(e1);
            const [bx, by] = edgePt(e2);
            s.line(ax, ay, bx, by);
            vec.seg(ax, ay, bx, by, acc ? 1 : 0);
          }
        }
      }
    }
  },
};
