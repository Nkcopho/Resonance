// ---------------------------------------------------------------------------
// Tessera settings: one plain object that the UI edits, the engine draws,
// share links carry and the gallery stores.
// ---------------------------------------------------------------------------
import { decodeState, encodeState } from '../../../shared/codec';
import type { Pattern } from './geom';
import { buildIslamic, ISLAMIC_DEFAULTS, type IslamicSettings } from './islamic';
import { buildTruchet, TRUCHET_DEFAULTS, type TruchetSettings } from './truchet';
import { buildWallpaper, WALLPAPER_DEFAULTS, type WallpaperSettings, type Stroke } from './wallpaper';

export type Family = 'wallpaper' | 'islamic' | 'truchet';

export interface Settings {
  family: Family;
  seed: number;
  pal: string;
  /** CSS px per pattern unit on screen */
  zoom: number;
  /** base line weight in pattern units */
  weight: number;
  wp: WallpaperSettings;
  is: IslamicSettings;
  tr: TruchetSettings;
}

export const DEFAULTS: Settings = {
  family: 'wallpaper',
  seed: 20261214,
  pal: 'paper',
  zoom: 1.4,
  weight: 2,
  wp: WALLPAPER_DEFAULTS,
  is: ISLAMIC_DEFAULTS,
  tr: TRUCHET_DEFAULTS,
};

export function buildPattern(s: Settings): Pattern {
  if (s.family === 'islamic') return buildIslamic(s.is, s.weight);
  if (s.family === 'truchet') return buildTruchet(s.tr, s.seed, s.weight);
  return buildWallpaper(s.wp, s.seed, s.weight);
}

/** keep only known keys with the right types; anything odd falls back to defaults */
function merge<T extends object>(base: T, v: unknown): T {
  if (!v || typeof v !== 'object') return { ...base };
  const out = { ...base } as Record<string, unknown>;
  for (const [k, def] of Object.entries(base)) {
    const x = (v as Record<string, unknown>)[k];
    if (x === undefined) continue;
    if (typeof def === typeof x && !Array.isArray(def)) out[k] = typeof x === 'number' && !Number.isFinite(x) ? def : x;
  }
  return out as T;
}

function cleanStrokes(v: unknown): Stroke[] {
  if (!Array.isArray(v)) return [];
  return v
    .filter((s) => s && typeof s === 'object' && Array.isArray(s.p))
    .slice(0, 200)
    .map((s) => ({
      c: s.c ? 1 : 0,
      w: Math.min(20, Math.max(0.3, Number(s.w) || 2)),
      p: (s.p as unknown[]).slice(0, 4000).map(Number).filter(Number.isFinite),
    }))
    .filter((s) => s.p.length >= 4 && s.p.length % 2 === 0) as Stroke[];
}

export function sanitize(v: unknown): Settings {
  const s = merge(DEFAULTS, v);
  const raw = (v ?? {}) as Record<string, unknown>;
  s.wp = merge(WALLPAPER_DEFAULTS, raw.wp);
  s.wp.strokes = cleanStrokes((raw.wp as Record<string, unknown> | undefined)?.strokes);
  s.is = merge(ISLAMIC_DEFAULTS, raw.is);
  s.tr = merge(TRUCHET_DEFAULTS, raw.tr);
  if (!['wallpaper', 'islamic', 'truchet'].includes(s.family)) s.family = 'wallpaper';
  s.zoom = Math.min(6, Math.max(0.25, s.zoom));
  s.weight = Math.min(12, Math.max(0.3, s.weight));
  s.tr.grid = Math.min(24, Math.max(2, Math.round(s.tr.grid / 2) * 2));
  s.wp.count = Math.min(16, Math.max(0, Math.round(s.wp.count)));
  s.wp.ratio = Math.min(2, Math.max(0.4, s.wp.ratio));
  s.wp.skew = [0, 0.25, 0.5, 0.75].includes(s.wp.skew) ? s.wp.skew : 0.25;
  s.is.angle = Math.min(85, Math.max(15, s.is.angle));
  s.is.offset = Math.min(0.9, Math.max(0, s.is.offset));
  return s;
}

/** share payload: only what recreates the artwork (no view zoom), strokes rounded */
export function encodeSettings(s: Settings): string {
  const round = (n: number) => Math.round(n * 10) / 10;
  const { zoom: _zoom, ...rest } = s;
  void _zoom;
  return encodeState({
    ...rest,
    // only the active family's settings travel
    wp: s.family === 'wallpaper' ? { ...s.wp, strokes: s.wp.strokes.map((st) => ({ ...st, p: st.p.map(round) })) } : undefined,
    is: s.family === 'islamic' ? s.is : undefined,
    tr: s.family === 'truchet' ? s.tr : undefined,
  });
}

export function decodeSettings(payload: string, base: Settings): Settings | null {
  const v = decodeState<Record<string, unknown>>(payload);
  if (!v) return null;
  return sanitize({ ...base, ...v, zoom: base.zoom, wp: v.wp ?? base.wp, is: v.is ?? base.is, tr: v.tr ?? base.tr });
}
