// ---------------------------------------------------------------------------
// Morphogen settings: one plain object the UI edits, the engine runs, share
// links carry and the gallery stores.
// ---------------------------------------------------------------------------
import { clamp, mergeKnown } from '../../shared/share';
import { FX_DEFAULT, sanitizeFx, type ColourFx } from '../../shared/colour';

export type SeedKind = 'spots' | 'centre' | 'ring' | 'noise' | 'stripes';
export type Look = 'smooth' | 'contour' | 'relief';

export type MaskShape = 'none' | 'circle' | 'ring' | 'square' | 'hexagon' | 'triangle' | 'star' | 'heart' | 'text' | 'picture' | 'drawn';
export const MASK_SHAPES: MaskShape[] = ['none', 'circle', 'ring', 'square', 'hexagon', 'triangle', 'star', 'heart', 'text', 'picture', 'drawn'];

/** the area the reaction may grow in */
export interface MaskSettings {
  shape: MaskShape;
  /** share of the stage's short side (text: of its width) */
  size: number;
  /** centre offset, -1..1 across and up the stage */
  x: number;
  y: number;
  rot: number;
  /** ring thickness as a share of its radius */
  band: number;
  /** edge feather, 0 = hard */
  soft: number;
  /** grow outside the shape instead */
  invert: boolean;
  /** accent line along the edge, 0..1 */
  outline: number;
  /** words for the text mask; | starts a new line */
  text: string;
  /** picture: how dark counts as inside */
  cut: number;
}

export const MASK_DEFAULTS: MaskSettings = {
  shape: 'none', size: 0.8, x: 0, y: 0, rot: 0, band: 0.35, soft: 0.15, invert: false, outline: 0.4, text: 'GROW', cut: 0.5,
};

export interface Preset { id: string; name: string; f: number; k: number; blurb: string; seed?: SeedKind }

/** Gray-Scott regimes (after Pearson 1993 and Munafo's xmorphia map) */
export const PRESETS: Preset[] = [
  { id: 'coral', name: 'Coral', f: 0.0545, k: 0.062, blurb: 'Branching growth that fills the plate' },
  { id: 'mitosis', name: 'Mitosis', f: 0.0367, k: 0.0649, blurb: 'Spots that grow and split like cells' },
  { id: 'fingerprint', name: 'Fingerprint', f: 0.037, k: 0.06, blurb: 'Labyrinth ridges, a whorl of lines' },
  { id: 'maze', name: 'Maze', f: 0.029, k: 0.057, blurb: 'Fine winding corridors' },
  { id: 'worms', name: 'Worms', f: 0.078, k: 0.061, blurb: 'Separate stripes that never close', seed: 'noise' },
  { id: 'solitons', name: 'Solitons', f: 0.03, k: 0.062, blurb: 'Stable spots that hold their place' },
  { id: 'holes', name: 'Holes', f: 0.039, k: 0.058, blurb: 'A skin punched with round holes', seed: 'noise' },
  { id: 'bubbles', name: 'Bubbles', f: 0.098, k: 0.0555, blurb: 'Negative spots in a dense field', seed: 'noise' },
  { id: 'waves', name: 'Pulse', f: 0.014, k: 0.054, blurb: 'Spots that swell, split and blink out', seed: 'centre' },
  { id: 'chaos', name: 'Chaos', f: 0.026, k: 0.051, blurb: 'Turbulent, always changing', seed: 'noise' },
  { id: 'uskate', name: 'U-skate', f: 0.062, k: 0.0609, blurb: 'Gliders that skate across the plate', seed: 'spots' },
  { id: 'map', name: 'Parameter map', f: 0.055, k: 0.0605, blurb: 'Feed rises top to bottom, kill left to right: every regime at once', seed: 'noise' },
];

