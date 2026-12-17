// ---------------------------------------------------------------------------
// TRUCHET TILES
// One square tile, rotated at random across a grid, makes paths, mazes and
// waves. The grid of N x N tiles is the seamless repeat, so every export
// tiles cleanly. Filled arcs use the classic two-colouring: a quarter disc
// takes the colour of its grid corner's parity, the band the other colour.
// ---------------------------------------------------------------------------
import { arcPts, hash, rng, type Ink, type Item, type Pattern } from './geom';

export type TruchetSet = 'arcs' | 'triangles' | 'diagonals' | 'fans' | 'zigzag';

export const TRUCHET_SETS: { id: TruchetSet; name: string; blurb: string }[] = [
  { id: 'arcs', name: 'Arcs', blurb: 'Quarter circles that join into endless paths' },
  { id: 'triangles', name: 'Triangles', blurb: 'Truchet’s original half-filled squares' },
  { id: 'diagonals', name: 'Diagonals', blurb: 'One line per tile: a maze' },
  { id: 'fans', name: 'Fans', blurb: 'Quarter discs in four turns' },
  { id: 'zigzag', name: 'Zigzag', blurb: 'Mitred corners that read as woven strips' },
];

export interface TruchetSettings {
  set: TruchetSet;
  /** tiles per repeat side (even keeps two-colour fills seamless) */
  grid: number;
  /** chance a tile takes its first orientation */
  bias: number;
  fill: boolean;
  /** share of tiles drawn in the accent colour */
  accent: number;
}

export const TRUCHET_DEFAULTS: TruchetSettings = { set: 'arcs', grid: 8, bias: 0.5, fill: true, accent: 0 };

export const TILE = 40;

export function buildTruchet(s: TruchetSettings, seed: number, weight: number): Pattern {
  const N = Math.max(2, Math.round(s.grid / 2) * 2);
  const c = TILE;
  const W = N * c;
  const back: Item[] = [];
  const front: Item[] = [];
  const Q = Math.PI / 2;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const r = rng(hash(seed, i, j));
      const x = i * c;
      const y = j * c;
      const o = r() < s.bias ? 0 : 1;
      const rot = Math.floor(r() * 4);
      const ink: Ink = r() < s.accent ? 'accent' : 'ink';
      const square = [x, y, x + c, y, x + c, y + c, x, y + c];
      if (s.set === 'arcs') {
        // corners holding arcs: o = 0 -> (0,0) & (1,1); o = 1 -> (1,0) & (0,1)
        const corners: [number, number][] = o === 0 ? [[0, 0], [1, 1]] : [[1, 0], [0, 1]];
        const startAngle = (cx: number, cy: number) => (cx === 0 ? (cy === 0 ? 0 : -Q) : cy === 0 ? Q : Math.PI);
        if (s.fill) {
          // corner parity picks the disc colour; the band takes the other one
          const discInk = ((i + corners[0][0] + j + corners[0][1]) & 1) === 0 ? 'ink' : 'bg';
          const bandInk = discInk === 'ink' ? 'bg' : 'ink';
          if (bandInk === 'ink') back.push({ pts: square, closed: true, fill: ink });
          for (const [cx, cy] of corners) {
            const px = x + cx * c, py = y + cy * c;
            const a0 = startAngle(cx, cy);
            back.push({ pts: [px, py, ...arcPts(px, py, c / 2, a0, a0 + Q, 12)], closed: true, fill: discInk === 'ink' ? ink : 'bg' });
          }
        } else {
          for (const [cx, cy] of corners) {
            const px = x + cx * c, py = y + cy * c;
            const a0 = startAngle(cx, cy);
            front.push({ pts: arcPts(px, py, c / 2, a0, a0 + Q, 12), closed: false, stroke: ink, w: weight * 1.6 });
          }
        }
      } else if (s.set === 'triangles') {
        const cs = [[x, y], [x + c, y], [x + c, y + c], [x, y + c]];
        const tri = [0, 1, 2].map((k) => cs[(rot + k) % 4]).flat();
        if (s.fill) back.push({ pts: tri, closed: true, fill: ink });
        else front.push({ pts: tri, closed: true, stroke: ink, w: weight });
      } else if (s.set === 'diagonals') {
        const pts = o === 0 ? [x, y, x + c, y + c] : [x + c, y, x, y + c];
        front.push({ pts, closed: false, stroke: ink, w: weight * (s.fill ? 3 : 1.6) });
      } else if (s.set === 'fans') {
        const cs: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
        const [cx, cy] = cs[rot];
        const px = x + cx * c, py = y + cy * c;
        const a0 = cx === 0 ? (cy === 0 ? 0 : -Q) : cy === 0 ? Q : Math.PI;
        const arc = arcPts(px, py, c, a0, a0 + Q, 16);
        if (s.fill) back.push({ pts: [px, py, ...arc], closed: true, fill: ink });
        else front.push({ pts: arc, closed: false, stroke: ink, w: weight * 1.4 });
      } else {
        // zigzag: an L joining two edge midpoints through the tile centre
        const mids: [number, number][] = [[x + c / 2, y], [x + c, y + c / 2], [x + c / 2, y + c], [x, y + c / 2]];
        const m0 = mids[rot];
        const m1 = mids[(rot + 1) % 4];
        const m2 = mids[(rot + 2) % 4];
        const m3 = mids[(rot + 3) % 4];
        const w = weight * (s.fill ? 4 : 1.6);
        front.push({ pts: [m0[0], m0[1], x + c / 2, y + c / 2, m1[0], m1[1]], closed: false, stroke: ink, w });
        front.push({ pts: [m2[0], m2[1], x + c / 2, y + c / 2, m3[0], m3[1]], closed: false, stroke: ink, w });
      }
    }
  }
  return {
    a: [W, 0],
    b: [0, W],
    W,
    H: W,
    items: [...back, ...front],
    guides: [{ pts: [0, 0, W, 0, W, W, 0, W], closed: true, stroke: 'accent', w: 1 }],
  };
}
