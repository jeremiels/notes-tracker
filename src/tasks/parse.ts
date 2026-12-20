/**
 * Tasks live in notes as Markdown checkboxes, with plain-text markers (no emoji):
 *
 *   - [ ] Appeler Anna @20-12-2026 16:00 #travail
 *   - [ ] Pompes ×100 @21-12-2026 @chaque semaine @rappel 07:30
 *   - [x] Pompes ×100 @19-12-2026 @chaque semaine @fait 19-12-2026
 *
 * A date is `@JJ-MM-AAAA` (French order), optionally followed by `HH:MM`. `@` + a rule
 * (`@tous les lundis`, see recur.ts) makes it recurring, `@rappel HH:MM` or `@rappel JJ-MM-AAAA HH:MM`
 * sets a reminder, and `@fait JJ-MM-AAAA` is the done date written when a recurring task is checked.
 * Inside the app, dates are ISO (`Task.date` is YYYY-MM-DD).
 *
 * An abandoned task (bullet journal: struck out, not migrated) is checked and struck through whole:
 * `- [x] ~~Appeler Anna @18-12-2026~~`. Obsidian shows it struck too; the app leaves it out of the task views.
 *
 * Also read, and rewritten by `cleanTaskMarkers`: ISO dates (`@2026-12-21`, `/` or `.` separators
 * too) and the emoji markers of the Obsidian Tasks plugin (📅 🔁 ⏰ ✅).
 */
import { nextDue, parseRule } from './recur';
import { frDay, isoDates } from '../dates';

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
  /** Recurrence rule as written after `@`, if any. */
  recur?: string;
  /** Explicit reminder (`@rappel`): date (defaults to the task's date) and time. */
  remind?: { date?: string; time: string };
}

