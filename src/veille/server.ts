import { clean, localPreview, readMeta, youtubeId } from './meta';
import { cleanUrl, type Preview } from './veille';

/**
 * Server side of link previews, at `/api/preview?url=…` on the app's own origin:
 * browsers can't read another site's HTML (CORS), a server can. Used by the
 * Vite dev/preview server (vite.config.ts) and by the Cloudflare Pages Function
 * (functions/api/preview.ts). It only returns the title, image and description,
 * never the page itself, and it sends no CORS header: only the app may call it.
 */
const MAX_BYTES = 600_000;
const TIMEOUT = 8000;
const UA = 'Mozilla/5.0 (compatible; NotesLinkPreview/1.0)';

export async function fetchPreview(url: string, fetcher: typeof fetch = fetch): Promise<Preview> {
  const local = localPreview(url);
  if (youtubeId(url)) {
    // YouTube pages are heavy and often a consent wall; its oEmbed endpoint gives the title.
    const r = await fetcher(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(TIMEOUT) });
    const j = r.ok ? ((await r.json()) as { title?: string; author_name?: string }) : {};
    return clean({ ...local, title: j.title, description: j.author_name ? `YouTube · ${j.author_name}` : undefined });
  }
  const r = await fetcher(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5', 'accept-language': 'fr,en;q=0.8' },
  });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const type = r.headers.get('content-type') ?? '';
  if (type.startsWith('image/')) return { image: r.url || url };
  if (!/html|xml/i.test(type)) return {};
  const html = await readText(r, type);
  return { ...local, ...readMeta(html, r.url || url) };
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
  try {
    return json(await fetchPreview(target, fetcher));
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 502, 'no-store');
  }
}
