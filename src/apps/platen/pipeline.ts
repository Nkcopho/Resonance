// ---------------------------------------------------------------------------
// Platen pipeline: source (image or SVG) -> lines -> placed on paper in mm ->
// cleaned and ordered per pen. Pure functions; the app recomputes only the
// stages whose settings changed.
// ---------------------------------------------------------------------------
import { clipToRect, getPaper, mapPaths, optimize, stats, type Path, type PlotStats, type Pt } from '../../shared/plot';
import { blur, vectorise, type Method, type Tone } from './raster';
import { clamp, mergeKnown } from '../../shared/share';

export interface Settings {
  method: Method;
  detail: number;
  spacing: number;
  angle: number;
  bands: number;
  cross: boolean;
  amp: number;
  freq: number;
  /** soften the image before tracing (px) */
  smooth: number;
  /** tone curve: below 1 lifts mid tones, above 1 deepens them */
  gamma: number;
  brightness: number;
  contrast: number;
  invert: boolean;
  paper: string;
  landscape: boolean;
  margin: number;
  scale: number;
  /** nudge the artwork on the paper, mm */
  offsetX: number;
  offsetY: number;
  /** a border rectangle at the margin */
  frame: boolean;
  rotate: boolean;
  simplify: number;
  join: number;
  minLen: number;
  order: boolean;
  pen: number;
  /** draw every line this many times, for darker ink */
  passes: number;
  merge: boolean;
  travel: boolean;
  drawSpeed: number;
  travelSpeed: number;
  penUp: string;
  penDown: string;
}

export const DEFAULTS: Settings = {
  method: 'hatch',
  detail: 360,
  spacing: 4,
  angle: 45,
  bands: 3,
  cross: true,
  amp: 0.8,
  freq: 1,
  smooth: 0,
  gamma: 1,
  brightness: 0,
  contrast: 1.1,
  invert: false,
  paper: 'a4',
  landscape: false,
  margin: 15,
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  frame: false,
  rotate: false,
  simplify: 0.05,
  join: 0.2,
  minLen: 0.3,
  order: true,
  pen: 0.35,
  passes: 1,
  merge: false,
  travel: false,
  drawSpeed: 40,
  travelSpeed: 120,
  penUp: 'M3 S30',
  penDown: 'M3 S90',
};

const METHODS: Method[] = ['hatch', 'squiggle', 'contour', 'spiral'];

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  if (!METHODS.includes(s.method)) s.method = 'hatch';
  s.detail = clamp(Math.round(s.detail), 100, 900);
  s.spacing = clamp(s.spacing, 1.5, 30);
  s.bands = Math.round(clamp(s.bands, 1, 5));
  s.margin = clamp(s.margin, 0, 60);
  s.scale = clamp(s.scale, 0.1, 1);
  s.pen = clamp(s.pen, 0.05, 3);
  s.freq = clamp(s.freq, 0.2, 4);
  s.smooth = Math.round(clamp(s.smooth, 0, 6));
  s.gamma = clamp(s.gamma, 0.3, 3);
  s.offsetX = clamp(s.offsetX, -200, 200);
  s.offsetY = clamp(s.offsetY, -200, 200);
  s.passes = Math.round(clamp(s.passes, 1, 4));
  s.drawSpeed = clamp(s.drawSpeed, 1, 500);
  s.travelSpeed = clamp(s.travelSpeed, 1, 1000);
  s.penUp = s.penUp.slice(0, 40);
  s.penDown = s.penDown.slice(0, 40);
  return s;
}

/** what was opened: a raster to vectorise, or vector layers to clean */
export type Source =
  | { kind: 'image'; name: string; img: CanvasImageSource; w: number; h: number }
  | { kind: 'svg'; name: string; w: number; h: number; layers: { color: string; paths: Path[] }[] };

