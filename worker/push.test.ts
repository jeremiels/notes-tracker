import { describe, expect, it } from 'vitest';
import { PushScheduler, cleanTimes, publicKey, validEndpoint, vapidAuth, type DoStorage } from './push';
import worker, { type Env } from './index';

const FCM = 'https://fcm.googleapis.com/fcm/send/abc123';
const APPLE = 'https://web.push.apple.com/QGx…';

async function keyPair() {
  const { privateKey } = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ])) as CryptoKeyPair;
  const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', privateKey);
  return { kty, crv, x, y, d } as JsonWebKey;
}

/** A Durable Object's storage, in memory. */
function memoryStorage() {
  const data = new Map<string, unknown>();
  let alarm: number | null = null;
  const storage: DoStorage & { data: typeof data; alarm: () => number | null } = {
    data,
    alarm: () => alarm,
    get: async <T>(k: string) => structuredClone(data.get(k)) as T | undefined,
    put: async (k, v) => void data.set(k, structuredClone(v)),
    delete: async (k) => data.delete(k),
    list: async <T>({ prefix }: { prefix: string }) =>
      new Map([...data].filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k, structuredClone(v) as T])),
    getAlarm: async () => alarm,
    setAlarm: async (at) => void (alarm = at),
  };
  return storage;
}

