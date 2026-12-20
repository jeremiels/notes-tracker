import { parseTasks, setDone } from './parse';
import { test, assert } from 'vitest';
test('parse and toggle tasks', () => {
  const md = `# Note
- [ ] Appeler Anna 📅 2026-12-20 16:00 #travail
* [x] Pompes ×100 @2026-12-19 #santé
- [ ] Sans date
- [ ] Sans date
- [ ] 
texte - [ ] pas une tâche
  - [ ] sous-tâche @2026-12-21 9:05`;
  const t = parseTasks('n1', 'Note.md', md);
  assert.equal(t.length, 5);
  assert.deepEqual([t[0].text, t[0].date, t[0].time, t[0].tags, t[0].done], ['Appeler Anna', '2026-12-20', '16:00', ['travail'], false]);
  assert.deepEqual([t[1].text, t[1].date, t[1].time, t[1].tags, t[1].done], ['Pompes ×100', '2026-12-19', undefined, ['santé'], true]);
  assert.notEqual(t[2].key, t[3].key);
  assert.equal(t[4].time, '09:05');
  assert.equal(t[4].line, 7);
  assert.equal(setDone(md, 1, true).split('\n')[1], '- [x] Appeler Anna 📅 2026-12-20 16:00 #travail');
  assert.equal(setDone(md, 2, false).split('\n')[2], '* [ ] Pompes ×100 @2026-12-19 #santé');
  assert.equal(parseTasks('n1', 'N', md)[0].key, t[0].key);
});

import { groupTasks } from '../components/task-list';
test('group tasks by view', () => {
  const md = `- [ ] retard @2026-12-17
- [ ] aujourd'hui @2026-12-18 09:00
- [x] fait aujourd'hui @2026-12-18
- [x] fait hier @2026-12-17
- [ ] demain @2026-12-19
- [ ] après @2026-12-25
- [ ] sans date`;
  const tasks = parseTasks('n', 'N.md', md);
  const names = (g: [string, { text: string }[]][]) => g.map(([l, ts]) => [l, ts.map((t) => t.text)]);
  assert.deepEqual(names(groupTasks(tasks, 'today', '2026-12-18')), [
    ['En retard', ['retard']],
    ["Aujourd'hui", ["aujourd'hui", "fait aujourd'hui"]],
  ]);
  assert.deepEqual(names(groupTasks(tasks, 'inbox', '2026-12-18')), [['', ['sans date']]]);
  assert.equal(groupTasks(tasks, 'upcoming', '2026-12-18').length, 2);
});

import { abandonTask, rescheduleTask, skipOccurrence } from './parse';
test('migrate overdue tasks', () => {
  const md = `- [ ] Appeler Anna @17-12-2026 16:00 #travail
- [ ] Sans date
- [ ] Courir @15-12-2026 @rappel 14-12-2026 08:00
- [ ] Pompes @16-12-2026 @chaque semaine`;
  const line = (s: string, i: number) => s.split('\n')[i];
  assert.equal(line(rescheduleTask(md, 0, '2026-12-20'), 0), '- [ ] Appeler Anna @20-12-2026 16:00 #travail');
  assert.equal(line(rescheduleTask(md, 0), 0), '- [ ] Appeler Anna #travail');
  assert.equal(line(rescheduleTask(md, 1, '2026-12-21'), 1), '- [ ] Sans date @21-12-2026');
  assert.equal(line(rescheduleTask(md, 2, '2026-12-20'), 2), '- [ ] Courir @20-12-2026 @rappel 19-12-2026 08:00');
  // Moved in Google Calendar: the time follows (set, changed, or taken off for an all-day event).
  assert.equal(line(rescheduleTask(md, 0, '2026-12-22', '09:30'), 0), '- [ ] Appeler Anna @22-12-2026 09:30 #travail');
  assert.equal(line(rescheduleTask(md, 0, '2026-12-22', null), 0), '- [ ] Appeler Anna @22-12-2026 #travail');
  assert.equal(line(rescheduleTask(md, 3, '2026-12-18', '07:00'), 3), '- [ ] Pompes @18-12-2026 07:00 @chaque semaine');
  assert.equal(line(rescheduleTask(md, 1, '2026-12-21', '10:00'), 1), '- [ ] Sans date @21-12-2026 10:00');
  assert.equal(line(skipOccurrence(md, 3, '2026-12-20'), 3), '- [ ] Pompes @23-12-2026 @chaque semaine');
  assert.equal(skipOccurrence(md, 0, '2026-12-20'), md);
  const gone = abandonTask(md, 0);
  assert.equal(line(gone, 0), '- [x] ~~Appeler Anna @17-12-2026 16:00 #travail~~');
  assert.equal(abandonTask(gone, 0), gone);
  assert.deepEqual(
    parseTasks('n', 'N', gone).map((t) => t.text),
    ['Sans date', 'Courir', 'Pompes'],
  );
  // An open task with a struck word stays a task.
  assert.equal(parseTasks('n', 'N', '- [ ] ~~ancien~~ nouveau')[0].text, '~~ancien~~ nouveau');
});
