import { describe, expect, it } from 'vitest';
import { linkKey, parseLinks, renameLinks } from './links';

describe('wiki links', () => {
  it('finds links with alias, heading and folder', () => {
    const md = '- [ ] Relire [[Projet Alpha|le projet]] avant [[Réunions/Point hebdo#Décisions]]\nTexte [[Idées]].';
    expect(parseLinks(md)).toEqual([
      { target: 'Projet Alpha', alias: 'le projet', context: 'Relire le projet avant Réunions/Point hebdo#Décisions' },
      { target: 'Réunions/Point hebdo#Décisions', alias: undefined, context: 'Relire le projet avant Réunions/Point hebdo#Décisions' },
      { target: 'Idées', alias: undefined, context: 'Texte Idées.' },
    ]);
  });

  it('ignores code', () => {
    expect(parseLinks('```\n[[Pas un lien]]\n```\n`[[non]]` mais [[oui]]').map((l) => l.target)).toEqual(['oui']);
  });

  it('compares on the last path segment, case-insensitive', () => {
    expect(linkKey('Réunions/Point Hebdo#Décisions')).toBe('point hebdo');
    expect(linkKey('Idées.md')).toBe('idées');
  });

  it('renames links, keeping folder, heading and alias', () => {
    const md = '[[Alpha]] [[dossier/alpha#But|ici]] [[Alphabet]]\n```\n[[Alpha]]\n```';
    expect(renameLinks(md, 'Alpha', 'Bêta')).toBe('[[Bêta]] [[dossier/Bêta#But|ici]] [[Alphabet]]\n```\n[[Alpha]]\n```');
  });
});
