// ---------------------------------------------------------------------------
// GUIDE-SHAPE SYSTEM (platform-wide)
//
// One shared "guide shape" that any mode can consume through `env.shape`.
// The guide is a set of polylines (canvas space) plus three services:
//
//   shape.pts            -> evenly spaced outline points with tangents
//   shape.nearest(x, y)  -> closest outline point (spatial-hash lookup)
//   shape.inside(x, y)   -> inside/outside test against a rasterized mask
//
// Sources:
//   - built-in generators: circle, star, wave, heart, spiral, skull
//   - any typed text: rasterized -> marching-squares contour trace
//   - uploaded .svg files: paths / polygons / circles / rects / lines,
//     split into subpaths, transforms resolved, bbox-normalized
//
// The dashed guide overlay drawn by the engine goes straight to the 2D
// context (never through the vector recorder), so SVG exports stay clean.
// ---------------------------------------------------------------------------
import type p5 from 'p5';
import { withAlpha } from './palette';

const TAU = Math.PI * 2;

// ---------- normalized geometry ----------

export interface NormPoly {
  /** flat [x, y, x, y, ...] in normalized 0..1 space (aspect preserved) */
  pts: number[];
  closed: boolean;
}

export interface NormalizedShape {
  id: string;
  label: string;
  polys: NormPoly[];
}

// ---------- canvas-space shape consumed by modes ----------

export interface ShapePt {
  x: number;
  y: number;
  /** unit tangent along the outline (for contour-flow steering) */
  tx: number;
  ty: number;
}

export interface NearHit {
  px: number;
  py: number;
  tx: number;
  ty: number;
  d2: number;
}

export interface ShapeTarget {
  id: string;
  label: string;
  polys: { pts: ShapePt[]; closed: boolean }[];
  /** every outline point of every polyline (spatially indexed) */
  pts: ShapePt[];
  nearest(x: number, y: number, maxCells?: number): NearHit | null;
  inside(x: number, y: number): boolean;
  hasMask: boolean;
}

// ---------- built-in generators ----------

function paramPoly(f: (t: number) => [number, number], n: number, closed = false): NormPoly {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const [x, y] = f(i / n);
    pts.push(x, y);
  }
  return { pts, closed };
}

/** The hand-drawn skull: cranium outline + eye sockets + nose + teeth. */
const SKULL_SUBPATHS: { d: string; closed: boolean }[] = [
  {
    d: 'M 18 44 C 18 22 32 8 50 8 C 68 8 82 22 82 44 C 82 54 78 58 76 64 C 74 70 70 74 68 80 C 66 86 60 92 54 94 C 52 95 48 95 46 94 C 40 92 34 86 32 80 C 30 74 26 70 24 64 C 22 58 18 54 18 44 Z',
    closed: true,
  },
  { d: 'M 30 48 C 30 41 38 38 44 41 C 48 43 48 50 44 53 C 39 56 30 54 30 48 Z', closed: true },
  { d: 'M 70 48 C 70 41 62 38 56 41 C 52 43 52 50 56 53 C 61 56 70 54 70 48 Z', closed: true },
  { d: 'M 50 56 C 47 61 45 67 46 71 C 47 74 53 74 54 71 C 55 67 53 61 50 56 Z', closed: true },
  { d: 'M 33 80 L 67 80 M 38 77 L 38 84 M 44 77 L 44 84 M 50 77 L 50 84 M 56 77 L 56 84 M 62 77 L 62 84', closed: false },
];

/**
 * Sample an SVG path `d` string into points using the browser's own path
 * engine (getTotalLength / getPointAtLength). Client-side only.
 */
function samplePathD(d: string, minPts = 16): number[] {
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.style.position = 'absolute';
  svg.style.left = '-9999px';
  const path = document.createElementNS(svgNS, 'path');
  path.setAttribute('d', d);
  svg.appendChild(path);
  document.body.appendChild(svg);
  const pts: number[] = [];
  try {
    const len = path.getTotalLength();
    const n = Math.max(minPts, Math.min(320, Math.round(len / 3)));
    for (let i = 0; i < n; i++) {
      const q = path.getPointAtLength((i / n) * len);
      pts.push(q.x, q.y);
    }
  } finally {
    document.body.removeChild(svg);
  }
  return pts;
}

