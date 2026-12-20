import { describe, expect, it } from 'vitest';
import { nextDate, nextDue, parseRule, ruleLabel } from './recur';
import { cleanTaskMarkers, completeTask, frDay, parseTasks, recurAfterEdit } from './parse';

describe('recurrence rules', () => {
  it('reads French and Obsidian Tasks English', () => {
    expect(parseRule('tous les jours')).toEqual({ unit: 'day', every: 1 });
    expect(parseRule('every 3 days')).toEqual({ unit: 'day', every: 3 });
    expect(parseRule('toutes les 2 semaines')).toEqual({ unit: 'week', every: 2 });
    expect(parseRule('tous les lundis')).toEqual({ unit: 'weekdays', days: [1] });
    expect(parseRule('every week on Monday, Thursday')).toEqual({ unit: 'weekdays', days: [1, 4] });
    expect(parseRule('en semaine')).toEqual({ unit: 'weekdays', days: [1, 2, 3, 4, 5] });
    expect(parseRule('chaque année')).toEqual({ unit: 'year', every: 1 });
    expect(parseRule('tous les mois')).toEqual({ unit: 'month', every: 1 });
    expect(parseRule('quand je veux')).toBeUndefined();
  });

  it('computes the next date', () => {
    expect(nextDate({ unit: 'weekdays', days: [1] }, '2026-12-21')).toBe('2026-12-28'); // Monday → next Monday
    expect(nextDate({ unit: 'weekdays', days: [1, 2, 3, 4, 5] }, '2026-12-18')).toBe('2026-12-21'); // Friday → Monday
    expect(nextDate({ unit: 'month', every: 1 }, '2027-01-31')).toBe('2027-02-28');
    expect(nextDate({ unit: 'year', every: 1 }, '2026-12-19')).toBe('2027-12-19');
  });

  it('never schedules the next one in the past', () => {
    expect(nextDue({ unit: 'day', every: 1 }, '2026-12-10', '2026-12-19')).toBe('2026-12-19');
    expect(nextDue({ unit: 'week', every: 1 }, undefined, '2026-12-19')).toBe('2026-12-26');
  });

  it('labels rules in French', () => {
    expect(ruleLabel(parseRule('every monday')!)).toBe('chaque lundi');
    expect(ruleLabel(parseRule('tous les 2 jours')!)).toBe('tous les 2 jours');
  });
});

describe('recurring tasks', () => {
  it('parses rule and reminder out of the text', () => {
    const [t] = parseTasks('n', 'N.md', '- [ ] Sortir les poubelles 🔁 tous les lundis @2026-12-21 ⏰ 20:00 #maison');
    expect([t.text, t.recur, t.date, t.remind, t.tags]).toEqual([
      'Sortir les poubelles',
      'tous les lundis',
      '2026-12-21',
      { date: undefined, time: '20:00' },
      ['maison'],
    ]);
  });

  it('adds the next occurrence above when checked', () => {
    const md = '# Maison\n- [ ] Poubelles 🔁 tous les lundis @2026-12-21 20:00\n- [ ] Autre';
    expect(completeTask(md, 1, true, '2026-12-21')).toBe(
      '# Maison\n- [ ] Poubelles @tous les lundis @28-12-2026 20:00\n- [x] Poubelles @tous les lundis @21-12-2026 20:00 @fait 21-12-2026\n- [ ] Autre',
    );
    const tasks = parseTasks('n', 'N.md', completeTask(md, 1, true, '2026-12-21'));
    expect(tasks.map((t) => [t.text, t.done, t.date])).toEqual([
      ['Poubelles', false, '2026-12-28'],
      ['Poubelles', true, '2026-12-21'],
      ['Autre', false, undefined],
    ]);
  });

  it('gives an undated recurring task a date, and moves a dated reminder', () => {
    expect(completeTask('- [ ] Arroser 🔁 every 3 days', 0, true, '2026-12-19')).toBe(
      '- [ ] Arroser @every 3 days @22-12-2026\n- [x] Arroser @every 3 days @fait 19-12-2026',
    );
    expect(completeTask('- [ ] Loyer 📅 2026-12-19 🔁 chaque mois ⏰ 2026-12-18 09:00', 0, true, '2026-12-19').split('\n')[0]).toBe(
      '- [ ] Loyer @19-01-2027 @chaque mois @rappel 18-01-2027 09:00',
    );
  });

  it('leaves plain tasks and unchecking alone', () => {
    expect(completeTask('- [ ] Simple', 0, true)).toBe('- [x] Simple');
    expect(completeTask('- [x] R 🔁 tous les jours ✅ 2026-12-18', 0, false)).toBe('- [ ] R 🔁 tous les jours ✅ 2026-12-18');
  });
});

