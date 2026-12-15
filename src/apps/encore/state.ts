// ---------------------------------------------------------------------------
// Encore settings: the scene, the performable controls, and the colour.
// Every control in PARAMS can be moved by a MIDI knob (MIDI learn).
// ---------------------------------------------------------------------------
import { clamp, mergeKnown } from '../../shared/share';
import { FX_DEFAULT, sanitizeFx, type ColourFx } from '../../shared/colour';

export type SceneId = 'halo' | 'scope' | 'ridges' | 'swarm' | 'tunnel' | 'mirror' | 'bars' | 'orbits' | 'rain' | 'grid' | 'bloom' | 'web' | 'shock' | 'polar' | 'strings' | 'stars' | 'blob' | 'arcs' | 'halftone' | 'spiral';

export const SCENES: { id: SceneId; name: string; blurb: string; shape: string }[] = [
  { id: 'halo', name: 'Halo', blurb: 'The spectrum as a ring of rays', shape: 'Ray spread' },
  { id: 'scope', name: 'Scope', blurb: 'The waveform itself, line or XY figure', shape: 'Line to XY' },
  { id: 'ridges', name: 'Ridges', blurb: 'Spectrum history as a landscape', shape: 'Perspective' },
  { id: 'swarm', name: 'Swarm', blurb: 'Particles that burst on every beat', shape: 'Swirl' },
  { id: 'tunnel', name: 'Tunnel', blurb: 'Polygons rushing toward you', shape: 'Sides' },
  { id: 'mirror', name: 'Mirror', blurb: 'A kaleidoscope of the waveform', shape: 'Curl' },
  { id: 'bars', name: 'Bars', blurb: 'Spectrum bars mirrored from the centre line', shape: 'Bar count' },
  { id: 'orbits', name: 'Orbits', blurb: 'A planet per band, swinging out with its loudness', shape: 'Ellipse' },
  { id: 'rain', name: 'Rain', blurb: 'Streaks that pour with the highs and splash on beats', shape: 'Wind' },
  { id: 'grid', name: 'Grid', blurb: 'A mesh rippled by the spectrum from the centre', shape: 'Density' },
  { id: 'bloom', name: 'Bloom', blurb: 'Rose curves that open with the bass', shape: 'Petal shape' },
  { id: 'shock', name: 'Shockwave', blurb: 'Kicks, snares and hats each send out their own rings', shape: 'Ring speed' },
  { id: 'polar', name: 'Polar', blurb: 'The spectrum over time, wrapped into a disc', shape: 'Twist' },
  { id: 'strings', name: 'Strings', blurb: 'A string per band, plucked by its loudness', shape: 'String count' },
  { id: 'stars', name: 'Stars', blurb: 'A starfield that surges with the level and jumps on kicks', shape: 'Depth' },
  { id: 'blob', name: 'Blob', blurb: 'Three soft shapes: bass inside, mids, highs outside', shape: 'Smoothness' },
  { id: 'arcs', name: 'Arcs', blurb: 'Lightning on snares, sparks on hats', shape: 'Branching' },
  { id: 'halftone', name: 'Halftone', blurb: 'A dot screen: bass in the middle, highs at the edge', shape: 'Dot density' },
  { id: 'spiral', name: 'Spiral', blurb: 'The spectrum laid along a turning spiral', shape: 'Turns' },
  { id: 'web', name: 'Web', blurb: 'Drifting points that link up as the sound swells', shape: 'Reach' },
];

export interface Params {
  /** how hard the visuals react */
  gain: number;
  /** feedback: how much of the last frame stays */
  trails: number;
  /** feedback zoom per frame, −1..1 */
  zoom: number;
  /** feedback spin per frame, −1..1 */
  spin: number;
  /** n-fold symmetry */
  sym: number;
  /** the scene's own control, 0..1 */
  shape: number;
  accent: number;
  weight: number;
  /** scene size */
  size: number;
  /** the whole scene turns, −1..1 */
  turn: number;
  /** how slowly the spectrum falls back, 0 = jumpy */
  smooth: number;
  /** how easily a beat is detected */
  sens: number;
  /** the background flashes accent on each beat */
  strobe: number;
  /** trails turn through the hues as they fade, −1..1 */
  hueDrift: number;
  /** trails ripple, more with the bass */
  warp: number;
  /** trails soften as they fade */
  blur: number;
  /** trails split into red and blue, wider on beats */
  split: number;
  /** kaleidoscope wedges in the feedback, 0–1 = off */
  mirror: number;
  /** trails drift along a swirling field */
  flow: number;
  /** trails slide sideways / up, −1..1 */
  driftX: number;
  driftY: number;
  /** trails age toward the accent colour */
  tint: number;
  // post effects, on the final image
  bloom: number;
  pixel: number;
  poster: number;
  sat: number;
  invert: number;
  shake: number;
  scan: number;
  vignette: number;
  grain: number;
}