function skullBuild(): NormPoly[] {
  return SKULL_SUBPATHS.map((sp) => ({ pts: samplePathD(sp.d), closed: sp.closed }));
}

export const BUILTIN_SHAPES: { id: string; label: string; build(): NormPoly[] }[] = [
  {
    id: 'circle',
    label: 'Circle',
    build: () => [
      paramPoly((t) => [0.5 + 0.5 * Math.cos(t * TAU), 0.5 + 0.5 * Math.sin(t * TAU)], 96, true),
    ],
  },
  {
    id: 'star',
    label: 'Star',
    build: () => {
      const pts: number[] = [];
      for (let k = 0; k < 10; k++) {
        const r = k % 2 === 0 ? 0.5 : 0.215;
        const a = (k / 10) * TAU - Math.PI / 2;
        pts.push(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r);
      }
      return [{ pts, closed: true }];
    },
  },
  {
    id: 'wave',
    label: 'Wave / frequency',
    build: () => [
      paramPoly(
        (t) => [
          t,
          0.5 +
            0.2 * Math.sin(TAU * 1.5 * t + 0.9) +
            0.11 * Math.sin(TAU * 3.7 * t + 2.3) +
            0.055 * Math.sin(TAU * 8.3 * t + 5.1),
        ],
        280,
      ),
    ],
  },
  {
    id: 'heart',
    label: 'Heart',
    build: () => [
      paramPoly(
        (t) => {
          const a = t * TAU;
          const x = 16 * Math.sin(a) ** 3;
          const y = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a));
          return [x, y];
        },
        160,
        true,
      ),
    ],
  },
  {
    id: 'spiral',
    label: 'Spiral',
    build: () => [
      paramPoly(
        (t) => {
          const a = t * Math.PI * 5;
          const r = 0.03 + 0.47 * t;
          return [0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r];
        },
        320,
      ),
    ],
  },
  { id: 'skull', label: 'Skull', build: skullBuild },
];

export function buildBuiltinShape(id: string): NormalizedShape | null {
  const def = BUILTIN_SHAPES.find((b) => b.id === id);
  if (!def) return null;
  return normalizePolys(def.build(), def.id, def.label);
}

// ---------- SVG upload ----------

/** transform flat points by the element's CTM into the root user space */
function applyCtm(el: Element, pts: number[]) {
  const g = el as SVGGraphicsElement;
  const m = typeof g.getCTM === 'function' ? g.getCTM() : null;
  if (!m) return;
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i];
    const y = pts[i + 1];
    pts[i] = m.a * x + m.c * y + m.e;
    pts[i + 1] = m.b * x + m.d * y + m.f;
  }
}

/**
 * Parse an uploaded SVG document into normalized polylines. Handles path
 * (split into M-subpaths), polygon, polyline, circle, ellipse, rect, line.
 * Group/nested transforms are resolved through getCTM().
 */
