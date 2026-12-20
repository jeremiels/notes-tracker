import { test, assert } from 'vitest';
import { lateLabel, overdueTasks } from './migration-review';
import { parseTasks } from '../tasks/parse';

test('overdue tasks, oldest first', () => {
  const tasks = parseTasks(
    'n',
    'N',
    `- [ ] b @19-12-2026
- [ ] a @15-12-2026 09:00
- [x] fait @10-12-2026
- [ ] aujourd'hui @20-12-2026
- [ ] sans date
- [x] ~~abandonnée @01-12-2026~~`,
  );
  assert.deepEqual(
    overdueTasks(tasks, '2026-12-20').map((t) => t.text),
    ['a', 'b'],
  );
});

test('late label', () => {
  assert.equal(lateLabel('2026-12-19', '2026-12-20'), 'hier');
  assert.equal(lateLabel('2026-12-15', '2026-12-20'), '5 jours');
  assert.equal(lateLabel('2026-11-29', '2026-12-20'), '3 semaines');
  assert.equal(lateLabel('2026-09-20', '2026-12-20'), '3 mois');
});