const TASK = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*)$/;
const DATE = /(?:📅\uFE0F?\s*|@)(\d{4}-\d{2}-\d{2})(?:\s+(\d{1,2}:\d{2}))?/u;
const TAG = /(?:^|\s)#([\p{L}\p{N}_/-]+)/gu;
/** Old 🔁 rule: everything up to the next marker (date, tag, reminder, done date) or the end. */
const RECUR_EMOJI = /🔁\uFE0F?\s*([^📅@#⏰✅]*?)\s*(?=📅|@|\s#|⏰|✅|$)/u;
/** `@` + words that aren't a date or another marker, up to the next marker: a rule if recur.ts understands it. */
const AT_WORDS = /@(?!\d|rappel\b|fait\b)([^@#📅⏰✅🔁]+?)\s*(?=@|\s#|$)/gu;
const REMIND = /(?:⏰\uFE0F?|@rappel)\s*(?:(\d{4}-\d{2}-\d{2})\s+)?(\d{1,2}:\d{2})/u;
const DONE_ON = /(?:✅\uFE0F?|@fait)\s*\d{4}-\d{2}-\d{2}/u;

export { frDay, isoDates };

/** The recurrence marker of a task body: `@chaque semaine` (or the old `🔁 chaque semaine`), with the rule's text. */
function findRecur(body: string): { marker: string; rule: string } | undefined {
  const old = RECUR_EMOJI.exec(body);
  if (old) return { marker: old[0], rule: old[1].trim() };
  for (const m of body.matchAll(AT_WORDS)) if (parseRule(m[1])) return { marker: m[0], rule: m[1].trim() };
  return undefined;
}

/**
 * Rewrites task lines in the app's plain-text form: emoji markers become words (`📅 d` → `@d`,
 * `🔁 rule` → `@rule`, `⏰ t` → `@rappel t`, `✅ d` → `@fait d`) and ISO dates become French
 * (`@2026-12-21` → `@21-12-2026`). Other lines are left as they are.
 */
export function cleanTaskMarkers(markdown: string): string {
  if (!/[📅🔁⏰✅]|@(?:fait |rappel )?\d{4}-\d{2}-\d{2}/u.test(markdown)) return markdown;
  return markdown
    .split('\n')
    .map((line) => {
      if (!TASK.test(line)) return line;
      return line
        .replace(/📅\uFE0F?\s*/gu, '@')
        .replace(/🔁\uFE0F?\s*/gu, '@')
        .replace(/⏰\uFE0F?\s*/gu, '@rappel ')
        .replace(/✅\uFE0F?\s*(?=\d)/gu, '@fait ')
        .replace(/(@(?:fait |rappel )?)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, '$1$4-$3-$2');
    })
    .join('\n');
}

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
    if (!m || (m[2] !== ' ' && isStruck(m[4]))) return;
    const body = isoDates(m[4]);
    const r = REMIND.exec(body);
    const stripped = body.replace(REMIND, '').replace(DONE_ON, '');
    const found = findRecur(stripped);
    const recur = found?.rule;
    const rest = found ? stripped.replace(found.marker, ' ') : stripped;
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
 * Checks or unchecks the task on `line`. Checking a recurring task (`@chaque semaine`) works like Obsidian Tasks:
 * it gets `@fait today`, and a new open copy due on the next date is added above it.
 */
export function completeTask(markdown: string, line: number, done: boolean, today = isoDay()): string {
  const lines = markdown.split('\n');
  const m = TASK.exec(lines[line] ?? '');
  if (!m || !done || m[2] !== ' ') return setDone(markdown, line, done);
  // Worked out on ISO dates; cleanTaskMarkers writes them back in French.
  const body = isoDates(m[4]);
  const rule = parseRule(findRecur(body.replace(REMIND, '').replace(DONE_ON, ''))?.rule ?? '');
  if (!rule) return setDone(markdown, line, done);
  const d = DATE.exec(body);
  const next = nextDue(rule, d?.[1], today);
  const reminder = REMIND.exec(body);
  let copy = d ? body.replace(DATE, (whole, date: string) => whole.replace(date, next)) : `${body.trimEnd()} @${next}`;
  // A reminder with its own date moves by the same number of days.
  if (reminder?.[1]) {
    const shift = (Date.parse(next) - Date.parse(d?.[1] ?? today)) / 864e5;
    const at = new Date(`${reminder[1]}T12:00:00`);
    at.setDate(at.getDate() + shift);
    copy = copy.replace(reminder[1], isoDay(at));
  }
  lines.splice(line, 1, cleanTaskMarkers(`${m[1]} ${m[3]}${copy}`), cleanTaskMarkers(`${m[1]}x${m[3]}${body.trimEnd()} @fait ${today}`));
  return lines.join('\n');
}

/**
 * After an edit in the editor: if a recurring task was just checked there (its checkbox clicked),
 * returns the Markdown with its next occurrence added, as `completeTask` does from the task lists.
 */
export function recurAfterEdit(before: string, after: string, today = isoDay()): string | undefined {
  // Runs on every keystroke: most edits check no box, and need no parsing.
  if (checkedCount(after) <= checkedCount(before)) return undefined;
  const old = new Map(parseTasks('', '', before).map((t) => [t.line, t]));
  for (const t of parseTasks('', '', after)) {
    const was = old.get(t.line);
    if (t.done && t.recur && was && !was.done && was.text === t.text && parseRule(t.recur)) {
      return completeTask(setDone(after, t.line, false), t.line, true, today);
    }
  }
  return undefined;
}

const CHECKED = /^\s*[-*+]\s+\[[xX]\]\s/gm;
const checkedCount = (markdown: string) => markdown.match(CHECKED)?.length ?? 0;

const isStruck = (body: string) => /^~~.+~~$/.test(body.trim());

/**
 * Migration (bullet journal): moves the task on `line` to `date` (ISO), keeping its time, or takes its
 * date off when `date` is undefined. A reminder with its own date moves by the same number of days.
 * With `time` (moved in Google Calendar), the time is set too: `HH:MM`, or `null` for no time (all day).
 */
export function rescheduleTask(markdown: string, line: number, date?: string, time?: string | null): string {
  const lines = markdown.split('\n');
  const m = TASK.exec(lines[line] ?? '');
  if (!m) return markdown;
  const body = isoDates(m[4]);
  const d = DATE.exec(body);
  const at = (old?: string) => (time === undefined ? (old ? ` ${old}` : '') : time ? ` ${time}` : '');
  let next: string;
  if (date) next = d ? body.replace(DATE, () => `@${date}${at(d[2])}`) : `${body.trimEnd()} @${date}${at()}`;
  else
    next = body
      .replace(DATE, '')
      .replace(/\s{2,}/g, ' ')
      .trimEnd();
  const reminder = REMIND.exec(body);
  if (date && d && reminder?.[1]) {
    const shifted = new Date(`${reminder[1]}T12:00:00`);
    shifted.setDate(shifted.getDate() + Math.round((Date.parse(date) - Date.parse(d[1])) / 864e5));
    next = next.replace(reminder[1], isoDay(shifted));
  }
  lines[line] = cleanTaskMarkers(`${m[1]}${m[2]}${m[3]}${next}`);
  return lines.join('\n');
}

/** Abandons the task on `line` (bullet journal: struck out): checked and struck through, it leaves the task views. */
export function abandonTask(markdown: string, line: number): string {
  const lines = markdown.split('\n');
  const m = TASK.exec(lines[line] ?? '');
  if (!m) return markdown;
  const body = m[4].trim();
  lines[line] = `${m[1]}x${m[3]}${isStruck(body) ? body : `~~${body}~~`}`;
  return lines.join('\n');
}

/** Skips this occurrence of a recurring task: its date moves to the next one from today. Other tasks are left as they are. */
export function skipOccurrence(markdown: string, line: number, today = isoDay()): string {
  const m = TASK.exec(markdown.split('\n')[line] ?? '');
  if (!m) return markdown;
  const body = isoDates(m[4]);
  const rule = parseRule(findRecur(body.replace(REMIND, '').replace(DONE_ON, ''))?.rule ?? '');
  if (!rule) return markdown;
  return rescheduleTask(markdown, line, nextDue(rule, DATE.exec(body)?.[1], today));
}

/** Local date as YYYY-MM-DD. */
export function isoDay(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
