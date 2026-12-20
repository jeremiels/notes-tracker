import { describe, expect, it } from 'vitest';
import { frontmatter, getIcon, getProps, setIcon, setProp, splitFrontmatter, visibleProps } from './frontmatter';

describe('front matter', () => {
  it('splits front matter from the body', () => {
    expect(splitFrontmatter('---\nicon: 🏠\n---\n# Titre')).toEqual({ front: '---\nicon: 🏠\n---\n', body: '# Titre' });
    expect(splitFrontmatter('# Titre')).toEqual({ front: '', body: '# Titre' });
  });
  it('reads the icon, quoted or not', () => {
    expect(getIcon('---\ntags: a\nicon: "🏃"\n---\nx')).toBe('🏃');
    expect(getIcon('icon: 🏠\n')).toBeUndefined();
  });
  it('adds, replaces and removes the icon', () => {
    expect(setIcon('Texte', '🏠')).toBe('---\nicon: 🏠\n---\nTexte');
    expect(setIcon('---\nicon: 🏠\ntags: a\n---\nTexte', '📚')).toBe('---\nicon: 📚\ntags: a\n---\nTexte');
    expect(setIcon('---\nicon: 🏠\ntags: a\n---\nTexte', undefined)).toBe('---\ntags: a\n---\nTexte');
    expect(setIcon('---\nicon: 🏠\n---\nTexte', undefined)).toBe('Texte');
  });
});

describe('properties', () => {
  const md = '---\nicon: 👥\nmodele: meeting\ndate: 2026-12-19\nparticipants: [Anna, "Paul B"]\ntags:\n  - a\n  - b\nlieu:\n---\nCorps';
  it('reads scalars and both list forms', () => {
    const p = getProps(md);
    expect(p.get('date')).toBe('2026-12-19');
    expect(p.get('participants')).toEqual(['Anna', 'Paul B']);
    expect(p.get('tags')).toEqual(['a', 'b']);
    expect(p.get('lieu')).toBe('');
    expect([...visibleProps(md).keys()]).toEqual(['date', 'participants', 'tags', 'lieu']);
  });
  it('sets values in place and appends new keys', () => {
    let out = setProp(md, 'tags', ['c']);
    expect(out).toContain('tags: [c]\nlieu:\n---\nCorps');
    out = setProp(out, 'lieu', 'Salle: B');
    expect(getProps(out).get('lieu')).toBe('Salle: B');
    expect(setProp('Texte', 'statut', 'En cours')).toBe('---\nstatut: En cours\n---\nTexte');
  });
  it('round-trips through frontmatter()', () => {
    const fm = frontmatter([
      ['a', ''],
      ['b', ['x', 'y z']],
      ['c', '- tiret'],
    ]);
    expect(getProps(fm + 'x').get('b')).toEqual(['x', 'y z']);
    expect(getProps(fm + 'x').get('c')).toBe('- tiret');
  });
});
