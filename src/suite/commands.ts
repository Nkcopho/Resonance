// ---------------------------------------------------------------------------
// Command registry behind the palette. The suite registers navigation and
// theme commands; the open tool adds its own with useToolCommands().
// ---------------------------------------------------------------------------
import { useEffect, useSyncExternalStore } from 'react';
import type { Command } from '../ui/CommandPalette';

let open = false;
let toolCommands: Command[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => listeners.delete(cb);
};

export function openCommandPalette() { open = true; emit(); }
export function closeCommandPalette() { open = false; emit(); }
export const usePaletteOpen = () => useSyncExternalStore(subscribe, () => open);
export const useToolCommandList = () => useSyncExternalStore(subscribe, () => toolCommands);

/** register a tool's commands while it is mounted */
export function useToolCommands(cmds: Command[]) {
  useEffect(() => {
    toolCommands = cmds;
    emit();
  }, [cmds]);
  useEffect(() => () => { toolCommands = []; emit(); }, []);
}
