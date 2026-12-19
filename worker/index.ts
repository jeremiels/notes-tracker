// Cloudflare Worker: serves the built app from `dist/` (static assets, see
// wrangler.jsonc) and answers GET /api/preview?url=… with a link's title, image
// and description (see src/veille/server.ts). Files that exist in `dist/` are
// served without running this script; it only sees the other requests.
import { previewResponse } from '../src/veille/server';

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/preview') {
      if (request.method !== 'GET') return Promise.resolve(new Response('Method Not Allowed', { status: 405 }));
      return previewResponse(request.url);
    }
    // Anything else: index.html for the app, like Cloudflare's single-page-application mode.
    return env.ASSETS.fetch(request);
  },
};
