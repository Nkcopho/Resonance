// ---------------------------------------------------------------------------
// Colour science for Chroma: sRGB <-> OKLab <-> OKLCH (Björn Ottosson's
// perceptual space), gamut mapping by reducing chroma, WCAG contrast, and
// k-means in OKLab for pulling palettes out of photos.
// ---------------------------------------------------------------------------
export type RGB = [number, number, number]; // 0..1, gamma-encoded sRGB
export interface LCH { l: number; c: number; h: number } // l 0..1, c 0..~0.37, h degrees

const toLin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const toGam = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);

export function hexToRgb(hex: string): RGB {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255];
}
export function rgbToHex([r, g, b]: RGB): string {
  const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`.toUpperCase();
}

export function rgbToLab([r, g, b]: RGB): [number, number, number] {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
/** linear (unclamped) sRGB from OKLab */
function labToLin(L: number, a: number, b: number): RGB {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}
export function labToRgb(L: number, a: number, b: number): RGB {
  const [r, g, bl] = labToLin(L, a, b);
  return [toGam(Math.min(1, Math.max(0, r))), toGam(Math.min(1, Math.max(0, g))), toGam(Math.min(1, Math.max(0, bl)))];
}

export function hexToLch(hex: string): LCH {
  const [L, a, b] = rgbToLab(hexToRgb(hex));
  const c = Math.hypot(a, b);
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  return { l: L, c, h };
}

const inGamut = (L: number, a: number, b: number) => labToLin(L, a, b).every((v) => v >= -0.0005 && v <= 1.0005);

/** OKLCH to hex, pulling chroma in until the colour fits sRGB */
export function lchToHex({ l, c, h }: LCH): string {
  const hr = (h * Math.PI) / 180;
  const ca = Math.cos(hr), sa = Math.sin(hr);
  if (!inGamut(l, c * ca, c * sa)) {
    let lo = 0, hi = c;
    for (let i = 0; i < 18; i++) { const mid = (lo + hi) / 2; if (inGamut(l, mid * ca, mid * sa)) lo = mid; else hi = mid; }
    c = lo;
  }
  return rgbToHex(labToRgb(l, c * ca, c * sa));
}

// ---------- contrast ----------
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map(toLin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export function contrast(a: string, b: string): number {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}
export const grade = (r: number) => (r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : 'Fail');

// ---------- photo palettes ----------
/** k most representative colours of the pixels (k-means++ in OKLab), darkest first */
export function extract(data: ImageData, k: number, seed: number): string[] {
  const px: [number, number, number][] = [];
  const step = Math.max(1, Math.floor((data.width * data.height) / 6000));
  for (let i = 0; i < data.width * data.height; i += step) {
    const j = i * 4;
    if (data.data[j + 3] < 128) continue;
    px.push(rgbToLab([data.data[j] / 255, data.data[j + 1] / 255, data.data[j + 2] / 255]));
  }
  if (!px.length) return [];
  let x = seed >>> 0 || 1;
  const r = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
  const d2 = (p: number[], q: number[]) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
  const cents: number[][] = [px[Math.floor(r() * px.length)].slice()];
  while (cents.length < k) {
    const dist = px.map((p) => Math.min(...cents.map((c) => d2(p, c))));
    const total = dist.reduce((a, b) => a + b, 0);
    let t = r() * total, pick = 0;
    for (let i = 0; i < dist.length; i++) { t -= dist[i]; if (t <= 0) { pick = i; break; } }
    cents.push(px[pick].slice());
  }
  for (let it = 0; it < 14; it++) {
    const sum = cents.map(() => [0, 0, 0, 0]);
    for (const p of px) {
      let best = 0, bd = Infinity;
      cents.forEach((c, i) => { const d = d2(p, c); if (d < bd) { bd = d; best = i; } });
      const s = sum[best]; s[0] += p[0]; s[1] += p[1]; s[2] += p[2]; s[3]++;
    }
    sum.forEach((s, i) => { if (s[3]) cents[i] = [s[0] / s[3], s[1] / s[3], s[2] / s[3]]; });
  }
  return cents.sort((a, b) => a[0] - b[0]).map((c) => rgbToHex(labToRgb(c[0], c[1], c[2])));
}

// ---------- colour vision ----------
export type Vision = 'normal' | 'protan' | 'deutan' | 'tritan' | 'grey';
/** Machado, Oliveira & Fernandes (2009), full severity, on linear RGB */
const CVD: Record<'protan' | 'deutan' | 'tritan', number[]> = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
/** how a colour looks to someone with that kind of colour blindness */
export function simulate(hex: string, v: Vision): string {
  if (v === 'normal') return hex;
  const [r, g, b] = hexToRgb(hex).map(toLin);
  if (v === 'grey') { const y = toGam(0.2126 * r + 0.7152 * g + 0.0722 * b); return rgbToHex([y, y, y]); }
  const m = CVD[v];
  const out: RGB = [m[0] * r + m[1] * g + m[2] * b, m[3] * r + m[4] * g + m[5] * b, m[6] * r + m[7] * g + m[8] * b];
  return rgbToHex(out.map((x) => toGam(Math.min(1, Math.max(0, x)))) as RGB);
}
