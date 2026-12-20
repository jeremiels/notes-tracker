import { DAY, frDay, toIsoDay } from '../dates';
import { addDays, weekStart } from '../home/stats';

/**
 * A habit is a note with a `habitude::` line (its goal, optional) and one line per day it was done,
 * newest first, like a sport tracker without values. It stays readable in Obsidian:
 *
 *   habitude:: 5 par semaine
 *
 *   - 20-12-2026
 *   - 18-12-2026 devant l'équipe
 *
 * The goal is `N par semaine`, `N par mois` or `tous les jours` (7 par semaine); empty is no goal.
 * Its space follows the front matter (`espace: pro`), like any note.
 */
export type Period = 'semaine' | 'mois';

export interface Goal {
  count: number;
  per: Period;
}

export interface Habit {
  noteId: string;
  noteName: string;
  goal?: Goal;
  /** ISO days it was done. */
  done: Set<string>;
}

const MARK = /^\s*habitude::[ \t]*(.*?)\s*$/im;
const ENTRY = new RegExp(String.raw`^\s*[-*+]\s+(${DAY})(?:\s+(.*))?$`);

export const isHabit = (markdown: string) => MARK.test(markdown);

export function parseGoal(text: string): Goal | undefined {
  const t = text.trim().toLowerCase();
  if (/^(tous les jours|chaque jour|quotidien(ne)?|par jour|every day|daily)$/.test(t)) return { count: 7, per: 'semaine' };
  const m = /^(\d+)\s*(?:fois\s*)?(?:par|\/|x)\s*(semaine|sem|mois|week|month)$/.exec(t);
  if (!m || !Number(m[1])) return undefined;
  return { count: Number(m[1]), per: /^(mois|month)/.test(m[2]) ? 'mois' : 'semaine' };
}

export const goalText = (g?: Goal) => (!g ? '' : g.per === 'semaine' && g.count === 7 ? 'tous les jours' : `${g.count} par ${g.per}`);

export function parseHabit(noteId: string, noteName: string, markdown: string): Habit | undefined {
  const mark = MARK.exec(markdown);
  if (!mark) return undefined;
  const done = new Set<string>();
  for (const line of markdown.split('\n')) {
    const e = ENTRY.exec(line);
    if (e) done.add(toIsoDay(e[1]));
  }
  return { noteId, noteName, goal: parseGoal(mark[1]), done };
}

export const newHabit = (goal?: Goal) => `habitude:: ${goalText(goal)}\n`.replace(/ \n$/, '\n');

const entryDay = (line: string) => {
  const m = ENTRY.exec(line);
  return m ? toIsoDay(m[1]) : undefined;
};

/** Marks the day done (a `- JJ-MM-AAAA` line, newest first) or not done (its lines removed, comments included). */
export function setDone(markdown: string, day: string, done: boolean): string {
  const lines = markdown.replace(/\n+$/, '').split('\n');
  if (!done) return `${lines.filter((l) => entryDay(l) !== day).join('\n')}\n`;
  const days = lines.flatMap((l, i) => {
    const d = entryDay(l);
    return d ? [{ i, d }] : [];
  });
  if (days.some((x) => x.d === day)) return `${lines.join('\n')}\n`;
  const line = `- ${frDay(day)}`;
  if (!days.length) return `${lines.join('\n')}\n\n${line}\n`;
  const before = days.find((x) => x.d < day);
  lines.splice(before ? before.i : days[days.length - 1].i + 1, 0, line);
  return `${lines.join('\n')}\n`;
}

/** Days done in the goal's period holding `day` (the week from Monday, or the calendar month). */
export function progress(h: Habit, day: string, per: Period = h.goal?.per ?? 'semaine'): number {
  const start = per === 'semaine' ? weekStart(day) : `${day.slice(0, 7)}-01`;
  const end = per === 'semaine' ? addDays(start, 6) : `${day.slice(0, 7)}-31`;
  let n = 0;
  for (const d of h.done) if (d >= start && d <= end) n++;
  return n;
}

/** Every ISO day of the month `ym` ("2026-12"). */
export function monthDays(ym: string): string[] {
  const [y, m] = ym.split('-').map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: count }, (_, i) => `${ym}-${String(i + 1).padStart(2, '0')}`);
}

/** The month before or after `ym`. */
export function shiftMonth(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
