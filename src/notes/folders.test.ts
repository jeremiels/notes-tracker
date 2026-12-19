import { describe, expect, it } from 'vitest';
import { ancestors, buildTree, parentPath, rebase, within } from './folders';

const note = (name: string, folder = '') => ({ id: `${folder}/${name}`, name: `${name}.md`, modified: '2026-12-19T10:00:00Z', folder });

describe('folders', () => {
  it('splits paths', () => {
    expect(ancestors('A/B/C')).toEqual(['A', 'A/B', 'A/B/C']);
    expect(ancestors('')).toEqual([]);
    expect(parentPath('A/B')).toBe('A');
    expect(parentPath('A')).toBe('');
    expect(within('A/B', 'A')).toBe(true);
    expect(within('AB', 'A')).toBe(false);
    expect(rebase('Projets/Client/2026', 'Projets/Client', 'Projets/Clients')).toBe('Projets/Clients/2026');
    expect(rebase('Autre', 'Projets', 'Pro')).toBe('Autre');
  });

  it('builds the sidebar tree: folders by name, then notes', () => {
    const notes = [note('Courses'), note('Kickoff', 'Projets/Client'), note('Idées', 'Projets')];
    const tree = buildTree(notes, ['Projets', 'Projets/Client', 'Archives']);
    expect(tree.folders.map((f) => f.name)).toEqual(['Archives', 'Projets']);
    expect(tree.notes.map((n) => n.name)).toEqual(['Courses.md']);
    const projets = tree.folders[1];
    expect(projets.count).toBe(2);
    expect(projets.folders[0].notes.map((n) => n.name)).toEqual(['Kickoff.md']);
  });

  it('hides folders whose notes are all filtered out, but keeps truly empty ones', () => {
    const tracker = note('Vélo', 'Sport');
    const pro = note('Réunion', 'Boulot');
    const tree = buildTree([note('Courses')], ['Sport', 'Boulot', 'Vide'], [note('Courses'), tracker, pro]);
    expect(tree.folders.map((f) => f.name)).toEqual(['Vide']);
    expect(buildTree([note('Courses')], ['Vide'], undefined, false).folders).toEqual([]);
  });
});