export function shapeFromSvgString(svgText: string): NormalizedShape {
  const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml');
  const root = doc.querySelector('svg');
  if (!root) throw new Error('No <svg> element found in this file');
  if (doc.querySelector('parsererror')) throw new Error('This file is not valid XML');

  // move the tree into the live document so getTotalLength/getCTM work
  const host = document.createElement('div');
  host.style.position = 'absolute';
  host.style.left = '-9999px';
  host.style.top = '0';
  host.style.width = '0';
  host.style.height = '0';
  host.style.overflow = 'hidden';
  const live = document.importNode(root, true) as SVGSVGElement;
  host.appendChild(live);
  document.body.appendChild(host);

  const polys: NormPoly[] = [];
  try {
    const geom = live.querySelectorAll('path, polygon, polyline, circle, ellipse, rect, line');
    for (const el of Array.from(geom)) {
      if (el.tagName === 'path') {
        const d = el.getAttribute('d') ?? '';
        const chunks = d
          .split(/(?=[Mm])/)
          .map((c) => c.trim())
          .filter((c) => c.length > 1);
        for (const c of chunks) {
          const pts = samplePathD(c);
          applyCtm(el, pts);
          if (pts.length >= 6) polys.push({ pts, closed: /z\s*$/i.test(c) });
        }
      } else {
        const g = el as SVGGeometryElement;
        if (typeof g.getTotalLength !== 'function') continue;
        const len = g.getTotalLength();
        if (!isFinite(len) || len <= 0) continue;
        const n = Math.max(12, Math.min(320, Math.round(len / 3)));
        const pts: number[] = [];
        for (let i = 0; i < n; i++) {
          const q = g.getPointAtLength((i / n) * len);
          pts.push(q.x, q.y);
        }
        applyCtm(el, pts);
        const open = el.tagName === 'line' || el.tagName === 'polyline';
        if (pts.length >= 6) polys.push({ pts, closed: !open });
      }
    }
  } finally {
    document.body.removeChild(host);
  }

  if (!polys.length) throw new Error('No drawable outlines found in this SVG');
  return normalizePolys(polys.slice(0, 300), 'svg', 'Uploaded SVG');
}

// ---------- text -> contours ----------

/** binary marching squares with edge-midpoint sampling; returns flat polylines in grid coords */
function marchingSquares(g: Uint8Array, gw: number, gh: number): number[][] {
  const v = (x: number, y: number) =>
    x < 0 || y < 0 || x >= gw || y >= gh ? 0 : g[y * gw + x];
  const segs: number[] = [];
  for (let y = -1; y < gh; y++) {
    for (let x = -1; x < gw; x++) {
      const tl = v(x, y);
      const tr = v(x + 1, y);
      const br = v(x + 1, y + 1);
      const bl = v(x, y + 1);
      const code = tl | (tr << 1) | (br << 2) | (bl << 3);
      if (code === 0 || code === 15) continue;
      const mx = x + 0.5;
      const my = y + 0.5;
      const top: [number, number] = [mx, y];
      const bottom: [number, number] = [mx, y + 1];
      const left: [number, number] = [x, my];
      const right: [number, number] = [x + 1, my];
      const add = (a: [number, number], b: [number, number]) => segs.push(a[0], a[1], b[0], b[1]);
      switch (code) {
        case 1: add(left, top); break;
        case 2: add(top, right); break;
        case 3: add(left, right); break;
        case 4: add(right, bottom); break;
        case 5: add(left, top); add(right, bottom); break;
        case 6: add(top, bottom); break;
        case 7: add(left, bottom); break;
        case 8: add(bottom, left); break;
        case 9: add(top, bottom); break;
        case 10: add(top, right); add(bottom, left); break;
        case 11: add(right, bottom); break;
        case 12: add(right, left); break;
        case 13: add(top, right); break;
        case 14: add(left, top); break;
      }
    }
  }
  return chainSegments(segs);
}

/** join marching-squares segments into connected polylines */
function chainSegments(segs: number[]): number[][] {
  type P = [number, number];
  const key = (p: P) => `${Math.round(p[0] * 2) / 2},${Math.round(p[1] * 2) / 2}`;
  const list: { a: P; b: P; used: boolean }[] = [];
  const map = new Map<string, number[]>();
  for (let i = 0; i < segs.length; i += 4) {
    const a: P = [segs[i], segs[i + 1]];
    const b: P = [segs[i + 2], segs[i + 3]];
    const idx = list.length;
    list.push({ a, b, used: false });
    for (const p of [a, b]) {
      const k = key(p);
      const arr = map.get(k);
      if (arr) arr.push(idx);
      else map.set(k, [idx]);
    }
  }
  const other = (from: P, i: number): P => {
    const s = list[i];
    return key(s.a) === key(from) ? s.b : s.a;
  };
  const lines: number[][] = [];
  for (let i = 0; i < list.length; i++) {
    if (list[i].used) continue;
    list[i].used = true;
    const line: number[] = [list[i].a[0], list[i].a[1], list[i].b[0], list[i].b[1]];
    for (let dir = 0; dir < 2; dir++) {
      let cur: P = dir === 0 ? list[i].b : list[i].a;
      for (;;) {
        const cands = (map.get(key(cur)) ?? []).filter((j) => !list[j].used);
        if (!cands.length) break;
        const j = cands[0];
        list[j].used = true;
        cur = other(cur, j);
        if (dir === 0) line.push(cur[0], cur[1]);
        else line.unshift(cur[0], cur[1]);
      }
    }
    if (line.length >= 8) lines.push(line);
  }
  return lines;
}

