import { describe, expect, it } from 'vitest';
import worker, { type Env } from './index';

const assets = { fetch: async () => new Response('app') };
/** A limiter that lets `allowed` calls through, and records the keys it saw. */
const limiter = (allowed: number) => {
  const keys: string[] = [];
  return {
    keys,
    limit: async ({ key }: { key: string }) => ({ success: keys.push(key) <= allowed }),
  };
};
const ask = (env: Env, ip = '203.0.113.7') =>
  worker.fetch(
    new Request('https://notes.example/api/preview?url=http%3A%2F%2F127.0.0.1%2F', { headers: { 'cf-connecting-ip': ip } }),
    env,
  );

describe('worker /api/preview', () => {
  it('answers 429 once a visitor is over the limit, per IP', async () => {
    const l = limiter(2);
    const env = { ASSETS: assets, PREVIEW_LIMITER: l };
    // Under the limit, the request reaches the preview server (which refuses this private address: 400).
    expect((await ask(env)).status).toBe(400);
    expect((await ask(env)).status).toBe(400);
    const r = await ask(env);
    expect(r.status).toBe(429);
    expect(r.headers.get('retry-after')).toBe('60');
    expect(l.keys).toEqual(['203.0.113.7', '203.0.113.7', '203.0.113.7']);
  });

  it('works without the limiter (local run)', async () => {
    expect((await ask({ ASSETS: assets })).status).toBe(400);
  });

  it('serves the app for other paths, without counting them', async () => {
    const l = limiter(0);
    const r = await worker.fetch(new Request('https://notes.example/notes/x'), { ASSETS: assets, PREVIEW_LIMITER: l });
    expect(await r.text()).toBe('app');
    expect(l.keys).toEqual([]);
  });
});
