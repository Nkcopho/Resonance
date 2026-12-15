// ---------------------------------------------------------------------------
// Static's effects. Each takes RGBA pixels and returns RGBA pixels; the stack
// runs them top to bottom. Parameters are plain numbers, strings and
// booleans so a whole stack fits in a share link.
// ---------------------------------------------------------------------------
import type { Palette } from '../../shared/palettes';
import type { Ramp } from '../../shared/colour';
import { rng } from '../../shared/random';

export type Val = number | string | boolean;
export type Params = Record<string, Val>;

export interface Img { d: Uint8ClampedArray<ArrayBuffer>; w: number; h: number }
export interface Ctx { /** the palette after colour effects */ palette: Palette; /** set in ramp and spectrum modes */ ramp: Ramp | null; seed: number; tick: number; /** preview pixels per export pixel: keeps sizes consistent */ scale: number }

type Param =
  | { key: string; label: string; type: 'range'; min: number; max: number; step: number; hint?: string; fmt?: (v: number) => string }
  | { key: string; label: string; type: 'seg'; options: { value: string; label: string }[] }
  | { key: string; label: string; type: 'bool' };

export interface EffectDef {
  kind: string;
  name: string;
  blurb: string;
  params: Param[];
  defaults: Params;
  /** uses the seed, so Live mode flickers it */
  random?: boolean;
  apply(img: Img, p: Params, c: Ctx): Img;
}

const n = (p: Params, k: string) => Number(p[k]) || 0;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const hexRgb = (h: string) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const lum = (d: Uint8ClampedArray, i: number) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2];

function hue(r: number, g: number, b: number) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  if (mx === mn) return 0;
  const d = mx - mn;
  let h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h / 6) * 255;
}

// ---------- the effects ----------
const adjust: EffectDef = {
  kind: 'adjust', name: 'Adjust', blurb: 'Brightness, contrast, saturation',
  params: [
    { key: 'bright', label: 'Brightness', type: 'range', min: -1, max: 1, step: 0.01 },
    { key: 'contrast', label: 'Contrast', type: 'range', min: 0, max: 3, step: 0.01 },
    { key: 'sat', label: 'Saturation', type: 'range', min: 0, max: 3, step: 0.01 },
    { key: 'invert', label: 'Invert', type: 'bool' },
  ],
  defaults: { bright: 0, contrast: 1.2, sat: 1.2, invert: false },
  apply(img, p) {
    const d = img.d, b = n(p, 'bright') * 255, c = n(p, 'contrast'), s = n(p, 'sat'), inv = !!p.invert;
    for (let i = 0; i < d.length; i += 4) {
      let r = (d[i] - 128) * c + 128 + b, g = (d[i + 1] - 128) * c + 128 + b, bl = (d[i + 2] - 128) * c + 128 + b;
      const l = 0.2126 * r + 0.7152 * g + 0.0722 * bl;
      r = l + (r - l) * s; g = l + (g - l) * s; bl = l + (bl - l) * s;
      if (inv) { r = 255 - r; g = 255 - g; bl = 255 - bl; }
      d[i] = r; d[i + 1] = g; d[i + 2] = bl;
    }
    return img;
  },
};

