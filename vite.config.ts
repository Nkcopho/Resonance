import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

const p5Version = JSON.parse(readFileSync(new URL('./node_modules/p5/package.json', import.meta.url), 'utf8')).version;

// Relative base so the same build runs from any folder: static hosting,
// an installed PWA, or a desktop webview loading files from disk.
export default defineConfig({
  base: './',
  define: { __P5_VERSION__: JSON.stringify(p5Version) },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['icon.svg', 'icon-192.png', 'icon-512.png'],
      manifest: {
        name: 'Resonance',
        short_name: 'Resonance',
        description: 'A suite of generative art tools.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#0b0f19',
        theme_color: '#141414',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // p5 is ~1 MB; precache it so tools work offline
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: 'index.html',
        // framed tools are real pages: serve them from the precache (their
        // ?theme= parameter must not stop the match), never the app shell
        navigateFallbackDenylist: [/\/tools\//],
        ignoreURLParametersMatching: [/^utm_/, /^fbclid$/, /^theme$/],
      },
    }),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1500,
  },
});
