import { describe, expect, it } from 'vitest';
import { getSpace, setSpace } from './spaces';

describe('spaces', () => {
  it('reads espace: pro (and synonyms), perso otherwise', () => {
    expect(getSpace('---\nespace: pro\n---\nx')).toBe('pro');
    expect(getSpace('---\nespace: "Travail"\n---\nx')).toBe('pro');
    expect(getSpace('---\nespace: perso\n---\nx')).toBe('perso');
    expect(getSpace('# Sans front matter')).toBe('perso');
  });
  it('moves a note to pro, keeping other keys', () => {
    expect(setSpace('Texte', 'pro')).toBe('---\nespace: pro\n---\nTexte');
    expect(setSpace('---\nicon: 🏠\n---\nTexte', 'pro')).toBe('---\nicon: 🏠\nespace: pro\n---\nTexte');
  });
  it('moves a note back to perso by removing the key', () => {
    expect(setSpace('---\nicon: 🏠\nespace: pro\ntags: a\n---\nTexte', 'perso')).toBe('---\nicon: 🏠\ntags: a\n---\nTexte');
    expect(setSpace('---\nespace: pro\n---\nTexte', 'perso')).toBe('Texte');
    expect(setSpace('---\nespace: pro\n---', 'perso')).toBe('');
  });
});