/** Chaikin corner-cutting smoothing on a flat polyline (treated as closed) */
function chaikin(pts: number[], closed = true): number[] {
  const n = pts.length / 2;
  if (n < 3) return pts;
  const out: number[] = [];
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n;
    const x1 = pts[i * 2];
    const y1 = pts[i * 2 + 1];
    const x2 = pts[j * 2];
    const y2 = pts[j * 2 + 1];
    out.push(x1 * 0.75 + x2 * 0.25, y1 * 0.75 + y2 * 0.25);
    out.push(x1 * 0.25 + x2 * 0.75, y1 * 0.25 + y2 * 0.75);
  }
  return out;
}

export function shapeFromText(text: string): NormalizedShape {
  const str = (text ?? '').trim() || 'MONO';
  const cw = 680;
  const ch = 240;
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 150px Arial, "Helvetica Neue", sans-serif';
  const w0 = ctx.measureText(str).width;
  if (w0 > cw - 40) {
    const size = Math.max(44, Math.floor((150 * (cw - 40)) / w0));
    ctx.font = `900 ${size}px Arial, "Helvetica Neue", sans-serif`;
  }
  ctx.fillText(str, cw / 2, ch / 2 + 8);

  const img = ctx.getImageData(0, 0, cw, ch).data;
  const cell = 3;
  const gw = Math.floor(cw / cell);
  const gh = Math.floor(ch / cell);
  const grid = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      const px = gx * cell + 1;
      const py = gy * cell + 1;
      grid[gy * gw + gx] = img[(py * cw + px) * 4 + 3] > 110 ? 1 : 0;
    }
  }

  const polys: NormPoly[] = [];
  for (const line of marchingSquares(grid, gw, gh)) {
    const sm = chaikin(chaikin(line));
    if (sm.length >= 6) polys.push({ pts: sm, closed: true });
  }
  if (!polys.length) throw new Error('Could not trace outlines from that text');
  return normalizePolys(polys, 'text', `Text "${str}"`);
}

// ---------- normalization ----------

/** fit all polylines into the unit square, aspect preserved, centered */
export function normalizePolys(polys: NormPoly[], id: string, label: string): NormalizedShape {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of polys) {
    for (let i = 0; i < p.pts.length; i += 2) {
      if (p.pts[i] < x0) x0 = p.pts[i];
      if (p.pts[i] > x1) x1 = p.pts[i];
      if (p.pts[i + 1] < y0) y0 = p.pts[i + 1];
      if (p.pts[i + 1] > y1) y1 = p.pts[i + 1];
    }
  }
  const bw = x1 - x0 || 1;
  const bh = y1 - y0 || 1;
  const k = 1 / Math.max(bw, bh);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const out: NormPoly[] = [];
  for (const p of polys) {
    const pts: number[] = [];
    for (let i = 0; i < p.pts.length; i += 2) {
      pts.push((p.pts[i] - cx) * k + 0.5, (p.pts[i + 1] - cy) * k + 0.5);
    }
    out.push({ pts, closed: p.closed });
  }
  return { id, label, polys: out };
}

// ---------- canvas-space adapter ----------

