// ---------------------------------------------------------------------------
// Core types for the generative studio engine.
//
// A "mode" is one generative algorithm (flow field, flocking, ...).
// Each mode declares:
//   - a `schema`  -> the on-screen sliders are generated from this list
//   - `setup()`   -> (re)initialises internal state (particles, paths...)
//   - `step()`    -> advances the simulation by `env.dt` seconds
//   - `redraw()`  -> paints the WHOLE scene from state (for crisp re-renders)
//   - `renderStyle()` -> 'trail' (paint accumulates on the canvas, faded
//                        every frame) or 'redraw' (canvas cleared, full
//                        scene repainted every frame).
//
// Add your own mode: copy a file in src/lib/modes/, implement ModeDef and
// register it in src/lib/modes/index.ts. The UI picks it up automatically.
// ---------------------------------------------------------------------------
import type p5 from 'p5';
import type { ShapeTarget } from './shapeTarget';
import type { AffectorField } from './affectors';

export type RenderStyle = 'trail' | 'redraw';

export interface ParamDef {
  key: string;
  label: string;
  type: 'slider' | 'toggle';
  /** slider range */
  min?: number;
  max?: number;
  step?: number;
  default: number | boolean;
  /** smaller sub-range used by the Randomize button (keeps results tasteful) */
  randMin?: number;
  randMax?: number;
  hint?: string;
}

export type Params = Record<string, number | boolean>;

import type { Palette } from '../../../shared/palettes';
export type { Palette };

export type MouseMode = 'off' | 'attract' | 'repel';

export interface MouseState {
  x: number;
  y: number;
  inside: boolean;
  down: boolean;
}

export interface Env {
  /** the p5 instance (canvas API) */
  s: p5;
  /** logical canvas size in px (backing store is 2x for retina/export) */
  w: number;
  h: number;
  minDim: number;
  /** simulation time in seconds (speed-scaled) */
  t: number;
  /** seconds since last step, already multiplied by global speed */
  dt: number;
  frame: number;
  params: Params;
  palette: Palette;
  mouse: MouseState;
  mouseMode: MouseMode;
  /** 0..3 slider value */
  mouseStrength: number;
  /** cursor influence radius in px */
  mouseRadius: number;
  /** platform-wide guide shape (null = none selected) */
  shape: ShapeTarget | null;
  /** transparent-background export mode (trail fades erase to alpha) */
  alpha: boolean;
  /** placed affectors, compiled to canvas space for this frame */
  field: AffectorField;
}

export interface ModeDef {
  id: string;
  name: string;
  blurb: string;
  /** 'mouse' modes respond to the cursor attract/repel control */
  interaction: 'mouse' | 'view';
  /** true when the mode's particles respond to placed affectors */
  affectors?: boolean;
  schema: ParamDef[];
  setup(env: Env): void;
  /** advance simulation + (for trail modes) paint one incremental frame */
  step(env: Env): void;
  /** paint the full scene from state (used by 'redraw' modes) */
  redraw(env: Env): void;
  renderStyle(params: Params): RenderStyle;
  /**
   * Optional: called when the platform-wide guide shape changes. Modes that
   * bake the shape into their state (e.g. DLA seeds) re-initialise here;
   * the engine clears the canvas first so stale growth doesn't linger.
   */
  onShapeChange?(env: Env): void;
}
