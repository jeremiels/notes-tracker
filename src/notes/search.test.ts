import { describe, expect, it } from 'vitest';
import { norm, searchNotes, searchText, snippet, type SearchDoc } from './search';

const doc = (id: string, title: string, md: string, tags: string[] = []): SearchDoc => ({ id, title, text: searchText(md), tags });

describe('searchText', () => {
  it('drops Markdown syntax and keeps front matter values', () => {
    expect(searchText('---\nicon: 🏠\nlieu: Lyon\n---\n# Titre\n- [ ] **Appeler** [[Anna|Anna B]]\n[site](https://x.fr)')).toBe(
      'Lyon\nTitre\nAppeler Anna B\nsite',
    );
  });
});

describe('snippet', () => {
  it('cuts around the first match and marks every word, accents ignored', () => {
    const text = `${'mot '.repeat(30)}une sortie à vélo le dimanche ${'fin '.repeat(40)}`;
    const s = snippet(text, ['velo']);
    expect(s.snippet.startsWith('…')).toBe(true);
    expect(s.snippet.endsWith('…')).toBe(true);
    const [a, b] = s.marks[0];
    expect(s.snippet.slice(a, b)).toBe('vélo');
  });
});

describe('norm', () => {
  it('folds case and accents, composed or not', () => {
    expect(norm('Été À VÉLO')).toBe('ete a velo');
    expect(norm('e\u0301te\u0301')).toBe('ete');
    expect(norm('Œufs')).toBe('œufs');
  });
});

describe('searchNotes', () => {
  const docs = [
    doc('1', 'Courses', 'Acheter du pain et des œufs'),
    doc('2', 'Vélo', 'Sortie gravel de 60 km', ['sport/velo']),
    doc('3', 'Journal', 'Belle sortie à vélo ce matin, vélo encore demain', ['journal']),
  ];
  it('finds notes holding every word, title matches first', () => {
    expect(searchNotes(docs, 'velo').map((h) => h.id)).toEqual(['2', '3']);
    expect(searchNotes(docs, 'sortie velo matin').map((h) => h.id)).toEqual(['3']);
    expect(searchNotes(docs, 'PAIN').map((h) => h.id)).toEqual(['1']);
    expect(searchNotes(docs, 'rien')).toEqual([]);
  });
  it('uses the folded text the caller keeps', () => {
    const kept = docs.map((d) => ({ ...d, folded: { title: norm(d.title), text: norm(d.text) } }));
    expect(searchNotes(kept, 'sortie velo matin').map((h) => h.id)).toEqual(['3']);
  });
  it('filters by #tag, including nested tags and partial tags while typing', () => {
    expect(searchNotes(docs, '#sport').map((h) => h.id)).toEqual(['2']);
    expect(searchNotes(docs, '#jour').map((h) => h.id)).toEqual(['3']);
    expect(searchNotes(docs, '#sport sortie').map((h) => h.id)).toEqual(['2']);
  });
});
