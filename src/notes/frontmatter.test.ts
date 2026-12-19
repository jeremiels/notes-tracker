import { describe, expect, it } from 'vitest';
import { getIcon, setIcon, splitFrontmatter } from './frontmatter';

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
