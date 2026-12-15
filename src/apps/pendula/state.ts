// ---------------------------------------------------------------------------
// Pendula settings and the curves themselves. A harmonograph is a pen moved
// by swinging pendulums: each axis is a sum of decaying sines,
//   x(t) = Σ a·sin(2π f t + φ)·e^(−d t)
// With no damping and one sine per axis it is a Lissajous figure; a rotary
// pendulum swings the paper in a circle; Waves stacks sine-displaced lines.
// ---------------------------------------------------------------------------
import { clamp, mergeKnown } from '../../shared/share';
import type { Path, Pt } from '../../shared/plot';

export type Mode = 'lissajous' | 'harmonograph' | 'rotary' | 'waves';

export interface Osc {
  /** frequency (swings per second) */
  f: number;
  /** phase, degrees */
  p: number;
  /** amplitude 0..1 */
  a: number;
  /** damping per second */
  d: number;
}

export interface Waves { lines: number; amp: number; freq: number; harm: number; drift: number; env: boolean; noise: number }

export interface Settings {
  mode: Mode;
  x1: Osc; x2: Osc; y1: Osc; y2: Osc; r: Osc;
  /** seconds of swing traced */
  duration: number;
  waves: Waves;
  seed: number;
  pal: string;
  weight: number;
  alpha: number;
  /** ink fades into the accent along the line */
  gradient: number;
  preset: string;
}

const o = (f: number, p: number, a: number, d: number): Osc => ({ f, p, a, d });

export const DEFAULTS: Settings = {
  mode: 'harmonograph',
  x1: o(2.01, 0, 0.5, 0.004), x2: o(3, 90, 0.5, 0.0065),
  y1: o(3, 30, 0.5, 0.008), y2: o(2, 0, 0.5, 0.019),
  r: o(1.003, 0, 0.3, 0.004),
  duration: 160,
  waves: { lines: 60, amp: 0.6, freq: 2.5, harm: 3, drift: 0.12, env: true, noise: 0.25 },
  seed: 1215,
  pal: 'paper',
  weight: 0.8,
  alpha: 0.85,
  gradient: 0.35,
  preset: 'classic',
};

export interface Preset { id: string; name: string; blurb: string; s: Partial<Settings> }

export const PRESETS: Preset[] = [
  { id: 'classic', name: 'Classic', blurb: 'Four pendulums at 2:3, slowly dying', s: { mode: 'harmonograph' } },
  { id: 'rose', name: 'Rose', blurb: 'Near-unison swings that precess into petals', s: { mode: 'harmonograph', x1: o(2, 0, 0.6, 0.003), x2: o(2.005, 90, 0.4, 0.004), y1: o(2.002, 90, 0.6, 0.003), y2: o(2, 0, 0.4, 0.004), duration: 260 } },
  { id: 'web', name: 'Web', blurb: '3:4 with heavy damping, a dense centre', s: { mode: 'harmonograph', x1: o(3, 0, 0.6, 0.012), x2: o(4.003, 45, 0.4, 0.009), y1: o(4, 90, 0.6, 0.01), y2: o(3.002, 0, 0.4, 0.014), duration: 140 } },
  { id: 'lissajous-3-2', name: 'Lissajous 3:2', blurb: 'The pretzel, frozen', s: { mode: 'lissajous', x1: o(3, 90, 1, 0), y1: o(2, 0, 1, 0), duration: 1 } },
  { id: 'lissajous-5-4', name: 'Lissajous 5:4', blurb: 'A woven square', s: { mode: 'lissajous', x1: o(5, 90, 1, 0), y1: o(4, 0, 1, 0), duration: 1 } },
  { id: 'drift', name: 'Lissajous drift', blurb: 'A slight detune turns the knot into a shell', s: { mode: 'lissajous', x1: o(3, 90, 1, 0), y1: o(2.004, 0, 1, 0), duration: 120 } },
  { id: 'rotary', name: 'Rotary', blurb: 'The paper swings in circles under the pen', s: { mode: 'rotary', x1: o(2, 0, 0.5, 0.005), y1: o(3.001, 90, 0.5, 0.006), r: o(1.003, 0, 0.45, 0.003), duration: 220 } },
  { id: 'spiral-flower', name: 'Spiral flower', blurb: 'A circling pen over a slow rotary table: petals that spiral in', s: { mode: 'rotary', x1: o(3, 0, 0.45, 0.006), y1: o(3, 90, 0.45, 0.006), r: o(1.004, 0, 0.5, 0.003), duration: 300 } },
  { id: 'waves', name: 'Waves', blurb: 'Stacked lines bent by drifting sines', s: { mode: 'waves' } },
  { id: 'moire', name: 'Moiré', blurb: 'Many fine lines, phase drift makes interference', s: { mode: 'waves', waves: { lines: 140, amp: 0.4, freq: 1.5, harm: 2, drift: 0.035, env: false, noise: 0 }, weight: 0.5 } },
];

const MODES: Mode[] = ['lissajous', 'harmonograph', 'rotary', 'waves'];

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  if (!MODES.includes(s.mode)) s.mode = 'harmonograph';
  for (const k of ['x1', 'x2', 'y1', 'y2', 'r'] as const) {
    const q = s[k];
    q.f = clamp(q.f, 0, 12); q.p = clamp(q.p, -360, 360); q.a = clamp(q.a, 0, 1); q.d = clamp(q.d, 0, 0.1);
  }
  s.duration = clamp(s.duration, 1, 600);
  s.waves.lines = Math.round(clamp(s.waves.lines, 2, 300));
  s.waves.harm = Math.round(clamp(s.waves.harm, 1, 8));
  s.waves.amp = clamp(s.waves.amp, 0, 3);
  s.waves.freq = clamp(s.waves.freq, 0.1, 20);
  s.waves.drift = clamp(s.waves.drift, -1, 1);
  s.waves.noise = clamp(s.waves.noise, 0, 1);
  s.weight = clamp(s.weight, 0.1, 6);
  s.alpha = clamp(s.alpha, 0.05, 1);
  s.gradient = clamp(s.gradient, 0, 1);
  return s;
}