export type ParamKey = keyof Params;

export type ParamGroup = 'Scene' | 'Feedback' | 'Post' | 'Sound';
export const PARAM_GROUPS: ParamGroup[] = ['Scene', 'Feedback', 'Post', 'Sound'];

export const PARAMS: { key: ParamKey; group: ParamGroup; label: string; min: number; max: number; step: number; hint?: string }[] = [
  { key: 'gain', group: 'Sound', label: 'Reactivity', min: 0.2, max: 3, step: 0.01, hint: 'How hard the scene answers the sound.' },
  { key: 'trails', group: 'Feedback', label: 'Trails', min: 0, max: 0.97, step: 0.01, hint: 'How much of the last frame stays.' },
  { key: 'zoom', group: 'Feedback', label: 'Feedback zoom', min: -1, max: 1, step: 0.01, hint: 'Trails drift outward or inward.' },
  { key: 'spin', group: 'Feedback', label: 'Feedback spin', min: -1, max: 1, step: 0.01 },
  { key: 'hueDrift', group: 'Feedback', label: 'Trail hue drift', min: -1, max: 1, step: 0.01, hint: 'Trails turn through the colour wheel as they fade.' },
  { key: 'warp', group: 'Feedback', label: 'Warp', min: 0, max: 1, step: 0.01, hint: 'Trails ripple, harder with the bass.' },
  { key: 'blur', group: 'Feedback', label: 'Smear', min: 0, max: 1, step: 0.01, hint: 'Trails soften into glow as they fade.' },
  { key: 'split', group: 'Feedback', label: 'RGB split', min: 0, max: 1, step: 0.01, hint: 'Trails separate into red and blue, wider on beats.' },
  { key: 'mirror', group: 'Feedback', label: 'Kaleidoscope', min: 0, max: 12, step: 1, hint: 'Folds the trails into mirrored wedges. 0 or 1 is off.' },
  { key: 'flow', group: 'Feedback', label: 'Flow', min: 0, max: 1, step: 0.01, hint: 'Trails drift along a swirling field, like smoke.' },
  { key: 'driftX', group: 'Feedback', label: 'Drift sideways', min: -1, max: 1, step: 0.01 },
  { key: 'driftY', group: 'Feedback', label: 'Drift up', min: -1, max: 1, step: 0.01, hint: 'Trails slide away, like rising heat.' },
  { key: 'tint', group: 'Feedback', label: 'Trail tint', min: 0, max: 1, step: 0.01, hint: 'Trails age toward the accent colour. Gives hue drift something to turn on grey palettes.' },
  { key: 'bloom', group: 'Post', label: 'Bloom', min: 0, max: 1, step: 0.01, hint: 'Ink glows into its surroundings.' },
  { key: 'sat', group: 'Post', label: 'Saturation', min: 0, max: 2, step: 0.01 },
  { key: 'poster', group: 'Post', label: 'Posterize', min: 0, max: 1, step: 0.01, hint: 'Fewer colour levels, flat bands.' },
  { key: 'pixel', group: 'Post', label: 'Pixelate', min: 0, max: 1, step: 0.01 },
  { key: 'invert', group: 'Post', label: 'Beat invert', min: 0, max: 1, step: 1, hint: 'The image flips to its negative on each beat.' },
  { key: 'shake', group: 'Post', label: 'Beat shake', min: 0, max: 1, step: 0.01 },
  { key: 'scan', group: 'Post', label: 'Scanlines', min: 0, max: 1, step: 0.01 },
  { key: 'vignette', group: 'Post', label: 'Vignette', min: 0, max: 1, step: 0.01 },
  { key: 'grain', group: 'Post', label: 'Grain', min: 0, max: 1, step: 0.01 },
  { key: 'sym', group: 'Scene', label: 'Symmetry', min: 1, max: 12, step: 1 },
  { key: 'shape', group: 'Scene', label: 'Shape', min: 0, max: 1, step: 0.01 },
  { key: 'accent', group: 'Scene', label: 'Accent', min: 0, max: 1, step: 0.01, hint: 'How often peaks and beats flash in the accent colour.' },
  { key: 'weight', group: 'Scene', label: 'Line weight', min: 0.5, max: 6, step: 0.1 },
  { key: 'size', group: 'Scene', label: 'Size', min: 0.3, max: 2, step: 0.01 },
  { key: 'turn', group: 'Scene', label: 'Turn', min: -1, max: 1, step: 0.01, hint: 'The whole scene spins slowly one way or the other.' },
  { key: 'smooth', group: 'Sound', label: 'Smoothing', min: 0, max: 0.95, step: 0.01, hint: 'Low is twitchy and instant; high glides.' },
  { key: 'sens', group: 'Sound', label: 'Beat sensitivity', min: 0, max: 1, step: 0.01, hint: 'Higher catches softer beats.' },
  { key: 'strobe', group: 'Sound', label: 'Beat strobe', min: 0, max: 1, step: 0.01, hint: 'The background flashes the accent on each beat.' },
];