/** resample a flat polyline at (roughly) uniform arc-length steps */
function resampleByLength(pts: number[], step: number, closed: boolean): number[] {
  const n = pts.length / 2;
  if (n < 2) return pts.slice();
  const segs: number[] = [];
  const segCount = closed ? n : n - 1;
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const j = (i + 1) % n;
    const dx = pts[j * 2] - pts[i * 2];
    const dy = pts[j * 2 + 1] - pts[i * 2 + 1];
    const d = Math.hypot(dx, dy);
    segs.push(d);
    total += d;
  }
  const out: number[] = [];
  const count = Math.max(closed ? 3 : 2, Math.round(total / step));
  const stride = total / count;
  let target = 0;
  let acc = 0;
  let i = 0;
  for (let k = 0; k <= count; k++) {
    target = k * stride;
    while (i < segCount - 1 && acc + segs[i] < target) {
      acc += segs[i];
      i++;
    }
    const segLen = segs[i] || 1;
    const f = Math.min(1, Math.max(0, (target - acc) / segLen));
    const j = (i + 1) % n;
    out.push(
      pts[i * 2] + (pts[j * 2] - pts[i * 2]) * f,
      pts[i * 2 + 1] + (pts[j * 2 + 1] - pts[i * 2 + 1]) * f,
    );
  }
  return out;
}

/**
 * Build the canvas-space ShapeTarget: scaled polylines, tangents, a spatial
 * hash for nearest-point queries and a rasterized inside/outside mask.
 */
