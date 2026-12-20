import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import type { Connect } from 'vite';
import { previewResponse } from './src/veille/server';

/** `/api/preview` in `npm run dev` and `npm run preview`, like the Cloudflare Worker (worker/index.ts) once deployed. */
const linkPreview: Connect.NextHandleFunction = (req, res, next) => {
  if (!req.url?.startsWith('/api/preview')) return next();
  void previewResponse(`http://localhost${req.url}`).then(async (r) => {
    res.statusCode = r.status;
    r.headers.forEach((v, k) => res.setHeader(k, v));
    return res.end(await r.text());
  });
};

export default defineConfig({
  define: {
    // A new id per build: the note index kept between visits (storage/snapshot.ts) is rebuilt by new code.
    'import.meta.env.VITE_BUILD_ID': JSON.stringify(Date.now().toString(36)),
  },
  plugins: [
    {
      name: 'link-preview',
      configureServer: (server) => void server.middlewares.use(linkPreview),
      configurePreviewServer: (server) => void server.middlewares.use(linkPreview),
    },
    VitePWA({
      registerType: 'autoUpdate',
      // Handles POST /share-target: .fit files from the Suunto app, links and text from any app (Android).
      workbox: {
        importScripts: ['share-target-sw.js'],
        // The link preview endpoint is never answered from the cache or by index.html.
        navigateFallbackDenylist: [/^\/api\//],
        // Installed with the app: the code and Inter's Latin subset (French included, œ too).
        globPatterns: ['**/*.{js,css,html,svg}', 'capture-192.png', 'icon-192.png', 'badge-96.png', '**/inter-latin-opsz-*.woff2'],
        // Kept once used: the other Inter subsets, and the SQLite wasm (688 KB, only for a Health Connect import).
        runtimeCaching: [
          {
            urlPattern: /\/assets\/.+\.(?:woff2|wasm)$/,
            handler: 'CacheFirst',
            options: { cacheName: 'assets-on-demand', expiration: { maxEntries: 20 } },
          },
        ],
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
          params: {
            title: 'title',
            text: 'text',
            url: 'url',
            files: [{ name: 'file', accept: ['.fit', 'application/vnd.ant.fit', 'application/fit', 'application/octet-stream'] }],
          },
        },
        // Same identity as before (the default id is start_url): installed apps stay the same app.
        id: '/',
        scope: '/',
        icons: [
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        // Long press on the app icon (Android) or right click in the taskbar (Windows): straight to quick capture.
        shortcuts: [
          {
            name: 'Capture rapide vers l’Inbox',
            short_name: 'Capturer',
            description: 'Noter une idée en deux secondes',
            url: '/?capture',
            icons: [{ src: 'capture-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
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