/** what a control can follow */
export type ModSrc = 'bass' | 'mid' | 'treble' | 'level' | 'kick' | 'snare' | 'hat';
export const MOD_SOURCES: { value: ModSrc; label: string }[] = [
  { value: 'bass', label: 'Bass' },
  { value: 'mid', label: 'Mid' },
  { value: 'treble', label: 'High' },
  { value: 'level', label: 'Level' },
  { value: 'kick', label: 'Kick hit' },
  { value: 'snare', label: 'Snare hit' },
  { value: 'hat', label: 'Hat hit' },
];
export interface Mod { src: ModSrc; /** −1..1 of the control's full range */ amt: number }
export type Mods = Partial<Record<ParamKey, Mod>>;

export interface Bands { low: number; high: number; auto: boolean }

export interface Settings {
  scene: SceneId;
  pal: string;
  p: Params;
  /** shared colour effects (mode, hue, shift, spin) */
  fx: ColourFx;
  /** controls that follow a band or a hit */
  mods: Mods;
  /** where bass ends and highs begin, and auto-level */
  bands: Bands;
}

export const DEFAULTS: Settings = {
  scene: 'halo',
  pal: 'noir',
  p: { gain: 1, trails: 0.7, zoom: 0.25, spin: 0.1, sym: 2, shape: 0.5, accent: 0.5, weight: 1.6, size: 1, turn: 0, smooth: 0.3, sens: 0.5, strobe: 0, hueDrift: 0, warp: 0, blur: 0, split: 0, mirror: 0, flow: 0, driftX: 0, driftY: 0, tint: 0, bloom: 0, pixel: 0, poster: 0, sat: 1, invert: 0, shake: 0, scan: 0, vignette: 0, grain: 0 },
  fx: FX_DEFAULT,
  mods: {},
  bands: { low: 160, high: 4000, auto: true },
};

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  if (!SCENES.some((x) => x.id === s.scene)) s.scene = 'halo';
  for (const d of PARAMS) s.p[d.key] = clamp(s.p[d.key], d.min, d.max);
  s.p.sym = Math.round(s.p.sym);
  s.fx = sanitizeFx(s.fx);
  const raw = (v && typeof v === 'object' ? (v as { mods?: unknown }).mods : null) as Record<string, unknown> | null;
  const mods: Mods = {};
  if (raw && typeof raw === 'object') {
    for (const d of PARAMS) {
      const m = raw[d.key] as Partial<Mod> | undefined;
      if (m && MOD_SOURCES.some((x) => x.value === m.src) && typeof m.amt === 'number' && Number.isFinite(m.amt)) mods[d.key] = { src: m.src!, amt: clamp(m.amt, -1, 1) };
    }
  }
  s.mods = mods;
  s.bands.low = clamp(s.bands.low, 40, 600);
  s.bands.high = clamp(s.bands.high, Math.max(800, s.bands.low * 2), 12000);
  return s;
}

/** the Feedback and Post controls, so a look starts from a clean slate */
export const LOOK_KEYS = PARAMS.filter((d) => d.group === 'Feedback' || d.group === 'Post').map((d) => d.key);

