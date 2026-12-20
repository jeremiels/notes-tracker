import { describe, expect, it } from 'vitest';
import { parseTasks } from './parse';
import { planned, reminderTime } from './reminders';

const md = `- [ ] Appeler Anna @20-12-2026 16:00
- [ ] Courir @21-12-2026 @rappel 07:30
- [ ] Sans heure @20-12-2026
- [x] Fait @20-12-2026 18:00
- [ ] Dans deux mois @20-02-2027 10:00
- [ ] Hier @19-12-2026 09:00`;
const tasks = parseTasks('n1', 'Perso.md', md);
const now = new Date('2026-12-20T12:00:00').getTime();

describe('reminders', () => {
  it('rings at @rappel, else at the task’s time minus the lead', () => {
    expect(reminderTime(tasks[0], 10)).toBe(new Date('2026-12-20T15:50:00').getTime());
    expect(reminderTime(tasks[1], 10)).toBe(new Date('2026-12-21T07:30:00').getTime());
    expect(reminderTime(tasks[2], 10)).toBeUndefined();
    expect(reminderTime(tasks[3], 10)).toBeUndefined();
  });

  it('plans the coming 30 days, soonest first, with the text the notification shows', () => {
    const list = planned(tasks, 0, now);
    expect(list.map((p) => p.title)).toEqual(['Appeler Anna', 'Courir']);
    expect(list[0]).toMatchObject({
      body: 'À 16:00 · Perso',
      noteId: 'n1',
      tag: tasks[0].key,
      at: new Date('2026-12-20T16:00:00').getTime(),
    });
    // Another time is another reminder (a moved task rings again).
    expect(planned(tasks, 5, now)[0].id).not.toBe(list[0].id);
  });
});
