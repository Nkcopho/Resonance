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
export type ModSrc = 'bass' | 'mid' | 'treble' | 'level' | 'kick' | 'snare' | 'hat' | 'bar';
export const MOD_SOURCES: { value: ModSrc; label: string }[] = [
  { value: 'bass', label: 'Bass' },
  { value: 'mid', label: 'Mid' },
  { value: 'treble', label: 'High' },
  { value: 'level', label: 'Level' },
  { value: 'kick', label: 'Kick hit' },
  { value: 'snare', label: 'Snare hit' },
  { value: 'hat', label: 'Hat hit' },
  { value: 'bar', label: 'Bar (downbeat)' },
];
export interface Mod { src: ModSrc; /** −1..1 of the control's full range */ amt: number }
export type Mods = Partial<Record<ParamKey, Mod>>;

export interface Bands { low: number; high: number; auto: boolean }
/** a fixed tempo: when locked, kicks (and bars) come from the clock instead of the detector */
export interface Tempo { bpm: number; lock: boolean }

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
  tempo: Tempo;
  /** drop the render resolution when the frame rate falls, and bring it back when it recovers */
  guard: boolean;
}

export const DEFAULTS: Settings = {
  scene: 'halo',
  pal: 'noir',
  p: { gain: 1, trails: 0.7, zoom: 0.25, spin: 0.1, sym: 2, shape: 0.5, accent: 0.5, weight: 1.6, size: 1, turn: 0, smooth: 0.3, sens: 0.5, strobe: 0, hueDrift: 0, warp: 0, blur: 0, split: 0, mirror: 0, flow: 0, driftX: 0, driftY: 0, tint: 0, bloom: 0, pixel: 0, poster: 0, sat: 1, invert: 0, shake: 0, scan: 0, vignette: 0, grain: 0 },
  fx: FX_DEFAULT,
  mods: {},
  bands: { low: 160, high: 4000, auto: true },
  tempo: { bpm: 120, lock: false },
  guard: true,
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
  s.tempo.bpm = Math.round(clamp(s.tempo.bpm, 40, 220) * 10) / 10;
  return s;
}

/** the Feedback and Post controls, so a look starts from a clean slate */
export const LOOK_KEYS = PARAMS.filter((d) => d.group === 'Feedback' || d.group === 'Post').map((d) => d.key);

/** feedback looks: a starting point for the Feedback, Post and colour controls */
export type LookKind = 'Motion' | 'Colour' | 'Texture' | 'Symmetry' | 'Retro' | 'Glitch' | 'Reactive';
export const LOOK_KINDS: LookKind[] = ['Motion', 'Colour', 'Texture', 'Symmetry', 'Retro', 'Glitch', 'Reactive'];

