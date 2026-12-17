// ---------------------------------------------------------------------------
// PLOT GEOMETRY: polylines for pen plotters and vector export, shared by
// every tool that draws lines (Pendula, Platen, and any tool that wants a
// plotter-ready SVG). Units are whatever the caller uses (px or mm).
//
//   toSvg()          layered SVG (Inkscape layers, one per pen)
//   optimize()       simplify, join, drop specks, order to cut pen-up travel
//   svgToPaths()     any SVG -> polylines, transforms and curves flattened
//   toGcode()        plain G-code for GRBL-style pen plotters
// ---------------------------------------------------------------------------
export type Pt = [number, number];
export type Path = Pt[];

export interface PlotLayer { name: string; color: string; paths: Path[]; width?: number }
export interface PlotDoc {
  width: number;
  height: number;
  unit: 'px' | 'mm';
  layers: PlotLayer[];
  background?: string | null;
  strokeWidth: number;
  title?: string;
}

const f = (n: number) => (Math.round(n * 100) / 100).toString();

export function pathD(p: Path): string {
  if (p.length < 2) return '';
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 1; i < p.length; i++) d += `L${f(p[i][0])} ${f(p[i][1])}`;
  return d;
}

export function toSvg(doc: PlotDoc): string {
  const { width: w, height: h, unit } = doc;
  const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c]!);
  const head = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${f(w)}${unit === 'mm' ? 'mm' : ''}" height="${f(h)}${unit === 'mm' ? 'mm' : ''}" viewBox="0 0 ${f(w)} ${f(h)}">
