// ---------------------------------------------------------------------------
// Tiny hash router. Hash routes work everywhere the suite runs: static
// hosting, an installed PWA and a desktop webview (no server rewrites).
//   #/                 home
//   #/sketch           a tool
//   #/sketch?s=...     a tool with a shared state payload
// ---------------------------------------------------------------------------
import { useSyncExternalStore } from 'react';

export interface Route {
  path: string;
  query: URLSearchParams;
}

function parse(): Route {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, qs = ''] = raw.split('?');
  return { path: path || '/', query: new URLSearchParams(qs) };
}

let current = parse();
const listeners = new Set<() => void>();
window.addEventListener('hashchange', () => {
  current = parse();
  listeners.forEach((l) => l());
});

export function useRoute(): Route {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => current,
  );
}

export function navigate(path: string, query?: Record<string, string>) {
  const qs = query ? new URLSearchParams(query).toString() : '';
  window.location.hash = qs ? `${path}?${qs}` : path;
}

/** update the query of the current route without adding history entries */
export function replaceQuery(query: Record<string, string>) {
  const qs = new URLSearchParams(query).toString();
  const url = `${window.location.pathname}${window.location.search}#${current.path}${qs ? `?${qs}` : ''}`;
  window.history.replaceState(null, '', url);
  current = parse();
}

/** absolute URL for the current route with a query (share links) */
export function absoluteUrl(path: string, query: Record<string, string>): string {
  const qs = new URLSearchParams(query).toString();
  return `${window.location.origin}${window.location.pathname}#${path}${qs ? `?${qs}` : ''}`;
}
