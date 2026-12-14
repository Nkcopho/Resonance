// ---------------------------------------------------------------------------
// Light / dark / auto theme, shared by every tool. Sets data-theme on <html>
// so the Ant-style design tokens in ui/tokens.css switch in one place.
// ---------------------------------------------------------------------------
import { useSyncExternalStore } from 'react';
import { load, save } from './storage';

export type ThemePref = 'light' | 'dark' | 'auto';

const media = window.matchMedia('(prefers-color-scheme: dark)');
let pref: ThemePref = load<ThemePref>('theme', 'auto');
const listeners = new Set<() => void>();

function resolved(): 'light' | 'dark' {
  return pref === 'auto' ? (media.matches ? 'dark' : 'light') : pref;
}

function apply() {
  const t = resolved();
  document.documentElement.dataset.theme = t;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', t === 'dark' ? '#141414' : '#ffffff');
  listeners.forEach((l) => l());
}

media.addEventListener('change', () => pref === 'auto' && apply());
apply();

export function setTheme(p: ThemePref) {
  pref = p;
  save('theme', p);
  apply();
}

export function cycleTheme() {
  setTheme(pref === 'auto' ? 'light' : pref === 'light' ? 'dark' : 'auto');
}

export function useTheme(): { pref: ThemePref; mode: 'light' | 'dark' } {
  const key = useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => `${pref}|${resolved()}`,
  );
  const [p, m] = key.split('|');
  return { pref: p as ThemePref, mode: m as 'light' | 'dark' };
}