/** an image as tone (0 white .. 1 black), longest side `detail` px */
export function toneOf(src: Extract<Source, { kind: 'image' }>, s: Settings): Tone {
  const k = s.detail / Math.max(src.w, src.h);
  const w = Math.max(8, Math.round(src.w * k)), h = Math.max(8, Math.round(src.h * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, w, h);
  g.drawImage(src.img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const data = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const lum = (0.2126 * px[i * 4] + 0.7152 * px[i * 4 + 1] + 0.0722 * px[i * 4 + 2]) / 255;
    let v = 1 - lum;
    v = (v - 0.5) * s.contrast + 0.5 + s.brightness * -0.5;
    if (s.invert) v = 1 - v;
    v = clamp(v, 0, 1);
    data[i] = s.gamma === 1 ? v : Math.pow(v, s.gamma);
  }
  return blur({ data, w, h }, s.smooth);
}

export interface Layer { name: string; color: string; paths: Path[] }

/** source -> lines, in source units, grouped by pen */
export function linesOf(src: Source, s: Settings, inkColors: string[]): { w: number; h: number; layers: Layer[] } {
  if (src.kind === 'svg') return { w: src.w, h: src.h, layers: src.layers.map((l, i) => ({ name: `pen ${i + 1}`, color: l.color, paths: l.paths })) };
  const tone = toneOf(src, s);
  const bands = vectorise(tone, { method: s.method, spacing: s.spacing, angle: s.angle, bands: s.bands, cross: s.cross, amp: s.amp, freq: s.freq });
  return { w: tone.w, h: tone.h, layers: bands.map((paths, i) => ({ name: bands.length > 1 ? `tone ${i + 1}` : 'ink', color: inkColors[i % inkColors.length], paths })) };
}

export interface Placed {
  W: number;
  H: number;
  layers: Layer[];
  before: PlotStats;
  after: PlotStats;
}

/** fit lines onto the paper (mm), clip to the margin, clean and order each pen */
export function place(lines: { w: number; h: number; layers: Layer[] }, s: Settings): Placed {
  const p = getPaper(s.paper);
  const W = s.landscape ? p.h : p.w, H = s.landscape ? p.w : p.h;
  let sw = lines.w, sh = lines.h;
  const rot = (q: Pt): Pt => (s.rotate ? [lines.h - q[1], q[0]] : q);
  if (s.rotate) [sw, sh] = [sh, sw];
  const k = Math.min((W - 2 * s.margin) / sw, (H - 2 * s.margin) / sh) * s.scale;
  const ox = (W - sw * k) / 2 + s.offsetX, oy = (H - sh * k) / 2 + s.offsetY;
  const tf = (q: Pt): Pt => { const r = rot(q); return [ox + r[0] * k, oy + r[1] * k]; };
  let layers = lines.layers.map((l) => ({ ...l, paths: clipToRect(mapPaths(l.paths, tf), s.margin, s.margin, W - s.margin, H - s.margin) }));
  if (s.merge && layers.length > 1) layers = [{ name: 'ink', color: layers[0].color, paths: layers.flatMap((l) => l.paths) }];
  if (s.frame && layers.length) {
    const m = s.margin;
    const box: Path = [[m, m], [W - m, m], [W - m, H - m], [m, H - m], [m, m]];
    layers[0] = { ...layers[0], paths: [...layers[0].paths, box] };
  }
  const all = (ls: Layer[]) => ls.flatMap((l) => l.paths);
  const before = stats(all(layers));
  const cleaned = layers.map((l) => {
    const paths = optimize(l.paths, { simplify: s.simplify, join: s.join, minLength: s.minLen, order: s.order });
    // extra passes go over each line again straight away, back the other way, so the ink stays wet
    return { ...l, paths: s.passes > 1 ? paths.flatMap((p) => Array.from({ length: s.passes }, (_, i) => (i % 2 ? [...p].reverse() : p))) : paths };
  });
  // pens are drawn one after another; travel counts each pen from home
  const after = cleaned.map((l) => stats(l.paths)).reduce((a, b) => ({ paths: a.paths + b.paths, points: a.points + b.points, draw: a.draw + b.draw, travel: a.travel + b.travel }), { paths: 0, points: 0, draw: 0, travel: 0 });
  return { W, H, layers: cleaned, before, after };
}

/** minutes for a plot at the given speeds (mm/s), plus a pen lift per path */
export function plotMinutes(st: PlotStats, s: Settings): number {
  return (st.draw / s.drawSpeed + st.travel / s.travelSpeed + st.paths * 0.3) / 60;
}

/** a built-in picture so the tool shows something before anything is opened */
export function demoImage(): Extract<Source, { kind: 'image' }> {
  const c = document.createElement('canvas');
  c.width = 600; c.height = 600;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 600, 600);
  const grad = g.createRadialGradient(230, 210, 20, 300, 300, 230);
  grad.addColorStop(0, '#f4f4f4');
  grad.addColorStop(0.55, '#8a8a8a');
  grad.addColorStop(1, '#141414');
  g.fillStyle = grad;
  g.beginPath(); g.arc(300, 300, 220, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#2a2a2a';
  g.lineWidth = 18;
  g.beginPath(); g.ellipse(300, 330, 285, 70, -0.25, 0.15 * Math.PI, 1.02 * Math.PI); g.stroke();
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.beginPath(); g.ellipse(320, 560, 200, 22, 0, 0, Math.PI * 2); g.fill();
  return { kind: 'image', name: 'Demo sphere', img: c, w: 600, h: 600 };
}
