import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    VitePWA({
      registerType: 'autoUpdate',
      // Handles POST /share-target (receiving .fit files from the Suunto app on Android).
      workbox: {
        importScripts: ['share-target-sw.js'],
        // Inter: only the Latin subsets are cached for offline use. The SQLite wasm (Health Connect import) too.
        globPatterns: ['**/*.{js,css,html,svg,wasm}', '**/inter-latin-*.woff2'],
      },
      manifest: {
        name: 'Notes',
        short_name: 'Notes',
        description: 'Notes Markdown, tâches et suivi sport',
        lang: 'fr',
        theme_color: '#1f1f1f',
        background_color: '#191919',
        display: 'standalone',
        start_url: '/',
        share_target: {
          action: '/share-target',
          method: 'POST',
          enctype: 'multipart/form-data',
          params: { files: [{ name: 'file', accept: ['.fit', 'application/vnd.ant.fit', 'application/fit', 'application/octet-stream'] }] },
        },
        icons: [{ src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any maskable' }],
      },
    }),
  ],
  build: {
    // Keeps `light-dark()` native instead of lowering it to a prefers-color-scheme
    // media query: the theme switch forces `color-scheme`, which only native
    // light-dark() follows. Component styles already used it natively.
    cssTarget: ['chrome123', 'edge123', 'firefox120', 'safari17.5'],
  },
});
