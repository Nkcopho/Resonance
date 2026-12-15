// ---------------------------------------------------------------------------
// Facet engine. The world is 1000 units wide; points live there. Seeding and
// the Delaunay triangulation are redone only when the recipe changes; Lloyd
// relaxation runs one pass per frame so you can watch the cells settle.
// A photo (optional) sets colour and, through its darkness, point density.
// ---------------------------------------------------------------------------
import { Delaunay } from 'd3-delaunay';
import { getPalette } from '../../shared/palettes';
import { fxPalette, makeRamp, type Ramp } from '../../shared/colour';
import { fbm2, noise2, rng } from '../../shared/random';
import { darkness } from '../../shared/image';
import type { Path, Pt } from '../../shared/plot';
import { FRAME_RATIO, type Settings } from './state';

export interface FacetEngine {
  set(s: Settings): void;
  setImage(img: ImageData | null): void;
  /** scatter and relax again from the start */
  restart(): void;
  canvas(): HTMLCanvasElement;
  info(): { points: number; relaxing: boolean; pass: number; w: number; h: number };
  renderAt(w: number, h: number): HTMLCanvasElement;
  /** pen paths in world units (1000 wide) */
  plotPaths(): Path[];
  /** filled vector art */
  vectorSvg(): string;
  destroy(): void;
}

const WW = 1000;
const hex = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mixRgb = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const css = (c: number[]) => `rgb(${c[0]},${c[1]},${c[2]})`;

