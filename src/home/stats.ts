import type { Tracker } from '../sport/tracker';

/** Pure helpers behind the home dashboard. Dates are ISO days (YYYY-MM-DD). */

export const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Monday of the day's week. */
export const weekStart = (day: string) => addDays(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));

/** Trackers that count distance (unit km, kilomètres…): FIT imports and manual logs alike. */
export const distanceTrackers = (trackers: Tracker[]) => trackers.filter((t) => /^\s*(km|kilom)/i.test(t.unit));

/** Total per day across the trackers. */
export function totalsByDay(trackers: Tracker[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const t of trackers) for (const e of t.entries) totals.set(e.date, (totals.get(e.date) ?? 0) + e.value);
  return totals;
}

const sumBetween = (totals: Map<string, number>, from: string, to: string) => {
  let s = 0;
  for (const [d, v] of totals) if (d >= from && d <= to) s += v;
  return s;
};

/** Totals of the `weeks` weeks ending with today's week, oldest first. */
export function weeklyTotals(totals: Map<string, number>, today: string, weeks: number) {
  const current = weekStart(today);
  return Array.from({ length: weeks }, (_, i) => {
    const start = addDays(current, -7 * (weeks - 1 - i));
    return { start, total: sumBetween(totals, start, addDays(start, 6)) };
  });
}

export interface DistanceSummary {
  week: number;
  /** Last week up to the same weekday, for a fair comparison. */
  lastWeekSoFar: number;
  month: number;
  year: number;
  weeks: { start: string; total: number }[];
  /** This week, per tracker (sport), biggest first. */
  bySport: { noteId: string; name: string; total: number }[];
  /** Consecutive days with distance, ending today or yesterday. */
  streak: number;
  activeDays30: number;
}

export function distanceSummary(trackers: Tracker[], today: string, weeks = 12): DistanceSummary {
  const totals = totalsByDay(trackers);
  const monday = weekStart(today);
  const elapsed = (new Date(`${today}T00:00:00Z`).getTime() - new Date(`${monday}T00:00:00Z`).getTime()) / 864e5;
  let streak = 0;
  for (let d = totals.get(today) ? today : addDays(today, -1); (totals.get(d) ?? 0) > 0; d = addDays(d, -1)) streak++;
  let activeDays30 = 0;
  for (let i = 0; i < 30; i++) if ((totals.get(addDays(today, -i)) ?? 0) > 0) activeDays30++;
  return {
    week: sumBetween(totals, monday, today),
    lastWeekSoFar: sumBetween(totals, addDays(monday, -7), addDays(monday, elapsed - 7)),
    month: sumBetween(totals, `${today.slice(0, 7)}-01`, today),
    year: sumBetween(totals, `${today.slice(0, 4)}-01-01`, today),
    weeks: weeklyTotals(totals, today, weeks),
    bySport: trackers
      .map((t) => ({ noteId: t.noteId, name: t.noteName, total: sumBetween(totalsByDay([t]), monday, today) }))
      .filter((s) => s.total > 0)
      .sort((a, b) => b.total - a.total),
    streak,
    activeDays30,
  };
}

/** Progress toward a distance goal over a period (a month or a year), with today counted as elapsed. */
export interface GoalProgress {
  done: number;
  goal: number;
  /** done / goal, may exceed 1. */
  ratio: number;
  /** Share of the period elapsed, today included (0–1). */
  elapsed: number;
  /** Where a steady pace would be today. */
  expected: number;
  /** done − expected: ahead when positive. */
  ahead: number;
  /** km per day still needed, today included; 0 once reached. */
  perDay: number;
  /** Where the current pace leads by the period's end. */
  projection: number;
}

export function goalProgress(totals: Map<string, number>, goal: number, from: string, to: string, today: string): GoalProgress {
  const days = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5) + 1;
  const length = days(from, to);
  const passed = Math.min(length, Math.max(0, days(from, today)));
  const done = sumBetween(totals, from, today < to ? today : to);
  const elapsed = passed / length;
  const left = length - passed + 1; // today still counts
  return {
    done,
    goal,
    ratio: goal ? done / goal : 0,
    elapsed,
    expected: goal * elapsed,
    ahead: done - goal * elapsed,
    perDay: done >= goal ? 0 : (goal - done) / left,
    projection: passed ? (done / passed) * length : 0,
  };
}

/** First and last day of the month and of the year of `today`. */
export function periods(today: string) {
  const [y, m] = today.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return {
    month: { from: `${today.slice(0, 7)}-01`, to: `${today.slice(0, 7)}-${String(last).padStart(2, '0')}` },
    year: { from: `${y}-01-01`, to: `${y}-12-31` },
  };
}

/** Heatmap cells: `weeks` columns of 7 days (Monday first), ending with today's week. Future days are null. */
export function heatmap(totals: Map<string, number>, today: string, weeks: number): ({ date: string; total: number } | null)[][] {
  const first = addDays(weekStart(today), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) =>
    Array.from({ length: 7 }, (_, d) => {
      const date = addDays(first, w * 7 + d);
      return date > today ? null : { date, total: totals.get(date) ?? 0 };
    }),
  );
}

/** First line of prose in a note, without Markdown, front matter, tasks markers or tracker fields. */
export function excerpt(markdown: string, max = 140): string {
  const body = markdown.replace(/^---\n[\s\S]*?\n---\n?/, '');
  for (const raw of body.split('\n')) {
    const line = raw
      .replace(/^\s*(#{1,6}\s+|>\s*(\[![^\]]*\]\s*)?|[-*+]\s+(\[[ xX]\]\s+)?|\d+\.\s+)/, '')
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[\[([^\]|]*)(\|([^\]]*))?\]\]/g, (_, a, __, b) => b ?? a)
      .replace(/[*_`~]/g, '')
      .trim();
    if (!line || /^[\w-]+::/.test(line) || /^-{3,}$/.test(line) || /^\d{4}-\d{2}-\d{2}\s+-?\d/.test(line)) continue;
    return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
  }
  return '';
}

/** Words in the note's body (front matter excluded). */
export const wordCount = (markdown: string) =>
  markdown.replace(/^---\n[\s\S]*?\n---\n?/, '').match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu)?.length ?? 0;

/** "à l'instant", "il y a 5 min", "il y a 3 h", "hier", "il y a 4 j", else "12 nov.". */
export function relativeTime(iso: string, now = new Date()): string {
  const then = new Date(iso);
  const min = Math.round((now.getTime() - then.getTime()) / 6e4);
  if (min < 1) return 'à l’instant';
  if (min < 60) return `il y a ${min} min`;
  const dayOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayOf(now) - dayOf(then)) / 864e5);
  if (days === 0) return `il y a ${Math.round(min / 60)} h`;
  if (days === 1) return 'hier';
  if (days < 7) return `il y a ${days} j`;
  return then.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(then.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
}