const sort: EffectDef = {
  kind: 'sort', name: 'Pixel sort', blurb: 'Sort runs of pixels by light or hue',
  params: [
    { key: 'dir', label: 'Direction', type: 'seg', options: [{ value: 'h', label: 'Rows' }, { value: 'v', label: 'Columns' }] },
    { key: 'key', label: 'Sort by', type: 'seg', options: [{ value: 'light', label: 'Light' }, { value: 'hue', label: 'Hue' }] },
    { key: 'lo', label: 'From', type: 'range', min: 0, max: 1, step: 0.01, hint: 'Only pixels between these two brightnesses are sorted.', fmt: pct },
    { key: 'hi', label: 'To', type: 'range', min: 0, max: 1, step: 0.01, fmt: pct },
    { key: 'max', label: 'Longest run', type: 'range', min: 0.01, max: 1, step: 0.01, fmt: pct, hint: 'Breaks long runs into pieces this long (share of the row), so the sort looks streaky rather than smeared.' },
    { key: 'reverse', label: 'Reverse', type: 'bool' },
  ],
  defaults: { dir: 'h', key: 'light', lo: 0.25, hi: 0.85, max: 1, reverse: false },
  apply(img, p) {
    const { d, w, h } = img;
    const vert = p.dir === 'v';
    const lo = n(p, 'lo') * 255, hi = n(p, 'hi') * 255, rev = !!p.reverse, byHue = p.key === 'hue';
    const lines = vert ? w : h, len = vert ? h : w;
    const maxRun = Math.max(2, Math.round((p.max === undefined ? 1 : n(p, 'max')) * len));
    const idx = (line: number, k: number) => (vert ? k * w + line : line * w + k) * 4;
    const keys = new Uint32Array(len);
    const tmp = new Uint8ClampedArray(len * 4);
    for (let line = 0; line < lines; line++) {
      let k = 0;
      while (k < len) {
        while (k < len) { const l = lum(d, idx(line, k)); if (l >= lo && l <= hi) break; k++; }
        const start = k;
        while (k < len && k - start < maxRun) { const l = lum(d, idx(line, k)); if (l < lo || l > hi) break; k++; }
        const run = k - start;
        if (run < 2) continue;
        for (let j = 0; j < run; j++) {
          const i = idx(line, start + j);
          const key = byHue ? hue(d[i], d[i + 1], d[i + 2]) : lum(d, i);
          keys[j] = (Math.min(255, Math.round(key)) << 20) | j;
          tmp[j * 4] = d[i]; tmp[j * 4 + 1] = d[i + 1]; tmp[j * 4 + 2] = d[i + 2]; tmp[j * 4 + 3] = d[i + 3];
        }
        const sorted = keys.subarray(0, run).sort();
        for (let j = 0; j < run; j++) {
          const src = (sorted[rev ? run - 1 - j : j] & 0xfffff) * 4;
          const i = idx(line, start + j);
          d[i] = tmp[src]; d[i + 1] = tmp[src + 1]; d[i + 2] = tmp[src + 2]; d[i + 3] = tmp[src + 3];
        }
      }
    }
    return img;
  },
};

const shift: EffectDef = {
  kind: 'shift', name: 'Channel shift', blurb: 'Red and blue slide apart',
  params: [
    { key: 'x', label: 'Horizontal', type: 'range', min: -60, max: 60, step: 1, fmt: (v) => `${v} px` },
    { key: 'y', label: 'Vertical', type: 'range', min: -60, max: 60, step: 1, fmt: (v) => `${v} px` },
  ],
  defaults: { x: 8, y: 0 },
  apply(img, p, c) {
    const { d, w, h } = img;
    const dx = Math.round(n(p, 'x') * c.scale), dy = Math.round(n(p, 'y') * c.scale);
    const src = d.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const rx = Math.min(w - 1, Math.max(0, x - dx)), ry = Math.min(h - 1, Math.max(0, y - dy));
      const bx = Math.min(w - 1, Math.max(0, x + dx)), by = Math.min(h - 1, Math.max(0, y + dy));
      d[i] = src[(ry * w + rx) * 4];
      d[i + 2] = src[(by * w + bx) * 4 + 2];
    }
    return img;
  },
};

