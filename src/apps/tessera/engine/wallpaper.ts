// ---------------------------------------------------------------------------
// THE 17 WALLPAPER GROUPS
// Each group is a lattice type plus the symmetry operations of one cell,
// written as in the International Tables (fractional coordinates x, y):
// x' = m00 x + m01 y + tx, y' = m10 x + m11 y + ty. They are turned into
// Cartesian maps for the chosen lattice, applied to the motif, and the
// renderer repeats the result over the lattice.
// ---------------------------------------------------------------------------
import { applyAffine, cellOutline, rng, type Affine, type Item, type Pattern, type Vec } from './geom';

export type LatticeKind = 'oblique' | 'rect' | 'centered' | 'square' | 'hex';

/** [m00, m01, m10, m11, tx, ty] */
type FracOp = [number, number, number, number, number, number];

export interface GroupDef {
  id: string;
  /** crystallographic short name, e.g. p4m */
  name: string;
  lattice: LatticeKind;
  /** a friendly description of what it does */
  blurb: string;
  ops: FracOp[];
}

const I: FracOp = [1, 0, 0, 1, 0, 0];
const R2: FracOp = [-1, 0, 0, -1, 0, 0];
const withShift = (ops: FracOp[], tx: number, ty: number): FracOp[] =>
  ops.map((o) => [o[0], o[1], o[2], o[3], o[4] + tx, o[5] + ty]);

const P4: FracOp[] = [I, R2, [0, -1, 1, 0, 0, 0], [0, 1, -1, 0, 0, 0]];
const P3: FracOp[] = [I, [0, -1, 1, -1, 0, 0], [-1, 1, -1, 0, 0, 0]];
const P6: FracOp[] = [...P3, R2, [0, 1, -1, 1, 0, 0], [1, -1, 1, 0, 0, 0]];
// mirrors for the hexagonal family
const M3M1: FracOp[] = [[0, -1, -1, 0, 0, 0], [-1, 1, 0, 1, 0, 0], [1, 0, 1, -1, 0, 0]];
const M31M: FracOp[] = [[0, 1, 1, 0, 0, 0], [1, -1, 0, -1, 0, 0], [-1, 0, -1, 1, 0, 0]];
const PMM: FracOp[] = [I, R2, [-1, 0, 0, 1, 0, 0], [1, 0, 0, -1, 0, 0]];

export const GROUPS: GroupDef[] = [
  { id: 'p1', name: 'p1', lattice: 'oblique', blurb: 'Translation only: the motif simply repeats', ops: [I] },
  { id: 'p2', name: 'p2', lattice: 'oblique', blurb: 'Half turns: every motif has an upside-down twin', ops: [I, R2] },
  { id: 'pm', name: 'pm', lattice: 'rect', blurb: 'Parallel mirrors', ops: [I, [-1, 0, 0, 1, 0, 0]] },
  { id: 'pg', name: 'pg', lattice: 'rect', blurb: 'Glide reflections: footprints in sand', ops: [I, [-1, 0, 0, 1, 0, 0.5]] },
  { id: 'cm', name: 'cm', lattice: 'centered', blurb: 'Mirrors with staggered rows', ops: [I, [-1, 0, 0, 1, 0, 0], ...withShift([I, [-1, 0, 0, 1, 0, 0]], 0.5, 0.5)] },
  { id: 'pmm', name: 'pmm', lattice: 'rect', blurb: 'Two mirror directions at right angles', ops: PMM },
  { id: 'pmg', name: 'pmg', lattice: 'rect', blurb: 'Mirrors one way, glides the other', ops: [I, R2, [-1, 0, 0, 1, 0.5, 0], [1, 0, 0, -1, 0.5, 0]] },
  { id: 'pgg', name: 'pgg', lattice: 'rect', blurb: 'Glides both ways, no mirrors: woven look', ops: [I, R2, [-1, 0, 0, 1, 0.5, 0.5], [1, 0, 0, -1, 0.5, 0.5]] },
  { id: 'cmm', name: 'cmm', lattice: 'centered', blurb: 'Crossing mirrors with staggered rows', ops: [...PMM, ...withShift(PMM, 0.5, 0.5)] },
  { id: 'p4', name: 'p4', lattice: 'square', blurb: 'Quarter turns: pinwheels', ops: P4 },
  { id: 'p4m', name: 'p4m', lattice: 'square', blurb: 'Quarter turns and mirrors: the classic tile floor', ops: [...P4, [-1, 0, 0, 1, 0, 0], [1, 0, 0, -1, 0, 0], [0, 1, 1, 0, 0, 0], [0, -1, -1, 0, 0, 0]] },
  { id: 'p4g', name: 'p4g', lattice: 'square', blurb: 'Quarter turns with glides: basket weave', ops: [...P4, [-1, 0, 0, 1, 0.5, 0.5], [1, 0, 0, -1, 0.5, 0.5], [0, 1, 1, 0, 0.5, 0.5], [0, -1, -1, 0, 0.5, 0.5]] },
  { id: 'p3', name: 'p3', lattice: 'hex', blurb: 'Third turns: three-armed spirals', ops: P3 },
  { id: 'p3m1', name: 'p3m1', lattice: 'hex', blurb: 'Third turns, every centre on a mirror', ops: [...P3, ...M3M1] },
  { id: 'p31m', name: 'p31m', lattice: 'hex', blurb: 'Third turns, some centres off the mirrors', ops: [...P3, ...M31M] },
  { id: 'p6', name: 'p6', lattice: 'hex', blurb: 'Sixth turns: snowflake spin', ops: P6 },
  { id: 'p6m', name: 'p6m', lattice: 'hex', blurb: 'Sixth turns and mirrors: kaleidoscope', ops: [...P6, ...M3M1, ...M31M] },
];

