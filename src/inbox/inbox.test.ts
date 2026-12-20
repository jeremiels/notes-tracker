import { describe, expect, it } from 'vitest';
import { addIdea, appendLine, ideaToNote, isInbox, parseInbox, removeIdea, stamp, taskLine } from './inbox';
import { parseTasks } from '../tasks/parse';

const doc = `inbox::

- 19-12-2026 19:02 Appeler le garage
- 19-12-2026 08:15 Idée d'article
  avec une deuxième ligne
- [ ] Réserver le train
- 18-12-2026 pas une idée (sans heure)
`;

describe('inbox document', () => {
  it('recognizes the document', () => {
    expect(isInbox(doc)).toBe(true);
    expect(isInbox('---\nespace: pro\n---\ninbox::\n')).toBe(true);
    expect(isInbox('# Note\n\nmon inbox déborde')).toBe(false);
  });

  it('reads ideas, multi-line ones included, and skips tasks', () => {
    expect(parseInbox(doc)).toEqual([
      { added: '2026-12-19 19:02', text: 'Appeler le garage' },
      { added: '2026-12-19 08:15', text: "Idée d'article\navec une deuxième ligne" },
    ]);
  });

  it('adds a new idea on top, and a first one after the marker', () => {
    const md = addIdea(doc, { added: '2026-12-19 20:00', text: '  Acheter du pain \n\n et du lait ' });
    expect(md.split('\n').slice(2, 5)).toEqual([
      '- 19-12-2026 20:00 Acheter du pain',
      '  et du lait',
      '- 19-12-2026 19:02 Appeler le garage',
    ]);
    expect(addIdea('inbox::\n', { added: '2026-12-19 20:00', text: 'Une' })).toBe('inbox::\n\n- 19-12-2026 20:00 Une\n');
  });

  it('puts an undone removal back in its place, and ignores empty text', () => {
    const idea = { added: '2026-12-19 08:15', text: "Idée d'article\navec une deuxième ligne" };
    const removed = removeIdea(doc, idea);
    expect(parseInbox(removed)).toHaveLength(1);
    expect(addIdea(removed, idea)).toBe(doc);
    expect(addIdea(doc, { added: '2026-12-20 10:00', text: ' \n ' })).toBe(doc);
  });

  it('turns an idea into a dated task line the task list picks up', () => {
    const idea = { added: '2026-12-19 08:15', text: "Idée d'article\navec une deuxième ligne" };
    expect(taskLine(idea)).toBe("- [ ] Idée d'article avec une deuxième ligne");
    const md = appendLine('# Tâches\n\n- [ ] Autre\n\n', taskLine(idea, '2026-12-21'));
    expect(md).toBe("# Tâches\n\n- [ ] Autre\n- [ ] Idée d'article avec une deuxième ligne @21-12-2026\n");
    expect(parseTasks('n', 'Tâches.md', md)[1]).toMatchObject({ text: "Idée d'article avec une deuxième ligne", date: '2026-12-21' });
    expect(appendLine('', '- [ ] Une')).toBe('- [ ] Une\n');
    expect(taskLine({ text: '- [ ] Rappeler Anna ' }, '2026-12-21')).toBe('- [ ] Rappeler Anna @21-12-2026');
    expect(taskLine({ text: 'Rappeler Anna @22-12-2026 10:00' }, '2026-12-21')).toBe('- [ ] Rappeler Anna @22-12-2026 10:00');
  });

  it('makes a note title from the first line', () => {
    expect(ideaToNote({ added: '', text: 'Projet : carnet/terrain\nDétails ici' })).toEqual({
      name: 'Projet – carnet terrain',
      body: 'Détails ici\n',
    });
    const long = 'Une idée vraiment très longue qui ne tiendrait jamais dans un titre de note raisonnable';
    const note = ideaToNote({ added: '', text: long });
    expect(note.name.length).toBeLessThanOrEqual(61);
    expect(note.name.endsWith('…')).toBe(true);
    expect(note.body).toBe(`${long}\n`);
  });

  it('stamps local date and time', () => {
    expect(stamp(new Date(2026, 0, 5, 7, 3))).toBe('2026-01-05 07:03');
  });
});
