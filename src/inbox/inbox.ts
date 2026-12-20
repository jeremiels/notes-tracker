/**
 * The Inbox is one Markdown note with an `inbox::` line and one item per idea
 * captured in a hurry, newest first. It stays readable in Obsidian:
 *
 *   inbox::
 *
 *   - 19-12-2026 19:02 Appeler le garage pour les pneus
 *   - 19-12-2026 08:15 Idée d'article : les carnets de terrain
 *     avec une deuxième ligne, indentée
 *   - [ ] Réserver le train
 *
 * An idea turned into a task leaves the Inbox: it becomes a `- [ ]` line, with
 * its date if one is picked, at the end of the space's « Tâches » note. A `- [ ]`
 * line written in the Inbox by hand is a task too, not an idea.
 */
import { DAY, frDay, toIsoDay } from '../dates';

export interface Idea {
  /** Local date and time it was captured, ISO inside: "2026-12-19 19:02" (written `19-12-2026 19:02`). */
  added: string;
  text: string;
}

const MARK = /^\s*inbox::/im;
const ITEM = new RegExp(String.raw`^[-*+]\s+(${DAY}) (\d{2}:\d{2})\s+(.*)$`);
const MORE = /^ {2,}(\S.*)$/;

export const isInbox = (markdown: string) => MARK.test(markdown);
export const newInbox = () => 'inbox::\n';

/** "2026-12-19 19:02", local time. */
export function stamp(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Trims the text and drops blank lines; empty text is no idea. */
export const cleanIdea = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

const same = (a: Idea, b: Idea) => a.added === b.added && a.text === b.text;

interface Located {
  idea: Idea;
  start: number;
  end: number; // exclusive: the item line and its indented lines
}

function locate(markdown: string): Located[] {
  const lines = markdown.split('\n');
  const out: Located[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = ITEM.exec(lines[i]);
    if (!m) continue;
    const text = [m[3].trim()];
    let j = i + 1;
    for (; j < lines.length; j++) {
      const more = MORE.exec(lines[j]);
      if (!more || /^\s*[-*+]\s/.test(lines[j])) break;
      text.push(more[1].trim());
    }
    const idea = { added: `${toIsoDay(m[1])} ${m[2]}`, text: cleanIdea(text.join('\n')) };
    if (idea.text) out.push({ idea, start: i, end: j });
    i = j - 1;
  }
  return out;
}

export const parseInbox = (markdown: string): Idea[] => locate(markdown).map((l) => l.idea);

export function formatIdea(idea: Idea): string[] {
  const [first, ...rest] = cleanIdea(idea.text).split('\n');
  const [day, time] = idea.added.split(' ');
  return [`- ${frDay(day)} ${time} ${first}`, ...rest.map((l) => `  ${l}`)];
}

/** Adds an idea in date order (newest first): a new one goes on top, an undone removal back in its place. */
export function addIdea(markdown: string, idea: Idea): string {
  idea = { ...idea, text: cleanIdea(idea.text) };
  if (!idea.text) return markdown;
  let lines = markdown.replace(/\n+$/, '').split('\n');
  const items = locate(lines.join('\n'));
  if (items.some((l) => same(l.idea, idea))) return markdown;
  const after = items.find((l) => l.idea.added <= idea.added);
  if (after) {
    lines.splice(after.start, 0, ...formatIdea(idea));
  } else if (items.length) {
    const last = items[items.length - 1];
    lines.splice(last.end, 0, ...formatIdea(idea));
  } else {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    lines = [...lines, '', ...formatIdea(idea)];
  }
  return `${lines.join('\n')}\n`;
}

function replace(markdown: string, idea: Idea, by: string[]): string {
  const at = locate(markdown).find((l) => same(l.idea, idea));
  if (!at) return markdown;
  const lines = markdown.split('\n');
  lines.splice(at.start, at.end - at.start, ...by);
  return lines.join('\n');
}

export const removeIdea = (markdown: string, idea: Idea) => replace(markdown, idea, []);

/**
 * The idea (or a task typed on the « Tâches » page) as an open task line, on one line, with its date
 * (ISO, written in French) if given: `- [ ] text @21-12-2026`. A leading checkbox typed by hand is dropped,
 * and a text that already holds its own date (`@22-12-2026`) keeps it rather than get a second one.
 */
export function taskLine(item: { text: string }, date?: string): string {
  const text = item.text
    .replace(/\s*\n\s*/g, ' ')
    .trim()
    .replace(/^[-*+]\s+\[[ xX]?\]\s*/, '');
  const dated = new RegExp(String.raw`@${DAY}`).test(text);
  return `- [ ] ${text}${date && !dated ? ` @${frDay(date)}` : ''}`;
}

/** A new « Tâches » note: a front matter key keeps it out of the notes list (see task-index.ts). */
export const TASK_DOC = '---\nrole: taches\n---\n';

/** Adds a line at the end of a note (the « Tâches » note), after its last non-empty line. */
export function appendLine(markdown: string, line: string): string {
  const body = markdown.replace(/\s+$/, '');
  return body ? `${body}\n${line}\n` : `${line}\n`;
}

/** A note from an idea: its first line as the title, the rest as the body. */
export function ideaToNote(idea: Idea): { name: string; body: string } {
  const [first, ...rest] = idea.text.split('\n');
  const name = first
    .replace(/\s+:\s+/g, ' – ')
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const short = name.length > 60 ? `${name.slice(0, 60).replace(/\s+\S*$/, '')}…` : name;
  const body = name.length > 60 ? idea.text : rest.join('\n');
  return { name: short || 'Idée', body: body ? `${body}\n` : '' };
}
