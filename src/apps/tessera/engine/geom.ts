// ---------------------------------------------------------------------------
// TESSERA GEOMETRY
// Every pattern in Tessera is the same thing: a lattice (two translation
// vectors a and b) and the vector items that fill one lattice cell. The
// renderer repeats the cell; a rectangle W x H that is itself a lattice
// period is the seamless tile used for export.
// Units are abstract "pattern units"; the view maps them to pixels.
// ---------------------------------------------------------------------------
export type Vec = [number, number];

/** colour roles from the suite palette */
export type Ink = 'ink' | 'accent' | 'bg';

export interface Item {
  /** flat x,y list */
  pts: number[];
  closed: boolean;
  fill?: Ink;
  stroke?: Ink;
  /** stroke width in pattern units */
  w?: number;
}

export interface Pattern {
  a: Vec;
  b: Vec;
  /** a rectangular period of the lattice: the seamless tile */
  W: number;
  H: number;
  items: Item[];
  /** the cell outline and symmetry hints, shown on screen only */
  guides: Item[];
}

// ---------- seeded random ----------
export function rng(seed: number) {
  let s = (seed >>> 0) || 1;
  return () => {
    // mulberry32
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** stable hash of a few integers, for per-cell randomness that repeats */
export function hash(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) {
    h ^= v | 0;
    h = Math.imul(h, 16777619);
    h ^= h >>> 13;
  }
  return h >>> 0;
}

// ---------- affine maps ----------
/** [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f (canvas order) */
export type Affine = [number, number, number, number, number, number];

export function applyAffine(m: Affine, pts: number[]): number[] {
  const out = new Array<number>(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i];
    const y = pts[i + 1];
    out[i] = m[0] * x + m[2] * y + m[4];
    out[i + 1] = m[1] * x + m[3] * y + m[5];
  }
  return out;
}

export function translatePts(pts: number[], dx: number, dy: number): number[] {
  const out = new Array<number>(pts.length);
  for (let i = 0; i < pts.length; i += 2) {
    out[i] = pts[i] + dx;
    out[i + 1] = pts[i + 1] + dy;
  }
  return out;
}

export function bboxOf(items: Item[]): [number, number, number, number] {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const it of items) {
    const pad = (it.w ?? 0) / 2;
    for (let i = 0; i < it.pts.length; i += 2) {
      const x = it.pts[i];
      const y = it.pts[i + 1];
      if (x - pad < x0) x0 = x - pad;
      if (x + pad > x1) x1 = x + pad;
      if (y - pad < y0) y0 = y - pad;
      if (y + pad > y1) y1 = y + pad;
    }
  }
  if (!Number.isFinite(x0)) return [0, 0, 0, 0];
  return [x0, y0, x1, y1];
}

/**
 * Every lattice translation (i a + j b) that brings the items' bounding box
 * into the rectangle [x0,x1] x [y0,y1].
 */
export function translationsCovering(p: Pattern, rect: [number, number, number, number], box = bboxOf(p.items)): Vec[] {
  const [rx0, ry0, rx1, ry1] = rect;
  const [bx0, by0, bx1, by1] = box;
  // the translation t must land in this rectangle
  const tx0 = rx0 - bx1, tx1 = rx1 - bx0, ty0 = ry0 - by1, ty1 = ry1 - by0;
  const [ax, ay] = p.a;
  const [bx, by] = p.b;
  const det = ax * by - bx * ay;
  if (Math.abs(det) < 1e-9) return [[0, 0]];
  const toLattice = (x: number, y: number): Vec => [(by * x - bx * y) / det, (-ay * x + ax * y) / det];
  const cs = [toLattice(tx0, ty0), toLattice(tx1, ty0), toLattice(tx0, ty1), toLattice(tx1, ty1)];
  const i0 = Math.floor(Math.min(...cs.map((c) => c[0]))) - 1;
  const i1 = Math.ceil(Math.max(...cs.map((c) => c[0]))) + 1;
  const j0 = Math.floor(Math.min(...cs.map((c) => c[1]))) - 1;
  const j1 = Math.ceil(Math.max(...cs.map((c) => c[1]))) + 1;
  const out: Vec[] = [];
  // a hard cap keeps a stray far-away stroke from freezing the tab
  if ((i1 - i0 + 1) * (j1 - j0 + 1) > 40000) return [[0, 0]];
  for (let i = i0; i <= i1; i++) {
    for (let j = j0; j <= j1; j++) {
      const x = i * ax + j * bx;
      const y = i * ay + j * by;
      if (x >= tx0 && x <= tx1 && y >= ty0 && y <= ty1) out.push([x, y]);
    }
  }
  return out;
}

/** regular polygon with side s, one edge's outward normal at angle phi (radians) */
export function regularPolygon(cx: number, cy: number, n: number, s: number, phi: number): number[] {
  const R = s / (2 * Math.sin(Math.PI / n));
  const pts: number[] = [];
  for (let k = 0; k < n; k++) {
    const t = phi + Math.PI / n + (2 * Math.PI * k) / n;
    pts.push(cx + R * Math.cos(t), cy + R * Math.sin(t));
  }
  return pts;
}

/** points along an arc, inclusive of both ends */
export function arcPts(cx: number, cy: number, r: number, a0: number, a1: number, steps = 16): number[] {
  const pts: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const t = a0 + ((a1 - a0) * k) / steps;
    pts.push(cx + r * Math.cos(t), cy + r * Math.sin(t));
  }
  return pts;
}

/** parallelogram outline of the cell at the origin */
export function cellOutline(a: Vec, b: Vec): number[] {
  return [0, 0, a[0], a[1], a[0] + b[0], a[1] + b[1], b[0], b[1]];
}

/** Ramer-Douglas-Peucker on a flat list; keeps drawn strokes small in share links */
export function simplify(pts: number[], tol: number): number[] {
  const n = pts.length / 2;
  if (n < 3) return pts.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [s, e] = stack.pop()!;
    const ax = pts[s * 2], ay = pts[s * 2 + 1], bx = pts[e * 2], by = pts[e * 2 + 1];
    const dx = bx - ax, dy = by - ay;
    const len = Math.hypot(dx, dy) || 1;
    let best = -1, bestD = tol;
    for (let k = s + 1; k < e; k++) {
      const d = Math.abs(dy * pts[k * 2] - dx * pts[k * 2 + 1] + bx * ay - by * ax) / len;
      if (d > bestD) { bestD = d; best = k; }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([s, best], [best, e]);
    }
  }
  const out: number[] = [];
  for (let k = 0; k < n; k++) if (keep[k]) out.push(pts[k * 2], pts[k * 2 + 1]);
  return out;
}
