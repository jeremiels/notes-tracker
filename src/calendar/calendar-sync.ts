import type { NoteStore } from '../storage/types';
import { title } from '../storage/types';
import type { Task } from '../tasks/parse';

/**
 * Mirrors dated tasks into a dedicated Google Calendar ("Tâches (Notes)").
 * The app only touches events it created (tagged with a private `ntKey`).
 * Done tasks stay in the calendar, prefixed with ✓.
 */
const API = 'https://www.googleapis.com/calendar/v3';
const CALENDAR_NAME = 'Tâches (Notes)';
const DURATION_MIN = 30;

interface CalEvent {
  id: string;
  summary?: string;
  description?: string;
  start: { date?: string; dateTime?: string; timeZone?: string };
  end: { date?: string; dateTime?: string; timeZone?: string };
  extendedProperties?: { private?: Record<string, string> };
}

const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
const pad = (n: number) => String(n).padStart(2, '0');
const localIso = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:00`;

function nextDay(date: string) {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + 1);
  return localIso(d).slice(0, 10);
}

export function toEvent(t: Task): Omit<CalEvent, 'id'> {
  const summary = `${t.done ? '✓ ' : ''}${t.text}`;
  const description = `Note : ${title(t.noteName)}`;
  const extendedProperties = { private: { ntKey: t.key } };
  if (!t.time) {
    return { summary, description, extendedProperties, start: { date: t.date }, end: { date: nextDay(t.date!) } };
  }
  const start = new Date(`${t.date}T${t.time}:00`);
  const end = new Date(start.getTime() + DURATION_MIN * 60_000);
  return {
    summary,
    description,
    extendedProperties,
    start: { dateTime: localIso(start), timeZone: tz() },
    end: { dateTime: localIso(end), timeZone: tz() },
  };
}

/** What the calendar shows of the tasks: when it is unchanged after an edit, there is nothing to sync. */
export function calendarSignature(tasks: Task[]): string {
  return JSON.stringify(
    tasks
      .filter((t) => t.date)
      .map((t) => [t.key, toEvent(t)] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

const same = (a: Omit<CalEvent, 'id'>, b: CalEvent) =>
  a.summary === b.summary &&
  a.description === b.description &&
  a.start.date === b.start.date &&
  (a.start.dateTime ?? '') === (b.start.dateTime?.slice(0, 19) ?? '');

export class CalendarSync {
  constructor(private token: () => Promise<string>) {}

  private async call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${await this.token()}`);
    if (init.body) headers.set('Content-Type', 'application/json');
    const res = await fetch(`${API}${path}`, { ...init, headers });
    if (!res.ok) throw new Error(`Agenda ${res.status}: ${await res.text()}`);
    return (res.status === 204 ? undefined : res.json()) as Promise<T>;
  }

  /** Finds the app's calendar (id kept in the notes folder config) or creates it. */
  private async calendarId(store: NoteStore): Promise<string> {
    const config = await store.getConfig();
    if (config.calendarId) {
      try {
        await this.call(`/calendars/${encodeURIComponent(config.calendarId)}`);
        return config.calendarId;
      } catch {
        /* deleted: create a new one */
      }
    }
    const cal = await this.call<{ id: string }>('/calendars', {
      method: 'POST',
      body: JSON.stringify({ summary: CALENDAR_NAME, timeZone: tz() }),
    });
    await store.setConfig({ ...config, calendarId: cal.id });
    return cal.id;
  }

  private async events(cal: string): Promise<CalEvent[]> {
    const all: CalEvent[] = [];
    let pageToken = '';
    do {
      const page = await this.call<{ items: CalEvent[]; nextPageToken?: string }>(
        `/calendars/${encodeURIComponent(cal)}/events?maxResults=2500&showDeleted=false&pageToken=${pageToken}`,
      );
      all.push(...page.items);
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return all;
  }

  /** Makes the calendar match `tasks`. Returns counts of changes. */
  async sync(store: NoteStore, tasks: Task[]) {
    const cal = await this.calendarId(store);
    const path = `/calendars/${encodeURIComponent(cal)}/events`;
    const wanted = new Map(tasks.filter((t) => t.date).map((t) => [t.key, toEvent(t)]));
    const existing = (await this.events(cal)).filter((e) => e.extendedProperties?.private?.ntKey);
    let created = 0,
      updated = 0,
      deleted = 0;
    for (const e of existing) {
      const key = e.extendedProperties!.private!.ntKey;
      const want = wanted.get(key);
      wanted.delete(key);
      if (!want) {
        await this.call(`${path}/${e.id}`, { method: 'DELETE' });
        deleted++;
      } else if (!same(want, e)) {
        await this.call(`${path}/${e.id}`, { method: 'PUT', body: JSON.stringify(want) });
        updated++;
      }
    }
    for (const want of wanted.values()) {
      await this.call(path, { method: 'POST', body: JSON.stringify(want) });
      created++;
    }
    return { created, updated, deleted };
  }
}