const slices: EffectDef = {
  kind: 'slices', name: 'Datamosh', blurb: 'Bands torn sideways, channels swapped', random: true,
  params: [
    { key: 'count', label: 'Bands', type: 'range', min: 1, max: 80, step: 1 },
    { key: 'amount', label: 'Tear', type: 'range', min: 0, max: 1, step: 0.01, fmt: pct },
    { key: 'swap', label: 'Swap channels', type: 'range', min: 0, max: 1, step: 0.01, fmt: pct, hint: 'Share of bands whose colours are scrambled.' },
  ],
  defaults: { count: 14, amount: 0.15, swap: 0.25 },
  apply(img, p, c) {
    const { d, w, h } = img;
    const r = rng(c.seed * 31 + c.tick * 977 + 5);
    const src = d.slice();
    const count = Math.round(n(p, 'count'));
    for (let b = 0; b < count; b++) {
      const y0 = Math.floor(r() * h), bh = Math.max(1, Math.floor(r() * r() * h * 0.12));
      const off = Math.round((r() - 0.5) * 2 * n(p, 'amount') * w);
      const swap = r() < n(p, 'swap') ? Math.floor(r() * 5) + 1 : 0;
      for (let y = y0; y < Math.min(h, y0 + bh); y++) for (let x = 0; x < w; x++) {
        const sx = ((x - off) % w + w) % w;
        const i = (y * w + x) * 4, j = (y * w + sx) * 4;
        const R = src[j], G = src[j + 1], B = src[j + 2];
        const o = [[R, G, B], [G, R, B], [B, G, R], [R, B, G], [G, B, R], [B, R, G]][swap];
        d[i] = o[0]; d[i + 1] = o[1]; d[i + 2] = o[2];
      }
    }
    return img;
  },
};

const wave: EffectDef = {
  kind: 'wave', name: 'Wave', blurb: 'Rows ripple sideways',
  params: [
    { key: 'amp', label: 'Amplitude', type: 'range', min: 0, max: 0.2, step: 0.001, fmt: pct },
    { key: 'freq', label: 'Waves', type: 'range', min: 0.5, max: 40, step: 0.1 },
    { key: 'dir', label: 'Ripple', type: 'seg', options: [{ value: 'h', label: 'Rows' }, { value: 'v', label: 'Columns' }, { value: 'both', label: 'Both' }] },
  ],
  defaults: { amp: 0.02, freq: 6, dir: 'h' },
  apply(img, p, c) {
    const { d, w, h } = img;
    const src = d.slice();
    const amp = n(p, 'amp') * Math.max(w, h), f = n(p, 'freq'), ph = c.tick * 0.35;
    const rows = p.dir !== 'v', cols = p.dir === 'v' || p.dir === 'both';
    for (let y = 0; y < h; y++) {
      const offX = rows ? Math.round(amp * Math.sin((y / h) * f * Math.PI * 2 + ph)) : 0;
      for (let x = 0; x < w; x++) {
        const offY = cols ? Math.round(amp * Math.sin((x / w) * f * Math.PI * 2 + ph * 1.3)) : 0;
        const sx = Math.min(w - 1, Math.max(0, x - offX)), sy = Math.min(h - 1, Math.max(0, y - offY));
        const i = (y * w + x) * 4, j = (sy * w + sx) * 4;
        d[i] = src[j]; d[i + 1] = src[j + 1]; d[i + 2] = src[j + 2];
      }
    }
    return img;
  },
};

const pixelate: EffectDef = {
  kind: 'pixelate', name: 'Pixelate', blurb: 'Big square pixels',
  params: [{ key: 'size', label: 'Block', type: 'range', min: 2, max: 64, step: 1, fmt: (v) => `${v} px` }],
  defaults: { size: 6 },
  apply(img, p, c) {
    const { d, w, h } = img;
    const s = Math.max(1, Math.round(n(p, 'size') * c.scale));
    for (let by = 0; by < h; by += s) for (let bx = 0; bx < w; bx += s) {
      let r = 0, g = 0, b = 0, k = 0;
      for (let y = by; y < Math.min(h, by + s); y++) for (let x = bx; x < Math.min(w, bx + s); x++) { const i = (y * w + x) * 4; r += d[i]; g += d[i + 1]; b += d[i + 2]; k++; }
      r /= k; g /= k; b /= k;
      for (let y = by; y < Math.min(h, by + s); y++) for (let x = bx; x < Math.min(w, bx + s); x++) { const i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; }
    }
    return img;
  },
};

