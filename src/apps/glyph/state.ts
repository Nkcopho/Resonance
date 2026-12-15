// ---------------------------------------------------------------------------
// Glyph settings and recipes. The word is drawn once into a mask, the mask
// becomes a signed distance field (how far each point is from the nearest
// letter edge), and every look reads that field: dots size by coverage,
// hatching fills the inside, rings are contour lines of the distance, flow
// lines run along the edges, slices shift sideways, the swarm assembles.
// ---------------------------------------------------------------------------
import { clamp, mergeKnown } from '../../shared/share';

export type Mode = 'dots' | 'hatch' | 'rings' | 'flow' | 'slice' | 'swarm';
export type Font = 'sans' | 'serif' | 'mono' | 'display' | 'rounded' | 'condensed';
export type Shape = 'circle' | 'square' | 'dash' | 'cross';

export interface Settings {
  text: string;
  font: Font;
  weight: number;
  italic: boolean;
  tracking: number;
  leading: number;
  mode: Mode;
  /** distance between elements, world units (the frame is 1000 wide) */
  spacing: number;
  /** element size relative to spacing */
  size: number;
  angle: number;
  /** look-specific strength: slice shift, flow swirl, ring reach, hatch wobble */
  amp: number;
  line: number;
  shape: Shape;
  cross: boolean;
  invert: boolean;
  accent: number;
  count: number;
  animate: boolean;
  speed: number;
  seed: number;
  pal: string;
  preset: string;
}

export const DEFAULTS: Settings = {
  text: 'RESO\nNANCE',
  font: 'display',
  weight: 900,
  italic: false,
  tracking: 0,
  leading: 0.92,
  mode: 'dots',
  spacing: 14,
  size: 0.95,
  angle: 45,
  amp: 0.5,
  line: 1.2,
  shape: 'circle',
  cross: false,
  invert: false,
  accent: 0.06,
  count: 3500,
  animate: true,
  speed: 0.6,
  seed: 1215,
  pal: 'paper',
  preset: 'halftone',
};

export interface Preset { id: string; name: string; blurb: string; s: Partial<Settings> }

export const PRESETS: Preset[] = [
  { id: 'halftone', name: 'Halftone', blurb: 'Dots that swell where the letters are', s: { mode: 'dots', spacing: 14, size: 0.95, angle: 45, shape: 'circle', animate: true } },
  { id: 'pixels', name: 'Pixels', blurb: 'Square cells on a straight grid', s: { mode: 'dots', spacing: 18, size: 0.9, angle: 0, shape: 'square', animate: false, accent: 0.12 } },
  { id: 'dashes', name: 'Dashes', blurb: 'Rotated strokes like a field of grass', s: { mode: 'dots', spacing: 12, size: 1.1, angle: 60, shape: 'dash', animate: true, line: 1.6 } },
  { id: 'engraving', name: 'Engraving', blurb: 'Hatched letters, cross-hatched cores', s: { mode: 'hatch', spacing: 6, angle: 35, cross: true, amp: 0.15, line: 0.9, animate: false } },
  { id: 'scan', name: 'Scanlines', blurb: 'Horizontal lines, only inside', s: { mode: 'hatch', spacing: 9, angle: 0, cross: false, amp: 0, line: 2.4, animate: false } },
  { id: 'topo', name: 'Topographic', blurb: 'Contour rings around every letter', s: { mode: 'rings', spacing: 9, amp: 0.55, line: 1, animate: true, speed: 0.4 } },
  { id: 'inline', name: 'Inline', blurb: 'Rings inside the strokes only', s: { mode: 'rings', spacing: 5, amp: 0, line: 0.9, animate: false, invert: false } },
  { id: 'flow', name: 'Flow', blurb: 'Streamlines that wrap the letters', s: { mode: 'flow', spacing: 10, amp: 0.15, line: 1, animate: false } },
  { id: 'slice', name: 'Slice', blurb: 'Bands shifted on a travelling wave', s: { mode: 'slice', spacing: 7, amp: 0.45, line: 4.5, animate: true, speed: 0.8 } },
  { id: 'swarm', name: 'Swarm', blurb: 'Particles assemble the word; push them', s: { mode: 'swarm', count: 3500, size: 0.35, spacing: 10, animate: true } },
];

const MODES: Mode[] = ['dots', 'hatch', 'rings', 'flow', 'slice', 'swarm'];
const FONTS: Font[] = ['sans', 'serif', 'mono', 'display', 'rounded', 'condensed'];
const SHAPES: Shape[] = ['circle', 'square', 'dash', 'cross'];

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  if (!MODES.includes(s.mode)) s.mode = 'dots';
  if (!FONTS.includes(s.font)) s.font = 'display';
  if (!SHAPES.includes(s.shape)) s.shape = 'circle';
  s.text = s.text.slice(0, 120);
  s.weight = Math.round(clamp(s.weight, 100, 900) / 100) * 100;
  s.tracking = clamp(s.tracking, -0.15, 1);
  s.leading = clamp(s.leading, 0.6, 2);
  s.spacing = clamp(s.spacing, 3, 80);
  s.size = clamp(s.size, 0.1, 2);
  s.angle = clamp(s.angle, -180, 180);
  s.amp = clamp(s.amp, 0, 1);
  s.line = clamp(s.line, 0.2, 12);
  s.accent = clamp(s.accent, 0, 1);
  s.count = Math.round(clamp(s.count, 100, 12000));
  s.speed = clamp(s.speed, 0, 3);
  return s;
}

export function applyPreset(cur: Settings, p: Preset): Settings {
  return sanitize({ ...DEFAULTS, text: cur.text, font: cur.font, weight: cur.weight, italic: cur.italic, tracking: cur.tracking, leading: cur.leading, pal: cur.pal, seed: cur.seed, ...p.s, preset: p.id });
}

/** fonts already on the device: no downloads, works offline */
export const FONT_STACKS: Record<Font, { label: string; stack: string }> = {
  sans: { label: 'Sans', stack: '"Helvetica Neue", Helvetica, Arial, "Noto Sans", "Liberation Sans", sans-serif' },
  serif: { label: 'Serif', stack: 'Georgia, "Times New Roman", "Noto Serif", "Liberation Serif", serif' },
  mono: { label: 'Mono', stack: '"SFMono-Regular", Menlo, Consolas, "Liberation Mono", "DejaVu Sans Mono", monospace' },
  display: { label: 'Display', stack: 'Impact, Haettenschweiler, "Arial Black", "Franklin Gothic Heavy", "DejaVu Sans", sans-serif' },
  rounded: { label: 'Rounded', stack: '"Arial Rounded MT Bold", "SF Pro Rounded", "Nunito", "Varela Round", "Trebuchet MS", sans-serif' },
  condensed: { label: 'Condensed', stack: '"Arial Narrow", "Helvetica Neue Condensed", "Roboto Condensed", "Liberation Sans Narrow", "DejaVu Sans Condensed", sans-serif-condensed, sans-serif' },
};
