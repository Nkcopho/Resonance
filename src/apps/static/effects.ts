// ---------------------------------------------------------------------------
// Static's effects. Each takes RGBA pixels and returns RGBA pixels; the stack
// runs them top to bottom. Parameters are plain numbers, strings and
// booleans so a whole stack fits in a share link.
// ---------------------------------------------------------------------------
import { getPalette } from '../../shared/palettes';
import { rng } from '../../shared/random';

export type Val = number | string | boolean;
export type Params = Record<string, Val>;

export interface Img { d: Uint8ClampedArray<ArrayBuffer>; w: number; h: number }
export interface Ctx { pal: string; seed: number; tick: number; /** preview pixels per export pixel: keeps sizes consistent */ scale: number }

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
    { key: 'reverse', label: 'Reverse', type: 'bool' },
  ],
  defaults: { dir: 'h', key: 'light', lo: 0.25, hi: 0.85, reverse: false },
  apply(img, p) {
    const { d, w, h } = img;
    const vert = p.dir === 'v';
    const lo = n(p, 'lo') * 255, hi = n(p, 'hi') * 255, rev = !!p.reverse, byHue = p.key === 'hue';
    const lines = vert ? w : h, len = vert ? h : w;
    const idx = (line: number, k: number) => (vert ? k * w + line : line * w + k) * 4;
    const keys = new Uint32Array(len);
    const tmp = new Uint8ClampedArray(len * 4);
    for (let line = 0; line < lines; line++) {
      let k = 0;
      while (k < len) {
        while (k < len) { const l = lum(d, idx(line, k)); if (l >= lo && l <= hi) break; k++; }
        const start = k;
        while (k < len) { const l = lum(d, idx(line, k)); if (l < lo || l > hi) break; k++; }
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
  ],
  defaults: { amp: 0.02, freq: 6 },
  apply(img, p, c) {
    const { d, w, h } = img;
    const src = d.slice();
    const amp = n(p, 'amp') * w, f = n(p, 'freq'), ph = c.tick * 0.35;
    for (let y = 0; y < h; y++) {
      const off = Math.round(amp * Math.sin((y / h) * f * Math.PI * 2 + ph));
      for (let x = 0; x < w; x++) {
        const sx = Math.min(w - 1, Math.max(0, x - off));
        const i = (y * w + x) * 4, j = (y * w + sx) * 4;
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
    const pal = getPalette(c.pal);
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
    { key: 'colour', label: 'Dots', type: 'seg', options: [{ value: 'ink', label: 'Ink' }, { value: 'photo', label: 'Photo colour' }] },
  ],
  defaults: { cell: 8, angle: 45, colour: 'ink' },
  apply(img, p, c) {
    const { d, w, h } = img;
    const pal = getPalette(c.pal);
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
      const r = Math.sqrt(dark) * cell * 0.62;
      const on = (u - cu) ** 2 + (v - cv) ** 2 < r * r;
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
  ],
  defaults: { gap: 3, strength: 0.4 },
  apply(img, p, c) {
    const { d, w, h } = img;
    const gap = Math.max(2, Math.round(n(p, 'gap') * c.scale)), k = 1 - n(p, 'strength');
    const thick = Math.max(1, Math.round(gap / 3));
    for (let y = 0; y < h; y++) {
      if (y % gap >= thick) continue;
      for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; d[i] *= k; d[i + 1] *= k; d[i + 2] *= k; }
    }
    return img;
  },
};

const grain: EffectDef = {
  kind: 'grain', name: 'Grain', blurb: 'Film noise', random: true,
  params: [
    { key: 'amount', label: 'Amount', type: 'range', min: 0, max: 0.6, step: 0.01, fmt: pct },
    { key: 'mono', label: 'Mono', type: 'bool' },
  ],
  defaults: { amount: 0.1, mono: true },
  apply(img, p, c) {
    const d = img.d, a = n(p, 'amount') * 255, mono = !!p.mono;
    const r = rng(c.seed * 7 + c.tick * 131 + 1);
    for (let i = 0; i < d.length; i += 4) {
      if (mono) { const v = (r() - 0.5) * 2 * a; d[i] += v; d[i + 1] += v; d[i + 2] += v; }
      else { d[i] += (r() - 0.5) * 2 * a; d[i + 1] += (r() - 0.5) * 2 * a; d[i + 2] += (r() - 0.5) * 2 * a; }
    }
    return img;
  },
};

export const EFFECTS: EffectDef[] = [sort, slices, shift, wave, dither, halftone, pixelate, posterize, scanlines, grain, adjust];
export const getEffect = (kind: string) => EFFECTS.find((e) => e.kind === kind);