export function toCanvasShape(norm: NormalizedShape, w: number, h: number): ShapeTarget {
  const minDim = Math.min(w, h);
  const k = minDim * 0.82;
  const ox = (w - k) / 2;
  const oy = (h - k) / 2;
  const step = Math.max(4, minDim / 150);

  const polys: { pts: ShapePt[]; closed: boolean }[] = [];
  const all: ShapePt[] = [];

  for (const np of norm.polys) {
    const raw: number[] = [];
    for (let i = 0; i < np.pts.length; i += 2) {
      raw.push(ox + np.pts[i] * k, oy + np.pts[i + 1] * k);
    }
    const rs = resampleByLength(raw, step, np.closed);
    const cp: ShapePt[] = [];
    for (let i = 0; i < rs.length; i += 2) cp.push({ x: rs[i], y: rs[i + 1], tx: 1, ty: 0 });
    const m = cp.length;
    for (let i = 0; i < m; i++) {
      const a = np.closed ? cp[(i - 1 + m) % m] : cp[Math.max(0, i - 1)];
      const b = np.closed ? cp[(i + 1) % m] : cp[Math.min(m - 1, i + 1)];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      cp[i].tx = dx / d;
      cp[i].ty = dy / d;
    }
    if (cp.length >= 2) {
      polys.push({ pts: cp, closed: np.closed });
      for (const p of cp) all.push(p);
    }
  }

  // ---- spatial hash for nearest() ----
  const cell = Math.max(32, minDim / 12);
  const bcw = Math.max(1, Math.ceil(w / cell));
  const bch = Math.max(1, Math.ceil(h / cell));
  const buckets: number[][] = new Array(bcw * bch);
  for (let i = 0; i < all.length; i++) {
    const bx = Math.min(bcw - 1, Math.max(0, (all[i].x / cell) | 0));
    const by = Math.min(bch - 1, Math.max(0, (all[i].y / cell) | 0));
    const bi = by * bcw + bx;
    (buckets[bi] ?? (buckets[bi] = [])).push(i);
  }

  const nearest = (x: number, y: number, maxCells = 6): NearHit | null => {
    if (!all.length) return null;
    const bx0 = Math.min(bcw - 1, Math.max(0, (x / cell) | 0));
    const by0 = Math.min(bch - 1, Math.max(0, (y / cell) | 0));
    const rMax = Math.min(Math.max(bcw, bch), maxCells);
    let best = -1;
    let bestD2 = Infinity;
    for (let r = 0; r <= rMax; r++) {
      const x0 = bx0 - r;
      const x1 = bx0 + r;
      const y0 = by0 - r;
      const y1 = by0 + r;
      for (let by = y0; by <= y1; by++) {
        for (let bx = x0; bx <= x1; bx++) {
          // only the perimeter of the ring (inner cells were scanned already)
          if (r > 0 && bx > x0 && bx < x1 && by > y0 && by < y1) continue;
          if (bx < 0 || by < 0 || bx >= bcw || by >= bch) continue;
          const bucket = buckets[by * bcw + bx];
          if (!bucket) continue;
          for (const i of bucket) {
            const p = all[i];
            const dx = p.x - x;
            const dy = p.y - y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              bestD2 = d2;
              best = i;
            }
          }
        }
      }
      // nothing can beat the current best from farther rings
      if (best >= 0 && bestD2 <= (r * cell) * (r * cell)) break;
    }
    if (best < 0) return null;
    const p = all[best];
    return { px: p.x, py: p.y, tx: p.tx, ty: p.ty, d2: bestD2 };
  };

  // ---- rasterized inside/outside mask ----
  let mask: Uint8Array | null = null;
  let mw = 0;
  let mh = 0;
  try {
    mw = 200;
    mh = Math.max(4, Math.round((mw * h) / w));
    const mc = document.createElement('canvas');
    mc.width = mw;
    mc.height = mh;
    const mctx = mc.getContext('2d', { willReadFrequently: true })!;
    const sx = mw / w;
    const sy = mh / h;
    mctx.setTransform(sx, 0, 0, sy, 0, 0);
    const trace = (poly: { pts: ShapePt[] }, close: boolean) => {
      mctx.moveTo(poly.pts[0].x, poly.pts[0].y);
      for (let i = 1; i < poly.pts.length; i++) mctx.lineTo(poly.pts[i].x, poly.pts[i].y);
      if (close) mctx.closePath();
    };
    const closedPolys = polys.filter((p) => p.closed);
    if (closedPolys.length) {
      mctx.beginPath();
      for (const p of closedPolys) trace(p, true);
      mctx.fill('evenodd');
    }
    // stroke everything so open lines (wave, spiral) get a thin inside band
    mctx.beginPath();
    for (const p of polys) trace(p, false);
    mctx.lineWidth = 1.6;
    mctx.strokeStyle = '#fff';
    mctx.stroke();
    const data = mctx.getImageData(0, 0, mw, mh).data;
    mask = new Uint8Array(mw * mh);
    for (let i = 0; i < mask.length; i++) mask[i] = data[i * 4 + 3] > 100 ? 1 : 0;
  } catch {
    mask = null;
  }

  const inside = (x: number, y: number): boolean => {
    if (!mask) return false;
    const gx = Math.round((x / w) * mw - 0.5);
    const gy = Math.round((y / h) * mh - 0.5);
    if (gx < 0 || gy < 0 || gx >= mw || gy >= mh) return false;
    return mask[gy * mw + gx] === 1;
  };

  return {
    id: norm.id,
    label: norm.label,
    polys,
    pts: all,
    nearest,
    inside,
    hasMask: mask !== null,
  };
}

// ---------- guide overlay ----------

/** dashed preview outline; drawn straight to the context, never exported */
export function drawGuideOutline(s: p5, shape: ShapeTarget, ink: string) {
  const ctx = s.drawingContext as CanvasRenderingContext2D;
  ctx.save();
  ctx.strokeStyle = withAlpha(ink, 0.42);
  ctx.lineWidth = 1;
  ctx.setLineDash([5, 7]);
  ctx.beginPath();
  for (const poly of shape.polys) {
    const pts = poly.pts;
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    if (poly.closed) ctx.closePath();
  }
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
}

/** the same outline geometry as a 2D Path2D (for the clip mask) */
export function traceToPath2D(shape: ShapeTarget): Path2D {
  const path = new Path2D();
  for (const poly of shape.polys) {
    const pts = poly.pts;
    path.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) path.lineTo(pts[i].x, pts[i].y);
    if (poly.closed) path.closePath();
  }
  return path;
}