const posterize: EffectDef = {
  kind: 'posterize', name: 'Posterize', blurb: 'Few tones per channel',
  params: [{ key: 'levels', label: 'Levels', type: 'range', min: 2, max: 16, step: 1 }],
  defaults: { levels: 5 },
  apply(img, p) {
    const d = img.d, L = Math.max(2, Math.round(n(p, 'levels'))) - 1;
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k++) d[i + k] = Math.round((d[i + k] / 255) * L) * (255 / L);
    return img;
  },
};

/** ordered-dither threshold maps, built by the usual recursive doubling */
function bayer(size: number): number[] {
  let m = [[0]];
  while (m.length < size) {
    const s = m.length;
    const r = Array.from({ length: s * 2 }, () => new Array<number>(s * 2).fill(0));
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const v = m[y][x] * 4;
      r[y][x] = v; r[y][x + s] = v + 2; r[y + s][x] = v + 3; r[y + s][x + s] = v + 1;
    }
    m = r;
  }
  return m.flat().map((v) => (v + 0.5) / (size * size) - 0.5);
}
const BAYER4 = bayer(4);
const BAYER8 = bayer(8);

const dither: EffectDef = {
  kind: 'dither', name: 'Dither', blurb: 'Few colours, patterned or diffused',
  params: [
    { key: 'method', label: 'Method', type: 'seg', options: [{ value: 'floyd', label: 'Floyd' }, { value: 'atkinson', label: 'Atkinson' }, { value: 'bayer4', label: 'Bayer 4' }, { value: 'bayer8', label: 'Bayer 8' }] },
    { key: 'colours', label: 'Colours', type: 'seg', options: [{ value: 'pal2', label: '2 inks' }, { value: 'pal3', label: '3 inks' }, { value: 'rgb', label: '8 RGB' }] },
    { key: 'scale', label: 'Pixel size', type: 'range', min: 1, max: 8, step: 1, fmt: (v) => `${v} px` },
  ],
  defaults: { method: 'atkinson', colours: 'pal3', scale: 2 },
  apply(img, p, c) {
    const pal = c.palette;
    const inks = p.colours === 'rgb'
      ? [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [k & 1 ? 255 : 0, k & 2 ? 255 : 0, k & 4 ? 255 : 0])
      : p.colours === 'pal2' ? [hexRgb(pal.bg), hexRgb(pal.ink)] : [hexRgb(pal.bg), hexRgb(pal.ink), hexRgb(pal.accent)];
    const s = Math.max(1, Math.round(n(p, 'scale') * c.scale));
    const W = Math.ceil(img.w / s), H = Math.ceil(img.h / s);
    // work on a small copy (one value per big pixel)
    const buf = new Float32Array(W * H * 3);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (Math.min(img.h - 1, y * s) * img.w + Math.min(img.w - 1, x * s)) * 4, j = (y * W + x) * 3;
      buf[j] = img.d[i]; buf[j + 1] = img.d[i + 1]; buf[j + 2] = img.d[i + 2];
    }
    const nearest = (r: number, g: number, b: number) => {
      let best = 0, bd = Infinity;
      for (let k = 0; k < inks.length; k++) { const q = inks[k]; const dd = (q[0] - r) ** 2 * 0.3 + (q[1] - g) ** 2 * 0.59 + (q[2] - b) ** 2 * 0.11; if (dd < bd) { bd = dd; best = k; } }
      return best;
    };
    const out = new Uint8Array(W * H);
    const m = p.method;
    if (m === 'bayer4' || m === 'bayer8') {
      const mat = m === 'bayer4' ? BAYER4 : BAYER8, N = m === 'bayer4' ? 4 : 8;
      const spread = p.colours === 'rgb' ? 255 : 160;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const t = mat[(y % N) * N + (x % N)] * spread, j = (y * W + x) * 3;
        out[y * W + x] = nearest(buf[j] + t, buf[j + 1] + t, buf[j + 2] + t);
      }
    } else {
      const spreadTo = m === 'atkinson'
        ? [[1, 0, 1 / 8], [2, 0, 1 / 8], [-1, 1, 1 / 8], [0, 1, 1 / 8], [1, 1, 1 / 8], [0, 2, 1 / 8]]
        : [[1, 0, 7 / 16], [-1, 1, 3 / 16], [0, 1, 5 / 16], [1, 1, 1 / 16]];
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const j = (y * W + x) * 3;
        const k = nearest(buf[j], buf[j + 1], buf[j + 2]);
        out[y * W + x] = k;
        const er = buf[j] - inks[k][0], eg = buf[j + 1] - inks[k][1], eb = buf[j + 2] - inks[k][2];
        for (const [dx, dy, f] of spreadTo) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || xx >= W || yy >= H) continue;
          const q = (yy * W + xx) * 3;
          buf[q] += er * f; buf[q + 1] += eg * f; buf[q + 2] += eb * f;
        }
      }
    }
    const d = img.d;
    for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
      const q = inks[out[Math.floor(y / s) * W + Math.floor(x / s)]], i = (y * img.w + x) * 4;
      d[i] = q[0]; d[i + 1] = q[1]; d[i + 2] = q[2];
    }
    return img;
  },
};

