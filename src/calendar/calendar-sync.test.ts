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
  assert.deepEqual(r, { created: 1, updated: 1, deleted: 1, moved: [] });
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

test('an event moved in the calendar moves its task; one changed in the note is pushed', async () => {
  let config: Config = { calendarId: 'cal1' };
  const store = { getConfig: async () => config, setConfig: async (c: Config) => void (config = c) } as NoteStore;
  const [appel, course] = tasks;
  const existing: ({ id: string } & ReturnType<typeof toEvent>)[] = [
    // Dragged to the 22nd at 09:30 in Google Calendar (answered in UTC).
    { id: 'e1', ...toEvent(appel), start: { dateTime: new Date('2026-12-22T09:30:00').toISOString() }, end: { dateTime: '' } },
    // Moved to the 23rd, all day.
    { id: 'e2', ...toEvent(course), start: { date: '2026-12-23' }, end: { date: '2026-12-24' } },
  ];
  // Made before ntStart existed: not a move, the mark is added.
  const old = parseTasks('n2', 'Autre.md', '- [ ] Vieux @2026-12-24')[0];
  existing.push({ id: 'e3', ...toEvent(old), extendedProperties: { private: { ntKey: old.key } } });
  const sent: { method: string; path: string; body?: Record<string, unknown> }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const path = url.replace('https://www.googleapis.com/calendar/v3', '').split('?')[0];
    sent.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined });
    const body = method === 'GET' && path.endsWith('/events') ? { items: existing } : { id: 'cal1' };
    return new Response(JSON.stringify(body), { status: 200 });
  });
  const r = await new CalendarSync(async () => 'tok').sync(store, [appel, course, old]);
  assert.deepEqual(r.moved, [
    { key: appel.key, date: '2026-12-22', time: '09:30' },
    { key: course.key, date: '2026-12-23', time: null },
  ]);
  const writes = sent.filter((c) => c.method !== 'GET');
  assert.deepEqual(
    writes.map((c) => `${c.method} ${c.path}`),
    ['PATCH /calendars/cal1/events/e1', 'PATCH /calendars/cal1/events/e2', 'PUT /calendars/cal1/events/e3'],
  );
  // The moved event keeps its length: only the app's mark is updated.
  assert.deepEqual(writes[0].body, { extendedProperties: { private: { ntKey: appel.key, ntStart: '2026-12-22T09:30:00' } } });
  assert.equal(r.updated, 1);

  // Once the note follows, the next sync has nothing to do.
  existing[0].extendedProperties = { private: { ntKey: appel.key, ntStart: '2026-12-22T09:30:00' } };
  existing[1].extendedProperties = { private: { ntKey: course.key, ntStart: '2026-12-23' } };
  existing[2] = { id: 'e3', ...toEvent(old) };
  const after = parseTasks('n1', 'Sport.md', `- [ ] Appel @2026-12-22 09:30\n- [x] Course @2026-12-23\n- [ ] Sans date`);
  sent.length = 0;
  const again = await new CalendarSync(async () => 'tok').sync(store, [...after, old]);
  assert.deepEqual(again, { created: 0, updated: 0, deleted: 0, moved: [] });
});
