import { settings } from '../settings';
import { clean, localPreview } from './meta';
import type { Preview } from './veille';

/**
 * Where link previews come from (Réglages › Veille), per device:
 *  - `off`: nothing is fetched; links are saved with their address only.
 *  - `app`: the app's own server, `/api/preview` (Vite in dev, a Cloudflare Pages
 *    Function once deployed). No third party. On a static host without it, the
 *    call fails quietly and the link is saved without a preview.
 *  - `microlink`: api.microlink.io, an outside service that answers browsers
 *    (CORS); free without an account, about 50 links a day. Opt-in only.
 * YouTube thumbnails need no request at all, whatever the mode.
 */
export type PreviewMode = 'off' | 'app' | 'microlink';

export async function fetchPreview(url: string, mode: PreviewMode = settings.previews): Promise<Preview> {
  const local = localPreview(url);
  if (mode === 'off') return local;
  try {
    const remote = mode === 'app' ? await fromApp(url) : await fromMicrolink(url);
    return clean({ ...local, ...remote, image: remote.image ?? local.image });
  } catch {
    return local;
  }
}

async function fromApp(url: string): Promise<Preview> {
  const r = await fetch(`/api/preview?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(12000) });
  // A static host answers with index.html (or 404): no preview server there.
  if (!r.ok || !r.headers.get('content-type')?.includes('json')) return {};
  return pickPreview(await r.json());
}

async function fromMicrolink(url: string): Promise<Preview> {
  const r = await fetch(`https://api.microlink.io/?url=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) return {};
  const j = (await r.json()) as { status?: string; data?: { title?: string; description?: string; image?: { url?: string } } };
  return j.status === 'success' && j.data
    ? pickPreview({ title: j.data.title, description: j.data.description, image: j.data.image?.url })
    : {};
}

/** Only strings, and only web image URLs, from an answer we don't control. */
function pickPreview(j: unknown): Preview {
  const o = (j && typeof j === 'object' ? j : {}) as Record<string, unknown>;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);
  const image = str(o.image);
  return { title: str(o.title), description: str(o.description), image: image && /^https?:\/\//i.test(image) ? image : undefined };
}
