import { assert, test } from 'vitest';
import { addEntry, daily, newTracker, parseTracker } from './tracker';

const md = `# Pompes

suivi:: reps

objectif:: 100

- 18-12-2026 60
- 18-12-2026 40 soir
- 16-12-2026 5,5 test
- [ ] pas une entrée
`;

test('parse a tracker note', () => {
  const t = parseTracker('n', 'Pompes.md', md)!;
  assert.equal(t.unit, 'reps');
  assert.equal(t.goal, 100);
  assert.deepEqual(
    t.entries.map((e) => [e.date, e.value, e.comment]),
    [
      ['2026-12-18', 60, ''],
      ['2026-12-18', 40, 'soir'],
      ['2026-12-16', 5.5, 'test'],
    ],
  );
  assert.equal(parseTracker('n', 'x', '# Juste une note\n- 18-12-2026 3'), undefined);
});

test('daily totals', () => {
  const t = parseTracker('n', 'Pompes.md', md)!;
  assert.deepEqual(daily(t, '2026-12-18', 3), [
    { date: '2026-12-16', total: 5.5 },
    { date: '2026-12-17', total: 0 },
    { date: '2026-12-18', total: 100 },
  ]);
});

test('add entries', () => {
  const fresh = newTracker('km', 5);
  const once = addEntry(fresh, { date: '2026-12-18', value: 5.2, comment: '' });
  assert.equal(once, 'suivi:: km\nobjectif:: 5\n\n- 18-12-2026 5,2\n');
  const twice = addEntry(once, { date: '2026-12-19', value: 3, comment: 'fractionné' });
  assert.equal(twice, 'suivi:: km\nobjectif:: 5\n\n- 19-12-2026 3 fractionné\n- 18-12-2026 5,2\n');
  assert.equal(parseTracker('n', 'Course.md', twice)!.entries.length, 2);
  const older = addEntry(twice, { date: '2026-12-01', value: 1, comment: '' });
  assert.equal(older.split('\n').at(-2), '- 01-12-2026 1');
  const middle = addEntry(older, { date: '2026-12-18', value: 2, comment: '' });
  assert.deepEqual(
    parseTracker('n', 'C', middle)!.entries.map((e) => e.value),
    [3, 2, 5.2, 1],
  );
});
