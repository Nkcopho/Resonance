// ---------------------------------------------------------------------------
// Facet settings and recipes. Points are scattered (optionally by a photo's
// darkness), relaxed with Lloyd's algorithm, then drawn as their Voronoi
// cells, their Delaunay triangles, or as dots.
// ---------------------------------------------------------------------------
import { clamp, mergeKnown } from '../../shared/share';
import { FX_DEFAULT, sanitizeFx, type ColourFx } from '../../shared/colour';

export type Layout = 'random' | 'poisson' | 'grid' | 'hex' | 'spiral' | 'cluster';
export type Look = 'mosaic' | 'glass' | 'cells' | 'lowpoly' | 'mesh' | 'stipple';
export type Frame = 'fit' | '1:1' | '4:5' | '3:2' | '16:9' | 'a4';
export type Colour = 'palette' | 'image';
export type DotShape = 'circle' | 'square' | 'dash';

export interface Settings {
  count: number;
  layout: Layout;
  /** Lloyd relaxation passes */
  relax: number;
  /** how strongly the photo's darkness sets point density, 0..1 */
  weight: number;
  look: Look;
  colour: Colour;
  /** scale of the palette colour field */
  field: number;
  /** share of cells in the accent colour */
  accent: number;
  /** gap between mosaic tiles, px at 1000 wide */
  gap: number;
  line: number;
  /** stipple dot size */
  dot: number;
  dotShape: DotShape;
  /** how much the photo's darkness sizes the dots, 0..1 */
  dotVar: number;
  /** corner rounding of tiles and cells, 0..1 */
  round: number;
  /** random light and dark per cell, 0..1 */
  shade: number;
  /** draw the seed points */
  points: boolean;
  /** shared colour effects */
  fx: ColourFx;
  /** points wander and the cells follow (screen only) */
  drift: number;
  frame: Frame;
  seed: number;
  pal: string;
  preset: string;
}

export const DEFAULTS: Settings = {
  count: 900,
  layout: 'random',
  relax: 6,
  weight: 0.85,
  look: 'mosaic',
  colour: 'palette',
  field: 2.5,
  accent: 0.08,
  gap: 3,
  line: 1.2,
  dot: 1.3,
  dotShape: 'circle',
  dotVar: 0.55,
  round: 0,
  shade: 0,
  points: false,
  fx: FX_DEFAULT,
  drift: 0,
  frame: 'fit',
  seed: 1215,
  pal: 'paper',
  preset: 'mosaic',
};

export interface Preset { id: string; name: string; blurb: string; s: Partial<Settings> }

export const PRESETS: Preset[] = [
  { id: 'mosaic', name: 'Mosaic', blurb: 'Relaxed tiles with grout between', s: { look: 'mosaic', count: 900, layout: 'random', relax: 6, gap: 3 } },
  { id: 'glass', name: 'Stained glass', blurb: 'Coloured panes in heavy leading', s: { look: 'glass', count: 260, layout: 'random', relax: 3, line: 5, accent: 0.18, field: 1.6 } },
  { id: 'cells', name: 'Cells', blurb: 'Just the boundaries, one pen', s: { look: 'cells', count: 1400, layout: 'poisson', relax: 2, line: 1 } },
  { id: 'honeycomb', name: 'Honeycomb', blurb: 'A hex grid melts as it relaxes', s: { look: 'mosaic', count: 700, layout: 'hex', relax: 0, gap: 2.5, field: 1.2 } },
  { id: 'sunflower', name: 'Sunflower', blurb: 'Golden-angle spiral cells', s: { look: 'glass', count: 1100, layout: 'spiral', relax: 0, line: 1.6, accent: 0.05, field: 3 } },
  { id: 'lowpoly', name: 'Low poly', blurb: 'Delaunay triangles, flat shaded', s: { look: 'lowpoly', count: 600, layout: 'poisson', relax: 1, field: 1.8 } },
  { id: 'mesh', name: 'Mesh', blurb: 'The triangulation as a wire net', s: { look: 'mesh', count: 500, layout: 'cluster', relax: 0, line: 0.8 } },
  { id: 'stipple', name: 'Stipple', blurb: 'Weighted dots: drop a photo in', s: { look: 'stipple', count: 9000, layout: 'random', relax: 18, weight: 1, dot: 1.3 } },
  { id: 'pebbles', name: 'Pebbles', blurb: 'Rounded stones, lightly shaded', s: { look: 'mosaic', count: 420, layout: 'poisson', relax: 8, gap: 4, round: 0.8, shade: 0.35, field: 1.4 } },
  { id: 'seeds', name: 'Seeds', blurb: 'Cells with their seed points', s: { look: 'cells', count: 520, layout: 'random', relax: 4, line: 1, points: true, round: 0.35 } },
  { id: 'hatch', name: 'Hatched stipple', blurb: 'Dashes along a flow: drop a photo', s: { look: 'stipple', count: 7000, layout: 'random', relax: 14, weight: 1, dot: 2.2, dotShape: 'dash', dotVar: 0.8 } },
  { id: 'galaxy', name: 'Clusters', blurb: 'Dense knots in open space', s: { look: 'cells', count: 1600, layout: 'cluster', relax: 0, line: 0.8 } },
  { id: 'drift', name: 'Drift', blurb: 'Cells that wander and reshape', s: { look: 'glass', count: 180, layout: 'poisson', relax: 0, line: 3, drift: 0.5, accent: 0.12 } },
];

const LAYOUTS: Layout[] = ['random', 'poisson', 'grid', 'hex', 'spiral', 'cluster'];
const LOOKS: Look[] = ['mosaic', 'glass', 'cells', 'lowpoly', 'mesh', 'stipple'];
const FRAMES: Frame[] = ['fit', '1:1', '4:5', '3:2', '16:9', 'a4'];

export function sanitize(v: unknown): Settings {
  const s = mergeKnown(DEFAULTS, v);
  if (!LAYOUTS.includes(s.layout)) s.layout = 'random';
  if (!LOOKS.includes(s.look)) s.look = 'mosaic';
  if (!FRAMES.includes(s.frame)) s.frame = 'fit';
  if (s.colour !== 'palette' && s.colour !== 'image') s.colour = 'palette';
  s.count = Math.round(clamp(s.count, 10, 30000));
  s.relax = Math.round(clamp(s.relax, 0, 60));
  s.weight = clamp(s.weight, 0, 1);
  s.field = clamp(s.field, 0.2, 12);
  s.accent = clamp(s.accent, 0, 1);
  s.gap = clamp(s.gap, 0, 20);
  s.line = clamp(s.line, 0.2, 12);
  s.dot = clamp(s.dot, 0.3, 10);
  s.drift = clamp(s.drift, 0, 1);
  if (!['circle', 'square', 'dash'].includes(s.dotShape)) s.dotShape = 'circle';
  s.dotVar = clamp(s.dotVar, 0, 1);
  s.round = clamp(s.round, 0, 1);
  s.shade = clamp(s.shade, 0, 1);
  s.fx = sanitizeFx(s.fx);
  return s;
}

export function applyPreset(cur: Settings, p: Preset): Settings {
  return sanitize({ ...DEFAULTS, pal: cur.pal, seed: cur.seed, frame: cur.frame, colour: cur.colour, fx: cur.fx, ...p.s, preset: p.id });
}

export const FRAME_RATIO: Record<Frame, number | null> = { fit: null, '1:1': 1, '4:5': 4 / 5, '3:2': 3 / 2, '16:9': 16 / 9, a4: 1 / Math.SQRT2 };
