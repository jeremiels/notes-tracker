import { describe, expect, it } from 'vitest';
import { filterCommands, type Command } from './command-palette';

const cmd = (label: string, keywords = ''): Command => ({ id: label, label, section: 'x', keywords, run: () => {} });

describe('command palette', () => {
  const all = [cmd('Course à pied'), cmd('Projet maison', 'travaux'), cmd('Nouvelle note', 'créer'), cmd('Tâches à venir')];
  it('matches every word, accents ignored', () => {
    expect(filterCommands(all, 'a venir').map((c) => c.label)).toEqual(['Tâches à venir']);
    expect(filterCommands(all, 'creer').map((c) => c.label)).toEqual(['Nouvelle note']);
  });
  it('puts labels that start with the query first', () => {
    expect(filterCommands([cmd('Une note'), cmd('Notes')], 'note').map((c) => c.label)).toEqual(['Notes', 'Une note']);
  });
  it('returns everything for an empty query', () => {
    expect(filterCommands(all, '  ')).toHaveLength(4);
  });
});

describe('filterCommands sections', () => {
  it('keeps each section in one block', () => {
    const c = (id: string, label: string, section: string) => ({ id, label, section, run: () => {} });
    const out = filterCommands([c('1', 'Créer', 'Actions'), c('2', 'Exporter', 'Actions'), c('3', 'Échéance', 'Notes')], 'e');
    expect(out.map((x) => x.section)).toEqual(['Actions', 'Actions', 'Notes']);
  });
});

describe('markParts', () => {
  it('splits text around marked ranges', async () => {
    const { markParts } = await import('./command-palette');
    expect(
      markParts('une sortie à vélo', [
        [4, 10],
        [13, 17],
      ]),
    ).toEqual([
      { text: 'une ', mark: false },
      { text: 'sortie', mark: true },
      { text: ' à ', mark: false },
      { text: 'vélo', mark: true },
    ]);
  });
});
