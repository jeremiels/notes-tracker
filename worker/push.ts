/**
 * Reminders that ring with the app closed: Web Push, sent at the reminder's time by a Durable Object.
 *
 * What the server knows: a push subscription (the address of the browser's push service) and a list
 * of times. Nothing else: no task text, no note. The push carries no data either. When it arrives,
 * the app's service worker reads which reminders are due from what the app left on the device
 * (public/share-target-sw.js), and shows them.
 *
 * - The app sends the whole list again whenever its reminders change (PUT /api/push), at most 500
 *   times over the next 62 days; DELETE /api/push forgets a subscription.
 * - One Durable Object, `PushScheduler`, keeps the lists and sets an alarm for the next time. At the
 *   alarm, it sends one push per subscription with something due, then sets the next alarm.
 * - Pushes are signed with the VAPID key in the `VAPID_PRIVATE_KEY` secret (a P-256 JWK, made by
 *   `npm run vapid`). Without it, /api/push/key answers 404 and the app keeps its in-page timers.
 * - The server only sends to the push services of the browsers (Google, Mozilla, Apple, Microsoft):
 *   it never fetches an address of the caller's choosing.
 */

/** Hosts of the browsers' push services. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^android\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
];
export const MAX_TIMES = 500;
const HORIZON = 62 * 864e5;
/** A reminder more than this late (the alarm ran very late, the push service was down) isn't sent. */
const STALE = 15 * 60e3;
const RETRY = 60e3;

export function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== 'string' || endpoint.length > 1024) return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === 'https:' && !url.port && PUSH_HOSTS.some((h) => h.test(url.hostname));
  } catch {
    return false;
  }
}

/** The times worth keeping: numbers, in the coming 62 days, to the second, each once, in order. */
export function cleanTimes(times: unknown, now = Date.now()): number[] | undefined {
  if (!Array.isArray(times) || times.length > MAX_TIMES) return undefined;
  if (!times.every((t) => typeof t === 'number' && Number.isFinite(t))) return undefined;
  const kept = (times as number[]).map((t) => Math.round(t / 1000) * 1000).filter((t) => t > now - RETRY && t < now + HORIZON);
  return [...new Set(kept)].sort((a, b) => a - b);
}

const b64url = (bytes: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

/** The VAPID public key the browser subscribes with: the uncompressed P-256 point (0x04, x, y), base64url. */
export function publicKey(jwk: JsonWebKey): string {
  return b64url(new Uint8Array([4, ...fromB64url(jwk.x!), ...fromB64url(jwk.y!)]));
}

/** `Authorization: vapid t=…, k=…` for a push service (RFC 8292): a JWT signed ES256, valid 12 h. */
export async function vapidAuth(endpoint: string, jwk: JsonWebKey, subject: string, now = Date.now()): Promise<string> {
  const key = await crypto.subtle.importKey('jwk', { ...jwk, key_ops: ['sign'] }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const enc = (o: object) => b64url(new TextEncoder().encode(JSON.stringify(o)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject };
  const unsigned = `${enc({ typ: 'JWT', alg: 'ES256' })}.${enc(claims)}`;
  // WebCrypto's ECDSA signature is r ‖ s, the form JWS wants.
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${b64url(sig)}, k=${publicKey(jwk)}`;
}

/** Sends an empty push: the service worker wakes up and looks for what is due. Returns the push service's status. */
export async function sendPush(endpoint: string, jwk: JsonWebKey, subject: string): Promise<number> {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: await vapidAuth(endpoint, jwk, subject), TTL: '900', Urgency: 'high', 'Content-Length': '0' },
  });
  return res.status;
}

export interface PushEnv {
  /** The VAPID key pair, as a JWK (JSON). A Worker secret. */
  VAPID_PRIVATE_KEY?: string;
}

export const vapidKey = (env: PushEnv): JsonWebKey | undefined => {
  try {
    const jwk = env.VAPID_PRIVATE_KEY ? (JSON.parse(env.VAPID_PRIVATE_KEY) as JsonWebKey) : undefined;
    return jwk?.d && jwk.x && jwk.y ? jwk : undefined;
  } catch {
    return undefined;
  }
};

/** What a Durable Object's storage offers (the part used here). */
export interface DoStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
}

interface Entry {
  endpoint: string;
  times: number[];
  /** The app's address, the VAPID `sub` (Apple wants one). */
  subject: string;
}

const entryKey = (endpoint: string) => `r:${endpoint}`;

/** The reminder times of every subscription, and the alarm that sends them. */
export class PushScheduler {
  constructor(
    private ctx: { storage: DoStorage },
    private env: PushEnv,
    private send = sendPush,
  ) {}

  /** Called by the Worker: POST /replace `{ endpoint, times, subject }`, POST /remove `{ endpoint }`. */
  async fetch(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    const body = (await request.json()) as { endpoint: string; times?: number[]; subject?: string };
    if (pathname === '/remove') await this.ctx.storage.delete(entryKey(body.endpoint));
    else await this.replace({ endpoint: body.endpoint, times: body.times ?? [], subject: body.subject ?? '' });
    return new Response(null, { status: 204 });
  }

  async replace(entry: Entry) {
    if (!entry.times.length) return void (await this.ctx.storage.delete(entryKey(entry.endpoint)));
    await this.ctx.storage.put(entryKey(entry.endpoint), entry);
    const alarm = await this.ctx.storage.getAlarm();
    if (alarm === null || entry.times[0] < alarm) await this.ctx.storage.setAlarm(entry.times[0]);
  }

  /** Run by Cloudflare at the alarm's time. */
  async alarm() {
    await this.ring(Date.now());
  }

  /** Sends what is due, keeps the rest, and sets the alarm for the next time. */
  async ring(now: number) {
    const jwk = vapidKey(this.env);
    let next = Infinity;
    for (const [key, entry] of await this.ctx.storage.list<Entry>({ prefix: 'r:' })) {
      const due = entry.times.filter((t) => t <= now + 1000);
      let later = entry.times.filter((t) => t > now + 1000);
      if (jwk && due.some((t) => t >= now - STALE)) {
        let status = 0;
        try {
          status = await this.send(entry.endpoint, jwk, entry.subject);
        } catch {
          /* network: retried */
        }
        // The browser unsubscribed: nothing will ever reach it.
        if (status === 404 || status === 410) {
          await this.ctx.storage.delete(key);
          continue;
        }
        // The push service failed: tried again in a minute, while it isn't too late.
        if (status === 0 || status === 429 || status >= 500) {
          const retry = due.filter((t) => t >= now - STALE + RETRY);
          if (retry.length) later = [now + RETRY, ...later];
        }
      }
      if (later.length) {
        if (later.length !== entry.times.length || later[0] !== entry.times[0]) await this.ctx.storage.put(key, { ...entry, times: later });
        next = Math.min(next, later[0]);
      } else await this.ctx.storage.delete(key);
    }
    if (next < Infinity) await this.ctx.storage.setAlarm(next);
  }
}
