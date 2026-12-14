// ---------------------------------------------------------------------------
// Keyboard shortcuts. Keys are written like "space", "r", "mod+k", "shift+?",
// "[" ... "mod" is Cmd on macOS and Ctrl elsewhere. Typing in a field never
// triggers a shortcut (except "mod+" combos and Escape).
// ---------------------------------------------------------------------------
import { useEffect, useRef } from 'react';

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
export const modLabel = isMac ? '⌘' : 'Ctrl';

function keyName(e: KeyboardEvent): string {
  const parts: string[] = [];
  if (isMac ? e.metaKey : e.ctrlKey) parts.push('mod');
  if (e.altKey) parts.push('alt');
  const k = e.key === ' ' ? 'space' : e.key.toLowerCase();
  if (e.shiftKey && k.length > 1) parts.push('shift');
  parts.push(k);
  return parts.join('+');
}

function typing(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA' || el.isContentEditable) return true;
  if (tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const type = (el as HTMLInputElement).type;
    return !['range', 'checkbox', 'radio', 'button', 'color'].includes(type);
  }
  return false;
}

export function useHotkeys(map: Record<string, (e: KeyboardEvent) => void>, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const name = keyName(e);
      const isCombo = name.startsWith('mod+') || name === 'escape';
      if (!isCombo && typing()) return;
      const fn = ref.current[name];
      if (fn) {
        e.preventDefault();
        fn(e);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
