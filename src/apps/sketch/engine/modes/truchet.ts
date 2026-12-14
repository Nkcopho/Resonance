// ---------------------------------------------------------------------------
// TRUCHET TILES
// A grid of tiles, each holding one of two orientations of quarter-circle
// arcs (or diagonals). Random orientations weave into a continuous maze of
// curves. Tiles flip on their own random schedule, and the cursor scrambles
// tiles under it — hover to stir the pattern.
// ---------------------------------------------------------------------------
import type { Env, ModeDef } from '../types';
import { vec } from '../vector';

const TAU = Math.PI * 2;

let cols = 0;
let rows = 0;
let tiles = new Uint8Array(0);
let flips = new Float32Array(0);

function rebuild(env: Env) {
  const size = env.params.tileSize as number;
  cols = Math.max(2, Math.ceil(env.w / size));
  rows = Math.max(2, Math.ceil(env.h / size));
  const n = cols * rows;
  tiles = new Uint8Array(n);
  flips = new Float32Array(n);
  const rate = Math.max(0.001, env.params.flipRate as number);
  for (let i = 0; i < n; i++) {
    tiles[i] = env.s.random() < 0.5 ? 0 : 1;
    flips[i] = env.t + env.s.random(0.4, 1.8) / rate;
  }
}

/** one quarter arc, sampled as a polyline for the vector recorder */
function arcPoly(cx: number, cy: number, rad: number, from: number, to: number, layer: 0 | 1) {
  if (!vec.active) return;
  const pts: number[] = [];
  const SEG = 10;
  for (let i = 0; i <= SEG; i++) {
    const a = from + ((to - from) * i) / SEG;
    pts.push(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad);
  }
  vec.poly(pts, layer);
}

export const truchet: ModeDef = {
  id: 'truchet',
  name: 'Truchet',
  blurb: 'A weaving grid of quarter-arc tiles that flips on its own — hover the cursor to scramble it.',
  interaction: 'mouse',
  schema: [
    { key: 'tileSize', label: 'Tile size', type: 'slider', min: 24, max: 140, step: 2, default: 64, randMin: 34, randMax: 110 },
    { key: 'flipRate', label: 'Flip rate', type: 'slider', min: 0, max: 5, step: 0.1, default: 0.8, randMin: 0.1, randMax: 2.5, hint: 'flips per second · 0 = frozen' },
    { key: 'diagonals', label: 'Diagonals', type: 'toggle', default: false, hint: 'straight tiles instead of arcs' },
    { key: 'strokeWeight', label: 'Stroke', type: 'slider', min: 0.5, max: 3, step: 0.1, default: 1.2, randMin: 0.7, randMax: 2 },
    { key: 'accentEvery', label: 'Accent every', type: 'slider', min: 2, max: 40, step: 1, default: 11, hint: 'every Nth tile' },
  ],

  setup(env: Env) {
    rebuild(env);
  },

  renderStyle() {
    return 'redraw';
  },

  step(env: Env) {
    const p = env.params;
    const size = p.tileSize as number;
    const wc = Math.max(2, Math.ceil(env.w / size));
    const wr = Math.max(2, Math.ceil(env.h / size));
    if (wc !== cols || wr !== rows) rebuild(env);

    const rate = p.flipRate as number;
    if (rate > 0) {
      for (let i = 0; i < tiles.length; i++) {
        if (env.t > flips[i]) {
          tiles[i] ^= 1;
          flips[i] = env.t + env.s.random(0.4, 1.8) / rate;
        }
      }
    }

    // cursor scrambles tiles under it
    if (env.mouse.inside) {
      const rad = env.minDim * 0.08;
      const mx = env.mouse.x;
      const my = env.mouse.y;
      const i0 = Math.max(0, Math.floor((mx - rad) / size));
      const i1 = Math.min(cols - 1, Math.floor((mx + rad) / size));
      const j0 = Math.max(0, Math.floor((my - rad) / size));
      const j1 = Math.min(rows - 1, Math.floor((my + rad) / size));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const dx = (i + 0.5) * size - mx;
          const dy = (j + 0.5) * size - my;
          if (dx * dx + dy * dy < rad * rad && env.s.random() < 0.4) {
            tiles[j * cols + i] ^= 1;
          }
        }
      }
    }
  },

  redraw(env: Env) {
    const { s, params: p, palette } = env;
    const size = p.tileSize as number;
    const diag = p.diagonals as boolean;
    const accentEvery = p.accentEvery as number;
    const rad = size / 2;

    s.strokeCap('round');
    s.noFill();
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const k = j * cols + i;
        const o = tiles[k];
        const x0 = i * size;
        const y0 = j * size;
        const acc = k % accentEvery === 0;
        const col = acc ? palette.accent : palette.ink;
        const layer: 0 | 1 = acc ? 1 : 0;
        s.stroke(col);
        s.strokeWeight(p.strokeWeight as number);

        if (diag) {
          if (o === 0) {
            s.line(x0, y0, x0 + size, y0 + size);
            vec.seg(x0, y0, x0 + size, y0 + size, layer);
          } else {
            s.line(x0, y0 + size, x0 + size, y0);
            vec.seg(x0, y0 + size, x0 + size, y0, layer);
          }
        } else if (o === 0) {
          // arcs at TL (0..pi/2) and BR (pi..3pi/2): top->left, bottom->right
          s.arc(x0, y0, size, size, 0, Math.PI / 2);
          s.arc(x0 + size, y0 + size, size, size, Math.PI, (3 * Math.PI) / 2);
          arcPoly(x0, y0, rad, 0, Math.PI / 2, layer);
          arcPoly(x0 + size, y0 + size, rad, Math.PI, (3 * Math.PI) / 2, layer);
        } else {
          // arcs at TR (pi/2..pi) and BL (3pi/2..2pi): right->top, left->bottom
          s.arc(x0 + size, y0, size, size, Math.PI / 2, Math.PI);
          s.arc(x0, y0 + size, size, size, (3 * Math.PI) / 2, TAU);
          arcPoly(x0 + size, y0, rad, Math.PI / 2, Math.PI, layer);
          arcPoly(x0, y0 + size, rad, (3 * Math.PI) / 2, TAU, layer);
        }
      }
    }
  },
};
