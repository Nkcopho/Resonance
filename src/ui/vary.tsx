// ---------------------------------------------------------------------------
// Essentials and More, lock and Vary.
//
// A tool wraps its inspector in <VaryProvider scope="tool-id">. Every Slider
// inside registers itself, so one Vary button can nudge all the unlocked
// ones, and each slider grows a small lock. <More> inside a Panel hides the
// panel's less-used controls behind one toggle, remembered per tool and
// panel. Controls hidden behind More are not varied: Vary changes what you
// can see.
// ---------------------------------------------------------------------------
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { load, save } from '../shared/storage';
import { IconChevron } from './icons';

export interface VaryEntry {
  key: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled?: boolean;
  noVary?: boolean;
  onChange: (v: number) => void;
}

interface VaryApi {
  scope: string;
  register(ref: { current: VaryEntry }): () => void;
  isLocked(key: string): boolean;
  toggleLock(key: string): void;
  /** amount 0..1 of each slider's range; 1 picks anywhere in range */
  vary(amount: number): number;
  /** put back what the last Vary changed; false when there is nothing */
  unvary(): boolean;
  canUnvary: boolean;
  lockCount: number;
}

const VaryCtx = createContext<VaryApi | null>(null);
/** the title of the Panel a control sits in, for lock and More keys */
export const PanelTitleCtx = createContext('');

export function VaryProvider({ scope, children }: { scope: string; children: ReactNode }) {
  const entries = useRef(new Set<{ current: VaryEntry }>());
  const [locks, setLocks] = useState<string[]>(() => load(`${scope}:locks`, [] as string[]));
  const locksRef = useRef(locks);
  locksRef.current = locks;
  useEffect(() => save(`${scope}:locks`, locks), [scope, locks]);

  const register = useCallback((ref: { current: VaryEntry }) => {
    entries.current.add(ref);
    return () => { entries.current.delete(ref); };
  }, []);
  const toggleLock = useCallback((key: string) => setLocks((l) => (l.includes(key) ? l.filter((k) => k !== key) : [...l, key])), []);

  const history = useRef<{ key: string; v: number }[][]>([]);
  const [canUnvary, setCanUnvary] = useState(false);
  const vary = useCallback((amount: number) => {
    let n = 0;
    const before: { key: string; v: number }[] = [];
    // one at a time, re-rendering between, so every tool's own update code
    // sees the state the previous change left (nested settings included)
    for (const ref of [...entries.current]) {
      if (!entries.current.has(ref)) continue;
      const e = ref.current;
      if (e.disabled || e.noVary || locksRef.current.includes(e.key) || !(e.max > e.min)) continue;
      const span = e.max - e.min;
      const target = amount >= 1 ? e.min + Math.random() * span : e.value + (Math.random() * 2 - 1) * span * amount;
      const dec = e.step >= 1 ? 0 : Math.min(6, Math.round(-Math.log10(e.step)) + 1);
      const v = Math.min(e.max, Math.max(e.min, Number((Math.round((target - e.min) / e.step) * e.step + e.min).toFixed(dec))));
      if (v === e.value) continue;
      before.push({ key: e.key, v: e.value });
      flushSync(() => e.onChange(v));
      n++;
    }
    if (n) {
      history.current = [...history.current.slice(-19), before];
      setCanUnvary(true);
    }
    return n;
  }, []);
  const unvary = useCallback(() => {
    const last = history.current.pop();
    setCanUnvary(history.current.length > 0);
    if (!last) return false;
    for (const { key, v } of last.reverse()) {
      const ref = [...entries.current].find((r) => r.current.key === key);
      if (ref) flushSync(() => ref.current.onChange(v));
    }
    return true;
  }, []);

  const api = useMemo<VaryApi>(() => ({
    scope, register, toggleLock, vary, unvary, canUnvary,
    isLocked: (k) => locks.includes(k),
    lockCount: locks.length,
  }), [scope, register, toggleLock, vary, unvary, canUnvary, locks]);
  return <VaryCtx.Provider value={api}>{children}</VaryCtx.Provider>;
}

export const useVary = () => useContext(VaryCtx);

/** register a slider with the nearest VaryProvider; returns its lock state */
export function useVaryEntry(label: string, entry: Omit<VaryEntry, 'key'>) {
  const api = useContext(VaryCtx);
  const panel = useContext(PanelTitleCtx);
  const key = `${panel}/${label}`;
  const ref = useRef<VaryEntry>({ ...entry, key });
  // kept fresh during render, so Vary always calls the latest onChange
  ref.current = { ...entry, key };
  useLayoutEffect(() => (api ? api.register(ref) : undefined), [api?.register]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!api || entry.noVary) return null;
  return { locked: api.isLocked(key), toggle: () => api.toggleLock(key) };
}

/**
 * The less-used controls of a panel, behind one toggle. Open or closed is
 * remembered per tool and panel; closed by default.
 */
export function More({ children, label, id }: { children: ReactNode; label?: string; id?: string }) {
  const api = useContext(VaryCtx);
  const panel = useContext(PanelTitleCtx);
  const scope = api?.scope ?? (location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'home');
  const key = `${scope}:more:${panel}${id ? `:${id}` : ''}`;
  const [open, setOpen] = useState(() => load(key, false));
  useEffect(() => save(key, open), [key, open]);
  return (
    <div className={`more${open ? ' open' : ''}`}>
      <button type="button" className="more-toggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <IconChevron size={12} className="chev" />
        {open ? 'Fewer controls' : label ?? `More ${panel ? `${panel.toLowerCase()} ` : ''}controls`}
      </button>
      {open ? <div className="more-body">{children}</div> : null}
    </div>
  );
}