describe('push: what the server accepts', () => {
  it('sends only to the browsers’ push services', () => {
    expect(validEndpoint(FCM)).toBe(true);
    expect(validEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(validEndpoint(APPLE)).toBe(true);
    expect(validEndpoint('https://wns2-par02p.notify.windows.com/w/?token=x')).toBe(true);
    expect(validEndpoint('http://fcm.googleapis.com/fcm/send/x')).toBe(false);
    expect(validEndpoint('https://fcm.googleapis.com:8443/x')).toBe(false);
    expect(validEndpoint('https://fcm.googleapis.com.evil.example/x')).toBe(false);
    expect(validEndpoint('https://127.0.0.1/x')).toBe(false);
    expect(validEndpoint(42)).toBe(false);
  });

  it('keeps times of the coming 62 days, to the second, once each, in order', () => {
    const now = Date.UTC(2026, 11, 20, 12);
    expect(cleanTimes([now + 7200_400, now + 3600_000, now + 3600_200, now - 3600e3, now + 90 * 864e5], now)).toEqual([
      now + 3600_000,
      now + 7200_000,
    ]);
    expect(cleanTimes('x')).toBeUndefined();
    expect(cleanTimes([1, 'x'])).toBeUndefined();
    expect(cleanTimes(Array.from({ length: 501 }, (_, i) => now + i * 1000))).toBeUndefined();
  });
});

describe('push: VAPID', () => {
  it('signs a JWT for the push service that the public key verifies', async () => {
    const jwk = await keyPair();
    const now = Date.UTC(2026, 11, 20, 12);
    const auth = await vapidAuth(FCM, jwk, 'https://notes.example', now);
    const [, t, k] = /^vapid t=([^,]+), k=(.+)$/.exec(auth)!;
    expect(k).toBe(publicKey(jwk));
    const [h, c, s] = t.split('.');
    const decode = (part: string) => JSON.parse(atob(part.replace(/-/g, '+').replace(/_/g, '/')));
    expect(decode(h)).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(decode(c)).toEqual({ aud: 'https://fcm.googleapis.com', exp: now / 1000 + 12 * 3600, sub: 'https://notes.example' });
    const raw = Uint8Array.from(atob(k.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
    expect(raw).toHaveLength(65);
    const pub = await crypto.subtle.importKey('raw', raw, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
    const sig = Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (ch) => ch.charCodeAt(0));
    expect(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, sig, new TextEncoder().encode(`${h}.${c}`))).toBe(true);
  });
});

describe('PushScheduler', () => {
  const now = Date.UTC(2026, 11, 20, 12);
  const setup = async (statuses: number[] = []) => {
    const storage = memoryStorage();
    const sent: string[] = [];
    const env = { VAPID_PRIVATE_KEY: JSON.stringify(await keyPair()) };
    const scheduler = new PushScheduler({ storage }, env, async (endpoint) => {
      sent.push(endpoint);
      return statuses.shift() ?? 201;
    });
    return { storage, sent, scheduler };
  };

  it('sets the alarm for the first time, and keeps it when a later list comes', async () => {
    const { storage, scheduler } = await setup();
    await scheduler.replace({ endpoint: FCM, times: [now + 60e3, now + 120e3], subject: 's' });
    expect(storage.alarm()).toBe(now + 60e3);
    await scheduler.replace({ endpoint: APPLE, times: [now + 30e3], subject: 's' });
    expect(storage.alarm()).toBe(now + 30e3);
    await scheduler.replace({ endpoint: APPLE, times: [now + 300e3], subject: 's' });
    expect(storage.alarm()).toBe(now + 30e3);
  });

  it('rings each subscription with something due once, then sets the next alarm', async () => {
    const { storage, sent, scheduler } = await setup();
    await scheduler.replace({ endpoint: FCM, times: [now, now + 500, now + 600e3], subject: 's' });
    await scheduler.replace({ endpoint: APPLE, times: [now], subject: 's' });
    await scheduler.ring(now);
    expect(sent.sort()).toEqual([APPLE, FCM].sort());
    expect(storage.alarm()).toBe(now + 600e3);
    expect([...storage.data.keys()]).toEqual([`r:${FCM}`]);
  });

  it('forgets a subscription the browser dropped, retries when the push service fails, skips stale times', async () => {
    const { storage, sent, scheduler } = await setup([410, 503]);
    await scheduler.replace({ endpoint: APPLE, times: [now, now + 600e3], subject: 's' });
    await scheduler.replace({ endpoint: FCM, times: [now], subject: 's' });
    await scheduler.ring(now);
    expect(storage.data.has(`r:${APPLE}`)).toBe(false);
    expect(storage.alarm()).toBe(now + 60e3);
    await scheduler.ring(now + 60e3);
    expect(sent).toEqual([APPLE, FCM, FCM]);
    expect(storage.data.size).toBe(0);

    // A time 20 minutes gone (the alarm ran very late): dropped, nothing sent.
    await scheduler.replace({ endpoint: FCM, times: [now], subject: 's' });
    await scheduler.ring(now + 20 * 60e3);
    expect(sent).toHaveLength(3);
    expect(storage.data.size).toBe(0);
  });
});

describe('worker /api/push', () => {
  const assets = { fetch: async () => new Response('app') };
  const env = async (): Promise<Env & { forwarded: unknown[] }> => {
    const forwarded: unknown[] = [];
    return {
      ASSETS: assets,
      VAPID_PRIVATE_KEY: JSON.stringify(await keyPair()),
      PUSH: {
        idFromName: (n) => n,
        get: () => ({
          fetch: async (r: Request) => (forwarded.push([new URL(r.url).pathname, await r.json()]), new Response(null, { status: 204 })),
        }),
      },
      forwarded,
    };
  };
  const call = (e: Env, method: string, body?: unknown, headers: Record<string, string> = {}) =>
    worker.fetch(
      new Request(`https://notes.example/api/push${body === undefined ? '/key' : ''}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      e,
    );

  it('gives the public key, or 404 when no key is set up', async () => {
    const e = await env();
    expect(((await (await call(e, 'GET')).json()) as { key: string }).key).toHaveLength(87);
    expect((await call({ ASSETS: assets }, 'GET')).status).toBe(404);
  });

  it('passes a clean list on to the scheduler, with the app’s address as VAPID subject', async () => {
    const e = await env();
    const at = Date.now() + 3600e3;
    expect((await call(e, 'PUT', { endpoint: FCM, times: [at, at] })).status).toBe(204);
    expect((await call(e, 'DELETE', { endpoint: FCM })).status).toBe(204);
    expect(e.forwarded).toEqual([
      ['/replace', { endpoint: FCM, times: [Math.round(at / 1000) * 1000], subject: 'https://notes.example' }],
      ['/remove', { endpoint: FCM, times: [], subject: 'https://notes.example' }],
    ]);
  });

  it('refuses other endpoints, other sites, and bad lists', async () => {
    const e = await env();
    expect((await call(e, 'PUT', { endpoint: 'https://evil.example/x', times: [] })).status).toBe(400);
    expect((await call(e, 'PUT', { endpoint: FCM, times: 'soon' })).status).toBe(400);
    expect((await call(e, 'PUT', { endpoint: FCM, times: [] }, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await call(e, 'POST', { endpoint: FCM, times: [] })).status).toBe(405);
    expect(e.forwarded).toEqual([]);
  });
});
