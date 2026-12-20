import { describe, expect, it } from 'vitest';
import { TaskIndex } from './task-index';

const meta = (id: string) => ({ id, name: `${id}.md`, modified: '2026-12-19T10:00:00Z' });

describe('TaskIndex and sport trackers', () => {
  const index = new TaskIndex();
  index.set(meta('Vélo'), 'suivi:: km\n#sport\n\n- 2026-12-18 32 sortie vélo\n');
  index.set(meta('Journal'), 'Une sortie vélo ce matin #sport\n');

  it('knows which notes are trackers', () => {
    expect(index.isTracker('Vélo')).toBe(true);
    expect(index.isTracker('Journal')).toBe(false);
    expect(index.trackers.map((t) => t.noteId)).toEqual(['Vélo']);
  });

  it('leaves trackers out of search, tags and word count', () => {
    expect(index.search('vélo').map((h) => h.id)).toEqual(['Journal']);
    expect(index.tagCounts()).toEqual([expect.objectContaining({ key: 'sport', count: 1 })]);
    expect(index.words()).toBe(6);
  });
});

describe('TaskIndex and spaces', () => {
  const index = new TaskIndex();
  index.set(meta('Réunion'), '---\nespace: pro\n---\nPoint roadmap #projet\n- [ ] Envoyer le compte rendu @2026-12-21\n');
  index.set(meta('Journal'), 'Matinée calme #vie\n');
  index.set(meta('Pas'), '---\nespace: pro\n---\nsuivi:: pas\n- 2026-12-18 9000\n');

  it("reads each note's space; trackers stay perso", () => {
    expect(index.space('Réunion')).toBe('pro');
    expect(index.space('Journal')).toBe('perso');
    expect(index.space('Pas')).toBe('perso');
  });

  it('counts tags and words per space', () => {
    expect(index.tagCounts('pro').map((t) => t.key)).toEqual(['projet']);
    expect(index.tagCounts('perso').map((t) => t.key)).toEqual(['vie']);
    expect(index.words('perso')).toBe(3);
  });

  it('keeps one reading list per space', () => {
    const idx = new TaskIndex();
    idx.set(meta('Veille'), 'veille::\n\n- 2026-12-19 https://perso.example/a\n');
    idx.set(meta('Veille pro'), '---\nespace: pro\n---\nveille::\n\n- 2026-12-19 https://pro.example/b\n');
    expect(idx.veilleId('perso')).toBe('Veille');
    expect(idx.veilleId('pro')).toBe('Veille pro');
    expect(idx.bookmarks('pro').map((b) => b.url)).toEqual(['https://pro.example/b']);
  });
});

describe('TaskIndex and the « Tâches » note', () => {
  const index = new TaskIndex();
  index.set(meta('Tâches'), '---\nrole: taches\n---\n- [ ] Réserver le train @2026-12-21\n');
  index.set(meta('Journal'), 'Matinée calme\n');

  it('keeps its tasks but leaves the note out of the notes', () => {
    expect(index.all.map((t) => t.text)).toEqual(['Réserver le train']);
    expect(index.taskDocId()).toBe('Tâches');
    expect(index.isData('Tâches')).toBe(true);
    expect(index.isData('Journal')).toBe(false);
    expect(index.search('train')).toEqual([]);
  });
});

describe('TaskIndex and daily notes', () => {
  const index = new TaskIndex();
  index.set(meta('20-12-2026'), '---\nmodele: journal\ndate: 2026-12-20\n---\nBelle journée\n');
  index.set(meta('20-12-2026 pro'), '---\nmodele: journal\ndate: 2026-12-20\nespace: pro\n---\nStand-up\n');
  index.set(meta('Ancien journal'), '---\nmodele: journal\ndate: 2026-12-19\n---\n');
  index.set(meta('Réunion'), '---\nmodele: meeting\ndate: 2026-12-18\n---\n');

  it("finds each space's daily notes by their date property", () => {
    expect(Object.fromEntries(index.dailyNotes('perso'))).toEqual({ '2026-12-19': 'Ancien journal', '2026-12-20': '20-12-2026' });
    expect(Object.fromEntries(index.dailyNotes('pro'))).toEqual({ '2026-12-20': '20-12-2026 pro' });
  });
});

describe('TaskIndex and monthly logs', () => {
  const index = new TaskIndex();
  index.set(
    meta('Décembre 2026'),
    '---\nmodele: mois\nmois: 2026-12\n---\n## Objectifs\n\n- [ ] Lire deux livres\n\n## Tâches\n\n- [ ] Passeport\n\n## Calendrier\n\n- 05-12-2026 Dîner\n',
  );
  index.set(meta('Décembre 2026 pro'), '---\nmodele: mois\nmois: 2026-12\nespace: pro\n---\n## Tâches\n\n- [ ] Budget\n');

  it("finds each space's monthly log by its month", () => {
    expect([...index.monthlyNotes('perso')]).toEqual([['2026-12', 'Décembre 2026']]);
    expect([...index.monthlyNotes('pro')]).toEqual([['2026-12', 'Décembre 2026 pro']]);
    expect(index.monthLog('Décembre 2026')?.days.get('2026-12-05')).toBe('Dîner');
  });

  it('keeps goals out of the tasks, and month tasks in', () => {
    expect(index.all.map((t) => t.text).sort()).toEqual(['Budget', 'Passeport']);
    expect(index.monthLog('Décembre 2026')?.goals.map((g) => g.text)).toEqual(['Lire deux livres']);
  });
});

describe('TaskIndex cache', () => {
  it('returns the same lists until a note changes, then fresh ones', () => {
    const index = new TaskIndex();
    index.set(meta('A'), '- [ ] Une tâche #projet\n');
    const tasks = index.all;
    const tags = index.tagCounts();
    expect(index.all).toBe(tasks);
    expect(index.tagCounts()).toBe(tags);
    const v = index.version;
    index.set(meta('B'), '- [ ] Une autre #projet\n');
    expect(index.version).toBeGreaterThan(v);
    expect(index.all).not.toBe(tasks);
    expect(index.all).toHaveLength(2);
    expect(index.tagCounts()).toEqual([expect.objectContaining({ key: 'projet', count: 2 })]);
    index.delete('B');
    expect(index.all).toHaveLength(1);
    index.clear();
    expect(index.all).toEqual([]);
  });

  it('finds backlinks and search hits after an edit', () => {
    const index = new TaskIndex();
    index.set(meta('Cible'), 'Texte');
    index.set(meta('Source'), 'Voir [[Cible]]');
    expect(index.backlinks('Cible', 'Cible.md').map((b) => b.noteId)).toEqual(['Source']);
    expect(index.search('voir').map((h) => h.id)).toEqual(['Source']);
    index.set(meta('Source'), 'Plus de lien, été');
    expect(index.backlinks('Cible', 'Cible.md')).toEqual([]);
    expect(index.search('ete').map((h) => h.id)).toEqual(['Source']);
  });
});
