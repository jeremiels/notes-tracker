import { describe, expect, it } from 'vitest';
import { countTags, hasTag, parseTags } from './tags';

describe('parseTags', () => {
  it('reads inline tags like Obsidian', () => {
    expect(parseTags('#projet au début\nUn texte #Sport/vélo, et (#idée).\n- [ ] tâche #travail')).toEqual([
      'projet',
      'Sport/vélo',
      'idée',
      'travail',
    ]);
  });
  it('skips headings, numbers, anchors, links and code', () => {
    const md = '# Titre\n## Sous-titre\nNuméro #2026 et [[Note#Section]] et https://x.fr/a#b\n`#pasuntag`\n```\n#code\n```\nfin #ok';
    expect(parseTags(md)).toEqual(['ok']);
  });
  it('reads the tags: front matter, as a list or text, and dedupes case-insensitively', () => {
    expect(parseTags('---\ntags: [lecture, "#roman"]\n---\nBody #Lecture #fin')).toEqual(['lecture', 'roman', 'fin']);
    expect(parseTags('---\ntags:\n  - a\n  - b\n---\n')).toEqual(['a', 'b']);
    expect(parseTags('---\ntags: x, y\n---\n')).toEqual(['x', 'y']);
  });
});

describe('hasTag / countTags', () => {
  it('matches nested tags under their parent', () => {
    expect(hasTag(['Sport/Vélo'], 'sport')).toBe(true);
    expect(hasTag(['sportif'], 'sport')).toBe(false);
    expect(hasTag(['sport'], 'sport/velo')).toBe(false);
  });
  it('counts notes per tag, most used first', () => {
    expect(countTags([['b', 'a'], ['A'], ['c']]).map((t) => [t.tag, t.count])).toEqual([
      ['a', 2],
      ['b', 1],
      ['c', 1],
    ]);
  });
});