export const LATTICE_NAMES: Record<LatticeKind, string> = {
  oblique: 'Oblique',
  rect: 'Rectangular',
  centered: 'Centred rectangular',
  square: 'Square',
  hex: 'Hexagonal',
};

export const getGroup = (id: string) => GROUPS.find((g) => g.id === id) ?? GROUPS[10];

export type MotifKind = 'mixed' | 'curves' | 'leaves' | 'rings' | 'shards' | 'none';

export interface Stroke {
  /** 0 ink, 1 accent */
  c: 0 | 1;
  /** width in pattern units */
  w: number;
  /** flat x,y in pattern units */
  p: number[];
}

export interface WallpaperSettings {
  group: string;
  /** cell height / width for oblique and rectangular lattices */
  ratio: number;
  /** oblique shear as a fraction of the width: 0, 0.25, 0.5 or 0.75 */
  skew: number;
  motif: MotifKind;
  count: number;
  /** element size relative to the cell */
  size: number;
  fill: boolean;
  /** share of elements in the accent colour */
  accent: number;
  strokes: Stroke[];
}

export const WALLPAPER_DEFAULTS: WallpaperSettings = {
  group: 'p4m',
  ratio: 0.8,
  skew: 0.25,
  motif: 'mixed',
  count: 5,
  size: 0.35,
  fill: true,
  accent: 0.25,
  strokes: [],
};

export const CELL = 120;

export function latticeFor(kind: LatticeKind, ratio: number, skew: number): { a: Vec; b: Vec; W: number; H: number } {
  const L = CELL;
  switch (kind) {
    case 'oblique': {
      const k = skew === 0 ? 1 : skew === 0.5 ? 2 : 4;
      return { a: [L, 0], b: [L * skew, L * ratio], W: L, H: L * ratio * k };
    }
    case 'rect':
    case 'centered':
      return { a: [L, 0], b: [0, L * ratio], W: L, H: L * ratio };
    case 'square':
      return { a: [L, 0], b: [0, L], W: L, H: L };
    case 'hex':
      return { a: [L, 0], b: [-L / 2, (L * Math.sqrt(3)) / 2], W: L, H: L * Math.sqrt(3) };
  }
}

/** fractional op -> Cartesian affine for basis a, b */
function toCartesian(op: FracOp, a: Vec, b: Vec): Affine {
  // B = [a b] (columns); C = B M B^-1, t = B t_frac
  const [m00, m01, m10, m11, tx, ty] = op;
  const det = a[0] * b[1] - b[0] * a[1];
  const inv = [b[1] / det, -b[0] / det, -a[1] / det, a[0] / det]; // row-major [i00 i01; i10 i11]
  // BM
  const bm00 = a[0] * m00 + b[0] * m10;
  const bm01 = a[0] * m01 + b[0] * m11;
  const bm10 = a[1] * m00 + b[1] * m10;
  const bm11 = a[1] * m01 + b[1] * m11;
  const c00 = bm00 * inv[0] + bm01 * inv[2];
  const c01 = bm00 * inv[1] + bm01 * inv[3];
  const c10 = bm10 * inv[0] + bm11 * inv[2];
  const c11 = bm10 * inv[1] + bm11 * inv[3];
  return [c00, c10, c01, c11, a[0] * tx + b[0] * ty, a[1] * tx + b[1] * ty];
}

