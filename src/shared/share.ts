// ---------------------------------------------------------------------------
// Share links and saved sessions for native tools. A tool's whole state is
// one plain object: `?s=` carries it (encodeState), the gallery stores the
// same payload, and localStorage keeps the last session.
// ---------------------------------------------------------------------------
import { copyText, decodeState, encodeState } from './codec';
import { absoluteUrl, replaceQuery } from './router';
import { toast } from './toast';
import { load } from './storage';

/** first state for a tool: a share link wins over the saved session */
export function initialState<T>(toolId: string, query: URLSearchParams, sanitize: (v: unknown) => T): T {
  const saved = sanitize(load<unknown>(`${toolId}:session`, null));
  const shared = query.get('s');
  if (!shared) return saved;
  const v = decodeState<unknown>(shared);
  if (!v) {
    toast('That share link could not be read', 'error');
    return saved;
  }
  return sanitize(v);
}

export async function copyShareLink(toolId: string, state: unknown, what = 'piece') {
  const payload = encodeState(state);
  replaceQuery({ s: payload });
  const ok = await copyText(absoluteUrl(`/${toolId}`, { s: payload }));
  toast(ok ? `Share link copied. It recreates this exact ${what}.` : 'Share link is in the address bar', ok ? 'success' : 'info');
}

/** keep known keys of the right type; anything odd falls back to the default */
export function mergeKnown<T extends object>(base: T, v: unknown): T {
  if (!v || typeof v !== 'object') return structuredClone(base);
  const out = structuredClone(base) as Record<string, unknown>;
  for (const [k, def] of Object.entries(base)) {
    const x = (v as Record<string, unknown>)[k];
    if (x === undefined || x === null) continue;
    if (Array.isArray(def)) {
      if (Array.isArray(x)) out[k] = x;
    } else if (typeof def === 'object' && def !== null) {
      out[k] = mergeKnown(def as object, x);
    } else if (typeof def === typeof x) {
      out[k] = typeof x === 'number' && !Number.isFinite(x) ? def : x;
    }
  }
  return out as T;
}

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