${doc.title ? `<title>${esc(doc.title)}</title>\n` : ''}`;
  const bg = doc.background ? `<rect width="100%" height="100%" fill="${doc.background}"/>\n` : '';
  const layers = doc.layers
    .filter((l) => l.paths.length)
    .map((l, i) => {
      // one <path> per polyline keeps plotter software (vpype, Inkscape AxiDraw) happy with ordering
      const body = l.paths.map((p) => `<path d="${pathD(p)}"/>`).join('\n');
      return `<g inkscape:groupmode="layer" inkscape:label="${i + 1} ${esc(l.name)}" id="layer${i + 1}" fill="none" stroke="${l.color}" stroke-width="${f(l.width ?? doc.strokeWidth)}" stroke-linecap="round" stroke-linejoin="round">\n${body}\n</g>`;
    })
    .join('\n');
  return `${head}${bg}${layers}\n</svg>\n`;
}

// ---------- measuring ----------
const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function pathLength(p: Path): number {
  let s = 0;
  for (let i = 1; i < p.length; i++) s += dist(p[i - 1], p[i]);
  return s;
}

export interface PlotStats { paths: number; points: number; draw: number; travel: number }

export function stats(paths: Path[], start: Pt = [0, 0]): PlotStats {
  let draw = 0, travel = 0, points = 0;
  let at = start;
  for (const p of paths) {
    if (!p.length) continue;
    travel += dist(at, p[0]);
    draw += pathLength(p);
    points += p.length;
    at = p[p.length - 1];
  }
  return { paths: paths.length, points, draw, travel };
}

// ---------- cleaning ----------
/** Ramer-Douglas-Peucker, iterative */
export function simplify(p: Path, tol: number): Path {
  if (tol <= 0 || p.length < 3) return p;
  const keep = new Uint8Array(p.length);
  keep[0] = keep[p.length - 1] = 1;
  const stack: [number, number][] = [[0, p.length - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = p[a], [bx, by] = p[b];
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1e-12;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = p[i];
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      const qx = ax + t * dx - px, qy = ay + t * dy - py;
      const d = qx * qx + qy * qy;
      if (d > best) { best = d; bi = i; }
    }
    if (best > t2) {
      keep[bi] = 1;
      stack.push([a, bi], [bi, b]);
    }
  }
  return p.filter((_, i) => keep[i]);
}

/** spatial hash of path endpoints for fast nearest lookups */
class EndGrid {
  private cells = new Map<string, number[]>();
  constructor(private size: number) {}
  private key(x: number, y: number) { return `${Math.floor(x / this.size)},${Math.floor(y / this.size)}`; }
  add(i: number, pt: Pt) {
    const k = this.key(pt[0], pt[1]);
    const c = this.cells.get(k);
    if (c) c.push(i); else this.cells.set(k, [i]);
  }
  /** candidate ids within `rings` cells of pt */
  near(pt: Pt, rings: number): number[] {
    const cx = Math.floor(pt[0] / this.size), cy = Math.floor(pt[1] / this.size);
    const out: number[] = [];
    for (let y = cy - rings; y <= cy + rings; y++) {
      for (let x = cx - rings; x <= cx + rings; x++) {
        const c = this.cells.get(`${x},${y}`);
        if (c) out.push(...c);
      }
    }
    return out;
  }
}

/**
 * Greedy nearest-neighbour ordering; a path may be drawn backwards. With a
 * spatial grid this stays fast for tens of thousands of paths.
 */
export function orderPaths(paths: Path[], start: Pt = [0, 0], reverse = true): Path[] {
  const n = paths.length;
  if (n < 2) return paths.slice();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of paths) for (const q of [p[0], p[p.length - 1]]) {
    if (q[0] < minX) minX = q[0]; if (q[0] > maxX) maxX = q[0];
    if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1];
  }
  const span = Math.max(maxX - minX, maxY - minY, 1e-6);
  const cell = span / Math.max(4, Math.sqrt(n));
  const grid = new EndGrid(cell);
  paths.forEach((p, i) => { grid.add(i, p[0]); if (reverse) grid.add(i, p[p.length - 1]); });
  const used = new Uint8Array(n);
  const out: Path[] = [];
  let at = start;
  let left = n;
  const maxRings = Math.ceil(span / cell) + 2;
  while (left) {
    let best = -1, bestD = Infinity, flip = false;
    for (let r = 1; r <= maxRings; r *= 2) {
      best = -1; bestD = Infinity;
      for (const i of grid.near(at, r)) {
        if (used[i]) continue;
        const p = paths[i];
        const d0 = dist(at, p[0]);
        if (d0 < bestD) { bestD = d0; best = i; flip = false; }
        if (reverse) {
          const d1 = dist(at, p[p.length - 1]);
          if (d1 < bestD) { bestD = d1; best = i; flip = true; }
        }
      }
      // every endpoint within r cells' distance was searched, so this hit is the nearest
      if (best >= 0 && bestD <= r * cell) break;
    }
    if (best < 0) {
      // fall back to a linear scan (sparse leftovers)
      for (let i = 0; i < n; i++) {
        if (used[i]) continue;
        const p = paths[i];
        const d0 = dist(at, p[0]);
        if (d0 < bestD) { bestD = d0; best = i; flip = false; }
        if (reverse) { const d1 = dist(at, p[p.length - 1]); if (d1 < bestD) { bestD = d1; best = i; flip = true; } }
      }
    }
    used[best] = 1;
    left--;
    const p = flip ? paths[best].slice().reverse() : paths[best];
    out.push(p);
    at = p[p.length - 1];
  }
  return out;
}

/** join consecutive paths whose ends meet within tol (run after ordering) */
export function joinPaths(paths: Path[], tol: number): Path[] {
  if (tol <= 0 || !paths.length) return paths;
  const out: Path[] = [paths[0].slice()];
  for (let i = 1; i < paths.length; i++) {
    const last = out[out.length - 1];
    const p = paths[i];
    if (dist(last[last.length - 1], p[0]) <= tol) {
      for (let k = 1; k < p.length; k++) last.push(p[k]);
    } else out.push(p.slice());
  }
  return out;
}

export interface OptimizeOpts { simplify: number; join: number; minLength: number; order: boolean; start?: Pt }

export function optimize(paths: Path[], o: OptimizeOpts): Path[] {
  let ps = paths.filter((p) => p.length >= 2);
  if (o.simplify > 0) ps = ps.map((p) => simplify(p, o.simplify));
  if (o.minLength > 0) ps = ps.filter((p) => pathLength(p) >= o.minLength);
  if (o.order) ps = orderPaths(ps, o.start ?? [0, 0]);
  if (o.join > 0) ps = joinPaths(ps, o.join);
  return ps;
}

// ---------- transforms ----------
export function bounds(paths: Path[]): { x: number; y: number; w: number; h: number } | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of paths) for (const [x, y] of p) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  return Number.isFinite(minX) ? { x: minX, y: minY, w: maxX - minX, h: maxY - minY } : null;
}

export function mapPaths(paths: Path[], fn: (p: Pt) => Pt): Path[] {
  return paths.map((p) => p.map(fn));
}

/** keep the parts of each polyline inside a rectangle (Liang-Barsky per segment) */
export function clipToRect(paths: Path[], x0: number, y0: number, x1: number, y1: number): Path[] {
  const out: Path[] = [];
  for (const p of paths) {
    let cur: Path | null = null;
    for (let i = 1; i < p.length; i++) {
      const [ax, ay] = p[i - 1], [bx, by] = p[i];
      const dx = bx - ax, dy = by - ay;
      let t0 = 0, t1 = 1, ok = true;
      for (const [pp, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dy, ay - y0], [dy, y1 - ay]] as const) {
        if (pp === 0) { if (q < 0) { ok = false; break; } continue; }
        const r = q / pp;
        if (pp < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; }
        else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
      }
      if (!ok) { if (cur) { out.push(cur); cur = null; } continue; }
      const s: Pt = [ax + dx * t0, ay + dy * t0];
      const e: Pt = [ax + dx * t1, ay + dy * t1];
      if (!cur) cur = [s];
      cur.push(e);
      if (t1 < 1) { out.push(cur); cur = null; }
    }
    if (cur && cur.length > 1) out.push(cur);
  }
  return out;
}

// ---------- SVG import ----------
export interface ImportedLayer { color: string; paths: Path[] }

/**
 * Flatten every visible shape of an SVG document into polylines, grouped by
 * stroke (or fill) colour. Curves are sampled every `step` user units.
 * Uses the browser's own geometry (getPointAtLength + getCTM), so every
 * shape type and transform SVG supports is handled.
 */
export function svgToPaths(text: string, step?: number): { width: number; height: number; layers: ImportedLayer[] } {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const src = doc.documentElement;
  if (src.nodeName.toLowerCase() !== 'svg') throw new Error('Not an SVG file');
  // scripts never run: DOMParser documents are inert, and we strip them anyway
  src.querySelectorAll('script, foreignObject').forEach((n) => n.remove());
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-99999px;top:0;width:0;height:0;overflow:hidden;opacity:0;pointer-events:none';
  const svg = document.importNode(src, true) as unknown as SVGSVGElement;
  host.appendChild(svg);
  document.body.appendChild(host);
  try {
    const vb = svg.viewBox?.baseVal;
    const width = vb && vb.width ? vb.width : parseFloat(svg.getAttribute('width') || '') || 1000;
    const height = vb && vb.height ? vb.height : parseFloat(svg.getAttribute('height') || '') || 1000;
    // curves are sampled finely relative to the drawing's size
    const stepLen = step ?? Math.max(width, height) / 1500;
    const root = svg.getScreenCTM()?.inverse();
    const vbx = vb && vb.width ? vb.x : 0, vby = vb && vb.width ? vb.y : 0;
    const byColor = new Map<string, Path[]>();
    const shapes = svg.querySelectorAll<SVGGeometryElement>('path, line, polyline, polygon, rect, circle, ellipse');
    shapes.forEach((el) => {
      if (el.closest('defs, clipPath, mask, symbol, marker, pattern')) return;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      const stroke = cs.stroke && cs.stroke !== 'none' ? cs.stroke : null;
      const fill = cs.fill && cs.fill !== 'none' ? cs.fill : null;
      const color = rgbToHex(stroke ?? fill ?? 'rgb(0,0,0)');
      const m = root && el.getScreenCTM() ? root.multiply(el.getScreenCTM()!) : el.getCTM();
      const total = el.getTotalLength();
      if (!(total > 0)) return;
      const tr = (x: number, y: number): Pt => (m ? [m.a * x + m.c * y + m.e - vbx, m.b * x + m.d * y + m.f - vby] : [x - vbx, y - vby]);
      const paths = sampleGeometry(el, total, stepLen, tr);
      const list = byColor.get(color) ?? [];
      list.push(...paths);
      byColor.set(color, list);
    });
    return { width, height, layers: [...byColor].map(([color, paths]) => ({ color, paths })) };
  } finally {
    host.remove();
  }
}

/** sample a geometry element; path subpaths (M commands) split into separate polylines */
function sampleGeometry(el: SVGGeometryElement, total: number, step: number, tr: (x: number, y: number) => Pt): Path[] {
  const tag = el.tagName.toLowerCase();
  // straight-edged shapes: exact vertices, no sampling
  if (tag === 'line') {
    const l = el as SVGLineElement;
    return [[tr(l.x1.baseVal.value, l.y1.baseVal.value), tr(l.x2.baseVal.value, l.y2.baseVal.value)]];
  }
  if (tag === 'polyline' || tag === 'polygon') {
    const pts = Array.from((el as SVGPolylineElement).points, (p) => tr(p.x, p.y));
    if (tag === 'polygon' && pts.length) pts.push(pts[0]);
    return pts.length > 1 ? [pts] : [];
  }
  if (tag === 'rect') {
    const r = el as SVGRectElement;
    const x = r.x.baseVal.value, y = r.y.baseVal.value, w = r.width.baseVal.value, h = r.height.baseVal.value;
    if (!r.rx.baseVal.value && !r.ry.baseVal.value) return [[tr(x, y), tr(x + w, y), tr(x + w, y + h), tr(x, y + h), tr(x, y)]];
  }
  if (tag === 'path') {
    const d = el.getAttribute('d') || '';
    // straight polylines (absolute M/L only, as every Resonance tool writes them): exact vertices
    if (/^[\sML\d.,eE+-]+$/.test(d)) {
      const out: Path[] = [];
      for (const sub of d.split('M').filter((x) => x.trim())) {
        const nums = sub.replace(/L/g, ' ').trim().split(/[\s,]+/).map(Number);
        const pts: Path = [];
        for (let i = 0; i + 1 < nums.length; i += 2) pts.push(tr(nums[i], nums[i + 1]));
        if (pts.length > 1) out.push(pts);
      }
      return out;
    }
    // split into subpaths so pen lifts between them; each sampled on its own
    const subs = d.split(/(?=[Mm])/).filter((s) => s.trim());
    if (subs.length > 1 && !/m/.test(d.slice(1))) {
      const out: Path[] = [];
      const ns = 'http://www.w3.org/2000/svg';
      const tmp = document.createElementNS(ns, 'path') as SVGPathElement;
      el.parentNode!.appendChild(tmp);
      for (const s of subs) {
        tmp.setAttribute('d', s);
        const len = tmp.getTotalLength();
        if (len > 0) out.push(walk(tmp, len, step, tr));
      }
      tmp.remove();
      return out;
    }
  }
  return [walk(el, total, step, tr)];
}

function walk(el: SVGGeometryElement, total: number, step: number, tr: (x: number, y: number) => Pt): Path {
  const n = Math.min(20000, Math.max(2, Math.ceil(total / step)));
  const out: Path = [];
  for (let i = 0; i <= n; i++) {
    const p = el.getPointAtLength((i / n) * total);
    out.push(tr(p.x, p.y));
  }
  return out;
}

function rgbToHex(c: string): string {
  const m = c.match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (!m) return c.startsWith('#') ? c.slice(0, 7).toUpperCase() : '#000000';
  return '#' + [m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, '0')).join('').toUpperCase();
}

// ---------- G-code ----------
export interface GcodeOpts { penUp: string; penDown: string; feed: number; travel: number; flipY?: number }

/** plain G-code in millimetres, one pen; flipY = page height turns SVG's y-down into machine y-up */
export function toGcode(paths: Path[], o: GcodeOpts): string {
  const y = (v: number) => (o.flipY ? o.flipY - v : v);
  const lines = ['; Resonance plot', 'G21 ; mm', 'G90 ; absolute', o.penUp];
  for (const p of paths) {
    if (p.length < 2) continue;
    lines.push(`G0 X${f(p[0][0])} Y${f(y(p[0][1]))} F${o.travel}`, o.penDown);
    for (let i = 1; i < p.length; i++) lines.push(`G1 X${f(p[i][0])} Y${f(y(p[i][1]))} F${o.feed}`);
    lines.push(o.penUp);
  }
  lines.push('G0 X0 Y0', 'M2');
  return lines.join('\n') + '\n';
}

// ---------- isolines (marching squares) ----------
/**
 * Contour lines of a scalar field at `level`, stitched into polylines.
 * `field` is w*h row-major; output is in field cell units (0..w-1, 0..h-1).
 */
export function isolines(field: Float32Array, w: number, h: number, level: number): Path[] {
  const at = (x: number, y: number) => field[y * w + x];
  // edge keys: horizontal edge from (x,y) is 2*(y*w+x), vertical edge from (x,y) is +1
  const pos = new Map<number, Pt>();
  const segA: number[] = [];
  const segB: number[] = [];
  const edgePt = (key: number): Pt => {
    let p = pos.get(key);
    if (p) return p;
    const i = key >> 1;
    const x = i % w, y = (i / w) | 0;
    if ((key & 1) === 0) {
      const a = at(x, y), b = at(x + 1, y);
      const t = a === b ? 0.5 : (level - a) / (b - a);
      p = [x + t, y];
    } else {
      const a = at(x, y), b = at(x, y + 1);
      const t = a === b ? 0.5 : (level - a) / (b - a);
      p = [x, y + t];
    }
    pos.set(key, p);
    return p;
  };
  const top = (x: number, y: number) => 2 * (y * w + x);
  const bottom = (x: number, y: number) => 2 * ((y + 1) * w + x);
  const left = (x: number, y: number) => 2 * (y * w + x) + 1;
  const right = (x: number, y: number) => 2 * (y * w + x + 1) + 1;
  const seg = (a: number, b: number) => { segA.push(a); segB.push(b); edgePt(a); edgePt(b); };
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const tl = at(x, y) > level ? 8 : 0;
      const tr = at(x + 1, y) > level ? 4 : 0;
      const br = at(x + 1, y + 1) > level ? 2 : 0;
      const bl = at(x, y + 1) > level ? 1 : 0;
      const c = tl | tr | br | bl;
      if (c === 0 || c === 15) continue;
      const T = top(x, y), B = bottom(x, y), L = left(x, y), R = right(x, y);
      switch (c) {
        case 1: case 14: seg(L, B); break;
        case 2: case 13: seg(B, R); break;
        case 3: case 12: seg(L, R); break;
        case 4: case 11: seg(T, R); break;
        case 6: case 9: seg(T, B); break;
        case 7: case 8: seg(L, T); break;
        case 5: case 10: {
          const centre = (at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1)) / 4 > level;
          if ((c === 5) === centre) { seg(L, T); seg(B, R); } else { seg(L, B); seg(T, R); }
          break;
        }
      }
    }
  }
  // stitch segments that share an edge point
  const adj = new Map<number, number[]>();
  const link = (k: number, s: number) => { const l = adj.get(k); if (l) l.push(s); else adj.set(k, [s]); };
  for (let s = 0; s < segA.length; s++) { link(segA[s], s); link(segB[s], s); }
  const used = new Uint8Array(segA.length);
  const out: Path[] = [];
  const extend = (chain: number[], from: number) => {
    let k = from;
    for (;;) {
      const next = (adj.get(k) ?? []).find((s) => !used[s]);
      if (next === undefined) return;
      used[next] = 1;
      k = segA[next] === k ? segB[next] : segA[next];
      chain.push(k);
    }
  };
  for (let s = 0; s < segA.length; s++) {
    if (used[s]) continue;
    used[s] = 1;
    const fwd = [segA[s], segB[s]];
    extend(fwd, segB[s]);
    const back: number[] = [];
    extend(back, segA[s]);
    const keys = [...back.reverse(), ...fwd];
    out.push(keys.map((k) => pos.get(k)!));
  }
  return out;
}

// ---------- paper ----------
export interface Paper { id: string; name: string; w: number; h: number }
/** portrait sizes in mm; tools rotate for landscape */
export const PAPERS: Paper[] = [
  { id: 'a5', name: 'A5', w: 148, h: 210 },
  { id: 'a4', name: 'A4', w: 210, h: 297 },
  { id: 'a3', name: 'A3', w: 297, h: 420 },
  { id: 'letter', name: 'US Letter', w: 215.9, h: 279.4 },
  { id: '9x12', name: '9×12 in', w: 228.6, h: 304.8 },
  { id: '11x14', name: '11×14 in', w: 279.4, h: 355.6 },
  { id: 'sq200', name: 'Square 200', w: 200, h: 200 },
];
export const getPaper = (id: string) => PAPERS.find((p) => p.id === id) ?? PAPERS[1];

/** scale and centre paths into a w×h box with a margin, keeping proportions */
export function fitPaths(paths: Path[], w: number, h: number, margin: number): Path[] {
  const b = bounds(paths);
  if (!b) return paths;
  const k = Math.min((w - 2 * margin) / Math.max(b.w, 1e-9), (h - 2 * margin) / Math.max(b.h, 1e-9));
  const ox = (w - b.w * k) / 2 - b.x * k;
  const oy = (h - b.h * k) / 2 - b.y * k;
  return mapPaths(paths, ([x, y]) => [x * k + ox, y * k + oy]);
}
