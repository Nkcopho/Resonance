// ---------------------------------------------------------------------------
// ISLAMIC GEOMETRY: Hankin's "polygons in contact" method.
// Start from a regular or semi-regular tiling. From the middle of every
// edge, two rays leave into each polygon at the contact angle; each ray
// stops where it meets its neighbour's ray. The rays form the star-and-
// rosette patterns of Islamic architecture, and change character as the
// contact angle moves.
// ---------------------------------------------------------------------------
import { cellOutline, regularPolygon, type Item, type Pattern, type Vec } from './geom';

export interface TilingDef {
  id: string;
  name: string;
  /** vertex configuration, e.g. 4.8.8 */
  config: string;
  blurb: string;
}

export const TILINGS: TilingDef[] = [
  { id: 'square', name: 'Square', config: '4.4.4.4', blurb: 'Eight-point stars on a square grid' },
  { id: 'hex', name: 'Hexagon', config: '6.6.6', blurb: 'Six-point stars and hexagonal rosettes' },
  { id: 'tri', name: 'Triangle', config: '3.3.3.3.3.3', blurb: 'Interlocking triangles and hexagrams' },
  { id: 'oct', name: 'Octagon and square', config: '4.8.8', blurb: 'Eight-point rosettes, a favourite of Andalusian tilework' },
  { id: 'rhombi', name: 'Hexagon, square, triangle', config: '3.4.6.4', blurb: 'Twelve-fold flowers from three polygon types' },
  { id: 'dodeca', name: 'Dodecagon and triangle', config: '3.12.12', blurb: 'Large twelve-point stars' },
  { id: 'great', name: 'Dodecagon, hexagon, square', config: '4.6.12', blurb: 'Dense rosettes with three star sizes' },
];

export const getTiling = (id: string) => TILINGS.find((t) => t.id === id) ?? TILINGS[3];

export type IslamicStyle = 'lines' | 'bands' | 'filled';

export interface IslamicSettings {
  tiling: string;
  /** contact angle in degrees, from the edge */
  angle: number;
  /** splits each edge's contact point in two (0..1 of the half edge) */
  offset: number;
  style: IslamicStyle;
  /** draw the underlying tiling */
  showTiling: boolean;
}

export const ISLAMIC_DEFAULTS: IslamicSettings = { tiling: 'oct', angle: 67.5, offset: 0, style: 'bands', showTiling: false };

const D = Math.PI / 180;
const S3 = Math.sqrt(3);

/** the polygons of one lattice cell and the lattice, for a tiling with edge s */
function tiling(id: string, s: number): { a: Vec; b: Vec; W: number; H: number; polys: number[][] } {
  const hexLattice = (L: number) => ({ a: [L, 0] as Vec, b: [L / 2, (L * S3) / 2] as Vec, W: L, H: L * S3 });
  const at = (a: Vec, b: Vec, u: number, v: number): Vec => [a[0] * u + b[0] * v, a[1] * u + b[1] * v];
  switch (id) {
    case 'square':
      return { a: [s, 0], b: [0, s], W: s, H: s, polys: [regularPolygon(s / 2, s / 2, 4, s, 0)] };
    case 'hex': {
      const L = s * S3;
      const h = hexLattice(L);
      return { ...h, polys: [regularPolygon(0, 0, 6, s, 0)] };
    }
    case 'tri': {
      const h = hexLattice(s);
      const c1 = at(h.a, h.b, 1 / 3, 1 / 3);
      const c2 = at(h.a, h.b, 2 / 3, 2 / 3);
      return { ...h, polys: [regularPolygon(c1[0], c1[1], 3, s, 270 * D), regularPolygon(c2[0], c2[1], 3, s, 90 * D)] };
    }
    case 'oct': {
      const L = s * (1 + Math.SQRT2);
      return {
        a: [L, 0], b: [0, L], W: L, H: L,
        polys: [regularPolygon(0, 0, 8, s, 0), regularPolygon(L / 2, L / 2, 4, s, 45 * D)],
      };
    }
    case 'rhombi': {
      const L = s * (S3 + 1);
      const h = hexLattice(L);
      const c1 = at(h.a, h.b, 1 / 3, 1 / 3);
      const c2 = at(h.a, h.b, 2 / 3, 2 / 3);
      const q1 = at(h.a, h.b, 0.5, 0);
      const q2 = at(h.a, h.b, 0, 0.5);
      const q3 = at(h.a, h.b, 0.5, 0.5);
      return {
        ...h,
        polys: [
          regularPolygon(0, 0, 6, s, 0),
          regularPolygon(q1[0], q1[1], 4, s, 0),
          regularPolygon(q2[0], q2[1], 4, s, 60 * D),
          regularPolygon(q3[0], q3[1], 4, s, 120 * D),
          regularPolygon(c1[0], c1[1], 3, s, 270 * D),
          regularPolygon(c2[0], c2[1], 3, s, 90 * D),
        ],
      };
    }
    case 'dodeca': {
      const L = s * (2 + S3);
      const h = hexLattice(L);
      const c1 = at(h.a, h.b, 1 / 3, 1 / 3);
      const c2 = at(h.a, h.b, 2 / 3, 2 / 3);
      return {
        ...h,
        polys: [regularPolygon(0, 0, 12, s, 0), regularPolygon(c1[0], c1[1], 3, s, 270 * D), regularPolygon(c2[0], c2[1], 3, s, 90 * D)],
      };
    }
    case 'great':
    default: {
      const L = s * (3 + S3);
      const h = hexLattice(L);
      const c1 = at(h.a, h.b, 1 / 3, 1 / 3);
      const c2 = at(h.a, h.b, 2 / 3, 2 / 3);
      const q1 = at(h.a, h.b, 0.5, 0);
      const q2 = at(h.a, h.b, 0, 0.5);
      const q3 = at(h.a, h.b, 0.5, 0.5);
      return {
        ...h,
        polys: [
          regularPolygon(0, 0, 12, s, 0),
          regularPolygon(c1[0], c1[1], 6, s, 30 * D),
          regularPolygon(c2[0], c2[1], 6, s, 30 * D),
          regularPolygon(q1[0], q1[1], 4, s, 0),
          regularPolygon(q2[0], q2[1], 4, s, 60 * D),
          regularPolygon(q3[0], q3[1], 4, s, 120 * D),
        ],
      };
    }
  }
}

