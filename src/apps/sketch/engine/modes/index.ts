// ---------------------------------------------------------------------------
// Mode registry. Add your own ModeDef here and the whole UI (tabs, sliders,
// randomize, exports) picks it up automatically.
// ---------------------------------------------------------------------------
import type { ModeDef, Params } from '../types';
import { flowField } from './flowField';
import { flock } from './flock';
import { phyllo } from './phyllo';
import { rings } from './rings';
import { harmonograph } from './harmonograph';
import { physarum } from './physarum';
import { orbit } from './orbit';
import { audioRings } from './spectrum';
import { attractor } from './attractor';
import { spiro } from './spiro';
import { truchet } from './truchet';
import { chladni } from './chladni';
import { moire } from './moire';
import { contours } from './contours';
import { dla } from './dla';
import { recaman } from './recaman';
import { penrose } from './penrose';
import { inkwave } from './inkwave';
import { linesphere } from './linesphere';
import { morph } from './morph';
import { reflection } from './reflection';
import { bubbles } from './bubbles';
import { emitter } from './emitter';
import { brownian } from './brownian';

export const MODES: ModeDef[] = [
  flowField, flock, phyllo, rings, harmonograph, physarum, orbit, audioRings,
  attractor, spiro, truchet, chladni, moire, contours, dla, recaman, penrose,
  inkwave, linesphere, morph, reflection, bubbles, emitter, brownian,
];

export function getMode(id: string): ModeDef {
  return MODES.find((m) => m.id === id) ?? MODES[0];
}

export function defaultsFor(mode: ModeDef): Params {
  const p: Params = {};
  for (const d of mode.schema) p[d.key] = d.default;
  return p;
}

/** Initial per-mode parameter sets: one entry per registered mode. */
export function initialParams(): Record<string, Params> {
  const out: Record<string, Params> = {};
  for (const m of MODES) out[m.id] = defaultsFor(m);
  return out;
}

/**
 * Randomize: uniform draw inside each param's [randMin,randMax] (or full
 * range). Toggles keep their current value so randomizing never surprises
 * you by switching rendering styles. Returns the new parameter set.
 */
export function randomizeParams(mode: ModeDef, seed: number, current: Params): Params {
  const p: Params = {};
  for (const d of mode.schema) {
    if (d.type === 'toggle') {
      p[d.key] = current[d.key] ?? d.default;
      continue;
    }
    const lo = d.randMin ?? d.min ?? 0;
    const hi = d.randMax ?? d.max ?? 1;
    // deterministic pseudo-random in [lo,hi] from the seed + key
    const h = Math.abs(Math.sin(seed * 9301.493 + d.key.length * 49297.233 + hashKey(d.key)) * 43758.5453) % 1;
    p[d.key] = roundTo(lo + h * (hi - lo), d.step ?? 0.01);
  }
  return p;
}

function hashKey(k: string): number {
  let h = 0;
  for (let i = 0; i < k.length; i++) h = (h * 31 + k.charCodeAt(i)) % 100000;
  return h;
}

function roundTo(v: number, step: number): number {
  if (step >= 1) return Math.round(v / step) * step;
  const dec = Math.max(0, Math.round(-Math.log10(step)));
  return Number(v.toFixed(dec));
}
