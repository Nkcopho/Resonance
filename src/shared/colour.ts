// ---------------------------------------------------------------------------
// Colour effects every tool can share. The suite palettes are three colours
// (bg, ink, accent); this turns them into moving colour the way Fractal
// Bloom does with its ramps, palette shift and palette spin:
//
//   palette   ink and accent as picked, optionally hue-rotated
//   ramp      a seamless ink -> accent -> ink gradient along the drawing
//   spectrum  the full hue wheel at the ink's lightness and chroma
//
// `hue` turns the whole palette (bg included) in OKLCH, `shift` slides where
// the drawing samples the ramp, and `spin` moves it over time (turns per
// second). Mixing happens in OKLab so gradients stay even and bright.
// Works with Chroma's custom palettes: anything getPalette() returns.
// ---------------------------------------------------------------------------
import type { Palette } from './palettes';

export type RGB = [number, number, number]; // 0..1 sRGB
export type ColourMode = 'palette' | 'ramp' | 'spectrum';

export interface ColourFx {
  mode: ColourMode;
  /** turn the whole palette, degrees */
  hue: number;
  /** where the drawing starts on the ramp, 0..1 */
  shift: number;
  /** ramp (or, in palette mode, hue) turns per second */
  spin: number;
}

export const FX_DEFAULT: ColourFx = { mode: 'palette', hue: 0, shift: 0, spin: 0 };

const MODES: ColourMode[] = ['palette', 'ramp', 'spectrum'];
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

export function sanitizeFx(v: unknown): ColourFx {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<ColourFx>;
  return {
    mode: MODES.includes(o.mode as ColourMode) ? (o.mode as ColourMode) : 'palette',
    hue: num(o.hue, 0, -180, 180),
    shift: num(o.shift, 0, 0, 1),
    spin: num(o.spin, 0, -1, 1),
  };
}

export const fxIsPlain = (fx: ColourFx) => fx.mode === 'palette' && fx.hue === 0 && fx.spin === 0;

// ---------- OKLab / OKLCH ----------
const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const toSrgb = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);
const c01 = (v: number) => Math.min(1, Math.max(0, v));

export function hexRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
export function rgbHex([r, g, b]: RGB): string {
  const x = (v: number) => Math.round(c01(v) * 255).toString(16).padStart(2, '0');
  return `#${x(r)}${x(g)}${x(b)}`;
}
export const rgbCss = ([r, g, b]: RGB, a = 1) => `rgba(${Math.round(c01(r) * 255)},${Math.round(c01(g) * 255)},${Math.round(c01(b) * 255)},${a})`;

export function rgbToOklab([r, g, b]: RGB): RGB {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
export function oklabToRgb([L, a, b]: RGB): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    c01(toSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s)),
    c01(toSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s)),
    c01(toSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)),
  ];
}
/** turn a colour's hue in OKLCH, keeping lightness and chroma */
export function rotateHue(rgb: RGB, deg: number): RGB {
  if (!deg) return rgb;
  const [L, a, b] = rgbToOklab(rgb);
  const t = (deg * Math.PI) / 180, cs = Math.cos(t), sn = Math.sin(t);
  return oklabToRgb([L, a * cs - b * sn, a * sn + b * cs]);
}
export function mixOklab(x: RGB, y: RGB, t: number): RGB {
  const A = rgbToOklab(x), B = rgbToOklab(y);
  return oklabToRgb([A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t]);
}

// ---------- palettes in motion ----------
const frac = (v: number) => v - Math.floor(v);

/** the palette turned by fx.hue (and, in palette mode, by spin over time) */
export function fxPalette(pal: Palette, fx: ColourFx, time = 0): Palette {
  const deg = fx.hue + (fx.mode === 'palette' ? fx.spin * 360 * time : 0);
  if (!deg) return pal;
  const r = (h: string) => rgbHex(rotateHue(hexRgb(h), deg));
  return { ...pal, bg: r(pal.bg), ink: r(pal.ink), accent: r(pal.accent) };
}

export type Ramp = (t: number) => RGB;

/**
 * Colour along a drawing: t 0..1 (depth, position along a line, level).
 * Built once per frame; cheap to call per element (a 256-step table).
 */
export function makeRamp(pal: Palette, fx: ColourFx, time = 0): Ramp {
  const p = fxPalette(pal, fx, time);
  const ink = hexRgb(p.ink), acc = hexRgb(p.accent);
  if (fx.mode === 'palette') {
    return (t) => (t >= 1 ? acc : t <= 0 ? ink : mixOklab(ink, acc, t));
  }
  const N = 256;
  const tab: RGB[] = new Array(N);
  if (fx.mode === 'ramp') {
    // ink -> accent -> ink, so it wraps without a seam
    for (let i = 0; i < N; i++) { const u = i / N; tab[i] = mixOklab(ink, acc, u < 0.5 ? u * 2 : 2 - u * 2); }
  } else {
    // the hue wheel at the ink's lightness, with enough chroma to read as colour
    const [L, a, b] = rgbToOklab(ink);
    const Lc = Math.min(0.85, Math.max(0.45, L));
    const C = Math.max(0.12, Math.hypot(a, b));
    const h0 = Math.atan2(b, a);
    for (let i = 0; i < N; i++) { const h = h0 + (i / N) * Math.PI * 2; tab[i] = oklabToRgb([Lc, C * Math.cos(h), C * Math.sin(h)]); }
  }
  const off = fx.shift + fx.spin * time;
  return (t) => tab[Math.floor(frac(t + off) * N) % N] ?? tab[0];
}

/** a ramp as n colours, for shaders (uniform vec3 array) */
export function rampStops(ramp: Ramp, n = 16): Float32Array {
  const out = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const c = ramp(i / n); out.set(c, i * 3); }
  return out;
}

/** GLSL: sample a 16-stop ramp uploaded with rampStops(); wraps */
export const RAMP_GLSL = `
uniform vec3 uRamp[16];
vec3 ramp(float t) {
  t = fract(t) * 16.0;
  int i = int(floor(t));
  return mix(uRamp[i], uRamp[(i + 1) % 16], fract(t));
}
`;
