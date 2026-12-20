import { assert, test } from 'vitest';
import { goalText, isHabit, monthDays, newHabit, parseGoal, parseHabit, progress, setDone, shiftMonth } from './habits';

const md = `---
espace: pro
---
habitude:: 5 par semaine

- 20-12-2026
- 18-12-2026 devant l'équipe
- 2026-12-14
`;

test('parses a habit: goal and days done (French and ISO dates)', () => {
  const h = parseHabit('id', 'Prise de parole.md', md)!;
  assert.deepEqual(h.goal, { count: 5, per: 'semaine' });
  assert.deepEqual([...h.done].sort(), ['2026-12-14', '2026-12-18', '2026-12-20']);
  assert.isTrue(isHabit(md));
  assert.isUndefined(parseHabit('id', 'x', 'suivi:: km\n- 20-12-2026 5'));
});

test('a habit without goal', () => {
  const h = parseHabit('id', 'Lire', 'habitude::\n\n- 19-12-2026\n')!;
  assert.isUndefined(h.goal);
  assert.equal(h.done.size, 1);
  assert.equal(newHabit(), 'habitude::\n');
});

test('goals', () => {
  assert.deepEqual(parseGoal('3 fois par semaine'), { count: 3, per: 'semaine' });
  assert.deepEqual(parseGoal('12/mois'), { count: 12, per: 'mois' });
  assert.deepEqual(parseGoal('tous les jours'), { count: 7, per: 'semaine' });
  assert.isUndefined(parseGoal('souvent'));
  assert.equal(goalText({ count: 7, per: 'semaine' }), 'tous les jours');
  assert.equal(newHabit({ count: 12, per: 'mois' }), 'habitude:: 12 par mois\n');
});

test('ticks a day in place, newest first, and unticks it', () => {
  const on = setDone(md, '2026-12-19', true);
  assert.include(on, '- 20-12-2026\n- 19-12-2026\n- 18-12-2026');
  assert.equal(setDone(on, '2026-12-19', true), on);
  assert.equal(setDone(on, '2026-12-19', false), md);
  assert.notInclude(setDone(md, '2026-12-18', false), "devant l'équipe");
  assert.equal(setDone('habitude::\n', '2026-12-20', true), 'habitude::\n\n- 20-12-2026\n');
  assert.include(setDone(md, '2026-12-01', true), '- 2026-12-14\n- 01-12-2026\n');
});

test('progress over the week or the month', () => {
  const h = parseHabit('id', 'x', md)!;
  assert.equal(progress(h, '2026-12-20'), 3); // Mon 14 → Sun 20
  assert.equal(progress(h, '2026-12-13'), 0);
  assert.equal(progress(h, '2026-12-05', 'mois'), 3);
});

test('months', () => {
  assert.equal(monthDays('2027-02').length, 28);
  assert.equal(monthDays('2026-12')[30], '2026-12-31');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
});
