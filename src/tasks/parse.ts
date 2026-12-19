/**
 * Tasks live in notes as Markdown checkboxes, compatible with Obsidian Tasks:
 *
 *   - [ ] Appeler Anna 📅 2026-12-20 16:00 #travail
 *   - [x] Pompes ×100 @2026-12-19
 *
 * A date is `📅 YYYY-MM-DD` or `@YYYY-MM-DD`, optionally followed by `HH:MM`.
 * `🔁 tous les lundis` makes it recurring (see recur.ts), `⏰ HH:MM` or `⏰ YYYY-MM-DD HH:MM`
 * sets a reminder, and `✅ YYYY-MM-DD` is the done date written when a recurring task is checked.
 */
import { nextDue, parseRule } from './recur';

export interface Task {
  /** Stable id: note id + task text. Editing the text makes a new task. */
  key: string;
  noteId: string;
  noteName: string;
  line: number;
  text: string; // without checkbox, date or tags
  done: boolean;
  date?: string; // YYYY-MM-DD
  time?: string; // HH:MM
  tags: string[];
  /** Recurrence rule as written after 🔁, if any. */
  recur?: string;
  /** Explicit reminder (`⏰`): date (defaults to the task's date) and time. */
  remind?: { date?: string; time: string };
}

const TASK = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*)$/;
const DATE = /(?:📅\s*|@)(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?/u;
const TAG = /(?:^|\s)#([\p{L}\p{N}_/-]+)/gu;
/** 🔁 rule: everything up to the next marker (date, tag, reminder, done date) or the end. */
const RECUR = /🔁\uFE0F?\s*([^📅@#⏰✅]*?)\s*(?=📅|@\d|\s#|⏰|✅|$)/u;
const REMIND = /⏰\uFE0F?\s*(?:(\d{4}-\d{2}-\d{2})\s+)?(\d{1,2}:\d{2})/u;
const DONE_ON = /✅\uFE0F?\s*\d{4}-\d{2}-\d{2}/u;

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

export function parseTasks(noteId: string, noteName: string, markdown: string): Task[] {
  const seen = new Map<string, number>();
  const tasks: Task[] = [];
  markdown.split('\n').forEach((raw, line) => {
    const m = TASK.exec(raw);
    if (!m) return;
    const body = m[4];
    const r = REMIND.exec(body);
    const recur = RECUR.exec(body)?.[1].trim();
    const rest = body.replace(REMIND, '').replace(DONE_ON, '').replace(RECUR, '');
    const d = DATE.exec(rest);
    const tags = [...rest.matchAll(TAG)].map((t) => t[1]);
    const text = rest.replace(DATE, '').replace(TAG, '').replace(/\s+/g, ' ').trim();
    if (!text) return;
    const base = `${noteId}\n${text}`;
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    tasks.push({
      key: hash(n ? `${base}\n${n}` : base),
      noteId,
      noteName,
      line,
      text,
      done: m[2] !== ' ',
      date: d?.[1],
      time: d?.[2]?.padStart(5, '0'),
      tags,
      ...(recur ? { recur } : {}),
      ...(r ? { remind: { date: r[1], time: r[2].padStart(5, '0') } } : {}),
    });
  });
  return tasks;
}

/** Returns the Markdown with the checkbox on `line` set to `done`. */
export function setDone(markdown: string, line: number, done: boolean): string {
  const lines = markdown.split('\n');
  const m = TASK.exec(lines[line] ?? '');
  if (!m) return markdown;
  lines[line] = `${m[1]}${done ? 'x' : ' '}${m[3]}${m[4]}`;
  return lines.join('\n');
}

/**
 * Checks or unchecks the task on `line`. Checking a recurring task (`🔁`) works like Obsidian Tasks:
 * it gets `✅ today`, and a new open copy due on the next date is added above it.
 */
export function completeTask(markdown: string, line: number, done: boolean, today = isoDay()): string {
  const lines = markdown.split('\n');
  const m = TASK.exec(lines[line] ?? '');
  if (!m || !done || m[2] !== ' ') return setDone(markdown, line, done);
  const body = m[4];
  const rule = parseRule(RECUR.exec(body)?.[1] ?? '');
  if (!rule) return setDone(markdown, line, done);
  const d = DATE.exec(body);
  const next = nextDue(rule, d?.[1], today);
  const reminder = REMIND.exec(body);
  let copy = d ? body.replace(DATE, (whole, date: string) => whole.replace(date, next)) : `${body.trimEnd()} 📅 ${next}`;
  // A reminder with its own date moves by the same number of days.
  if (reminder?.[1]) {
    const shift = (Date.parse(next) - Date.parse(d?.[1] ?? today)) / 864e5;
    const at = new Date(`${reminder[1]}T12:00:00`);
    at.setDate(at.getDate() + shift);
    copy = copy.replace(reminder[1], isoDay(at));
  }
  lines.splice(line, 1, `${m[1]} ${m[3]}${copy}`, `${m[1]}x${m[3]}${body.trimEnd()} ✅ ${today}`);
  return lines.join('\n');
}

/**
 * After an edit in the editor: if a recurring task was just checked there (its checkbox clicked),
 * returns the Markdown with its next occurrence added, as `completeTask` does from the task lists.
 */
export function recurAfterEdit(before: string, after: string, today = isoDay()): string | undefined {
  const old = new Map(parseTasks('', '', before).map((t) => [t.line, t]));
  for (const t of parseTasks('', '', after)) {
    const was = old.get(t.line);
    if (t.done && t.recur && was && !was.done && was.text === t.text && parseRule(t.recur)) {
      return completeTask(setDone(after, t.line, false), t.line, true, today);
    }
  }
  return undefined;
}

/** Local date as YYYY-MM-DD. */
export function isoDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
