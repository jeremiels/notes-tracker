import type { Preview } from './veille';

/**
 * Reads a page's preview from its HTML: Open Graph (`og:title`, `og:image`,
 * `og:description`), then Twitter cards, then `<title>` and `<meta name=description>`.
 * Plain string parsing, so it runs the same in the browser, in Node (the dev
 * server) and in the Cloudflare Worker.
 */
export function readMeta(html: string, pageUrl: string): Preview {
  const head = html.slice(0, 300_000);
  const metas = new Map<string, string>();
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs = attributes(tag);
    const key = (attrs.property ?? attrs.name ?? attrs.itemprop)?.toLowerCase();
    const value = attrs.content;
    if (key && value && !metas.has(key)) metas.set(key, decode(value).trim());
  }
  const pick = (...keys: string[]) => keys.map((k) => metas.get(k)).find((v) => v);
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head)?.[1];
  const title = pick('og:title', 'twitter:title') ?? (titleTag ? decode(titleTag).replace(/\s+/g, ' ').trim() : undefined);
  const image = absolute(pick('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src', 'image'), pageUrl);
  const description = pick('og:description', 'twitter:description', 'description');
  return clean({ title, image, description });
}

/** Trims long fields and drops empty ones. */
export function clean(p: Preview): Preview {
  const cut = (s: string | undefined, n: number) => {
    const t = s?.replace(/\s+/g, ' ').trim();
    if (!t) return undefined;
    return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
  };
  const out: Preview = {};
  const title = cut(p.title, 200);
  const description = cut(p.description, 280);
  if (title) out.title = title;
  if (p.image) out.image = p.image;
  if (description) out.description = description;
  return out;
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g)) {
    out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
  }
  return out;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  ndash: '–',
  mdash: '—',
  laquo: '«',
  raquo: '»',
  eacute: 'é',
  egrave: 'è',
  agrave: 'à',
  ccedil: 'ç',
};

/** Decodes HTML entities; a second pass fixes the double-escaped `&amp;amp;` some sites send. */
export function decode(s: string): string {
  const once = decodeOnce(s);
  return /&(amp|quot|#\d+|#x[0-9a-f]+);/i.test(once) && /&amp;/i.test(s) ? decodeOnce(once) : once;
}

function decodeOnce(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : all;
    }
    return ENTITIES[e.toLowerCase()] ?? all;
  });
}

/** An image URL resolved against the page, kept only if it is a web URL. */
function absolute(src: string | undefined, base: string): string | undefined {
  if (!src) return undefined;
  try {
    const u = new URL(src, base);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** YouTube video id from the usual URL shapes (watch, youtu.be, shorts, embed, live). */
export function youtubeId(url: string): string | undefined {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|m|music)\./, '');
    if (host === 'youtu.be') return valid(u.pathname.slice(1));
    if (host !== 'youtube.com' && host !== 'youtube-nocookie.com') return undefined;
    if (u.pathname === '/watch') return valid(u.searchParams.get('v') ?? '');
    const m = /^\/(?:shorts|embed|live|v)\/([^/?#]+)/.exec(u.pathname);
    return m ? valid(m[1]) : undefined;
  } catch {
    return undefined;
  }
}
const valid = (id: string) => (/^[\w-]{11}$/.test(id) ? id : undefined);

/** What can be known without any request: YouTube thumbnails have a fixed address. */
export function localPreview(url: string): Preview {
  const id = youtubeId(url);
  return id ? { image: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` } : {};
}
