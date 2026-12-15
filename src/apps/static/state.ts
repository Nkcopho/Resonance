// ---------------------------------------------------------------------------
// Static settings: a stack of effects (top runs first), the seed that random
// effects use, and the palette that dithering and halftone print with.
// The picture itself is never part of the state: it stays on the device.
// ---------------------------------------------------------------------------
import { clamp } from '../../shared/share';
import { EFFECTS, getEffect, type Params, type Val } from './effects';
import { FX_DEFAULT, sanitizeFx, type ColourFx } from '../../shared/colour';

export type Mask = 'all' | 'light' | 'dark';
/** mix: how much of the effect shows (0..1); mask: only on the light or dark parts of what comes in, split at maskAt */
export interface Effect { id: string; kind: string; on: boolean; p: Params; mix: number; mask: Mask; maskAt: number }

export interface Settings {
  stack: Effect[];
  seed: number;
  pal: string;
  /** reseed random effects several times a second */
  live: boolean;
  /** shared colour effects: turn the inks, or map tones to a ramp */
  fx: ColourFx;
  preset: string;
}

let uid = 0;
export const newId = () => `e${Date.now().toString(36)}${(uid++).toString(36)}`;

export function makeEffect(kind: string, p: Params = {}): Effect {
  const def = getEffect(kind)!;
  return { id: newId(), kind, on: true, p: { ...def.defaults, ...p }, mix: 1, mask: 'all', maskAt: 0.5 };
}

export interface Preset { id: string; name: string; blurb: string; stack: [string, Params?][] }

export const PRESETS: Preset[] = [
  { id: 'sorted', name: 'Sorted', blurb: 'Mid-tones sorted along the rows', stack: [['sort', { dir: 'h', lo: 0.3, hi: 0.85 }]] },
  { id: 'melt', name: 'Melt', blurb: 'Columns drip downward', stack: [['sort', { dir: 'v', lo: 0.2, hi: 1, reverse: true }], ['wave', { amp: 0.006, freq: 14 }]] },
  { id: 'vhs', name: 'VHS', blurb: 'Torn tape, bleeding colour, scanlines', stack: [['shift', { x: 6, y: 0 }], ['slices', { count: 9, amount: 0.06, swap: 0.1 }], ['scanlines', { gap: 3, strength: 0.35 }], ['grain', { amount: 0.09, mono: true }]] },
  { id: 'datamosh', name: 'Datamosh', blurb: 'Corrupted bands and swapped channels', stack: [['slices', { count: 30, amount: 0.35, swap: 0.5 }], ['shift', { x: 12, y: 3 }], ['posterize', { levels: 6 }]] },
  { id: 'riso', name: 'Riso', blurb: 'Three inks, diffused', stack: [['adjust', { contrast: 1.25, sat: 1.1 }], ['dither', { method: 'atkinson', colours: 'pal3', scale: 2 }]] },
  { id: 'onebit', name: '1-bit', blurb: 'Two inks on an ordered pattern', stack: [['adjust', { contrast: 1.3, sat: 1 }], ['dither', { method: 'bayer8', colours: 'pal2', scale: 2 }]] },
  { id: 'halftone', name: 'Halftone', blurb: 'Newsprint dots', stack: [['adjust', { contrast: 1.2, sat: 1 }], ['halftone', { cell: 9, angle: 45, colour: 'ink' }]] },
  { id: 'crt', name: 'CRT', blurb: 'Big pixels on a scanning screen', stack: [['pixelate', { size: 4 }], ['shift', { x: 3, y: 0 }], ['scanlines', { gap: 4, strength: 0.55 }]] },
  { id: 'poster', name: 'Poster', blurb: 'Loud colour, few tones, grain', stack: [['adjust', { contrast: 1.4, sat: 1.6 }], ['posterize', { levels: 4 }], ['grain', { amount: 0.07, mono: false }]] },
  { id: 'dream', name: 'Dream', blurb: 'Soft bloom, folded, tinted', stack: [['mirror', { mode: 'lr' }], ['glow', { threshold: 0.45, radius: 24, strength: 1.2 }], ['gradmap', { order: 'iba', balance: 0.45 }], ['vignette', { amount: 0.5, size: 0.3, colour: 'bg' }]] },
  { id: 'sketch', name: 'Ink sketch', blurb: 'Edges in ink, a little grain', stack: [['edges', { strength: 2.4, style: 'ink' }], ['grain', { amount: 0.05, size: 2, mono: true }]] },
  { id: 'neon', name: 'Neon', blurb: 'Glowing outlines on black', stack: [['edges', { strength: 3, style: 'neon' }], ['glow', { threshold: 0.2, radius: 10, strength: 1.6 }]] },
  { id: 'arcade', name: '8-bit', blurb: 'Eight colours, pixel grid', stack: [['pixelate', { size: 6 }], ['dither', { method: 'bayer4', colours: 'rgb', scale: 6 }]] },
];

export const DEFAULTS: Settings = { stack: PRESETS[2].stack.map(([k, p]) => makeEffect(k, p)), seed: 1215, pal: 'paper', live: false, fx: FX_DEFAULT, preset: 'vhs' };

export function fromPreset(cur: Settings, p: Preset): Settings {
  return { ...cur, stack: p.stack.map(([k, q]) => makeEffect(k, q)), preset: p.id };
}

/** keep only effects and parameters we know, with values of the right type */
export function sanitize(v: unknown): Settings {
  const out: Settings = { ...DEFAULTS, stack: DEFAULTS.stack.map((e) => ({ ...e, p: { ...e.p } })) };
  if (!v || typeof v !== 'object') return out;
  const o = v as Record<string, unknown>;
  if (typeof o.seed === 'number' && Number.isFinite(o.seed)) out.seed = o.seed;
  if (typeof o.pal === 'string') out.pal = o.pal;
  if (typeof o.live === 'boolean') out.live = o.live;
  out.fx = sanitizeFx(o.fx);
  if (typeof o.preset === 'string') out.preset = o.preset;
  if (Array.isArray(o.stack)) {
    out.stack = o.stack.slice(0, 16).flatMap((e): Effect[] => {
      if (!e || typeof e !== 'object') return [];
      const r = e as Record<string, unknown>;
      const def = getEffect(String(r.kind));
      if (!def) return [];
      const p: Params = { ...def.defaults };
      const given = (r.p && typeof r.p === 'object' ? r.p : {}) as Record<string, unknown>;
      for (const spec of def.params) {
        const x = given[spec.key];
        if (spec.type === 'range' && typeof x === 'number' && Number.isFinite(x)) p[spec.key] = clamp(x, spec.min, spec.max);
        if (spec.type === 'seg' && typeof x === 'string' && spec.options.some((o2) => o2.value === x)) p[spec.key] = x;
        if (spec.type === 'bool' && typeof x === 'boolean') p[spec.key] = x as Val;
      }
      const mix = typeof r.mix === 'number' && Number.isFinite(r.mix) ? clamp(r.mix, 0, 1) : 1;
      const mask: Mask = r.mask === 'light' || r.mask === 'dark' ? r.mask : 'all';
      const maskAt = typeof r.maskAt === 'number' && Number.isFinite(r.maskAt) ? clamp(r.maskAt, 0, 1) : 0.5;
      return [{ id: newId(), kind: def.kind, on: r.on !== false, p, mix, mask, maskAt }];
    });
  }
  return out;
}

export const ADDABLE = EFFECTS.map((e) => ({ value: e.kind, label: `${e.name}: ${e.blurb}` }));