/** intersection of p + t d and q + u e, or null when parallel or behind */
function meet(px: number, py: number, dx: number, dy: number, qx: number, qy: number, ex: number, ey: number): Vec | null {
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((qx - px) * ey - (qy - py) * ex) / den;
  const u = ((qx - px) * dy - (qy - py) * dx) / den;
  if (t < 0 || u < 0) return null;
  return [px + t * dx, py + t * dy];
}

/** Hankin star inside one convex polygon (vertices counter-clockwise or not) */
function hankin(poly: number[], angle: number, offset: number): { star: number[]; segs: number[][] } {
  const n = poly.length / 2;
  // make it counter-clockwise in a y-up sense so "left of the edge" is inside
  let area = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    area += poly[i * 2] * poly[j * 2 + 1] - poly[j * 2] * poly[i * 2 + 1];
  }
  const sign = area > 0 ? 1 : -1;
  const cos = Math.cos(angle * D);
  const sin = Math.sin(angle * D) * sign;
  const star: number[] = [];
  const segs: number[][] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const k = (i + 2) % n;
    const ax = poly[i * 2], ay = poly[i * 2 + 1];
    const bx = poly[j * 2], by = poly[j * 2 + 1];
    const cx = poly[k * 2], cy = poly[k * 2 + 1];
    const l1 = Math.hypot(bx - ax, by - ay);
    const l2 = Math.hypot(cx - bx, cy - by);
    const d1x = (bx - ax) / l1, d1y = (by - ay) / l1;
    const d2x = (cx - bx) / l2, d2y = (cy - by) / l2;
    // contact point on edge i, shifted toward the shared vertex j
    const px = (ax + bx) / 2 + d1x * offset * l1 * 0.5;
    const py = (ay + by) / 2 + d1y * offset * l1 * 0.5;
    // contact point on edge j, shifted back toward vertex j
    const qx = (bx + cx) / 2 - d2x * offset * l2 * 0.5;
    const qy = (by + cy) / 2 - d2y * offset * l2 * 0.5;
    // ray along edge i turned inward by the angle
    const rx = cos * d1x - sin * d1y, ry = sin * d1x + cos * d1y;
    // ray back along edge j turned inward the other way
    const ex = -d2x, ey = -d2y;
    const sx = cos * ex + sin * ey, sy = -sin * ex + cos * ey;
    // parallel rays (e.g. a triangle at exactly 60 degrees) run along p-q
    const P = meet(px, py, rx, ry, qx, qy, sx, sy) ?? (Math.abs(rx * sy - ry * sx) < 1e-6 ? ([(px + qx) / 2, (py + qy) / 2] as Vec) : null);
    if (!P) continue;
    segs.push([px, py, P[0], P[1], qx, qy]);
    star.push(px, py, P[0], P[1], qx, qy);
  }
  return { star, segs };
}

export function buildIslamic(s: IslamicSettings, weight: number): Pattern {
  const edge = 60;
  const t = tiling(s.tiling, edge);
  const items: Item[] = [];
  const maxN = Math.max(...t.polys.map((p) => p.length / 2));
  const stars = t.polys.map((p) => ({ n: p.length / 2, ...hankin(p, s.angle, s.offset) }));
  if (s.style === 'filled') {
    for (const st of stars) {
      if (st.star.length >= 6) items.push({ pts: st.star, closed: true, fill: st.n === maxN ? 'accent' : 'ink' });
    }
  }
  if (s.showTiling) {
    for (const p of t.polys) items.push({ pts: p, closed: true, stroke: 'accent', w: Math.max(0.5, weight * 0.35) });
  }
  const lines = stars.flatMap((st) => st.segs);
  if (s.style === 'bands') {
    const band = weight * 3.2;
    for (const l of lines) items.push({ pts: l, closed: false, stroke: 'ink', w: band });
    for (const l of lines) items.push({ pts: l, closed: false, stroke: 'bg', w: band - weight * 1.6 });
  } else if (s.style === 'filled') {
    for (const l of lines) items.push({ pts: l, closed: false, stroke: 'bg', w: weight * 1.4 });
  } else {
    for (const l of lines) items.push({ pts: l, closed: false, stroke: 'ink', w: weight });
  }
  return { a: t.a, b: t.b, W: t.W, H: t.H, items, guides: [{ pts: cellOutline(t.a, t.b), closed: true, stroke: 'accent', w: 1 }] };
}
