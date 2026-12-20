import { describe, expect, it } from 'vitest';
import { addBookmark, cleanUrl, findUrl, isVeille, parseVeille, removeBookmark, setRead, urlKey, withPreview } from './veille';

const doc = `veille::

- 19-12-2026 [Un \\[bon\\] article](https://exemple.com/article)
  ![](https://exemple.com/og.jpg)
  > Une description
  > sur deux lignes.
- 18-12-2026 https://exemple.com/autre ✅ 2026-12-19
- 17-12-2026 [Wiki](<https://fr.wikipedia.org/wiki/Lit_(logiciel)>)
- 16-12-2026 pas un lien
`;

describe('reading list document', () => {
  it('recognizes the document', () => {
    expect(isVeille(doc)).toBe(true);
    expect(isVeille('# Note\n\nveille sur le sujet')).toBe(false);
  });

  it('parses links, previews and read state', () => {
    expect(parseVeille(doc)).toEqual([
      {
        url: 'https://exemple.com/article',
        added: '2026-12-19',
        title: 'Un [bon] article',
        image: 'https://exemple.com/og.jpg',
        description: 'Une description sur deux lignes.',
      },
      { url: 'https://exemple.com/autre', added: '2026-12-18', read: '2026-12-19' },
      { url: 'https://fr.wikipedia.org/wiki/Lit_(logiciel)', added: '2026-12-17', title: 'Wiki' },
    ]);
  });

  it('adds new links on top, under the marker', () => {
    const md = addBookmark('veille::\n', { url: 'https://a.fr/x', added: '2026-12-19' });
    expect(md).toBe('veille::\n\n- 19-12-2026 https://a.fr/x\n');
    const md2 = addBookmark(md, { url: 'https://b.fr/(y)', added: '2026-12-20', title: 'B' });
    expect(md2).toBe('veille::\n\n- 20-12-2026 [B](<https://b.fr/(y)>)\n- 19-12-2026 https://a.fr/x\n');
    expect(parseVeille(md2).map((b) => b.url)).toEqual(['https://b.fr/(y)', 'https://a.fr/x']);
  });

  it('moves a link saved again back to the top, unread, keeping its preview', () => {
    const md = addBookmark(doc, { url: 'https://www.exemple.com/autre/#top', added: '2026-12-20' });
    const items = parseVeille(md);
    expect(items).toHaveLength(3);
    expect(items[0]).toEqual({ url: 'https://exemple.com/autre', added: '2026-12-20' });
    const again = parseVeille(addBookmark(doc, { url: 'https://exemple.com/article', added: '2026-12-20' }));
    expect(again[0]).toMatchObject({ title: 'Un [bon] article', image: 'https://exemple.com/og.jpg', added: '2026-12-20' });
  });

  it('adds a preview without replacing a written title', () => {
    const md = withPreview(doc, 'https://exemple.com/autre', { title: 'Autre', image: 'https://exemple.com/i.png', description: 'Desc' });
    expect(md).toContain('- 18-12-2026 [Autre](https://exemple.com/autre) @lu 19-12-2026\n  ![](https://exemple.com/i.png)\n  > Desc\n');
    expect(parseVeille(withPreview(doc, 'https://exemple.com/article', { title: 'Autre titre' }))[0].title).toBe('Un [bon] article');
  });

  it('marks read, unread and removes', () => {
    expect(parseVeille(setRead(doc, 'https://exemple.com/article', '2026-12-20'))[0].read).toBe('2026-12-20');
    expect(parseVeille(setRead(doc, 'https://exemple.com/autre', undefined))[1].read).toBeUndefined();
    const md = removeBookmark(doc, 'https://exemple.com/article');
    expect(parseVeille(md).map((b) => b.url)).toEqual(['https://exemple.com/autre', 'https://fr.wikipedia.org/wiki/Lit_(logiciel)']);
    expect(md).not.toContain('og.jpg');
    expect(md).not.toContain('description');
  });

  it('keeps only web links', () => {
    expect(cleanUrl('javascript:alert(1)')).toBeUndefined();
    expect(cleanUrl(' https://a.fr ')).toBe('https://a.fr/');
    expect(findUrl('Regarde ça : https://youtu.be/dQw4w9WgXcQ.')).toBe('https://youtu.be/dQw4w9WgXcQ');
    expect(findUrl('rien ici')).toBeUndefined();
    expect(urlKey('https://www.A.fr/x/#y')).toBe(urlKey('https://a.fr/x'));
  });
});

describe('read mark', () => {
  it('reads « @lu date » and the older « ✅ date », and writes « @lu »', () => {
    expect(parseVeille('veille::\n\n- 18-12-2026 https://a.fr @lu 19-12-2026\n')[0].read).toBe('2026-12-19');
    expect(setRead('veille::\n\n- 18-12-2026 https://a.fr ✅ 2026-12-19\n', 'https://a.fr', '2026-12-20')).toContain('@lu 20-12-2026');
  });
});
