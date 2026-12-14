// ---------------------------------------------------------------------------
// Imported before p5. p5's Friendly Error System fetches a translation file
// on load: first ./<lang>.json (404 here), then from cdn.jsdelivr.net. We
// don't use its messages, and an art tool shouldn't phone a CDN (or fail
// offline), so we pre-seed the cache key p5 checks and it skips both fetches.
// ---------------------------------------------------------------------------
declare const __P5_VERSION__: string;
try {
  const key = `${navigator.language}-${__P5_VERSION__}`;
  if (!localStorage.getItem(key)) localStorage.setItem(key, '{}');
} catch {
  /* no storage: p5 falls back to fetching, which fails quietly */
}
export {};