// ---------- the curves ----------
const TAU = Math.PI * 2;
const wave = (q: Osc, t: number) => q.a * Math.sin(TAU * q.f * t + (q.p * Math.PI) / 180) * Math.exp(-q.d * t);

function rng(seed: number) {
  let x = seed >>> 0 || 1;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; };
}

/** smooth 1D value noise */
function noise1(seed: number) {
  const r = rng(seed);
  const tab = Array.from({ length: 256 }, () => r() * 2 - 1);
  return (x: number) => {
    const i = Math.floor(x), f = x - i;
    const a = tab[i & 255], b = tab[(i + 1) & 255];
    const u = f * f * (3 - 2 * f);
    return a + (b - a) * u;
  };
}

/** samples per second of swing: enough for smooth curves at the fastest frequency */
function rate(s: Settings) {
  const fmax = Math.max(s.x1.f, s.x2.f, s.y1.f, s.y2.f, s.mode === 'rotary' ? s.r.f : 0, 0.5);
  return Math.max(60, fmax * 48);
}

/** the drawing as polylines in a unit box (about −1..1), y down */
export function trace(s: Settings): Path[] {
  if (s.mode === 'waves') return traceWaves(s);
  const lis = s.mode === 'lissajous';
  // a pure Lissajous closes after one common period; trace exactly that
  const T = lis && s.duration <= 1 ? lissajousPeriod(s.x1.f, s.y1.f) : s.duration;
  const n = Math.min(120000, Math.ceil(T * rate(s)));
  const pts: Pt[] = new Array(n + 1);
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * T;
    let x: number, y: number;
    if (lis) {
      x = wave({ ...s.x1, d: s.x1.d }, t);
      y = wave({ ...s.y1, d: s.y1.d }, t);
    } else {
      x = wave(s.x1, t) + (s.mode === 'harmonograph' ? wave(s.x2, t) : 0);
      y = wave(s.y1, t) + (s.mode === 'harmonograph' ? wave(s.y2, t) : 0);
      if (s.mode === 'rotary') {
        const ang = TAU * s.r.f * t + (s.r.p * Math.PI) / 180;
        const k = s.r.a * Math.exp(-s.r.d * t);
        x += k * Math.cos(ang);
        y += k * Math.sin(ang);
      }
    }
    pts[i] = [x, -y];
  }
  return [pts];
}

function lissajousPeriod(fx: number, fy: number): number {
  // smallest T with fx·T and fy·T both whole, for rational-ish ratios
  for (let q = 1; q <= 64; q++) {
    const T = q / Math.min(fx || 1, fy || 1);
    if (Math.abs(fx * T - Math.round(fx * T)) < 1e-6 && Math.abs(fy * T - Math.round(fy * T)) < 1e-6) return T;
  }
  return 20 / Math.max(0.1, Math.min(fx, fy));
}

function traceWaves(s: Settings): Path[] {
  const w = s.waves;
  const r = rng(s.seed);
  const phases = Array.from({ length: w.harm }, () => r());
  const nz = noise1(s.seed + 7);
  const out: Path[] = [];
  const cols = 480;
  const gap = 2 / w.lines;
  for (let i = 0; i < w.lines; i++) {
    const base = -1 + gap * (i + 0.5);
    const line: Pt[] = [];
    for (let c = 0; c <= cols; c++) {
      const u = c / cols;
      let d = 0;
      for (let k = 1; k <= w.harm; k++) d += Math.sin(TAU * (w.freq * k * u + w.drift * i * k + phases[k - 1])) / k;
      d += w.noise * nz(u * 6 + i * 0.37) * 1.5;
      if (w.env) d *= Math.pow(Math.sin(Math.PI * u), 2);
      line.push([u * 2 - 1, base - d * w.amp * gap * 3]);
    }
    out.push(line);
  }
  return out;
}

/** a fresh random recipe in the current mode */
export function randomise(s: Settings, seed: number): Settings {
  const r = rng(seed);
  const ratios = [1, 1.5, 2, 3, 4, 5];
  const pick = () => ratios[Math.floor(r() * ratios.length)];
  const det = () => (r() - 0.5) * 0.012;
  const osc = (): Osc => ({ f: +(pick() + det()).toFixed(4), p: Math.round(r() * 360), a: +(0.3 + r() * 0.5).toFixed(2), d: +(0.002 + r() * 0.014).toFixed(4) });
  if (s.mode === 'waves') {
    return { ...s, seed, preset: 'custom', waves: { ...s.waves, freq: +(0.8 + r() * 4).toFixed(2), harm: 1 + Math.floor(r() * 4), drift: +((r() - 0.5) * 0.3).toFixed(3), noise: +(r() * 0.5).toFixed(2), amp: +(0.3 + r() * 0.8).toFixed(2) } };
  }
  if (s.mode === 'lissajous') {
    return { ...s, seed, preset: 'custom', x1: { f: pick(), p: Math.round(r() * 180), a: 1, d: 0 }, y1: { f: pick(), p: 0, a: 1, d: 0 }, duration: 1 };
  }
  return { ...s, seed, preset: 'custom', x1: osc(), x2: osc(), y1: osc(), y2: osc(), r: { ...osc(), a: +(0.2 + r() * 0.3).toFixed(2), d: +(0.001 + r() * 0.006).toFixed(4) } };
}
