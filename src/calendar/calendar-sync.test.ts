import { afterEach, assert, test, vi } from 'vitest';
import { CalendarSync, calendarSignature, toEvent } from './calendar-sync';
import { parseTasks } from '../tasks/parse';
import type { Config, NoteStore } from '../storage/types';

const md = `- [ ] Appel @2026-12-20 16:00
- [x] Course @2026-12-21
- [ ] Sans date`;
const tasks = parseTasks('n1', 'Sport.md', md);

test('toEvent: all-day and timed', () => {
  const timed = toEvent(tasks[0]);
  assert.equal(timed.start.dateTime, '2026-12-20T16:00:00');
  assert.equal(timed.end.dateTime, '2026-12-20T16:30:00');
  const day = toEvent(tasks[1]);
  assert.deepEqual([day.summary, day.start.date, day.end.date], ['✓ Course', '2026-12-21', '2026-12-22']);
  assert.equal(day.description, 'Note : Sport');
});

afterEach(() => vi.unstubAllGlobals());

test('sync creates, updates and deletes only its own events', async () => {
  let config: Config = {};
  const store = { getConfig: async () => config, setConfig: async (c: Config) => void (config = c) } as NoteStore;
  const calls: string[] = [];
  const existing = [
    { id: 'e1', ...toEvent({ ...tasks[0], text: 'Appel' }), summary: 'ancien titre' }, // stale -> PUT
    { id: 'e2', ...toEvent({ ...tasks[1], key: 'gone' }) }, // removed task -> DELETE
    { id: 'e3', summary: 'perso', start: { date: '2026-12-01' }, end: { date: '2026-12-02' } }, // not ours
  ];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace('https://www.googleapis.com/calendar/v3', '');
    calls.push(`${method} ${path.split('?')[0]}`);
    const body = path.startsWith('/calendars/cal1/events?') ? { items: existing } : { id: 'cal1' };
    return new Response(method === 'DELETE' ? null : JSON.stringify(body), { status: method === 'DELETE' ? 204 : 200 });
  });
  const r = await new CalendarSync(async () => 'tok').sync(store, tasks);
  assert.deepEqual(r, { created: 1, updated: 1, deleted: 1 });
  assert.equal(config.calendarId, 'cal1');
  assert.deepEqual(calls, [
    'POST /calendars',
    'GET /calendars/cal1/events',
    'PUT /calendars/cal1/events/e1',
    'DELETE /calendars/cal1/events/e2',
    'POST /calendars/cal1/events',
  ]);
});

test('calendarSignature changes only with what the calendar shows', () => {
  const sig = (text: string) => calendarSignature(parseTasks('n1', 'Note.md', text));
  const base = sig('- [ ] Appeler Anna @20-12-2026\n- [ ] Sans date\n\nDu texte');
  assert.equal(sig('- [ ] Appeler Anna @20-12-2026\n- [ ] Sans date\n\nDu texte modifié'), base);
  assert.equal(sig('- [ ] Appeler Anna @20-12-2026\n- [ ] Sans date, renommée\n\nDu texte'), base);
  assert.notEqual(sig('- [ ] Appeler Anna @21-12-2026\n- [ ] Sans date\n\nDu texte'), base);
  assert.notEqual(sig('- [x] Appeler Anna @20-12-2026\n- [ ] Sans date\n\nDu texte'), base);
});
