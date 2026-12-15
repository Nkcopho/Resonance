// ---------------------------------------------------------------------------
// Encore settings: the scene, the performable controls, and the colour.
// Every control in PARAMS can be moved by a MIDI knob (MIDI learn).
// ---------------------------------------------------------------------------
import { clamp, mergeKnown } from '../../shared/share';

export type SceneId = 'halo' | 'scope' | 'ridges' | 'swarm' | 'tunnel' | 'mirror' | 'bars' | 'orbits' | 'rain' | 'grid' | 'bloom' | 'web';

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
}

export type ParamKey = keyof Params;

export type ParamGroup = 'Scene' | 'Feedback' | 'Sound';
export const PARAM_GROUPS: ParamGroup[] = ['Scene', 'Feedback', 'Sound'];

export const PARAMS: { key: ParamKey; group: ParamGroup; label: string; min: number; max: number; step: number; hint?: string }[] = [
  { key: 'gain', group: 'Sound', label: 'Reactivity', min: 0.2, max: 3, step: 0.01, hint: 'How hard the scene answers the sound.' },
  { key: 'trails', group: 'Feedback', label: 'Trails', min: 0, max: 0.97, step: 0.01, hint: 'How much of the last frame stays.' },
  { key: 'zoom', group: 'Feedback', label: 'Feedback zoom', min: -1, max: 1, step: 0.01, hint: 'Trails drift outward or inward.' },
  { key: 'spin', group: 'Feedback', label: 'Feedback spin', min: -1, max: 1, step: 0.01 },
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

export interface Settings {
  scene: SceneId;
  pal: string;
  p: Params;
}

export const DEFAULTS: Settings = {
  scene: 'halo',
  pal: 'noir',
  p: { gain: 1, trails: 0.7, zoom: 0.25, spin: 0.1, sym: 2, shape: 0.5, accent: 0.5, weight: 1.6, size: 1, turn: 0, smooth: 0.3, sens: 0.5, strobe: 0 },
};

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  if (!SCENES.some((x) => x.id === s.scene)) s.scene = 'halo';
  for (const d of PARAMS) s.p[d.key] = clamp(s.p[d.key], d.min, d.max);
  s.p.sym = Math.round(s.p.sym);
  return s;
}