const halftone: EffectDef = {
  kind: 'halftone', name: 'Halftone', blurb: 'Printed dots on a rotated screen',
  params: [
    { key: 'cell', label: 'Screen', type: 'range', min: 3, max: 40, step: 0.5, fmt: (v) => `${v} px` },
    { key: 'angle', label: 'Angle', type: 'range', min: 0, max: 90, step: 1, fmt: (v) => `${v}°` },
    { key: 'shape', label: 'Shape', type: 'seg', options: [{ value: 'dot', label: 'Dots' }, { value: 'square', label: 'Squares' }, { value: 'line', label: 'Lines' }] },
    { key: 'colour', label: 'Colour', type: 'seg', options: [{ value: 'ink', label: 'Ink' }, { value: 'photo', label: 'Photo colour' }] },
  ],
  defaults: { cell: 8, angle: 45, shape: 'dot', colour: 'ink' },
  apply(img, p, c) {
    const { d, w, h } = img;
    const pal = c.palette;
    const bg = hexRgb(pal.bg), ink = hexRgb(pal.ink);
    const cell = Math.max(2, n(p, 'cell') * c.scale), a = (n(p, 'angle') * Math.PI) / 180;
    const ca = Math.cos(a), sa = Math.sin(a);
    const src = d.slice();
    const photo = p.colour === 'photo';
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // into screen space, find the cell centre, back out to sample the tone there
      const u = x * ca + y * sa, v = -x * sa + y * ca;
      const cu = (Math.floor(u / cell) + 0.5) * cell, cv = (Math.floor(v / cell) + 0.5) * cell;
      const sx = Math.min(w - 1, Math.max(0, Math.round(cu * ca - cv * sa))), sy = Math.min(h - 1, Math.max(0, Math.round(cu * sa + cv * ca)));
      const j = (sy * w + sx) * 4;
      const dark = 1 - lum(src, j) / 255;
      const shape = p.shape ?? 'dot';
      const on = shape === 'line' ? Math.abs(v - cv) < dark * cell * 0.5
        : shape === 'square' ? Math.max(Math.abs(u - cu), Math.abs(v - cv)) < Math.sqrt(dark) * cell * 0.5
          : (u - cu) ** 2 + (v - cv) ** 2 < (Math.sqrt(dark) * cell * 0.62) ** 2;
      const i = (y * w + x) * 4;
      const col = on ? (photo ? [src[j], src[j + 1], src[j + 2]] : ink) : bg;
      d[i] = col[0]; d[i + 1] = col[1]; d[i + 2] = col[2];
    }
    return img;
  },
};

