// ---------------------------------------------------------------------------
// DESKTOP SHELL (Tauri). The same build runs as the website and as the
// desktop app; this file is the only place that knows the difference.
// In the desktop app every saveFile() opens a native "Save as" dialog
// (src-tauri/src/lib.rs: save_file), so all tools, framed ones included,
// get it at once.
// ---------------------------------------------------------------------------
import { setFileSaver } from './files';

export const isDesktop = (): boolean =>
  typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

export async function initDesktop() {
  if (!isDesktop()) return;
  document.documentElement.classList.add('is-desktop');
  const { invoke } = await import('@tauri-apps/api/core');
  setFileSaver(async (blob, name) => {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    // raw bytes travel without JSON encoding, so long videos stay fast
    const saved = await invoke<string | null>('save_file', bytes, {
      headers: { 'x-file-name': encodeURIComponent(name) },
    });
    return saved != null;
  });
}
