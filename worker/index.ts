// Cloudflare Worker "notes-tracker": serves the built app from `dist/` (static assets, see
// wrangler.jsonc), answers GET /api/preview?url=… with a link's title, image
// and description (see src/veille/server.ts), and keeps the times of task reminders
// to send them as Web Push with the app closed (/api/push, see worker/push.ts).
// Files that exist in `dist/` are served without running this script; it only sees the other requests.
import { previewResponse } from '../src/veille/server';
import { PushScheduler, cleanTimes, publicKey, validEndpoint, vapidKey, type PushEnv } from './push';

export { PushScheduler };

interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

export interface Env extends PushEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  /** Cloudflare rate limit (wrangler.jsonc `ratelimits`). Missing in a local run without it: no limit. */
  PREVIEW_LIMITER?: Limiter;
  /** Same, for /api/push. */
  PUSH_LIMITER?: Limiter;
  /** The Durable Object that keeps reminder times (wrangler.jsonc `durable_objects`). */
  PUSH?: { idFromName(name: string): unknown; get(id: unknown): { fetch(request: Request): Promise<Response> } };
}

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

/**
 * Each preview makes the server fetch a page: 30 a minute per visitor (by IP, the only thing known
 * about an anonymous caller), counted per Cloudflare location and approximate. Enough for someone
 * saving links, not for using the app as a free proxy. The app keeps the link without a preview.
 */
async function limited(request: Request, limiter?: Limiter): Promise<Response | undefined> {
  if (!limiter) return undefined;
  const key = request.headers.get('cf-connecting-ip') ?? 'inconnu';
  const { success } = await limiter.limit({ key });
  if (success) return undefined;
  return json({ error: 'trop de demandes, réessaie dans une minute' }, 429, { 'retry-after': '60' });
}

/** Asked by a page of another site, through a visitor's browser: only the app may use the API. (Browsers send Sec-Fetch-Site; other clients don't, and are not stopped by this.) */
const crossSite = (request: Request) => {
  const site = request.headers.get('sec-fetch-site');
  return !!site && site !== 'same-origin';
};

/** PUT /api/push `{ endpoint, times }`: the reminder times of a subscription, all of them. DELETE `{ endpoint }`: forget it. */
async function push(request: Request, env: Env): Promise<Response> {
  if (!env.PUSH || !vapidKey(env)) return json({ error: 'notifications push non configurées' }, 404);
  if (request.method !== 'PUT' && request.method !== 'DELETE') return new Response('Method Not Allowed', { status: 405 });
  const tooMany = await limited(request, env.PUSH_LIMITER);
  if (tooMany) return tooMany;
  let body: { endpoint?: unknown; times?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'JSON attendu' }, 400);
  }
  if (!validEndpoint(body.endpoint)) return json({ error: 'abonnement push inconnu' }, 400);
  const times = request.method === 'PUT' ? cleanTimes(body.times) : [];
  if (!times) return json({ error: 'au plus 500 heures, en millisecondes' }, 400);
  const scheduler = env.PUSH.get(env.PUSH.idFromName('push'));
  const subject = new URL(request.url).origin;
  const op = request.method === 'DELETE' ? 'remove' : 'replace';
  await scheduler.fetch(
    new Request(`https://push/${op}`, { method: 'POST', body: JSON.stringify({ endpoint: body.endpoint, times, subject }) }),
  );
  return new Response(null, { status: 204 });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/preview') {
      if (request.method !== 'GET') return new Response('Method Not Allowed', { status: 405 });
      if (crossSite(request)) return new Response('Forbidden', { status: 403 });
      return (await limited(request, env.PREVIEW_LIMITER)) ?? previewResponse(request.url);
    }
    if (pathname === '/api/push/key') {
      const jwk = vapidKey(env);
      return env.PUSH && jwk ? json({ key: publicKey(jwk) }) : json({ error: 'notifications push non configurées' }, 404);
    }
    if (pathname === '/api/push') {
      if (crossSite(request)) return new Response('Forbidden', { status: 403 });
      return push(request, env);
    }
    // Anything else: index.html for the app, like Cloudflare's single-page-application mode.
    return env.ASSETS.fetch(request);
  },
};