const scanlines: EffectDef = {
  kind: 'scanlines', name: 'Scanlines', blurb: 'Dark lines like an old screen',
  params: [
    { key: 'gap', label: 'Every', type: 'range', min: 2, max: 12, step: 1, fmt: (v) => `${v} px` },
    { key: 'strength', label: 'Strength', type: 'range', min: 0, max: 1, step: 0.01, fmt: pct },
    { key: 'dir', label: 'Lines', type: 'seg', options: [{ value: 'h', label: 'Across' }, { value: 'v', label: 'Down' }, { value: 'grid', label: 'Grid' }] },
  ],
  defaults: { gap: 3, strength: 0.4, dir: 'h' },
  apply(img, p, c) {
    const { d, w, h } = img;
    const gap = Math.max(2, Math.round(n(p, 'gap') * c.scale)), k = 1 - n(p, 'strength');
    const thick = Math.max(1, Math.round(gap / 3));
    const across = p.dir !== 'v', down = p.dir === 'v' || p.dir === 'grid';
    for (let y = 0; y < h; y++) {
      const row = across && y % gap < thick;
      for (let x = 0; x < w; x++) {
        if (!row && !(down && x % gap < thick)) continue;
        const i = (y * w + x) * 4; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k;
      }
    }
    return img;
  },
};

const grain: EffectDef = {
  kind: 'grain', name: 'Grain', blurb: 'Film noise', random: true,
  params: [
    { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 0.6, step: 0.01, fmt: pct },
    { key: 'size', label: 'Grain size', type: 'range', min: 1, max: 8, step: 1, fmt: (v) => `${v} px` },
    { key: 'mono', label: 'Mono', type: 'bool' },
  ],
  defaults: { amount: 0.1, size: 1, mono: true },
  apply(img, p, c) {
    const { d, w, h } = img, a = n(p, 'amount') * 255, mono = !!p.mono;
    const g = Math.max(1, Math.round((n(p, 'size') || 1) * c.scale));
    const r = rng(c.seed * 7 + c.tick * 131 + 1);
    const GW = Math.ceil(w / g), GH = Math.ceil(h / g);
    const noise = new Float32Array(GW * GH * 3);
    for (let i = 0; i < noise.length; i += 3) {
      if (mono) { const v = (r() - 0.5) * 2 * a; noise[i] = v; noise[i + 1] = v; noise[i + 2] = v; }
      else { noise[i] = (r() - 0.5) * 2 * a; noise[i + 1] = (r() - 0.5) * 2 * a; noise[i + 2] = (r() - 0.5) * 2 * a; }
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, q = (Math.floor(y / g) * GW + Math.floor(x / g)) * 3;
      d[i] += noise[q]; d[i + 1] += noise[q + 1]; d[i + 2] += noise[q + 2];
    }
    return img;
  },
};

/** three passes of a box blur on one float channel, in place */
function blur(ch: Float32Array, w: number, h: number, r: number) {
  if (r < 1) return;
  const tmp = new Float32Array(Math.max(w, h));
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      let acc = 0;
      const o = y * w;
      for (let x = -r; x <= r; x++) acc += ch[o + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) {
        tmp[x] = acc / (2 * r + 1);
        acc += ch[o + Math.min(w - 1, x + r + 1)] - ch[o + Math.max(0, x - r)];
      }
      ch.set(tmp.subarray(0, w), o);
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += ch[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) {
        tmp[y] = acc / (2 * r + 1);
        acc += ch[Math.min(h - 1, y + r + 1) * w + x] - ch[Math.max(0, y - r) * w + x];
      }
      for (let y = 0; y < h; y++) ch[y * w + x] = tmp[y];
    }
  }
}

