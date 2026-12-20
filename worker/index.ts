// Cloudflare Worker: serves the built app from `dist/` (static assets, see
// wrangler.jsonc) and answers GET /api/preview?url=… with a link's title, image
// and description (see src/veille/server.ts). Files that exist in `dist/` are
// served without running this script; it only sees the other requests.
import { previewResponse } from '../src/veille/server';

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Cloudflare rate limit (wrangler.jsonc `ratelimits`). Missing in a local run without it: no limit. */
  PREVIEW_LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

/**
 * Each preview makes the server fetch a page: 30 a minute per visitor (by IP, the only thing known
 * about an anonymous caller), counted per Cloudflare location and approximate. Enough for someone
 * saving links, not for using the app as a free proxy. The app keeps the link without a preview.
 */
async function limited(request: Request, env: Env): Promise<Response | undefined> {
  if (!env.PREVIEW_LIMITER) return undefined;
  const key = request.headers.get('cf-connecting-ip') ?? 'inconnu';
  const { success } = await env.PREVIEW_LIMITER.limit({ key });
  if (success) return undefined;
  return new Response(JSON.stringify({ error: 'trop de demandes, réessaie dans une minute' }), {
    status: 429,
    headers: { 'content-type': 'application/json; charset=utf-8', 'retry-after': '60', 'cache-control': 'no-store' },
  });
}

export default {
  fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/preview') {
      if (request.method !== 'GET') return Promise.resolve(new Response('Method Not Allowed', { status: 405 }));
      // Asked by a page of another site, through a visitor's browser: only the app may use it.
      // (Browsers send Sec-Fetch-Site; other clients don't, and are not stopped by this.)
      const site = request.headers.get('sec-fetch-site');
      if (site && site !== 'same-origin') return Promise.resolve(new Response('Forbidden', { status: 403 }));
      return limited(request, env).then((tooMany) => tooMany ?? previewResponse(request.url));
    }
    // Anything else: index.html for the app, like Cloudflare's single-page-application mode.
    return env.ASSETS.fetch(request);
  },
};
