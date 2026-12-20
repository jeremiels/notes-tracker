import { DAY, frDay, toIsoDay } from '../dates';
import { frontmatter, getProps, getTemplateId } from '../notes/frontmatter';
import type { Space } from '../notes/spaces';
import { parseTasks, type Task } from '../tasks/parse';
import { DAILY_FOLDER } from './daily';

/**
 * The monthly log (bullet journal): one note per month and per space, in the `Journal` folder,
 * named after the month (`Décembre 2026`, `Décembre 2026 pro`). It is found by its front matter
 * (`modele: mois` and `mois: 2026-12`), so it can be renamed, moved or written in Obsidian.
 *
 *   ---
 *   modele: mois
 *   mois: 2026-12
 *   ---
 *   ## Objectifs
 *
 *   - [ ] Lire deux livres
 *
 *   ## Tâches
 *
 *   - [ ] Renouveler le passeport
 *
 *   ## Calendrier
 *
 *   - 05-12-2026 Dîner chez Paul
 *
 * Goals are checkboxes too, but they are not tasks: they stay out of the task views.
 * The calendar keeps one line per day that has something written, the day in French.
 */
export const MONTH_TEMPLATE = 'mois';
export const MONTH_FOLDER = DAILY_FOLDER;

export type Section = 'goals' | 'tasks' | 'calendar';
const HEADINGS: Record<Section, string> = { goals: 'Objectifs', tasks: 'Tâches', calendar: 'Calendrier' };
const ORDER: Section[] = ['goals', 'tasks', 'calendar'];

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

/** « décembre 2026 » for "2026-12". */
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;

/** File title of a new monthly log: « Décembre 2026 », with « pro » in the pro space. */
export function monthName(ym: string, space: Space): string {
  const label = monthLabel(ym);
  const name = label[0].toUpperCase() + label.slice(1);
  return space === 'pro' ? `${name} pro` : name;
}

/** Markdown of a new monthly log: its properties and the three empty sections. */
export function monthBody(ym: string, space: Space): string {
  return (
    frontmatter([['modele', MONTH_TEMPLATE], ['mois', ym], ...(space === 'pro' ? [['espace', 'pro'] as [string, string]] : [])]) +
    ORDER.map((s) => `## ${HEADINGS[s]}\n\n`).join('')
  );
}

/** The month ("2026-12") of a monthly log, undefined for any other note. */
export function logMonth(md: string): string | undefined {
  if (getTemplateId(md) !== MONTH_TEMPLATE) return undefined;
  const m = getProps(md).get('mois');
  return typeof m === 'string' && /^\d{4}-\d{2}$/.test(m.trim()) ? m.trim() : undefined;
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Line range [start, end) of a section's content (after its heading), or undefined when there is no such heading. */
function sectionRange(lines: string[], section: Section): { start: number; end: number } | undefined {
  const at = lines.findIndex((l) => {
    const h = HEADING.exec(l);
    return h && norm(h[2]) === norm(HEADINGS[section]);
  });
  if (at < 0) return undefined;
  const level = HEADING.exec(lines[at])![1].length;
  let end = at + 1;
  while (end < lines.length) {
    const h = HEADING.exec(lines[end]);
    if (h && h[1].length <= level) break;
    end++;
  }
  return { start: at + 1, end };
}

/** Lines of the section (0-based numbers in the whole note). */
export function sectionLines(md: string, section: Section): Set<number> {
  const r = sectionRange(md.split('\n'), section);
  return new Set(r ? Array.from({ length: r.end - r.start }, (_, i) => r.start + i) : []);
}

export interface MonthLog {
  goals: Task[];
  tasks: Task[];
  /** Text written on each day of the calendar, by ISO day. */
  days: Map<string, string>;
}

const DAY_LINE = new RegExp(String.raw`^\s*[-*+]\s+(${DAY})(?:\s+(.*))?$`);

/** Goals, tasks and calendar lines of a monthly log. */
export function parseMonth(noteId: string, noteName: string, md: string): MonthLog {
  const all = parseTasks(noteId, noteName, md);
  const goals = sectionLines(md, 'goals');
  const tasks = sectionLines(md, 'tasks');
  const days = new Map<string, string>();
  const lines = md.split('\n');
  for (const n of sectionLines(md, 'calendar')) {
    const m = DAY_LINE.exec(lines[n]);
    if (m && m[2]?.trim()) days.set(toIsoDay(m[1]), m[2].trim());
  }
  return { goals: all.filter((t) => goals.has(t.line)), tasks: all.filter((t) => tasks.has(t.line)), days };
}

/** Adds the section's heading at its place (goals, tasks, calendar) when the note has none. */
function ensureSection(lines: string[], section: Section): { start: number; end: number } {
  const found = sectionRange(lines, section);
  if (found) return found;
  const after = ORDER.slice(ORDER.indexOf(section) + 1)
    .map((s) => sectionRange(lines, s))
    .find(Boolean);
  // Before the next known section's heading, else at the end.
  let at = after ? after.start - 1 : lines.length;
  if (!after) while (at > 0 && !lines[at - 1].trim()) at--;
  const block = [...(at > 0 && lines[at - 1].trim() && lines[at - 1] !== '---' ? [''] : []), `## ${HEADINGS[section]}`, ''];
  lines.splice(at, 0, ...block);
  return sectionRange(lines, section)!;
}

/**
 * Puts a list line at the end of the section: after its last item, or after a blank line below
 * the heading when the section is empty, with a blank line kept before the next heading.
 */
function insertItem(lines: string[], r: { start: number; end: number }, line: string, at?: number) {
  if (at === undefined) {
    at = r.end;
    while (at > r.start && !lines[at - 1].trim()) at--;
  }
  const add = at === r.start ? ['', line] : [line];
  lines.splice(at, 0, ...add);
  const next = at + add.length;
  if (next >= lines.length || HEADING.test(lines[next])) lines.splice(next, 0, '');
}

/** Appends a checkbox (`- [ ] text`) at the end of the goals or the tasks. */
export function addItem(md: string, section: 'goals' | 'tasks', text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return md;
  const lines = md.split('\n');
  insertItem(lines, ensureSection(lines, section), `- [ ] ${clean}`);
  return lines.join('\n');
}

/** Writes the text of a calendar day (`- 05-12-2026 text`), in day order; empty text takes the line off. */
export function setDayText(md: string, day: string, text: string): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const lines = md.split('\n');
  const r = ensureSection(lines, 'calendar');
  const line = clean ? `- ${frDay(day)} ${clean}` : undefined;
  for (let i = r.start; i < r.end; i++) {
    const m = DAY_LINE.exec(lines[i]);
    if (!m) continue;
    const d = toIsoDay(m[1]);
    if (d === day) {
      if (line) lines[i] = line;
      else lines.splice(i, 1);
      return lines.join('\n');
    }
    if (d > day) {
      if (line) lines.splice(i, 0, line);
      return lines.join('\n');
    }
  }
  if (!line) return md;
  insertItem(lines, r, line);
  return lines.join('\n');
}

/** Takes the given lines off (a month's open tasks once carried over to the next one). */
export function removeLines(md: string, lines: number[]): string {
  const drop = new Set(lines);
  return md
    .split('\n')
    .filter((_, i) => !drop.has(i))
    .join('\n');
}

/** The raw text of the task lines, for carrying them over as they are written (tags and dates kept). */
export function itemTexts(md: string, lines: number[]): string[] {
  const all = md.split('\n');
  return lines.map((n) => /^\s*[-*+]\s+\[[ xX]\]\s+(.*)$/.exec(all[n] ?? '')?.[1].trim() ?? '').filter(Boolean);
}
