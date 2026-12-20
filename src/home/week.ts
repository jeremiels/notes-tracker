import type { Task } from '../tasks/parse';
import type { Tracker } from '../sport/tracker';
import type { Space } from '../notes/spaces';
import type { CulturalEvent } from '../events/events';
import { title } from '../storage/types';
import { addDays, weekStart } from './stats';

/** One line of the home week calendar: a dated task, a sport entry or a cultural event (both always perso). */
export interface WeekItem {
  key: string;
  text: string;
  time?: string;
  space: Space;
  done: boolean;
  noteId: string;
  task?: Task;
}

export interface WeekDay {
  date: string;
  items: WeekItem[];
}

const fmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });

/**
 * The week (Monday to Sunday) holding `day`, with the tasks of both spaces
 * the sport entries and the cultural events (on each of their days) of each day, timed items first.
 */
export function weekAgenda(
  day: string,
  tasks: Task[],
  trackers: Tracker[],
  spaceOf: (noteId: string) => Space,
  events: CulturalEvent[] = [],
): WeekDay[] {
  const start = weekStart(day);
  const days: WeekDay[] = Array.from({ length: 7 }, (_, i) => ({ date: addDays(start, i), items: [] }));
  const byDate = new Map(days.map((d) => [d.date, d.items]));
  for (const t of tasks) {
    const items = t.date && byDate.get(t.date);
    if (items) items.push({ key: t.key, text: t.text, time: t.time, space: spaceOf(t.noteId), done: t.done, noteId: t.noteId, task: t });
  }
  for (const tr of trackers) {
    for (const e of tr.entries) {
      byDate.get(e.date)?.push({
        key: `${tr.noteId}:${e.date}:${e.value}`,
        text: `${title(tr.noteName)} · ${fmt(e.value)} ${tr.unit}`,
        space: 'perso',
        done: true,
        noteId: tr.noteId,
      });
    }
  }
  for (const ev of events) {
    if (!ev.date) continue;
    for (const d of days) {
      if (d.date >= ev.date && d.date <= (ev.end || ev.date)) {
        d.items.push({ key: `${ev.noteId}:${d.date}`, text: title(ev.noteName), space: 'perso', done: false, noteId: ev.noteId });
      }
    }
  }
  const order = (i: WeekItem) => `${i.time ?? '99'}${i.task ? 0 : 1}`;
  for (const d of days) d.items.sort((a, b) => order(a).localeCompare(order(b)));
  return days;
}
