// ---------------------------------------------------------------------------
// Platen's image-to-line methods. Each turns a tone map (0 white .. 1 black,
// w*h) into polylines in pixel units that a pen can draw:
//   hatch     parallel lines per tone band, crossing for darker bands
//   squiggle  scanlines that wiggle harder where it is dark
//   contour   iso-lines of the tone, like a topographic map
//   spiral    one continuous spiral whose wobble follows the tone
// ---------------------------------------------------------------------------
import { isolines, type Path, type Pt } from '../../shared/plot';

export type Method = 'hatch' | 'squiggle' | 'contour' | 'spiral';

export interface Tone { data: Float32Array; w: number; h: number }

export interface RasterOpts {
  method: Method;
  spacing: number;
  angle: number;
  bands: number;
  cross: boolean;
  amp: number;
  /** wiggle frequency multiplier */
  freq: number;
}

const sample = (t: Tone, x: number, y: number) => {
  const xi = Math.max(0, Math.min(t.w - 1, Math.round(x)));
  const yi = Math.max(0, Math.min(t.h - 1, Math.round(y)));
  return t.data[yi * t.w + xi];
};

/** blurred copy (box blur, two passes) for smoother contours */
export function blur(t: Tone, r: number): Tone {
  if (r < 1) return t;
  const { w, h } = t;
  const a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    let s = 0;
    for (let x = -r; x <= r; x++) s += t.data[y * w + Math.max(0, Math.min(w - 1, x))];
    for (let x = 0; x < w; x++) {
      a[y * w + x] = s / (2 * r + 1);
      s += t.data[y * w + Math.min(w - 1, x + r + 1)] - t.data[y * w + Math.max(0, x - r)];
    }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let y = -r; y <= r; y++) s += a[Math.max(0, Math.min(h - 1, y)) * w + x];
    for (let y = 0; y < h; y++) {
      b[y * w + x] = s / (2 * r + 1);
      s += a[Math.min(h - 1, y + r + 1) * w + x] - a[Math.max(0, y - r) * w + x];
    }
  }
  return { data: b, w, h };
}

/** one family of parallel lines at `deg`, kept where tone > threshold */
function hatchLines(t: Tone, spacing: number, deg: number, threshold: number, shift = 0): Path[] {
  const a = (deg * Math.PI) / 180;
  const dx = Math.cos(a), dy = Math.sin(a); // along the line
  const nx = -dy, ny = dx; // across
  const cx = t.w / 2, cy = t.h / 2;
  const R = Math.hypot(t.w, t.h) / 2;
  const out: Path[] = [];
  const step = Math.max(0.75, spacing / 3);
  let flip = false;
  for (let o = -R + shift; o <= R; o += spacing) {
    let cur: Pt[] | null = null;
    const line: Path[] = [];
    for (let s = -R; s <= R; s += step) {
      const x = cx + nx * o + dx * s, y = cy + ny * o + dy * s;
      const inside = x >= 0 && y >= 0 && x <= t.w - 1 && y <= t.h - 1;
      if (inside && sample(t, x, y) > threshold) {
        if (!cur) cur = [[x, y]];
        else if (cur.length > 1) cur[cur.length - 1] = [x, y];
        else cur.push([x, y]);
      } else if (cur) {
        if (cur.length > 1) line.push(cur);
        cur = null;
      }
    }
    if (cur && cur.length > 1) line.push(cur);
    // boustrophedon: every other row runs backwards, so the pen zig-zags
    if (flip) { line.reverse(); line.forEach((p) => p.reverse()); }
    flip = !flip;
    out.push(...line);
  }
  return out;
}

/** paper stays blank where the image is (nearly) white: the pen lifts there */
const BLANK = 0.06;

function squiggle(t: Tone, o: RasterOpts): Path[] {
  const out: Path[] = [];
  const sp = o.spacing;
  let flip = false;
  for (let y = sp / 2; y < t.h; y += sp) {
    const row: Path[] = [];
    let cur: Pt[] = [];
    let phase = 0;
    for (let x = 0; x <= t.w - 1; x += 0.5) {
      const v = sample(t, x, y);
      // darker: faster and taller wiggles
      phase += (0.15 + v * 1.1) * o.freq;
      if (v < BLANK) { if (cur.length > 1) row.push(cur); cur = []; continue; }
      cur.push([x, y + Math.sin(phase) * v * sp * 0.5 * o.amp * 1.8]);
    }
    if (cur.length > 1) row.push(cur);
    if (flip) { row.reverse(); row.forEach((p) => p.reverse()); }
    flip = !flip;
    out.push(...row);
  }
  return out;
}

function spiral(t: Tone, o: RasterOpts): Path[] {
  const cx = t.w / 2, cy = t.h / 2;
  const R = Math.hypot(t.w, t.h) / 2;
  const pts: Pt[] = [];
  const turns = R / o.spacing;
  let phase = 0;
  for (let a = 0; a < turns * Math.PI * 2; ) {
    const r = (a / (Math.PI * 2)) * o.spacing;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    const inside = x >= 0 && y >= 0 && x <= t.w - 1 && y <= t.h - 1;
    const v = inside ? sample(t, x, y) : 0;
    phase += (0.6 + v * 1.4) * o.freq;
    const rr = r + Math.sin(phase) * v * o.spacing * 0.5 * o.amp * 1.8;
    if (inside && v >= BLANK) pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]);
    else pts.push([NaN, NaN]);
    // constant arc length steps
    a += Math.min(0.2, 0.6 / Math.max(1, r));
  }
  // split where the spiral leaves the image or crosses white, so the pen lifts there
  const out: Path[] = [];
  let cur: Pt[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (Number.isNaN(pts[i][0])) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    cur.push(pts[i]);
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

/** paths grouped into bands (layers) so each band can get its own pen */
export function vectorise(t: Tone, o: RasterOpts): Path[][] {
  const n = Math.max(1, Math.round(o.bands));
  if (o.method === 'hatch') {
    // darker bands add a family: crossing at new angles, or interleaved between the lines
    return Array.from({ length: n }, (_, i) => {
      const th = (i + 0.5) / (n + 0.5);
      return o.cross
        ? hatchLines(t, o.spacing, o.angle + i * (180 / Math.max(2, n)), th)
        : hatchLines(t, o.spacing, o.angle, th, (i / n) * o.spacing);
    });
  }
  if (o.method === 'contour') {
    const b = blur(t, 1);
    return Array.from({ length: n }, (_, i) => isolines(b.data, b.w, b.h, (i + 1) / (n + 1)));
  }
  if (o.method === 'spiral') return [spiral(t, o)];
  return [squiggle(t, o)];
}
