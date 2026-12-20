import { clean, localPreview, readMeta, youtubeId } from './meta';
import { cleanUrl, type Preview } from './veille';

/**
 * Server side of link previews, at `/api/preview?url=…` on the app's own origin:
 * browsers can't read another site's HTML (CORS), a server can. Used by the
 * Vite dev/preview server (vite.config.ts) and by the Cloudflare Worker
 * (worker/index.ts). It only returns the title, image and description,
 * never the page itself, and it sends no CORS header: only the app may call it.
 */
const MAX_BYTES = 600_000;
const TIMEOUT = 8000;
const MAX_REDIRECTS = 3;

/** An IPv4 address in a range that is not the public internet: this machine, a local network, cloud metadata, multicast… */
function privateIpv4(host: string): boolean {
  const m = /^(\d+)\.(\d+)\.(\d+)\.(\d+)$/.exec(host);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b < 128) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b < 32) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

/**
 * The link as a URL the server may fetch for a visitor, or undefined: only http(s) on the usual
 * ports, and no host on this machine or the local network (the dev server can reach them; the
 * Cloudflare Worker can't, but still says no). The URL parser has already turned `2130706433` or
 * `0x7f.1` into `127.0.0.1`. A public name that resolves to a private address is not caught here.
 */
export function publicUrl(raw: string): URL | undefined {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return undefined;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return undefined;
  if (u.port && u.port !== '80' && u.port !== '443') return undefined;
  if (u.username || u.password) return undefined;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  if (host.startsWith('[')) return /^\[[23][0-9a-f]{0,3}:/.test(host) ? u : undefined; // IPv6: global unicast only
  if (!host.includes('.') || /\.(?:localhost|local|internal|lan|home|arpa)$/.test(host)) return undefined;
  return privateIpv4(host) ? undefined : u;
}
const UA = 'Mozilla/5.0 (compatible; NotesLinkPreview/1.0)';

export async function fetchPreview(url: string, fetcher: typeof fetch = fetch): Promise<Preview> {
  const local = localPreview(url);
  if (youtubeId(url)) {
    // YouTube pages are heavy and often a consent wall; its oEmbed endpoint gives the title.
    const r = await fetcher(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const j = r.ok ? ((await r.json()) as { title?: string; author_name?: string }) : {};
    return clean({ ...local, title: j.title, description: j.author_name ? `YouTube · ${j.author_name}` : undefined });
  }
  // Redirects are followed by hand, so that each hop is checked like the first link.
  let at = publicUrl(url);
  if (!at) throw new Error('adresse refusée');
  const signal = AbortSignal.timeout(TIMEOUT);
  let r: Response;
  for (let hops = 0; ; hops++) {
    r = await fetcher(at.href, {
      redirect: 'manual',
      signal,
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'accept-language': 'fr,en;q=0.8' },
    });
    const next = r.status >= 300 && r.status < 400 ? r.headers.get('location') : null;
    if (!next) break;
    void r.body?.cancel().catch(() => {});
    if (hops >= MAX_REDIRECTS) throw new Error('trop de redirections');
    at = publicUrl(new URL(next, at).href);
    if (!at) throw new Error('redirection refusée');
  }
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const type = r.headers.get('content-type') ?? '';
  if (type.startsWith('image/')) return { image: at.href };
  if (!/html|xml/i.test(type)) return {};
  const html = await readText(r, type);
  return { ...local, ...readMeta(html, at.href) };
}

/** The start of the body, decoded with the page's charset. */
async function readText(r: Response, type: string): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = r.body?.getReader();
  if (reader) {
    while (size < MAX_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
    void reader.cancel().catch(() => {});
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c.subarray(0, Math.min(c.length, size - at)), at);
    at += c.length;
  }
  const declared = /charset=["']?([\w-]+)/i.exec(type)?.[1];
  const sniff = () => /<meta[^>]+charset=["']?([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 4096)))?.[1];
  const charset = declared ?? sniff() ?? 'utf-8';
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

/** Handles `GET /api/preview?url=…`. */
export async function previewResponse(requestUrl: string, fetcher?: typeof fetch): Promise<Response> {
  const target = cleanUrl(new URL(requestUrl).searchParams.get('url') ?? '');
  const json = (body: unknown, status = 200, cache = 'public, max-age=86400') =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache } });
  if (!target) return json({ error: 'url manquante ou invalide' }, 400, 'no-store');
  if (!publicUrl(target)) return json({ error: 'adresse refusée' }, 400, 'no-store');
  try {
    return json(await fetchPreview(target, fetcher));
  } catch {
    // No detail: the server's own errors (network, DNS) are not for the caller.
    return json({ error: 'aperçu indisponible' }, 502, 'no-store');
  }
}
