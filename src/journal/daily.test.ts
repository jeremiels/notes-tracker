import { describe, expect, it } from 'vitest';
import { dailyBody, dailyName, journalDay } from './daily';
import { getSpace } from '../notes/spaces';
import { parseTasks } from '../tasks/parse';
import { TEMPLATES } from '../notes/templates';

describe('daily note', () => {
  it('is named after the day in French, with « pro » in the pro space', () => {
    expect(dailyName('2026-12-20', 'perso')).toBe('20-12-2026');
    expect(dailyName('2026-12-20', 'pro')).toBe('20-12-2026 pro');
  });
  it('is a journal note with an ISO date property, in its space', () => {
    const perso = dailyBody('2026-12-20', 'perso');
    expect(perso.startsWith('---\nmodele: journal\ndate: 2026-12-20\nhumeur:\n---\n')).toBe(true);
    expect(getSpace(perso)).toBe('perso');
    expect(getSpace(dailyBody('2026-12-20', 'pro'))).toBe('pro');
    expect(journalDay(perso)).toBe('2026-12-20');
  });
  it('has no placeholder task that would show in the task views', () => {
    expect(parseTasks('n', 'n.md', dailyBody('2026-12-20', 'perso'))).toEqual([]);
  });
  it('recognises notes made from the Journal template, not other notes', () => {
    const journal = TEMPLATES.find((t) => t.id === 'journal')!;
    expect(journalDay(journal.body(new Date(2026, 11, 20)))).toBe('2026-12-20');
    expect(journalDay('---\nmodele: meeting\ndate: 2026-12-20\n---\n')).toBeUndefined();
    expect(journalDay('---\nmodele: journal\ndate:\n---\n')).toBeUndefined();
    expect(journalDay('# 2026-12-20')).toBeUndefined();
  });
});