// ---------- motif generator ----------
function motif(s: WallpaperSettings, a: Vec, b: Vec, seed: number, weight: number): Item[] {
  if (s.motif === 'none') return [];
  const r = rng(seed);
  const span = Math.min(Math.hypot(...a), Math.hypot(...b));
  const items: Item[] = [];
  const kinds: Exclude<MotifKind, 'mixed' | 'none'>[] = ['curves', 'leaves', 'rings', 'shards'];
  for (let n = 0; n < s.count; n++) {
    const kind = s.motif === 'mixed' ? kinds[Math.floor(r() * kinds.length)] : s.motif;
    const u = r();
    const v = r();
    const cx = u * a[0] + v * b[0];
    const cy = u * a[1] + v * b[1];
    const size = span * s.size * (0.45 + r() * 0.75);
    const col = r() < s.accent ? 'accent' : 'ink';
    const ang = r() * Math.PI * 2;
    if (kind === 'curves') {
      // a cubic Bezier sampled to a polyline
      const p = [cx, cy];
      for (let k = 0; k < 3; k++) {
        const t = ang + (r() - 0.5) * 2.4;
        p.push(p[p.length - 2] + Math.cos(t) * size * 0.6, p[p.length - 1] + Math.sin(t) * size * 0.6);
      }
      const pts: number[] = [];
      for (let k = 0; k <= 28; k++) {
        const t = k / 28;
        const it = 1 - t;
        const w0 = it * it * it, w1 = 3 * it * it * t, w2 = 3 * it * t * t, w3 = t * t * t;
        pts.push(w0 * p[0] + w1 * p[2] + w2 * p[4] + w3 * p[6], w0 * p[1] + w1 * p[3] + w2 * p[5] + w3 * p[7]);
      }
      items.push({ pts, closed: false, stroke: col, w: weight * (1 + r() * 1.5) });
    } else if (kind === 'leaves') {
      const len = size;
      const wid = size * (0.18 + r() * 0.2);
      const pts: number[] = [];
      const ca = Math.cos(ang), sa = Math.sin(ang);
      for (let k = 0; k <= 32; k++) {
        const t = k <= 16 ? k / 16 : (32 - k) / 16;
        const side = k <= 16 ? 1 : -1;
        const lx = len * (t - 0.5);
        const ly = side * wid * Math.sin(Math.PI * t);
        pts.push(cx + lx * ca - ly * sa, cy + lx * sa + ly * ca);
      }
      items.push(s.fill ? { pts, closed: true, fill: col } : { pts, closed: true, stroke: col, w: weight });
    } else if (kind === 'rings') {
      const rad = size * (0.15 + r() * 0.3);
      const pts: number[] = [];
      for (let k = 0; k < 40; k++) {
        const t = (k / 40) * Math.PI * 2;
        pts.push(cx + rad * Math.cos(t), cy + rad * Math.sin(t));
      }
      items.push({ pts, closed: true, stroke: col, w: weight * 1.2 });
      if (s.fill && r() < 0.6) {
        const d = rad * 0.38;
        const dot: number[] = [];
        for (let k = 0; k < 24; k++) {
          const t = (k / 24) * Math.PI * 2;
          dot.push(cx + d * Math.cos(t), cy + d * Math.sin(t));
        }
        items.push({ pts: dot, closed: true, fill: col === 'ink' ? 'accent' : 'ink' });
      }
    } else {
      const pts: number[] = [];
      const sides = 3 + Math.floor(r() * 2);
      for (let k = 0; k < sides; k++) {
        const t = ang + (k / sides) * Math.PI * 2 + (r() - 0.5) * 0.9;
        const rr = size * (0.25 + r() * 0.35);
        pts.push(cx + rr * Math.cos(t), cy + rr * Math.sin(t));
      }
      items.push(s.fill ? { pts, closed: true, fill: col } : { pts, closed: true, stroke: col, w: weight });
    }
  }
  return items;
}

export function buildWallpaper(s: WallpaperSettings, seed: number, weight: number): Pattern {
  const g = getGroup(s.group);
  const { a, b, W, H } = latticeFor(g.lattice, s.ratio, s.skew);
  const base: Item[] = [
    ...motif(s, a, b, seed, weight),
    ...s.strokes.map<Item>((st) => ({ pts: st.p, closed: false, stroke: st.c ? 'accent' : 'ink', w: st.w })),
  ];
  const items: Item[] = [];
  for (const op of g.ops) {
    const m = toCartesian(op, a, b);
    for (const it of base) items.push({ ...it, pts: applyAffine(m, it.pts) });
  }
  // draw fills under strokes so lines stay crisp
  items.sort((x, y) => (x.fill ? 0 : 1) - (y.fill ? 0 : 1));
  return { a, b, W, H, items, guides: [{ pts: cellOutline(a, b), closed: true, stroke: 'accent', w: 1 }] };
}

/** the group's Cartesian maps and lattice, for tools that act on every copy (the eraser) */
export function symmetryOf(s: WallpaperSettings): { a: Vec; b: Vec; ops: Affine[] } {
  const g = getGroup(s.group);
  const { a, b } = latticeFor(g.lattice, s.ratio, s.skew);
  return { a, b, ops: g.ops.map((op) => toCartesian(op, a, b)) };
}
