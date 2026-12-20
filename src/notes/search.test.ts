import { describe, expect, it } from 'vitest';
import { searchNotes, searchText, snippet, type SearchDoc } from './search';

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
  it('filters by #tag, including nested tags and partial tags while typing', () => {
    expect(searchNotes(docs, '#sport').map((h) => h.id)).toEqual(['2']);
    expect(searchNotes(docs, '#jour').map((h) => h.id)).toEqual(['3']);
    expect(searchNotes(docs, '#sport sortie').map((h) => h.id)).toEqual(['2']);
  });
});
