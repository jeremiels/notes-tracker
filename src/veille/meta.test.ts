import { describe, expect, it } from 'vitest';
import { localPreview, readMeta, youtubeId } from './meta';
import { fetchPreview, previewResponse, publicUrl } from './server';

const page = `<!doctype html><html><head>
<title>Titre &amp; onglet</title>
<meta name="description" content="Desc simple">
<meta property='og:title' content="L&#39;article — complet">
<meta content="/img/cover.jpg" property="og:image">
</head><body>…</body></html>`;

describe('link previews', () => {
  it('reads Open Graph first, resolves the image', () => {
    expect(readMeta(page, 'https://exemple.com/blog/a')).toEqual({
      title: "L'article — complet",
      image: 'https://exemple.com/img/cover.jpg',
      description: 'Desc simple',
    });
  });

  it('falls back to <title>', () => {
    expect(readMeta('<title>\n Juste  un titre </title>', 'https://a.fr')).toEqual({ title: 'Juste un titre' });
  });

  it('finds YouTube ids and thumbnails without a request', () => {
    for (const u of [
      'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3',
      'https://youtu.be/dQw4w9WgXcQ',
      'https://m.youtube.com/shorts/dQw4w9WgXcQ',
    ]) {
      expect(youtubeId(u)).toBe('dQw4w9WgXcQ');
    }
    expect(youtubeId('https://exemple.com/watch?v=dQw4w9WgXcQ')).toBeUndefined();
    expect(localPreview('https://youtu.be/dQw4w9WgXcQ').image).toBe('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg');
  });

  it('fetches a page on the server side', async () => {
    const fake = (async () => new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } })) as unknown as typeof fetch;
    expect((await fetchPreview('https://exemple.com/a', fake)).image).toBe('https://exemple.com/img/cover.jpg');
    const r = await previewResponse('http://localhost/api/preview?url=https%3A%2F%2Fexemple.com%2Fa', fake);
    expect(r.status).toBe(200);
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
    expect(await r.json()).toMatchObject({ title: "L'article — complet" });
  });

  it('uses YouTube oEmbed for videos', async () => {
    const fake = (async (u: string) => {
      expect(u).toContain('youtube.com/oembed');
      return Response.json({ title: 'Vidéo', author_name: 'Chaîne' });
    }) as unknown as typeof fetch;
    expect(await fetchPreview('https://youtu.be/dQw4w9WgXcQ', fake)).toEqual({
      title: 'Vidéo',
      image: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      description: 'YouTube · Chaîne',
    });
  });

  it('refuses non-web urls and reports failures', async () => {
    expect((await previewResponse('http://localhost/api/preview?url=file%3A%2F%2F%2Fetc%2Fpasswd')).status).toBe(400);
    const down = (async () => new Response('', { status: 404 })) as unknown as typeof fetch;
    expect((await previewResponse('http://localhost/api/preview?url=https%3A%2F%2Fa.fr', down)).status).toBe(502);
  });
});

describe('server-side fetch limits', () => {
  it('only fetches public web addresses', () => {
    for (const ok of ['https://exemple.com/a', 'http://exemple.com:80/', 'https://[2606:4700::1111]/', 'https://1.1.1.1/']) {
      expect(publicUrl(ok), ok).toBeDefined();
    }
    for (const no of [
      'http://localhost:5173/',
      'http://app.localhost/',
      'http://127.0.0.1/',
      'http://2130706433/',
      'http://0x7f.1/',
      'http://10.0.0.2/',
      'http://172.20.1.1/',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://100.100.1.1/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[fd00::1]/',
      'http://[fe80::1]/',
      'http://nas.local/',
      'http://intranet/',
      'https://exemple.com:8443/',
      'https://user:pass@exemple.com/',
      'ftp://exemple.com/',
    ]) {
      expect(publicUrl(no), no).toBeUndefined();
    }
  });

  it('checks every redirect, and stops after a few', async () => {
    const calls: string[] = [];
    const to = (location: string) => new Response(null, { status: 302, headers: { location } });
    const internal = (async (u: string) => (calls.push(u), to('http://127.0.0.1:8080/admin'))) as unknown as typeof fetch;
    const r = await previewResponse('http://localhost/api/preview?url=https%3A%2F%2Fexemple.com%2Fa', internal);
    expect(r.status).toBe(502);
    expect(calls).toEqual(['https://exemple.com/a']);
    const loop = (async (u: string) => (calls.push(u), to('/encore'))) as unknown as typeof fetch;
    expect((await previewResponse('http://localhost/api/preview?url=https%3A%2F%2Fexemple.com%2Fa', loop)).status).toBe(502);
    const html = new Response(page, { headers: { 'content-type': 'text/html' } });
    const once = (async (u: string) => (u.endsWith('/b') ? html : to('/b'))) as unknown as typeof fetch;
    expect((await fetchPreview('https://exemple.com/a', once)).image).toBe('https://exemple.com/img/cover.jpg');
  });

  it('refuses a private address up front, without fetching', async () => {
    const never = (async () => {
      throw new Error('fetched');
    }) as unknown as typeof fetch;
    const r = await previewResponse('http://localhost/api/preview?url=http%3A%2F%2F192.168.1.1%2F', never);
    expect(r.status).toBe(400);
  });

  it('does not pass server errors on', async () => {
    const down = (async () => {
      throw new Error('getaddrinfo ENOTFOUND interne.corp');
    }) as unknown as typeof fetch;
    const r = await previewResponse('http://localhost/api/preview?url=https%3A%2F%2Fa.fr', down);
    expect(await r.json()).toEqual({ error: 'aperçu indisponible' });
  });
});

describe('entities', () => {
  it('fixes double-escaped entities', () => {
    expect(readMeta('<meta property="og:description" content="Beautiful &amp;amp; consistent">', 'https://a.fr').description).toBe(
      'Beautiful & consistent',
    );
  });
});