describe('checking a recurring task in the editor', () => {
  it('adds the next occurrence', () => {
    const before = 'Intro\n- [ ] Yoga 🔁 tous les jours @2026-12-19';
    const after = 'Intro\n- [x] Yoga 🔁 tous les jours @2026-12-19';
    expect(recurAfterEdit(before, after, '2026-12-19')).toBe(
      'Intro\n- [ ] Yoga @tous les jours @20-12-2026\n- [x] Yoga @tous les jours @19-12-2026 @fait 19-12-2026',
    );
  });
  it('ignores other edits', () => {
    expect(recurAfterEdit('- [ ] Yoga 🔁 tous les jours', '- [ ] Yoga 🔁 tous les jours !')).toBeUndefined();
    expect(recurAfterEdit('- [ ] Simple', '- [x] Simple')).toBeUndefined();
  });

  it('reads the plain-text markers', () => {
    const [t] = parseTasks('n', 'N.md', '- [ ] Pompes @2026-12-21 @chaque semaine @rappel 07:30 #sport');
    expect(t).toMatchObject({ text: 'Pompes', date: '2026-12-21', recur: 'chaque semaine', remind: { time: '07:30' }, tags: ['sport'] });
    const [d] = parseTasks('n', 'N.md', '- [x] Pompes @2026-12-19 @chaque semaine @fait 2026-12-19');
    expect(d).toMatchObject({ text: 'Pompes', done: true, recur: 'chaque semaine' });
    expect(parseTasks('n', 'N.md', '- [ ] Écrire à @Paul')[0]).toMatchObject({ text: 'Écrire à @Paul' });
    expect(parseTasks('n', 'N.md', '- [ ] Écrire à @Paul')[0].recur).toBeUndefined();
  });

  it('rewrites emoji markers in plain text, on task lines only', () => {
    expect(cleanTaskMarkers('Le 📅 reste ici\n- [ ] Loyer 📅 2026-12-19 🔁 chaque mois ⏰ 2026-12-18 09:00\n- [x] R ✅ 2026-12-18')).toBe(
      'Le 📅 reste ici\n- [ ] Loyer @19-12-2026 @chaque mois @rappel 18-12-2026 09:00\n- [x] R @fait 18-12-2026',
    );
  });

  it('reads French dates and writes ISO ones in French', () => {
    expect(parseTasks('n', 'N.md', '- [ ] Train @21-12-2026 16:00 @rappel 20/12/2026 18:00')[0]).toMatchObject({
      text: 'Train',
      date: '2026-12-21',
      time: '16:00',
      remind: { date: '2026-12-20', time: '18:00' },
    });
    expect(parseTasks('n', 'N.md', '- [ ] Train @1/2/2027')[0].date).toBe('2027-02-01');
    expect(cleanTaskMarkers('Le 2026-12-21 reste\n- [ ] Train @2026-12-21 @rappel 2026-12-20 18:00')).toBe(
      'Le 2026-12-21 reste\n- [ ] Train @21-12-2026 @rappel 20-12-2026 18:00',
    );
    expect(frDay('2026-12-21')).toBe('21-12-2026');
  });
});
