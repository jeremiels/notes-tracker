import { describe, expect, it } from 'vitest';
import { groupTasks, tagHue } from './task-list';
import type { Task } from '../tasks/parse';

const task = (text: string, date?: string, done = false): Task => ({
  key: text,
  noteId: 'n',
  noteName: 'n.md',
  line: 0,
  text,
  done,
  date,
  tags: [],
});

describe('task list', () => {
  it('groups overdue and today tasks', () => {
    const g = groupTasks([task('a', '2026-12-10'), task('b', '2026-12-19'), task('c')], 'today', '2026-12-19');
    expect(g.map(([l, ts]) => [l, ts.map((t) => t.text)])).toEqual([
      ['En retard', ['a']],
      ["Aujourd'hui", ['b']],
    ]);
  });
  it('gives a tag the same hue whatever its case', () => {
    expect(tagHue('Maison')).toBe(tagHue('maison'));
    expect(tagHue('maison')).toBeGreaterThanOrEqual(0);
    expect(tagHue('maison')).toBeLessThan(360);
  });
});
