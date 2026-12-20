import type { NoteStore } from '../storage/types';
import { title } from '../storage/types';
import type { Task } from '../tasks/parse';

/**
 * Mirrors dated tasks into a dedicated Google Calendar ("Tâches (Notes)"), and brings back the
 * events moved there: a task dragged to another day or hour in Google Calendar gets that date and
 * time in its note.
 * The app only touches events it created (tagged with a private `ntKey`).
 * Done tasks stay in the calendar, prefixed with ✓.
 *
 * Who moved what: each event keeps, in a private `ntStart`, the start the app last gave it. An event
 * whose start differs from it was moved in the calendar: the calendar wins, and the task follows.
 * Otherwise the note wins, as before. Only the date and time come back: a title edited in the
 * calendar is put back, and a deleted event is made again (the note is the source of truth).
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

/** An event's start as the app compares it: `YYYY-MM-DD` (all day), or local `YYYY-MM-DDTHH:MM:00`. */
export function startOf(e: Pick<CalEvent, 'start'>): string {
  if (e.start.date) return e.start.date;
  // The calendar may answer in another offset (an event moved from a device in another time zone).
  return e.start.dateTime ? localIso(new Date(e.start.dateTime)) : '';
}

/** A task moved in the calendar: its new date, and time (`null` when the event is now all day). */
export interface CalendarMove {
  key: string;
  date: string;
  time: string | null;
}

export function toEvent(t: Task): Omit<CalEvent, 'id'> {
  const summary = `${t.done ? '✓ ' : ''}${t.text}`;
  const description = `Note : ${title(t.noteName)}`;
  const ntStart = t.time ? `${t.date}T${t.time}:00` : t.date!;
  const extendedProperties = { private: { ntKey: t.key, ntStart } };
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
  a.summary === b.summary && a.description === b.description && startOf(a) === startOf(b);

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

  /**
   * Makes the calendar match `tasks`, except for events moved in the calendar: those are returned in
   * `moved`, for the caller to write their date into the notes. Returns counts of changes.
   */
  async sync(store: NoteStore, tasks: Task[]) {
    const cal = await this.calendarId(store);
    const path = `/calendars/${encodeURIComponent(cal)}/events`;
    const wanted = new Map(tasks.filter((t) => t.date).map((t) => [t.key, toEvent(t)]));
    const existing = (await this.events(cal)).filter((e) => e.extendedProperties?.private?.ntKey);
    const moved: CalendarMove[] = [];
    let created = 0,
      updated = 0,
      deleted = 0;
    for (const e of existing) {
      const { ntKey: key, ntStart: written } = e.extendedProperties!.private!;
      const want = wanted.get(key);
      wanted.delete(key);
      const start = startOf(e);
      if (want && written && start && start !== written) {
        // Moved in the calendar: the task follows. The event keeps its length; only the app's mark changes.
        const [date, time] = start.split('T');
        moved.push({ key, date, time: time ? time.slice(0, 5) : null });
        await this.call(`${path}/${e.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ extendedProperties: { private: { ntKey: key, ntStart: start } } }),
        });
      } else if (!want) {
        await this.call(`${path}/${e.id}`, { method: 'DELETE' });
        deleted++;
      } else if (!same(want, e) || !written) {
        // An event made before `ntStart` existed gets it now, so its next move is seen.
        await this.call(`${path}/${e.id}`, { method: 'PUT', body: JSON.stringify(want) });
        updated++;
      }
    }
    for (const want of wanted.values()) {
      await this.call(path, { method: 'POST', body: JSON.stringify(want) });
      created++;
    }
    return { created, updated, deleted, moved };
  }
}