const glow: EffectDef = {
  kind: 'glow', name: 'Glow', blurb: 'Bright parts bloom',
  params: [
    { key: 'threshold', label: 'From', type: 'range', min: 0, max: 1, step: 0.01, fmt: pct, hint: 'Only pixels brighter than this glow.' },
    { key: 'radius', label: 'Radius', type: 'range', min: 1, max: 60, step: 1, fmt: (v) => `${v} px` },
    { key: 'strength', label: 'Strength', type: 'range', min: 0, max: 3, step: 0.01 },
  ],
  defaults: { threshold: 0.6, radius: 14, strength: 1 },
  apply(img, p, c) {
    const { d, w, h } = img;
    // blur a quarter-size copy: same look, sixteen times less work
    const k = 4, W = Math.ceil(w / k), H = Math.ceil(h / k);
    const th = n(p, 'threshold') * 255;
    const ch = [new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H)];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (Math.min(h - 1, y * k) * w + Math.min(w - 1, x * k)) * 4;
      const l = lum(d, i);
      const f = l > th ? (l - th) / Math.max(1, 255 - th) : 0;
      ch[0][y * W + x] = d[i] * f; ch[1][y * W + x] = d[i + 1] * f; ch[2][y * W + x] = d[i + 2] * f;
    }
    const r = Math.max(1, Math.round((n(p, 'radius') * c.scale) / k));
    ch.forEach((q) => blur(q, W, H, r));
    const st = n(p, 'strength');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, q = Math.min(H - 1, Math.floor(y / k)) * W + Math.min(W - 1, Math.floor(x / k));
      // screen blend
      for (let j = 0; j < 3; j++) { const a = d[i + j], b = Math.min(255, ch[j][q] * st); d[i + j] = 255 - ((255 - a) * (255 - b)) / 255; }
    }
    return img;
  },
};

const vignette: EffectDef = {
  kind: 'vignette', name: 'Vignette', blurb: 'Darker towards the corners',
  params: [
    { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 1, step: 0.01, fmt: pct },
    { key: 'size', label: 'Clear centre', type: 'range', min: 0, max: 1, step: 0.01, fmt: pct },
    { key: 'colour', label: 'Towards', type: 'seg', options: [{ value: 'black', label: 'Black' }, { value: 'bg', label: 'Paper' }, { value: 'ink', label: 'Ink' }] },
  ],
  defaults: { amount: 0.6, size: 0.35, colour: 'black' },
  apply(img, p, c) {
    const { d, w, h } = img;
    const pal = c.palette;
    const to = p.colour === 'bg' ? hexRgb(pal.bg) : p.colour === 'ink' ? hexRgb(pal.ink) : [0, 0, 0];
    const a = n(p, 'amount'), inner = n(p, 'size');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (x / w - 0.5) * 2, dy = (y / h - 0.5) * 2;
      const r = Math.hypot(dx, dy) / Math.SQRT2;
      const t = Math.min(1, Math.max(0, (r - inner) / Math.max(0.01, 1 - inner)));
      const f = a * t * t * (3 - 2 * t);
      const i = (y * w + x) * 4;
      d[i] += (to[0] - d[i]) * f; d[i + 1] += (to[1] - d[i + 1]) * f; d[i + 2] += (to[2] - d[i + 2]) * f;
    }
    return img;
  },
};

const mirror: EffectDef = {
  kind: 'mirror', name: 'Mirror', blurb: 'Fold the picture onto itself',
  params: [
    { key: 'mode', label: 'Fold', type: 'seg', options: [{ value: 'lr', label: 'Sideways' }, { value: 'tb', label: 'Up-down' }, { value: 'quad', label: 'Four ways' }] },
    { key: 'flip', label: 'Keep the other half', type: 'bool' },
  ],
  defaults: { mode: 'lr', flip: false },
  apply(img, p) {
    const { d, w, h } = img;
    const src = d.slice();
    const lr = p.mode !== 'tb', tb = p.mode !== 'lr', flip = !!p.flip;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sx = x, sy = y;
      if (lr && (flip ? x < w / 2 : x >= w / 2)) sx = w - 1 - x;
      if (tb && (flip ? y < h / 2 : y >= h / 2)) sy = h - 1 - y;
      const i = (y * w + x) * 4, j = (sy * w + sx) * 4;
      d[i] = src[j]; d[i + 1] = src[j + 1]; d[i + 2] = src[j + 2];
    }
    return img;
  },
};

