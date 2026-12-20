import { describe, expect, it } from 'vitest';
import { addItem, itemTexts, logMonth, monthBody, monthLabel, monthName, parseMonth, removeLines, setDayText } from './monthly';
import { getSpace } from '../notes/spaces';
import { parseTasks } from '../tasks/parse';

const body = monthBody('2026-12', 'perso');

describe('monthly log', () => {
  it('is named after the month, with « pro » in the pro space', () => {
    expect(monthName('2026-12', 'perso')).toBe('Décembre 2026');
    expect(monthName('2027-08', 'pro')).toBe('Août 2027 pro');
    expect(monthLabel('2027-01')).toBe('janvier 2027');
  });
  it('is a « mois » note with an ISO month property and three empty sections', () => {
    expect(body).toBe('---\nmodele: mois\nmois: 2026-12\n---\n## Objectifs\n\n## Tâches\n\n## Calendrier\n\n');
    expect(logMonth(body)).toBe('2026-12');
    expect(getSpace(monthBody('2026-12', 'pro'))).toBe('pro');
    expect(logMonth('---\nmodele: journal\nmois: 2026-12\n---\n')).toBeUndefined();
    expect(logMonth('---\nmodele: mois\nmois: décembre\n---\n')).toBeUndefined();
  });
  it('adds goals and tasks in their own sections', () => {
    let md = addItem(body, 'tasks', 'Renouveler le passeport');
    md = addItem(md, 'goals', '  Lire   deux livres ');
    md = addItem(md, 'tasks', 'Appeler Anna @05-12-2026');
    expect(md).toBe(
      '---\nmodele: mois\nmois: 2026-12\n---\n## Objectifs\n\n- [ ] Lire deux livres\n\n## Tâches\n\n- [ ] Renouveler le passeport\n- [ ] Appeler Anna @05-12-2026\n\n## Calendrier\n\n',
    );
    const log = parseMonth('m', 'Décembre 2026.md', md);
    expect(log.goals.map((g) => g.text)).toEqual(['Lire deux livres']);
    expect(log.tasks.map((t) => [t.text, t.date])).toEqual([
      ['Renouveler le passeport', undefined],
      ['Appeler Anna', '2026-12-05'],
    ]);
  });
  it('writes calendar days in order, in French, and takes empty ones off', () => {
    let md = setDayText(body, '2026-12-14', 'Concert');
    md = setDayText(md, '2026-12-05', 'Dîner chez Paul');
    md = setDayText(md, '2026-12-20', 'Noël en famille');
    md = setDayText(md, '2026-12-20', 'Noël chez mes parents');
    md = setDayText(md, '2026-12-14', '  ');
    expect(md).toContain('## Calendrier\n\n- 05-12-2026 Dîner chez Paul\n- 20-12-2026 Noël chez mes parents\n');
    expect([...parseMonth('m', 'm', md).days]).toEqual([
      ['2026-12-05', 'Dîner chez Paul'],
      ['2026-12-20', 'Noël chez mes parents'],
    ]);
    expect(parseTasks('m', 'm', md)).toEqual([]);
  });
  it('reads ISO days written elsewhere', () => {
    expect([...parseMonth('m', 'm', `${body}- 2026-12-31 Réveillon\n`).days]).toEqual([['2026-12-31', 'Réveillon']]);
  });
  it('adds a missing section at its place', () => {
    const md = '---\nmodele: mois\nmois: 2026-12\n---\n## Calendrier\n\n- 05-12-2026 Dîner\n';
    expect(addItem(md, 'tasks', 'Ranger')).toBe(
      '---\nmodele: mois\nmois: 2026-12\n---\n## Tâches\n\n- [ ] Ranger\n\n## Calendrier\n\n- 05-12-2026 Dîner\n',
    );
    expect(setDayText('Rien ici', '2026-12-01', 'Début')).toBe('Rien ici\n\n## Calendrier\n\n- 01-12-2026 Début\n');
  });
  it('carries task lines over as written, then takes them off the old month', () => {
    const md = addItem(addItem(body, 'tasks', 'Passeport #admin'), 'tasks', 'Garage');
    const lines = parseMonth('m', 'm', md).tasks.map((t) => t.line);
    expect(itemTexts(md, lines)).toEqual(['Passeport #admin', 'Garage']);
    expect(parseMonth('m', 'm', removeLines(md, lines)).tasks).toEqual([]);
  });
});
