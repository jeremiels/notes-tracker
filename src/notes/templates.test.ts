import { describe, expect, it } from 'vitest';
import { TEMPLATES, isoWeek, previewBlocks, templateById, uniqueName } from './templates';
import { getIcon, getProps } from './frontmatter';
import { parseTasks } from '../tasks/parse';

const day = new Date(2026, 11, 19); // Saturday 19 Dec 2026

describe('templates', () => {
  it('blank is first and empty', () => {
    expect(TEMPLATES[0].id).toBe('blank');
    expect(TEMPLATES[0].body(day)).toBe('');
  });

  it('leaves the page icon to the template illustration', () => {
    for (const t of TEMPLATES.slice(1)) expect(getIcon(t.body(day))).toBeUndefined();
  });

  it('meeting has a dated action task', () => {
    const t = templateById('meeting')!;
    expect(t.name(day)).toBe('Réunion 2026-12-19');
    const tasks = parseTasks('n', 'Réunion', t.body(day));
    expect(tasks).toHaveLength(1);
    expect(tasks[0].date).toBe('2026-12-19');
  });

  it('writes each field with a default, and the template id', () => {
    for (const t of TEMPLATES.slice(1)) {
      const p = getProps(t.body(day));
      expect(p.get('modele')).toBe(t.id);
      for (const f of t.fields) expect(p.has(f.key)).toBe(true);
    }
    const meeting = getProps(templateById('meeting')!.body(day));
    expect(meeting.get('date')).toBe('2026-12-19');
    expect(meeting.get('participants')).toEqual([]);
    expect(getProps(templateById('weekly')!.body(day)).get('debut')).toBe('2026-12-14');
  });

  it('journal is named after the day, in French', () => {
    expect(templateById('journal')!.name(day)).toBe('19-12-2026');
  });

  it('weekly review targets the Sunday', () => {
    const t = templateById('weekly')!;
    expect(t.name(day)).toBe('Semaine 51');
    expect(parseTasks('n', 'S', t.body(day))[0].date).toBe('2026-12-20');
  });
});

describe('isoWeek', () => {
  it('follows ISO 8601', () => {
    expect(isoWeek(new Date(2026, 0, 1))).toBe(1); // Thursday
    expect(isoWeek(new Date(2027, 0, 1))).toBe(53); // Friday, belongs to 2026-W53
    expect(isoWeek(new Date(2026, 11, 28))).toBe(53);
  });
});

describe('uniqueName', () => {
  it('adds a number when taken', () => {
    expect(uniqueName('A', new Set())).toBe('A');
    expect(uniqueName('A', new Set(['A', 'A 2']))).toBe('A 3');
  });
});

describe('previewBlocks', () => {
  it('maps the body to block kinds, front matter skipped', () => {
    const kinds = previewBlocks(templateById('meeting')!.body(day)).map((b) => b.kind);
    expect(kinds).toEqual(['heading', 'number', 'heading', 'bullet', 'heading', 'bullet', 'heading']);
    expect(previewBlocks(templateById('journal')!.body(day), 20).at(-1)!.kind).toBe('quote');
  });
});
