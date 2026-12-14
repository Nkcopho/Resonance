// ---------------------------------------------------------------------------
// SHARE LINKS for Sketchbook. The full state (generator, seed, palette,
// speed, parameters, guide shape) is encoded with the suite codec into the
// route query: #/sketchbook?s=<payload>. Decode is defensive: garbage
// returns null and the tool boots normally.
// ---------------------------------------------------------------------------
import { decodeState, encodeState } from '../../../shared/codec';
import type { Affector } from './affectors';

export interface ShareState {
  mode: string;
  seed: number;
  pal: string;
  speed: number;
  params: Record<string, number | boolean>;
  /** guide-shape source id ('circle' | 'skull' | 'text' | ...; never 'svg') */
  shp?: string;
  /** guide-shape text (only when shp === 'text') */
  shpt?: string;
  /** universal raster clip to the guide shape */
  clip?: boolean;
  /** clip inverted (keep the outside instead) */
  clpi?: boolean;
  /** clip softness, fraction of minDim */
  clps?: number;
  /** canvas frame (aspect ratio) id */
  frm?: string;
  /** placed affectors (normalised positions) */
  aff?: Affector[];
}

export function encodeShare(st: ShareState): string {
  return encodeState(st);
}

export function decodeShare(payload: string): ShareState | null {
  const st = decodeState<Partial<ShareState>>(payload);
  if (st && typeof st.mode === 'string' && typeof st.seed === 'number' && st.params) return st as ShareState;
  return null;
}