/** feedback looks: a starting point for the Feedback, Post and colour controls */
export const LOOKS: { id: string; name: string; blurb: string; p: Partial<Params>; fx: Partial<ColourFx>; mods?: Mods }[] = [
  { id: 'clean', name: 'Clean', blurb: 'Short trails, palette colours', p: { trails: 0.55, zoom: 0.15, spin: 0.05, hueDrift: 0, warp: 0, blur: 0, split: 0, mirror: 0, flow: 0, driftX: 0, driftY: 0, tint: 0, bloom: 0, pixel: 0, poster: 0, sat: 1, invert: 0, shake: 0, scan: 0, vignette: 0, grain: 0 }, fx: { mode: 'palette', spin: 0 } },
  { id: 'tunnel', name: 'Tunnel vision', blurb: 'Long trails rushing outward', p: { trails: 0.93, zoom: 0.7, spin: 0.2, hueDrift: 0.15, warp: 0, blur: 0.2, split: 0 }, fx: { mode: 'ramp', spin: 0.05 } },
  { id: 'liquid', name: 'Liquid', blurb: 'Trails ripple and melt with the bass', p: { trails: 0.9, zoom: 0.1, spin: -0.1, hueDrift: 0.1, warp: 0.8, blur: 0.5, split: 0 }, fx: { mode: 'spectrum', spin: 0.03 } },
  { id: 'prism', name: 'Prism', blurb: 'Rainbow trails that split on every beat', p: { trails: 0.88, zoom: 0.35, spin: 0.15, hueDrift: 0.5, warp: 0.1, blur: 0, split: 0.7 }, fx: { mode: 'spectrum', spin: 0.1 } },
  { id: 'smoke', name: 'Smoke', blurb: 'Soft, slow and drifting', p: { trails: 0.95, zoom: -0.05, spin: 0.03, hueDrift: -0.05, flow: 0.8, driftY: 0.3, blur: 0.6, tint: 0.3 }, fx: { mode: 'ramp', spin: -0.02 } },
  { id: 'kaleido', name: 'Kaleido', blurb: 'Six mirrored wedges, turning', p: { trails: 0.9, zoom: 0.3, spin: 0.25, mirror: 6, hueDrift: 0.2, tint: 0.2, bloom: 0.3 }, fx: { mode: 'spectrum', spin: 0.05 } },
  { id: 'neon', name: 'Neon', blurb: 'Saturated glow on black', p: { trails: 0.85, zoom: 0.2, spin: 0.05, bloom: 0.8, sat: 1.6, hueDrift: 0.1, tint: 0.4 }, fx: { mode: 'spectrum', spin: 0.08 } },
  { id: 'vhs', name: 'VHS', blurb: 'Scanlines, grain, colour bleed, a jolt on the beat', p: { trails: 0.8, zoom: 0.1, split: 0.5, scan: 0.6, grain: 0.5, vignette: 0.6, shake: 0.5, sat: 0.8, blur: 0.3 }, fx: { mode: 'palette', spin: 0 } },
  { id: 'arcade', name: 'Arcade', blurb: 'Chunky pixels in a few flat colours', p: { trails: 0.75, zoom: 0.3, spin: 0.1, pixel: 0.45, poster: 0.75, sat: 1.4, invert: 1 }, fx: { mode: 'spectrum', spin: 0.04 } },
  { id: 'split', name: 'Split bands', blurb: 'Kick pumps the zoom, mids turn it, hats shift the hue, snares flare', p: { trails: 0.88, zoom: 0, spin: 0, hueDrift: 0, tint: 0.3, bloom: 0.15 }, fx: { mode: 'spectrum', spin: 0 }, mods: { zoom: { src: 'kick', amt: 0.6 }, spin: { src: 'mid', amt: 0.35 }, hueDrift: { src: 'hat', amt: 0.6 }, bloom: { src: 'snare', amt: 0.7 } } },
  { id: 'haze', name: 'Heat haze', blurb: 'Trails rise and ripple like air over a road', p: { trails: 0.93, zoom: 0, spin: 0, driftY: 0.7, warp: 0.5, flow: 0.3, blur: 0.4, tint: 0.5 }, fx: { mode: 'ramp', spin: 0.02 } },
];
