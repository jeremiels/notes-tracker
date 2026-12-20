import { DAY, frDay } from '../dates';

/**
 * Rapid logging, as in a bullet journal: short typed bullets in the daily note.
 * Each kind stays plain Markdown that Obsidian reads as is:
 *   - tâche      `- [ ] Appeler le garage @20-12-2026` (a real task, dated with the note's day)
 *   - événement  `- ○ 14:30 Dentiste`                  (a ring, the bullet journal's event sign)
 *   - note       `- Idée pour la réunion`              (a plain dash)
 * New entries go at the end of the note's « Journal » section (« Notes » in older daily notes).
 */
export type EntryKind = 'task' | 'event' | 'note';

export const KINDS: EntryKind[] = ['task', 'event', 'note'];

/** The ring that marks an event (U+25CB, a plain text sign, not an emoji). */
export const EVENT_MARK = '○';

/** Bullet journal signs typed in front of an entry: `.` or `[]` task, `o` event, `-` note. */
const PREFIX = /^\s*(\[\s?\]|[.•·]|[oO○]|[-–—])\s+/;

/** Reads the kind from a typed sign (`. `, `o `, `- `), else keeps `fallback`. */
export function parseEntry(input: string, fallback: EntryKind): { kind: EntryKind; text: string } {
  const m = PREFIX.exec(input);
  const text = (m ? input.slice(m[0].length) : input).replace(/\s+/g, ' ').trim();
  if (!m) return { kind: fallback, text };
  const sign = m[1];
  const kind: EntryKind = /^[oO○]$/.test(sign) ? 'event' : /^[-–—]$/.test(sign) ? 'note' : 'task';
  return { kind, text };
}

/** The sign a typed entry starts with, if any, to show its kind while typing. */
export const typedKind = (input: string): EntryKind | undefined => (PREFIX.test(input) ? parseEntry(input, 'note').kind : undefined);

const HAS_DATE = new RegExp(String.raw`(?:^|\s)@${DAY}(?!\S)`);

/** The Markdown line of an entry. A task without a date gets the note's day (`day`, ISO). */
export function entryLine(kind: EntryKind, text: string, day: string): string {
  if (kind === 'event') return `- ${EVENT_MARK} ${text}`;
  if (kind === 'note') return `- ${text}`;
  return `- [ ] ${text}${HAS_DATE.test(text) ? '' : ` @${frDay(day)}`}`;
}

/** The kind of a Markdown list line, undefined for other lines. */
export function lineKind(line: string): EntryKind | undefined {
  if (/^\s*[-*+]\s+\[[ xX]\]\s/.test(line)) return 'task';
  if (new RegExp(String.raw`^\s*[-*+]\s+${EVENT_MARK}\s`).test(line)) return 'event';
  if (/^\s*[-*+]\s+\S/.test(line)) return 'note';
  return undefined;
}

const LOG_HEADINGS = ['journal', 'notes'];
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const LIST_LINE = /^(\s*([-*+]|\d+[.)])\s|\s{2,}\S)/;
const EMPTY_BULLET = /^\s*[-*+]\s*$/;

/**
 * Appends `line` at the end of the « Journal » section (or « Notes »), keeping it in the
 * same list as the entries before it. Without such a section, adds « ## Journal » before
 * « ## Bilan », or at the end.
 */
export function appendEntry(markdown: string, line: string): string {
  const lines = markdown.split('\n');
  const start = fmEnd(lines);
  const headings = lines.map((l, i) => (i >= start ? HEADING.exec(l) : null));
  const find = (name: string) => headings.findIndex((h) => h?.[1] === '##' && h[2].toLowerCase() === name);
  let h = -1;
  for (const name of LOG_HEADINGS) if (h < 0) h = find(name);
  if (h < 0) {
    const bilan = find('bilan');
    const at = bilan >= 0 ? bilan : lines.length;
    const before = lines.slice(0, at);
    while (before.length > start && !before[before.length - 1].trim()) before.pop();
    const after = lines.slice(at);
    const section = [...(before.length > start ? [''] : []), '## Journal', '', line];
    return [...before, ...section, ...(after.length ? ['', ...after] : [''])].join('\n');
  }
  let end = headings.findIndex((m, i) => i > h && m !== null && m[1].length <= 2);
  if (end < 0) end = lines.length;
  const body = lines.slice(h + 1, end);
  const trim = () => {
    while (body.length && !body[body.length - 1].trim()) body.pop();
  };
  trim();
  if (body.length && EMPTY_BULLET.test(body[body.length - 1])) body.pop();
  trim();
  const prev = body[body.length - 1];
  body.push(...(prev !== undefined && LIST_LINE.test(prev) ? [line] : ['', line]));
  const after = lines.slice(end);
  return [...lines.slice(0, h + 1), ...body, '', ...after].join('\n');
}

/** Index of the first line after the front matter (0 without one). */
function fmEnd(lines: string[]): number {
  if (lines[0] !== '---') return 0;
  const close = lines.indexOf('---', 1);
  return close < 0 ? 0 : close + 1;
}