export interface Settings {
  preset: string;
  f: number;
  k: number;
  /** diffusion of U; V diffuses at half (classic 1.0 / 0.5) times ratio */
  du: number;
  ratio: number;
  /** solver steps per frame */
  speed: number;
  /** simulation pixels per screen pixel */
  res: number;
  /** spread of feed and kill across the plate, 0 = uniform */
  vary: number;
  /** 0..360, direction feed rises in when vary > 0 */
  varyAngle: number;
  seedKind: SeedKind;
  seed: number;
  /** share of the plate seeded (spots and noise) */
  density: number;
  /** seed cells across the plate's height (spots and noise) */
  seedScale: number;
  /** feed swings by this fraction over time, 0 = steady */
  drift: number;
  /** drift cycles per 10,000 steps */
  driftRate: number;
  pal: string;
  look: Look;
  accent: number;
  invert: boolean;
  /** contour threshold / smooth contrast centre */
  level: number;
  /** edge softness for the smooth look */
  soft: number;
  /** relief light direction (degrees) and height */
  light: number;
  depth: number;
  /** shared colour effects */
  fx: ColourFx;
  mask: MaskSettings;
  brush: number;
}

export const DEFAULTS: Settings = {
  preset: 'coral',
  f: 0.0545,
  k: 0.062,
  du: 1,
  ratio: 0.5,
  speed: 12,
  res: 0.5,
  vary: 0,
  varyAngle: 90,
  seedKind: 'spots',
  seed: 20261215,
  density: 0.22,
  seedScale: 10,
  drift: 0,
  driftRate: 1,
  pal: 'paper',
  look: 'smooth',
  accent: 0.6,
  invert: false,
  level: 0.25,
  soft: 0.12,
  light: 130,
  depth: 9,
  fx: FX_DEFAULT,
  mask: MASK_DEFAULTS,
  brush: 18,
};

const SEEDS: SeedKind[] = ['spots', 'centre', 'ring', 'noise', 'stripes'];
const LOOKS: Look[] = ['smooth', 'contour', 'relief'];

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  s.f = clamp(s.f, 0.001, 0.12);
  s.k = clamp(s.k, 0.03, 0.075);
  s.du = clamp(s.du, 0.2, 1);
  s.ratio = clamp(s.ratio, 0.2, 0.8);
  s.speed = Math.round(clamp(s.speed, 1, 40));
  s.res = [0.25, 0.5, 1].includes(s.res) ? s.res : 0.5;
  s.vary = clamp(s.vary, 0, 1);
  s.varyAngle = clamp(s.varyAngle, 0, 360);
  s.level = clamp(s.level, 0.05, 0.45);
  s.accent = clamp(s.accent, 0, 1);
  s.brush = clamp(s.brush, 2, 80);
  s.density = clamp(s.density, 0.03, 0.7);
  s.seedScale = clamp(s.seedScale, 3, 40);
  s.drift = clamp(s.drift, 0, 0.4);
  s.driftRate = clamp(s.driftRate, 0.1, 5);
  s.soft = clamp(s.soft, 0.01, 0.3);
  s.light = clamp(s.light, 0, 360);
  s.depth = clamp(s.depth, 1, 30);
  s.fx = sanitizeFx(s.fx);
  const m = s.mask;
  if (!MASK_SHAPES.includes(m.shape)) m.shape = 'none';
  m.size = clamp(m.size, 0.1, 1.5);
  m.x = clamp(m.x, -1, 1);
  m.y = clamp(m.y, -1, 1);
  m.rot = clamp(m.rot, -180, 180);
  m.band = clamp(m.band, 0.05, 0.9);
  m.soft = clamp(m.soft, 0, 1);
  m.outline = clamp(m.outline, 0, 1);
  m.cut = clamp(m.cut, 0.05, 0.95);
  m.text = String(m.text).slice(0, 40);
  if (!SEEDS.includes(s.seedKind)) s.seedKind = 'spots';
  if (!LOOKS.includes(s.look)) s.look = 'smooth';
  if (!PRESETS.some((p) => p.id === s.preset)) s.preset = 'custom';
  return s;
}

/** what a share link carries: the recipe, not view-only prefs */
export function shareState(s: Settings) {
  const { brush: _b, ...rest } = s;
  void _b;
  // a picture or a drawn area stays on this device, so the link drops it
  if (s.mask.shape === 'picture' || s.mask.shape === 'drawn') return { ...rest, mask: { ...s.mask, shape: 'none' as const } };
  return rest;
}
