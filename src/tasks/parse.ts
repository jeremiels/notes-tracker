/**
 * Tasks live in notes as Markdown checkboxes, compatible with Obsidian Tasks:
 *
 *   - [ ] Appeler Anna 📅 2026-12-20 16:00 #travail
 *   - [x] Pompes ×100 @2026-12-19
 *
 * A date is `📅 YYYY-MM-DD` or `@YYYY-MM-DD`, optionally followed by `HH:MM`.
 */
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
}

const TASK = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*)$/;
const DATE = /(?:📅\s*|@)(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?/u;
const TAG = /(?:^|\s)#([\p{L}\p{N}_/-]+)/gu;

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
    const d = DATE.exec(body);
    const tags = [...body.matchAll(TAG)].map((t) => t[1]);
    const text = body.replace(DATE, '').replace(TAG, '').replace(/\s+/g, ' ').trim();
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

/** Local date as YYYY-MM-DD. */
export function isoDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