const edges: EffectDef = {
  kind: 'edges', name: 'Edges', blurb: 'Outlines, like an ink drawing',
  params: [
    { key: 'strength', label: 'Strength', type: 'range', min: 0.2, max: 6, step: 0.05 },
    { key: 'style', label: 'Style', type: 'seg', options: [{ value: 'ink', label: 'Ink' }, { value: 'neon', label: 'Neon' }, { value: 'over', label: 'Over photo' }] },
  ],
  defaults: { strength: 2, style: 'ink' },
  apply(img, p, c) {
    const { d, w, h } = img;
    const pal = c.palette;
    const bg = hexRgb(pal.bg), ink = hexRgb(pal.ink);
    const L = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) L[i] = lum(d, i * 4);
    const st = n(p, 'strength') / 255;
    const at = (x: number, y: number) => L[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
    const src = d.slice();
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1);
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1);
      const e = Math.min(1, Math.hypot(gx, gy) * st * 0.25);
      const i = (y * w + x) * 4;
      if (p.style === 'neon') { d[i] = src[i] * e; d[i + 1] = src[i + 1] * e; d[i + 2] = src[i + 2] * e; }
      else if (p.style === 'over') { d[i] = src[i] + (ink[0] - src[i]) * e; d[i + 1] = src[i + 1] + (ink[1] - src[i + 1]) * e; d[i + 2] = src[i + 2] + (ink[2] - src[i + 2]) * e; }
      else { d[i] = bg[0] + (ink[0] - bg[0]) * e; d[i + 1] = bg[1] + (ink[1] - bg[1]) * e; d[i + 2] = bg[2] + (ink[2] - bg[2]) * e; }
    }
    return img;
  },
};

const gradmap: EffectDef = {
  kind: 'gradmap', name: 'Gradient map', blurb: 'Tones mapped to the palette',
  params: [
    { key: 'order', label: 'Map', type: 'seg', options: [{ value: 'iba', label: 'Three inks' }, { value: 'ib', label: 'Two inks' }, { value: 'abi', label: 'Inverted' }] },
    { key: 'balance', label: 'Midpoint', type: 'range', min: 0.1, max: 0.9, step: 0.01, fmt: pct },
  ],
  defaults: { order: 'iba', balance: 0.5 },
  apply(img, p, c) {
    const d = img.d;
    const pal = c.palette;
    const ink = hexRgb(pal.ink), bg = hexRgb(pal.bg), acc = hexRgb(pal.accent);
    const stops = p.order === 'ib' ? [ink, bg] : p.order === 'abi' ? [acc, bg, ink] : [ink, acc, bg];
    const mid = n(p, 'balance');
    const ramp = c.ramp;
    // a 256-entry lookup table
    const lut = new Uint8ClampedArray(256 * 3);
    for (let v = 0; v < 256; v++) {
      let t = v / 255;
      t = t < mid ? (t / mid) * 0.5 : 0.5 + ((t - mid) / (1 - mid)) * 0.5;
      if (ramp) { const q = ramp(p.order === 'abi' ? 1 - t : t); for (let j = 0; j < 3; j++) lut[v * 3 + j] = q[j] * 255; continue; }
      const f = t * (stops.length - 1), k = Math.min(stops.length - 2, Math.floor(f)), u = f - k;
      for (let j = 0; j < 3; j++) lut[v * 3 + j] = stops[k][j] + (stops[k + 1][j] - stops[k][j]) * u;
    }
    for (let i = 0; i < d.length; i += 4) {
      const v = Math.min(255, Math.max(0, Math.round(lum(d, i)))) * 3;
      d[i] = lut[v]; d[i + 1] = lut[v + 1]; d[i + 2] = lut[v + 2];
    }
    return img;
  },
};

export const EFFECTS: EffectDef[] = [sort, slices, shift, wave, mirror, dither, halftone, gradmap, edges, glow, pixelate, posterize, scanlines, grain, vignette, adjust];
export const getEffect = (kind: string) => EFFECTS.find((e) => e.kind === kind);
