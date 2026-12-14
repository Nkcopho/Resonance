// Open/closed state of the workspace rail, shared so framed tools can
// toggle it (Ctrl/Cmd+\) through the bridge.
import { useSyncExternalStore } from 'react';
import { load, save } from '../shared/storage';

let open = load('rail:open', true);
const listeners = new Set<() => void>();

export function setRailOpen(v: boolean) {
  open = v;
  save('rail:open', v);
  listeners.forEach((l) => l());
}
export const toggleRail = () => setRailOpen(!open);

export function useRailOpen(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => open,
  );
}
