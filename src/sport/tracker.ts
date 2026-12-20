import { DAY, frDay, toIsoDay } from '../dates';
/**
 * A tracker is a normal note with a `suivi::` line (its unit) and dated entries:
 *
 *   suivi:: reps
 *   objectif:: 100
 *
 *   - 2026-12-18 100
 *   - 2026-12-17 80 fatigué
 *
 * `objectif::` is an optional daily goal. Entries on the same day add up.
 * Values accept a decimal comma or point (`5,2`).
 */
export interface Entry {
  date: string;
  value: number;
  comment: string;
}

export interface Tracker {
  noteId: string;
  noteName: string;
  unit: string;
  goal?: number;
  entries: Entry[];
}

const FIELD = /^\s*(suivi|objectif)::\s*(.*?)\s*$/i;
const ENTRY = new RegExp(String.raw`^\s*[-*+]\s+(${DAY})\s+(-?\d+(?:[.,]\d+)?)\s*(.*)$`);
const num = (s: string) => Number(s.replace(',', '.'));

export function parseTracker(noteId: string, noteName: string, markdown: string): Tracker | undefined {
  let unit: string | undefined;
  let goal: number | undefined;
  const entries: Entry[] = [];
  for (const line of markdown.split('\n')) {
    const f = FIELD.exec(line);
    if (f) {
      if (f[1].toLowerCase() === 'suivi') unit = f[2];
      else if (!Number.isNaN(num(f[2]))) goal = num(f[2]);
      continue;
    }
    const e = ENTRY.exec(line);
    if (e) entries.push({ date: toIsoDay(e[1]), value: num(e[2]), comment: e[3].trim() });
  }
  return unit === undefined ? undefined : { noteId, noteName, unit, goal, entries };
}

/** Total per day for the `days` days ending at `today` (oldest first). */
export function daily(t: Tracker, today: string, days: number): { date: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const e of t.entries) totals.set(e.date, (totals.get(e.date) ?? 0) + e.value);
  const end = new Date(`${today}T12:00:00`);
  return Array.from({ length: days }, (_, i) => {
    const d = new Date(end);
    d.setDate(end.getDate() - (days - 1 - i));
    const date = d.toISOString().slice(0, 10);
    return { date, total: totals.get(date) ?? 0 };
  });
}

/** Adds an entry line, keeping entries newest first. */
export function addEntry(markdown: string, entry: Entry): string {
  const value = String(entry.value).replace('.', ',');
  const line = `- ${frDay(entry.date)} ${value}${entry.comment ? ` ${entry.comment}` : ''}`;
  const lines = markdown.replace(/\n+$/, '').split('\n');
  const entryLines = lines.flatMap((l, i) => {
    const m = ENTRY.exec(l);
    return m ? [{ i, date: toIsoDay(m[1]) }] : [];
  });
  if (!entryLines.length) return `${lines.join('\n')}\n\n${line}\n`;
  const before = entryLines.find((e) => e.date <= entry.date);
  lines.splice(before ? before.i : entryLines[entryLines.length - 1].i + 1, 0, line);
  return `${lines.join('\n')}\n`;
}

export function newTracker(unit: string, goal?: number): string {
  return `suivi:: ${unit}\n${goal ? `objectif:: ${goal}\n` : ''}`;
}

/**
 * Puts one entry per day from an import (Health Connect steps), replacing the entries a previous
 * import of the same source wrote for those days (same comment), so importing again doesn't double count.
 * Manual entries are kept.
 */
export function mergeDaily(markdown: string, entries: Entry[]): string {
  const replaced = new Set(entries.map((e) => `${e.date}\n${e.comment}`));
  const kept = markdown.split('\n').filter((l) => {
    const m = ENTRY.exec(l);
    return !m || !replaced.has(`${toIsoDay(m[1])}\n${m[3].trim()}`);
  });
  let md = kept.join('\n');
  for (const e of [...entries].sort((a, b) => a.date.localeCompare(b.date))) md = addEntry(md, e);
  return md;
}