export const LOOKS: { id: string; kind: LookKind; name: string; blurb: string; p: Partial<Params>; fx: Partial<ColourFx>; mods?: Mods }[] = [
  { id: 'clean', kind: 'Motion', name: 'Clean', blurb: 'Short trails, palette colours', p: { trails: 0.55, zoom: 0.15, spin: 0.05, hueDrift: 0, warp: 0, blur: 0, split: 0, mirror: 0, flow: 0, driftX: 0, driftY: 0, tint: 0, bloom: 0, pixel: 0, poster: 0, sat: 1, invert: 0, shake: 0, scan: 0, vignette: 0, grain: 0 }, fx: { mode: 'palette', spin: 0 } },
  { id: 'tunnel', kind: 'Motion', name: 'Tunnel vision', blurb: 'Long trails rushing outward', p: { trails: 0.93, zoom: 0.7, spin: 0.2, hueDrift: 0.15, warp: 0, blur: 0.2, split: 0 }, fx: { mode: 'ramp', spin: 0.05 } },
  { id: 'liquid', kind: 'Texture', name: 'Liquid', blurb: 'Trails ripple and melt with the bass', p: { trails: 0.9, zoom: 0.1, spin: -0.1, hueDrift: 0.1, warp: 0.8, blur: 0.5, split: 0 }, fx: { mode: 'spectrum', spin: 0.03 } },
  { id: 'prism', kind: 'Colour', name: 'Prism', blurb: 'Rainbow trails that split on every beat', p: { trails: 0.88, zoom: 0.35, spin: 0.15, hueDrift: 0.5, warp: 0.1, blur: 0, split: 0.7 }, fx: { mode: 'spectrum', spin: 0.1 } },
  { id: 'smoke', kind: 'Texture', name: 'Smoke', blurb: 'Soft, slow and drifting', p: { trails: 0.95, zoom: -0.05, spin: 0.03, hueDrift: -0.05, flow: 0.8, driftY: 0.3, blur: 0.6, tint: 0.3 }, fx: { mode: 'ramp', spin: -0.02 } },
  { id: 'kaleido', kind: 'Symmetry', name: 'Kaleido', blurb: 'Six mirrored wedges, turning', p: { trails: 0.9, zoom: 0.3, spin: 0.25, mirror: 6, hueDrift: 0.2, tint: 0.2, bloom: 0.3 }, fx: { mode: 'spectrum', spin: 0.05 } },
  { id: 'neon', kind: 'Colour', name: 'Neon', blurb: 'Saturated glow on black', p: { trails: 0.85, zoom: 0.2, spin: 0.05, bloom: 0.8, sat: 1.6, hueDrift: 0.1, tint: 0.4 }, fx: { mode: 'spectrum', spin: 0.08 } },
  { id: 'vhs', kind: 'Retro', name: 'VHS', blurb: 'Scanlines, grain, colour bleed, a jolt on the beat', p: { trails: 0.8, zoom: 0.1, split: 0.5, scan: 0.6, grain: 0.5, vignette: 0.6, shake: 0.5, sat: 0.8, blur: 0.3 }, fx: { mode: 'palette', spin: 0 } },
  { id: 'arcade', kind: 'Retro', name: 'Arcade', blurb: 'Chunky pixels in a few flat colours', p: { trails: 0.75, zoom: 0.3, spin: 0.1, pixel: 0.45, poster: 0.75, sat: 1.4, invert: 1 }, fx: { mode: 'spectrum', spin: 0.04 } },
  { id: 'split', kind: 'Reactive', name: 'Split bands', blurb: 'Kick pumps the zoom, mids turn it, hats shift the hue, snares flare', p: { trails: 0.88, zoom: 0, spin: 0, hueDrift: 0, tint: 0.3, bloom: 0.15 }, fx: { mode: 'spectrum', spin: 0 }, mods: { zoom: { src: 'kick', amt: 0.6 }, spin: { src: 'mid', amt: 0.35 }, hueDrift: { src: 'hat', amt: 0.6 }, bloom: { src: 'snare', amt: 0.7 } } },
  { id: 'haze', kind: 'Texture', name: 'Heat haze', blurb: 'Trails rise and ripple like air over a road', p: { trails: 0.93, zoom: 0, spin: 0, driftY: 0.7, warp: 0.5, flow: 0.3, blur: 0.4, tint: 0.5 }, fx: { mode: 'ramp', spin: 0.02 } },
  // ---- motion ----
  { id: 'hyperspace', kind: 'Motion', name: 'Hyperspace', blurb: 'Everything streaks outward at full speed', p: { trails: 0.95, zoom: 1, blur: 0.3, split: 0.2, vignette: 0.5 }, fx: { mode: 'ramp', spin: 0.04 } },
  { id: 'implode', kind: 'Motion', name: 'Implode', blurb: 'Trails fall back into the centre', p: { trails: 0.92, zoom: -0.6, spin: 0.15, tint: 0.3, bloom: 0.2 }, fx: { mode: 'palette' } },
  { id: 'vortex', kind: 'Motion', name: 'Vortex', blurb: 'A fast spiral outward through the rainbow', p: { trails: 0.94, zoom: 0.25, spin: 0.8, warp: 0.2, hueDrift: 0.2 }, fx: { mode: 'spectrum', spin: 0.05 } },
  { id: 'whirlpool', kind: 'Motion', name: 'Whirlpool', blurb: 'Swirls down the drain, the other way round', p: { trails: 0.95, zoom: -0.35, spin: -0.6, flow: 0.4, blur: 0.3 }, fx: { mode: 'ramp', spin: -0.03 } },
  { id: 'waterfall', kind: 'Motion', name: 'Waterfall', blurb: 'Trails pour down the screen', p: { trails: 0.93, zoom: 0, spin: 0, driftY: -0.8, blur: 0.2, tint: 0.4 }, fx: { mode: 'palette' } },
  { id: 'wind', kind: 'Motion', name: 'Crosswind', blurb: 'Trails blown off to the side', p: { trails: 0.92, zoom: 0, spin: 0, driftX: 0.8, flow: 0.3, blur: 0.3 }, fx: { mode: 'ramp', spin: 0.02 } },
  { id: 'orbit', kind: 'Motion', name: 'Slow orbit', blurb: 'Long, calm trails turning gently', p: { trails: 0.96, zoom: 0.05, spin: 0.12, blur: 0.15, vignette: 0.4 }, fx: { mode: 'palette' } },
  { id: 'echo', kind: 'Motion', name: 'Echo', blurb: 'Crisp copies stepping out and fading to the accent', p: { trails: 0.8, zoom: 0.45, spin: 0, tint: 0.6, bloom: 0.1 }, fx: { mode: 'palette' } },
  { id: 'exposure', kind: 'Motion', name: 'Long exposure', blurb: 'Nothing moves but the scene, and it all stays', p: { trails: 0.97, zoom: 0, spin: 0, tint: 0.2 }, fx: { mode: 'palette' } },
  // ---- colour ----
  { id: 'aurora', kind: 'Colour', name: 'Aurora', blurb: 'Curtains of colour rising and rippling', p: { trails: 0.95, zoom: 0, spin: 0, driftY: 0.4, warp: 0.4, flow: 0.5, blur: 0.5, hueDrift: 0.3, bloom: 0.4 }, fx: { mode: 'spectrum', spin: 0.03 } },
  { id: 'sunset', kind: 'Colour', name: 'Sunset', blurb: 'Warm trails ageing into the accent', p: { trails: 0.9, zoom: 0.2, tint: 0.8, hueDrift: -0.1, bloom: 0.3, sat: 1.3, vignette: 0.5 }, fx: { mode: 'ramp' } },
  { id: 'ice', kind: 'Colour', name: 'Ice', blurb: 'Pale, cold and glowing', p: { trails: 0.9, zoom: 0.15, sat: 0.5, bloom: 0.5, tint: 0.3, hueDrift: 0.05 }, fx: { mode: 'ramp' } },
  { id: 'inkwash', kind: 'Colour', name: 'Ink wash', blurb: 'Black and white, soft and bleeding', p: { trails: 0.93, zoom: 0.05, sat: 0, blur: 0.6, flow: 0.3, grain: 0.2 }, fx: { mode: 'palette' } },
  { id: 'thermal', kind: 'Colour', name: 'Thermal', blurb: 'Flat heat-camera bands', p: { trails: 0.9, zoom: 0.2, poster: 0.5, sat: 1.6, hueDrift: 0.4, bloom: 0.2 }, fx: { mode: 'spectrum', shift: 0.6 } },
  { id: 'acid', kind: 'Colour', name: 'Acid', blurb: 'Every colour at once, melting', p: { trails: 0.93, zoom: 0.4, spin: 0.3, hueDrift: 1, warp: 0.3, sat: 1.8, split: 0.3 }, fx: { mode: 'spectrum', spin: 0.2 } },
  { id: 'gilded', kind: 'Colour', name: 'Gilded', blurb: 'Trails turn to glowing accent', p: { trails: 0.9, zoom: 0.1, tint: 0.9, bloom: 0.6, sat: 1.2 }, fx: { mode: 'palette' } },
  { id: 'negative', kind: 'Colour', name: 'Negative', blurb: 'The whole picture flips on every beat', p: { trails: 0.85, zoom: 0.3, invert: 1, sat: 1.2 }, fx: { mode: 'palette' } },
  { id: 'pastel', kind: 'Colour', name: 'Pastel', blurb: 'Soft, washed-out colour with a haze', p: { trails: 0.92, zoom: 0.1, sat: 0.6, bloom: 0.7, blur: 0.4 }, fx: { mode: 'ramp', spin: 0.02 } },
  // ---- texture ----
  { id: 'inkwater', kind: 'Texture', name: 'Ink in water', blurb: 'Clouds that curl and spread', p: { trails: 0.96, zoom: -0.05, flow: 1, blur: 0.7, warp: 0.2, tint: 0.2 }, fx: { mode: 'ramp', spin: 0.01 } },
  { id: 'dream', kind: 'Texture', name: 'Dream', blurb: 'Blurred, glowing and slow', p: { trails: 0.94, zoom: 0.1, blur: 0.8, bloom: 0.7, sat: 0.8, vignette: 0.5 }, fx: { mode: 'palette' } },
  { id: 'oil', kind: 'Texture', name: 'Oil slick', blurb: 'Rainbow sheen that swims with the bass', p: { trails: 0.95, zoom: 0, warp: 1, flow: 0.6, hueDrift: 0.6, sat: 1.4 }, fx: { mode: 'spectrum', spin: 0.04 } },
  { id: 'silk', kind: 'Texture', name: 'Silk', blurb: 'Smooth folds, mirrored down the middle', p: { trails: 0.96, zoom: 0, spin: 0.1, flow: 0.7, blur: 0.3, mirror: 2 }, fx: { mode: 'ramp' } },
  { id: 'bonfire', kind: 'Texture', name: 'Bonfire', blurb: 'Trails rise like flames and glow', p: { trails: 0.93, zoom: 0, spin: 0, driftY: 0.9, flow: 0.6, warp: 0.3, tint: 0.8, bloom: 0.5, hueDrift: -0.15 }, fx: { mode: 'ramp' } },
  { id: 'glass', kind: 'Texture', name: 'Rain on glass', blurb: 'Running, rippled and a little grainy', p: { trails: 0.94, zoom: 0, spin: 0, driftY: -0.4, warp: 0.6, blur: 0.5, grain: 0.2, vignette: 0.3 }, fx: { mode: 'palette' } },
  // ---- symmetry ----
  { id: 'mandala', kind: 'Symmetry', name: 'Mandala', blurb: 'Eight wedges blooming outward', p: { trails: 0.93, zoom: 0.5, spin: 0.1, mirror: 8, bloom: 0.4, hueDrift: 0.2 }, fx: { mode: 'spectrum', spin: 0.04 } },
  { id: 'snowflake', kind: 'Symmetry', name: 'Snowflake', blurb: 'Six cold arms drawing inward', p: { trails: 0.9, zoom: -0.3, mirror: 6, sat: 0.4, bloom: 0.5 }, fx: { mode: 'palette' } },
  { id: 'mirrors', kind: 'Symmetry', name: 'Hall of mirrors', blurb: 'Folded in half and rushing away', p: { trails: 0.94, zoom: 0.8, spin: 0, mirror: 2, tint: 0.3 }, fx: { mode: 'palette' } },
  { id: 'rose', kind: 'Symmetry', name: 'Rose window', blurb: 'Twelve flat-coloured panes, turning', p: { trails: 0.92, zoom: 0.2, spin: 0.3, mirror: 12, poster: 0.4, sat: 1.5, vignette: 0.7 }, fx: { mode: 'spectrum', spin: 0.06 } },
  { id: 'tri', kind: 'Symmetry', name: 'Triskele', blurb: 'Three arms spinning hard', p: { trails: 0.9, zoom: 0.3, spin: 0.7, mirror: 3, split: 0.2 }, fx: { mode: 'ramp', spin: 0.05 } },
  // ---- retro ----
  { id: 'crt', kind: 'Retro', name: 'CRT', blurb: 'Glowing phosphor behind curved glass', p: { trails: 0.8, zoom: 0.1, scan: 0.9, vignette: 0.8, bloom: 0.4, grain: 0.2, sat: 1.2, blur: 0.1 }, fx: { mode: 'palette' } },
  { id: 'handheld', kind: 'Retro', name: 'Handheld', blurb: 'Four shades of one colour in big pixels', p: { trails: 0.7, zoom: 0.2, pixel: 0.55, poster: 0.85, sat: 0, tint: 0.6 }, fx: { mode: 'palette' } },
  { id: 'film', kind: 'Retro', name: '16mm', blurb: 'Grain, a soft edge and a jolt now and then', p: { trails: 0.85, zoom: 0.1, grain: 0.8, vignette: 0.7, sat: 0.7, shake: 0.2, blur: 0.2, tint: 0.2 }, fx: { mode: 'palette' } },
  { id: 'xerox', kind: 'Retro', name: 'Photocopy', blurb: 'Hard black and white with toner noise', p: { trails: 0.8, zoom: 0.15, poster: 1, sat: 0, grain: 0.6, split: 0.1, shake: 0.1 }, fx: { mode: 'palette' } },
  { id: 'teletext', kind: 'Retro', name: 'Teletext', blurb: 'Blocky, loud and full of lines', p: { trails: 0.6, zoom: 0.1, pixel: 0.7, poster: 1, sat: 2, scan: 0.4 }, fx: { mode: 'spectrum', spin: 0.03 } },
  { id: 'phosphor', kind: 'Retro', name: 'Phosphor', blurb: 'A lab scope: still, long glow, faint lines', p: { trails: 0.95, zoom: 0, spin: 0, bloom: 0.8, scan: 0.3, tint: 0.2, sat: 1.2 }, fx: { mode: 'palette' } },
  // ---- glitch ----
  { id: 'datamosh', kind: 'Glitch', name: 'Datamosh', blurb: 'Smeared, split and pixel-torn', p: { trails: 0.96, zoom: 0.1, warp: 0.5, split: 0.8, pixel: 0.2, shake: 0.6, flow: 0.3 }, fx: { mode: 'palette' } },
  { id: 'broken', kind: 'Glitch', name: 'Broken signal', blurb: 'Lines, noise and a flipped frame on each beat', p: { trails: 0.8, zoom: 0.1, split: 1, scan: 0.7, shake: 0.8, grain: 0.4, invert: 1 }, fx: { mode: 'palette' } },
  { id: 'stutter', kind: 'Glitch', name: 'Stutter', blurb: 'Hard shakes and flat blocks', p: { trails: 0.85, zoom: 0.2, pixel: 0.3, split: 0.5, shake: 1, poster: 0.5 }, fx: { mode: 'ramp' } },
  { id: 'bleed', kind: 'Glitch', name: 'Chroma bleed', blurb: 'Colours slide apart and smudge', p: { trails: 0.92, zoom: 0.2, split: 0.9, blur: 0.4, sat: 1.5 }, fx: { mode: 'spectrum', spin: 0.02 } },
  // ---- reactive: controls routed to the bands ----
  { id: 'pump', kind: 'Reactive', name: 'Pump', blurb: 'The kick punches the zoom and the glow', p: { trails: 0.9, zoom: 0, spin: 0.05, bloom: 0.1 }, fx: { mode: 'ramp' }, mods: { zoom: { src: 'kick', amt: 0.8 }, bloom: { src: 'kick', amt: 0.6 } } },
  { id: 'crack', kind: 'Reactive', name: 'Snare crack', blurb: 'Snares split and shake, hats add grit', p: { trails: 0.85, zoom: 0.2, scan: 0.3 }, fx: { mode: 'palette' }, mods: { split: { src: 'snare', amt: 0.9 }, shake: { src: 'snare', amt: 0.8 }, grain: { src: 'hat', amt: 0.6 } } },
  { id: 'breathe', kind: 'Reactive', name: 'Breathe', blurb: 'Trails grow and glow with the loudness', p: { trails: 0.7, zoom: 0, blur: 0.3 }, fx: { mode: 'ramp', spin: 0.02 }, mods: { trails: { src: 'level', amt: 0.25 }, zoom: { src: 'level', amt: 0.5 }, bloom: { src: 'bass', amt: 0.5 } } },
  { id: 'sparkle', kind: 'Reactive', name: 'Hat sparkle', blurb: 'Hats flare and shift the colour, kicks push out', p: { trails: 0.9, zoom: 0.1, tint: 0.2 }, fx: { mode: 'spectrum' }, mods: { bloom: { src: 'hat', amt: 0.8 }, hueDrift: { src: 'hat', amt: 0.7 }, zoom: { src: 'kick', amt: 0.4 } } },
  { id: 'quake', kind: 'Reactive', name: 'Bass quake', blurb: 'Low end bends and shakes the picture', p: { trails: 0.9, zoom: 0.1 }, fx: { mode: 'palette' }, mods: { warp: { src: 'bass', amt: 0.9 }, shake: { src: 'kick', amt: 1 }, split: { src: 'bass', amt: 0.4 } } },
  { id: 'beatfold', kind: 'Reactive', name: 'Beat kaleido', blurb: 'More mirrors snap in on each kick', p: { trails: 0.9, zoom: 0.3, spin: 0.2, mirror: 4 }, fx: { mode: 'spectrum', spin: 0.04 }, mods: { mirror: { src: 'kick', amt: 0.5 } } },
  { id: 'drop', kind: 'Reactive', name: 'The drop', blurb: 'Kicks pixelate, snares flatten, bass drives the zoom', p: { trails: 0.88, zoom: 0, sat: 1.3 }, fx: { mode: 'spectrum' }, mods: { pixel: { src: 'kick', amt: 0.6 }, poster: { src: 'snare', amt: 0.8 }, zoom: { src: 'bass', amt: 0.7 } } },
  { id: 'currents', kind: 'Reactive', name: 'Currents', blurb: 'Mids lift the trails, highs push them sideways, bass ripples', p: { trails: 0.94, zoom: 0, flow: 0.3, blur: 0.2 }, fx: { mode: 'ramp' }, mods: { driftY: { src: 'mid', amt: 0.8 }, driftX: { src: 'treble', amt: 0.5 }, warp: { src: 'bass', amt: 0.5 } } },
];
