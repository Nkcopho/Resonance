// ---------------------------------------------------------------------------
// Offline + install support. The service worker precaches the whole suite
// so every tool works with no connection. Updates install in the
// background and a toast offers to reload.
// ---------------------------------------------------------------------------
import { toast } from './toast';

export async function registerPwa() {
  if (import.meta.env.DEV || !('serviceWorker' in navigator)) return;
  // desktop builds load from disk and don't need a service worker
  if ((window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__) return;
  try {
    const { registerSW } = await import('virtual:pwa-register');
    registerSW({
      immediate: true,
      onOfflineReady: () => toast('Resonance is ready to work offline', 'success'),
      onNeedRefresh: () => toast('A new version is ready. Reload to update.', 'info', 6000),
    });
  } catch {
    /* blocked (e.g. sandboxed preview frame): the suite still runs online */
  }
}