export function createEngine(host: HTMLElement): FacetEngine {
  const canvas = document.createElement('canvas');
  host.appendChild(canvas);
  const ctx = canvas.getContext('2d')!;
  let s: Settings | null = null;
  let img: ImageData | null = null;
  let dens: { d: Float32Array; w: number; h: number } | null = null;
  let WH = 700;
  let pts = new Float64Array(0);
  let del: Delaunay<number> | null = null;
  let relaxLeft = 0, pass = 0;
  let seedKey = '';
  let cellColours: string[] = [];
  let colourKey = '';
  let raf = 0, dirty = true;
  /** seconds, for palette spin */
  let fxTime = 0;
  let fxRamp: Ramp | null = null;
  let lastAspect = 0;

  const size = () => {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
    if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; dirty = true; }
    return dpr;
  };

  const aspect = () => {
    if (!s) return 1;
    const r = FRAME_RATIO[s.frame];
    if (r) return r;
    if (img) return img.width / img.height;
    return canvas.clientWidth && canvas.clientHeight ? canvas.clientWidth / canvas.clientHeight : 1.4;
  };

  /** density 0..1 at a world point (1 everywhere without a photo) */
  const densAt = (x: number, y: number) => {
    if (!dens || !s) return 1;
    const gx = Math.min(dens.w - 1, Math.max(0, Math.floor((x / WW) * dens.w)));
    const gy = Math.min(dens.h - 1, Math.max(0, Math.floor((y / WH) * dens.h)));
    return dens.d[gy * dens.w + gx];
  };
  const accept = (x: number, y: number, r: () => number) => {
    if (!dens || !s || s.weight <= 0) return true;
    const p = 1 - s.weight + s.weight * densAt(x, y);
    return r() < Math.max(0.015, p);
  };

  function scatter() {
    if (!s) return;
    WH = WW / aspect();
    const r = rng(s.seed);
    const out: number[] = [];
    const n = s.count;
    const push = (x: number, y: number) => { if (x >= 0 && x <= WW && y >= 0 && y <= WH) out.push(x, y); };
    if (s.layout === 'grid' || s.layout === 'hex') {
      const step = Math.sqrt((WW * WH) / n);
      const hx = s.layout === 'hex';
      const dy = hx ? step * 0.866 : step;
      let row = 0;
      for (let y = dy / 2; y < WH; y += dy, row++) {
        for (let x = (hx && row % 2 ? step : step / 2); x < WW; x += step) push(x + (r() - 0.5) * step * 0.04, y + (r() - 0.5) * step * 0.04);
      }
    } else if (s.layout === 'spiral') {
      const R = Math.hypot(WW, WH) / 2;
      const total = Math.round(n * (Math.PI * R * R) / (WW * WH));
      const ga = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < total; i++) {
        const rr = R * Math.sqrt((i + 0.5) / total), a = i * ga;
        push(WW / 2 + Math.cos(a) * rr, WH / 2 + Math.sin(a) * rr);
      }
    } else if (s.layout === 'cluster') {
      const k = 5 + Math.floor(n / 180);
      const centres = Array.from({ length: k }, () => [r() * WW, r() * WH, 20 + r() * 90]);
      let guard = 0;
      while (out.length / 2 < n && guard++ < n * 40) {
        if (r() < 0.12) { const x = r() * WW, y = r() * WH; if (accept(x, y, r)) push(x, y); continue; }
        const c = centres[Math.floor(r() * k)];
        const a = r() * Math.PI * 2, d = Math.sqrt(-2 * Math.log(r() + 1e-9)) * c[2];
        const x = c[0] + Math.cos(a) * d, y = c[1] + Math.sin(a) * d;
        if (accept(x, y, r)) push(x, y);
      }
    } else if (s.layout === 'poisson') {
      // dart throwing on a grid: no two points closer than rad
      const rad = Math.sqrt((WW * WH) / n) * 0.75;
      const cs = rad / Math.SQRT2;
      const gw = Math.ceil(WW / cs) + 1, gh = Math.ceil(WH / cs) + 1;
      const grid = new Int32Array(gw * gh).fill(-1);
      let misses = 0;
      while (out.length / 2 < n && misses < 4000) {
        const x = r() * WW, y = r() * WH;
        const lr = dens && s.weight > 0 ? rad * (1.6 - 1.2 * s.weight * densAt(x, y)) : rad;
        const gx = Math.floor(x / cs), gy = Math.floor(y / cs);
        let ok = true;
        const reach = Math.ceil(lr / cs) + 1;
        for (let j = Math.max(0, gy - reach); ok && j <= Math.min(gh - 1, gy + reach); j++) {
          for (let i = Math.max(0, gx - reach); i <= Math.min(gw - 1, gx + reach); i++) {
            const q = grid[j * gw + i];
            if (q >= 0 && (out[q * 2] - x) ** 2 + (out[q * 2 + 1] - y) ** 2 < lr * lr) { ok = false; break; }
          }
        }
        if (!ok) { misses++; continue; }
        misses = 0;
        grid[gy * gw + gx] = out.length / 2;
        out.push(x, y);
      }
    } else {
      let guard = 0;
      while (out.length / 2 < n && guard++ < n * 80) {
        const x = r() * WW, y = r() * WH;
        if (accept(x, y, r)) push(x, y);
      }
    }
    if (out.length < 6) out.push(10, 10, WW - 10, 20, WW / 2, WH - 10);
    pts = Float64Array.from(out);
    del = new Delaunay(pts);
    relaxLeft = s.relax;
    pass = 0;
    colourKey = '';
    lastAspect = aspect();
  }

  function lloyd() {
    if (!del || !s) return;
    const n = pts.length / 2;
    if (dens && s.weight > 0) {
      // weighted centroids over the density raster (Secord's stippling)
      const sx = new Float64Array(n), sy = new Float64Array(n), sw = new Float64Array(n);
      const { d, w, h } = dens;
      let hint = 0;
      for (let gy = 0; gy < h; gy++) {
        const y = ((gy + 0.5) / h) * WH;
        for (let gx = 0; gx < w; gx++) {
          const x = ((gx + 0.5) / w) * WW;
          const i = del.find(x, y, hint);
          hint = i;
          const wt = 1 - s.weight + s.weight * d[gy * w + gx] + 1e-4;
          sx[i] += x * wt; sy[i] += y * wt; sw[i] += wt;
        }
      }
      for (let i = 0; i < n; i++) if (sw[i] > 0) { pts[i * 2] = sx[i] / sw[i]; pts[i * 2 + 1] = sy[i] / sw[i]; }
    } else {
      const v = del.voronoi([0, 0, WW, WH]);
      for (let i = 0; i < n; i++) {
        const poly = v.cellPolygon(i);
        if (!poly) continue;
        let a = 0, cx = 0, cy = 0;
        for (let k = 0; k < poly.length - 1; k++) {
          const [x0, y0] = poly[k], [x1, y1] = poly[k + 1];
          const c = x0 * y1 - x1 * y0;
          a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
        }
        if (Math.abs(a) > 1e-9) { pts[i * 2] = cx / (3 * a); pts[i * 2 + 1] = cy / (3 * a); }
      }
    }
    del.update();
    colourKey = '';
  }

  const drift = (t: number) => {
    if (!del || !s) return;
    const n = pts.length / 2;
    const nz = noiseFor(s.seed);
    const sp = s.drift * 0.9;
    for (let i = 0; i < n; i++) {
      const x = pts[i * 2], y = pts[i * 2 + 1];
      const a = nz(x * 0.004 + t * 0.05, y * 0.004 - t * 0.04) * Math.PI * 2;
      let nx = x + Math.cos(a) * sp, ny = y + Math.sin(a) * sp;
      if (nx < 0 || nx > WW) nx = Math.min(WW, Math.max(0, x - Math.cos(a) * sp));
      if (ny < 0 || ny > WH) ny = Math.min(WH, Math.max(0, y - Math.sin(a) * sp));
      pts[i * 2] = nx; pts[i * 2 + 1] = ny;
    }
    del.update();
    colourKey = '';
  };
  let nzSeed = -1, nzFn: (x: number, y: number) => number = () => 0;
  const noiseFor = (seed: number) => { if (seed !== nzSeed) { nzSeed = seed; nzFn = noise2(seed + 99); } return nzFn; };

  /** colour of a point: the photo under it, or a place on the palette ramp */
  function colourAt(fieldFn: (x: number, y: number) => number, ramp: number[][], accent: number[], x: number, y: number, i: number, smooth = false): string {
    return css(shaded(baseColour(fieldFn, ramp, accent, x, y, i, smooth), i));
  }
  /** random light and dark per cell */
  function shaded(c: number[], i: number): number[] {
    if (!s!.shade) return c;
    const h = ((Math.sin(i * 78.233 + s!.seed * 0.0071) * 24634.6345) % 1 + 1) % 1 - 0.5;
    return mixRgb(c, h < 0 ? [0, 0, 0] : [255, 255, 255], Math.abs(h) * s!.shade * 0.7);
  }
  function baseColour(fieldFn: (x: number, y: number) => number, ramp: number[][], accent: number[], x: number, y: number, i: number, smooth: boolean): number[] {
    if (s!.colour === 'image' && img) {
      const ix = Math.min(img.width - 1, Math.max(0, Math.floor((x / WW) * img.width)));
      const iy = Math.min(img.height - 1, Math.max(0, Math.floor((y / WH) * img.height)));
      const k = (iy * img.width + ix) * 4;
      return [img.data[k], img.data[k + 1], img.data[k + 2]];
    }
    if (fxRamp) {
      // ramp or spectrum: the colour field picks a place on the ramp
      // fbm sits mostly in −0.5..0.5: stretch it so cells reach the whole ramp
      const v = fieldFn((x / WW) * s!.field, (y / WW) * s!.field) * 1.6 + 0.5;
      return fxRamp(v).map((c) => c * 255);
    }
    const h = ((Math.sin(i * 12.9898 + s!.seed * 0.001) * 43758.5453) % 1 + 1) % 1;
    if (h < s!.accent * (smooth ? 0.25 : 1)) return accent;
    const v = Math.min(0.999, Math.max(0, (fieldFn((x / WW) * s!.field, (y / WW) * s!.field) + 1) / 2 * 1.15 - 0.075));
    if (smooth) {
      const w = Math.min(0.999, Math.max(0, fieldFn((x / WW) * s!.field, (y / WW) * s!.field) * 1.6 + 0.5));
      const f = w * (ramp.length - 1), k = Math.floor(f);
      return mixRgb(ramp[k], ramp[Math.min(ramp.length - 1, k + 1)], f - k);
    }
    return ramp[Math.floor(v * ramp.length)];
  }

  function colours() {
    if (!s || !del) return;
    const key = `${s.pal}|${s.colour}|${s.field}|${s.accent}|${s.seed}|${img ? 1 : 0}|${s.look}|${s.shade}|${JSON.stringify(s.fx)}|${s.fx.spin ? fxTime : 0}`;
    if (key === colourKey) return;
    colourKey = key;
    fxRamp = s.fx.mode === 'palette' ? null : makeRamp(getPalette(s.pal), s.fx, fxTime);
    const pal = fxPalette(getPalette(s.pal), s.fx, fxTime);
    const ink = hex(pal.ink), bg = hex(pal.bg), acc = hex(pal.accent);
    const ramp = [ink, mixRgb(ink, bg, 0.22), mixRgb(ink, bg, 0.45), mixRgb(ink, acc, 0.35), mixRgb(ink, bg, 0.68), mixRgb(acc, bg, 0.55)];
    const f = fbm2(s.seed + 7, 4);
    if (s.look === 'lowpoly') {
      tri = framed();
      const t = tri.triangles, p = tri.points;
      const smooth = [ink, mixRgb(ink, bg, 0.3), mixRgb(bg, ink, 0.12), mixRgb(acc, bg, 0.45), acc];
      cellColours = new Array(t.length / 3);
      for (let k = 0; k < t.length; k += 3) {
        const x = (p[t[k] * 2] + p[t[k + 1] * 2] + p[t[k + 2] * 2]) / 3;
        const y = (p[t[k] * 2 + 1] + p[t[k + 1] * 2 + 1] + p[t[k + 2] * 2 + 1]) / 3;
        cellColours[k / 3] = colourAt(f, smooth, acc, x, y, k / 3, true);
      }
    } else {
      const n = pts.length / 2;
      cellColours = new Array(n);
      for (let i = 0; i < n; i++) cellColours[i] = colourAt(f, ramp, acc, pts[i * 2], pts[i * 2 + 1], i);
    }
  }

  /** the points plus the frame's corners and edges, so triangles cover the whole frame */
  let tri: Delaunay<number> | null = null;
  function framed(): Delaunay<number> {
    const n = pts.length / 2;
    const per = Math.max(2, Math.round(Math.sqrt(n) / 2));
    const extra: number[] = [];
    for (let i = 0; i <= per; i++) {
      const t = i / per;
      extra.push(t * WW, 0, t * WW, WH);
      if (i > 0 && i < per) extra.push(0, t * WH, WW, t * WH);
    }
    const all = new Float64Array(pts.length + extra.length);
    all.set(pts); all.set(extra, pts.length);
    return new Delaunay(all);
  }

  function inset(poly: ArrayLike<number[]>, len: number, gap: number): Pt[] {
    let cx = 0, cy = 0;
    for (let k = 0; k < len; k++) { cx += poly[k][0]; cy += poly[k][1]; }
    cx /= len; cy /= len;
    let rr = 0;
    for (let k = 0; k < len; k++) rr += Math.hypot(poly[k][0] - cx, poly[k][1] - cy);
    rr /= len;
    const f = Math.max(0, 1 - gap / Math.max(1e-6, rr));
    const out: Pt[] = [];
    for (let k = 0; k < len; k++) out.push([cx + (poly[k][0] - cx) * f, cy + (poly[k][1] - cy) * f]);
    return out;
  }

  /** Chaikin corner cutting: rounds a closed polygon */
  function rounded(poly: Pt[]): Pt[] {
    if (!s || s.round <= 0 || poly.length < 3) return poly;
    const q = Math.max(0.02, s.round * 0.25);
    let p = poly;
    for (let it = 0; it < 3; it++) {
      const out: Pt[] = [];
      for (let k = 0; k < p.length; k++) {
        const a = p[k], b = p[(k + 1) % p.length];
        out.push([a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q], [a[0] + (b[0] - a[0]) * (1 - q), a[1] + (b[1] - a[1]) * (1 - q)]);
      }
      p = out;
    }
    return p;
  }
  /** the drawn shape of cell i: inset for mosaic, rounded when asked; open (no repeated first point) */
  function cellShape(poly: ArrayLike<number[]>, mosaic: boolean): Pt[] {
    const len = poly.length - 1;
    const base: Pt[] = mosaic ? inset(poly, len, s!.gap) : Array.from({ length: len }, (_, k) => [poly[k][0], poly[k][1]] as Pt);
    return rounded(base);
  }
  /** stipple mark size at a point */
  const dotR = (x: number, y: number) => s!.dot * (dens ? (1 - s!.dotVar) + s!.dotVar * 1.6 * densAt(x, y) : 1);
  /** stipple dash direction: a slow flow field */
  const dashA = (x: number, y: number) => noiseFor(s!.seed)(x * 0.003, y * 0.003) * Math.PI * 1.5;

  function paint(c: CanvasRenderingContext2D, w: number, h: number) {
    if (!s || !del) return;
    const pal = fxPalette(getPalette(s.pal), s.fx, fxTime);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = pal.bg;
    c.fillRect(0, 0, w, h);
    const fitFrame = FRAME_RATIO[s.frame] === null && !img;
    const margin = fitFrame ? 0 : Math.min(w, h) * 0.05;
    const k = Math.min((w - margin * 2) / WW, (h - margin * 2) / WH);
    const ox = (w - WW * k) / 2, oy = (h - WH * k) / 2;
    c.setTransform(k, 0, 0, k, ox, oy);
    c.save();
    c.beginPath(); c.rect(0, 0, WW, WH); c.clip();
    colours();
    const px = 1 / k;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    const n = pts.length / 2;
    if (s.look === 'stipple') {
      c.fillStyle = pal.ink;
      c.strokeStyle = pal.ink;
      c.beginPath();
      for (let i = 0; i < n; i++) {
        const x = pts[i * 2], y = pts[i * 2 + 1];
        const rad = dotR(x, y);
        if (s.dotShape === 'circle') { c.moveTo(x + rad, y); c.arc(x, y, rad, 0, Math.PI * 2); }
        else if (s.dotShape === 'square') c.rect(x - rad, y - rad, rad * 2, rad * 2);
        else { const a = dashA(x, y), dx = Math.cos(a) * rad * 1.6, dy = Math.sin(a) * rad * 1.6; c.moveTo(x - dx, y - dy); c.lineTo(x + dx, y + dy); }
      }
      if (s.dotShape === 'dash') { c.lineWidth = Math.max(px, s.dot * 0.45); c.stroke(); } else c.fill();
    } else if (s.look === 'lowpoly' && tri) {
      const t = tri.triangles, pts = tri.points;
      for (let q = 0; q < t.length; q += 3) {
        c.fillStyle = cellColours[q / 3];
        c.strokeStyle = cellColours[q / 3];
        c.lineWidth = px;
        c.beginPath();
        c.moveTo(pts[t[q] * 2], pts[t[q] * 2 + 1]);
        c.lineTo(pts[t[q + 1] * 2], pts[t[q + 1] * 2 + 1]);
        c.lineTo(pts[t[q + 2] * 2], pts[t[q + 2] * 2 + 1]);
        c.closePath();
        c.fill(); c.stroke();
      }
    } else if (s.look === 'mesh') {
      c.strokeStyle = pal.ink;
      c.lineWidth = s.line;
      c.beginPath();
      del.render(c);
      c.stroke();
      c.fillStyle = pal.accent;
      c.beginPath();
      for (let i = 0; i < n; i++) { c.moveTo(pts[i * 2] + s.line * 1.6, pts[i * 2 + 1]); c.arc(pts[i * 2], pts[i * 2 + 1], s.line * 1.6, 0, Math.PI * 2); }
      c.fill();
    } else {
      const v = del.voronoi([0, 0, WW, WH]);
      const roundEdges = s.round > 0 && (s.look === 'glass' || s.look === 'cells');
      if (s.look === 'mosaic' || s.look === 'glass') {
        for (let i = 0; i < n; i++) {
          const poly = v.cellPolygon(i);
          if (!poly) continue;
          const shape = cellShape(poly, s.look === 'mosaic');
          c.fillStyle = cellColours[i];
          c.beginPath();
          c.moveTo(shape[0][0], shape[0][1]);
          for (let q = 1; q < shape.length; q++) c.lineTo(shape[q][0], shape[q][1]);
          c.closePath();
          c.fill();
          if (s.look === 'mosaic' && s.gap === 0) { c.strokeStyle = cellColours[i]; c.lineWidth = px; c.stroke(); }
        }
      }
      if (s.look === 'glass' || s.look === 'cells') {
        c.strokeStyle = pal.ink;
        c.lineWidth = s.line;
        c.beginPath();
        if (roundEdges) {
          for (let i = 0; i < n; i++) {
            const poly = v.cellPolygon(i);
            if (!poly) continue;
            const sh = cellShape(poly, false);
            c.moveTo(sh[0][0], sh[0][1]);
            for (let q = 1; q < sh.length; q++) c.lineTo(sh[q][0], sh[q][1]);
            c.closePath();
          }
        } else v.render(c);
        v.renderBounds(c);
        c.stroke();
      }
      if (s.points) {
        c.fillStyle = pal.accent;
        const r = Math.max(px * 1.5, s.line * 1.4);
        c.beginPath();
        for (let i = 0; i < n; i++) { c.moveTo(pts[i * 2] + r, pts[i * 2 + 1]); c.arc(pts[i * 2], pts[i * 2 + 1], r, 0, Math.PI * 2); }
        c.fill();
      }
    }
    c.restore();
    c.setTransform(1, 0, 0, 1, 0, 0);
  }

  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    size();
    if (!s) return;
    if (FRAME_RATIO[s.frame] === null && !img && Math.abs(aspect() - lastAspect) > 0.02) { scatter(); dirty = true; }
    if (s.fx.spin) { fxTime = now / 1000; colourKey = ''; dirty = true; }
    if (relaxLeft > 0) { lloyd(); relaxLeft--; pass++; dirty = true; }
    else if (s.drift > 0) { drift(now / 1000); dirty = true; }
    if (!dirty) return;
    dirty = false;
    paint(ctx, canvas.width, canvas.height);
  };
  raf = requestAnimationFrame(frame);

  const finish = () => { while (relaxLeft > 0) { lloyd(); relaxLeft--; pass++; } };

  function plotPaths(): Path[] {
    if (!s || !del) return [];
    finish();
    const n = pts.length / 2;
    const out: Path[] = [];
    if (s.look === 'stipple') {
      for (let i = 0; i < n; i++) {
        const x = pts[i * 2], y = pts[i * 2 + 1];
        const rad = Math.max(0.3, dotR(x, y));
        if (s.dotShape === 'dash') { const a = dashA(x, y), dx = Math.cos(a) * rad * 1.6, dy = Math.sin(a) * rad * 1.6; out.push([[x - dx, y - dy], [x + dx, y + dy]]); continue; }
        if (s.dotShape === 'square') { out.push([[x - rad, y - rad], [x + rad, y - rad], [x + rad, y + rad], [x - rad, y + rad], [x - rad, y - rad]]); continue; }
        const ring: Pt[] = [];
        for (let a = 0; a <= 8; a++) ring.push([x + Math.cos((a / 8) * Math.PI * 2) * rad, y + Math.sin((a / 8) * Math.PI * 2) * rad]);
        out.push(ring);
      }
      return out;
    }
    if (s.look === 'mesh' || s.look === 'lowpoly') {
      const { halfedges, triangles } = del;
      for (let e = 0; e < halfedges.length; e++) {
        if (e < halfedges[e]) continue;
        const a = triangles[e], b = triangles[e % 3 === 2 ? e - 2 : e + 1];
        out.push([[pts[a * 2], pts[a * 2 + 1]], [pts[b * 2], pts[b * 2 + 1]]]);
      }
      return out;
    }
    const v = del.voronoi([0, 0, WW, WH]);
    if (s.look === 'mosaic' || s.round > 0) {
      for (let i = 0; i < n; i++) {
        const poly = v.cellPolygon(i);
        if (!poly) continue;
        const sh = cellShape(poly, s.look === 'mosaic');
        out.push([...sh, sh[0]]);
      }
      if (s.look !== 'mosaic') out.push([[0, 0], [WW, 0], [WW, WH], [0, WH], [0, 0]]);
      return out;
    }
    // shared cell edges once each
    const seen = new Set<string>();
    const kf = (p: number[]) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;
    for (let i = 0; i < n; i++) {
      const poly = v.cellPolygon(i);
      if (!poly) continue;
      for (let q = 0; q < poly.length - 1; q++) {
        const a = kf(poly[q]), b = kf(poly[q + 1]);
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push([[poly[q][0], poly[q][1]], [poly[q + 1][0], poly[q + 1][1]]]);
      }
    }
    return out;
  }

  function vectorSvg(): string {
    if (!s || !del) return '';
    finish();
    colours();
    const pal = fxPalette(getPalette(s.pal), s.fx, fxTime);
    const r2 = (v: number) => Math.round(v * 100) / 100;
    const poly = (p: ArrayLike<number[]>, len: number) => Array.from({ length: len }, (_, i) => `${r2(p[i][0])},${r2(p[i][1])}`).join(' ');
    const body: string[] = [];
    const n = pts.length / 2;
    if (s.look === 'stipple') {
      for (let i = 0; i < n; i++) {
        const x = pts[i * 2], y = pts[i * 2 + 1];
        const rad = dotR(x, y);
        if (s.dotShape === 'circle') body.push(`<circle cx="${r2(x)}" cy="${r2(y)}" r="${r2(rad)}"/>`);
        else if (s.dotShape === 'square') body.push(`<rect x="${r2(x - rad)}" y="${r2(y - rad)}" width="${r2(rad * 2)}" height="${r2(rad * 2)}"/>`);
        else { const a = dashA(x, y), dx = Math.cos(a) * rad * 1.6, dy = Math.sin(a) * rad * 1.6; body.push(`<line x1="${r2(x - dx)}" y1="${r2(y - dy)}" x2="${r2(x + dx)}" y2="${r2(y + dy)}"/>`); }
      }
      return wrap(s.dotShape === 'dash' ? `<g stroke="${pal.ink}" stroke-width="${r2(s.dot * 0.45)}" stroke-linecap="round">${body.join('')}</g>` : `<g fill="${pal.ink}">${body.join('')}</g>`);
    }
    if (s.look === 'lowpoly' && tri) {
      const t = tri.triangles, tp = tri.points;
      for (let q = 0; q < t.length; q += 3) {
        const p = [t[q], t[q + 1], t[q + 2]].map((i) => [tp[i * 2], tp[i * 2 + 1]]);
        body.push(`<polygon points="${poly(p, 3)}" fill="${cellColours[q / 3]}" stroke="${cellColours[q / 3]}" stroke-width="0.5"/>`);
      }
      return wrap(body.join('\n'));
    }
    if (s.look === 'mesh' || s.look === 'cells') {
      const d = plotPaths().map((p) => `M${p.map((q) => `${r2(q[0])} ${r2(q[1])}`).join('L')}`).join('');
      const dots = s.look === 'mesh' ? `<g fill="${pal.accent}">${Array.from({ length: n }, (_, i) => `<circle cx="${r2(pts[i * 2])}" cy="${r2(pts[i * 2 + 1])}" r="${r2(s!.line * 1.6)}"/>`).join('')}</g>` : '';
      return wrap(`<path d="${d}" fill="none" stroke="${pal.ink}" stroke-width="${s.line}" stroke-linecap="round" stroke-linejoin="round"/>${s.look === 'cells' ? `<rect width="${WW}" height="${r2(WH)}" fill="none" stroke="${pal.ink}" stroke-width="${s.line}"/>` : ''}${dots}`);
    }
    const v = del.voronoi([0, 0, WW, WH]);
    for (let i = 0; i < n; i++) {
      const p = v.cellPolygon(i);
      if (!p) continue;
      const sh = cellShape(p, s.look === 'mosaic');
      body.push(`<polygon points="${poly(sh, sh.length)}" fill="${cellColours[i]}"${s.look === 'glass' ? ` stroke="${pal.ink}" stroke-width="${s.line}" stroke-linejoin="round"` : ''}/>`);
    }
    if (s.points) body.push(`<g fill="${pal.accent}">${Array.from({ length: n }, (_, i) => `<circle cx="${r2(pts[i * 2])}" cy="${r2(pts[i * 2 + 1])}" r="${r2(s!.line * 1.4)}"/>`).join('')}</g>`);
    return wrap(body.join('\n'));

    function wrap(inner: string) {
      return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="${WW * 2}" height="${r2(WH * 2)}" viewBox="0 0 ${WW} ${r2(WH)}">\n<title>Facet, Resonance</title>\n<rect width="100%" height="100%" fill="${pal.bg}"/>\n${inner}\n</svg>\n`;
    }
  }

  return {
    set(next) {
      const k = JSON.stringify([next.count, next.layout, next.seed, next.weight, next.frame, next.relax]);
      s = next;
      if (k !== seedKey) { seedKey = k; scatter(); }
      colourKey = '';
      dirty = true;
    },
    setImage(data) {
      img = data;
      if (data) {
        // a coarse darkness raster: plenty for density and centroids
        const k = Math.min(1, 420 / Math.max(data.width, data.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(data.width * k)); c.height = Math.max(1, Math.round(data.height * k));
        const src = document.createElement('canvas');
        src.width = data.width; src.height = data.height;
        src.getContext('2d')!.putImageData(data, 0, 0);
        const cx = c.getContext('2d', { willReadFrequently: true })!;
        cx.drawImage(src, 0, 0, c.width, c.height);
        const small = cx.getImageData(0, 0, c.width, c.height);
        const d = darkness(small);
        // stretch contrast so mid-grey photos still spread their dots
        let lo = 1, hi = 0;
        for (const v of d) { if (v < lo) lo = v; if (v > hi) hi = v; }
        const span = Math.max(0.05, hi - lo);
        for (let i = 0; i < d.length; i++) d[i] = Math.pow((d[i] - lo) / span, 1.2);
        dens = { d, w: c.width, h: c.height };
      } else dens = null;
      seedKey = '';
      if (s) this.set(s);
    },
    restart() { seedKey = ''; if (s) this.set(s); },
    canvas: () => canvas,
    info: () => ({ points: pts.length / 2, relaxing: relaxLeft > 0, pass, w: WW, h: WH }),
    renderAt(w, h) {
      finish();
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      paint(c.getContext('2d')!, w, h);
      return c;
    },
    plotPaths,
    vectorSvg,
    destroy() { cancelAnimationFrame(raf); canvas.remove(); },
  };
}
