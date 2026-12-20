import { frDay, toIsoDay } from '../dates';
import { frontmatter, getProps, getTemplateId, splitFrontmatter } from '../notes/frontmatter';
import { parseTasks, type Task } from '../tasks/parse';

/**
 * A programme: a plan over several weeks (a talk to prepare, a training block, a course),
 * written as an ordinary note so it reads well in Obsidian too.
 *
 *   ---
 *   modele: programme
 *   debut: 2026-12-22
 *   fin: 2027-03-12
 *   objectif: Donner un talk de 35 minutes au DevFest Nantes
 *   ---
 *   ## Phase 1 · Fondations
 *
 *   Installer la routine, mesurer ton point de départ.
 *
 *   ### Semaine 1 (allégée)
 *
 *   - [ ] Regarder « How to Speak »
 *   - [x] Vidéo point zéro
 *
 * Weeks are headings (or bold lines) that start with « Semaine 3 » or « S3 »; their dates come
 * from `debut`: week 1 starts that day, week 2 seven days later, and so on. Phases are headings
 * that start with « Phase », and hold the weeks below them. Anything else in the note (routine,
 * resources, checklists) is left alone, so a plan pasted from a document keeps all its text.
 *
 * A programme's checkboxes are steps, not tasks: they stay out of the task views unless they
 * carry a date (`@15-01-2027`).
 */
export const PROGRAM_TEMPLATE = 'programme';
export const PROGRAM_FOLDER = 'Programmes';

export interface ProgramWeek {
  /** Week number, from 1. */
  n: number;
  /** What the heading says after the number, without dates: « allégée », « Répétition générale ». */
  label: string;
  /** Index of its phase in `Program.phases`, if it sits under one. */
  phase?: number;
  /** ISO days, when the programme has a start date. */
  start?: string;
  end?: string;
  items: Task[];
}

export interface Phase {
  name: string;
  /** The first line of text under the phase heading. */
  goal?: string;
}

export interface Program {
  noteId: string;
  noteName: string;
  /** ISO start day (`debut`). */
  start?: string;
  /** ISO last day: `fin`, else the last day of the last week. */
  end?: string;
  goal?: string;
  phases: Phase[];
  weeks: ProgramWeek[];
}

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const BOLD_LINE = /^\s*(?:\*\*|__)(.+?)(?:\*\*|__)\s*[:.]?\s*$/;
const WEEK = /^(?:S|Sem\.?|Semaine)\s*(\d{1,2})(?![\d])\s*(.*)$/i;
const PHASE = /^Phase\s*(\d+)?\s*[·:.\-–—]?\s*(.*)$/i;
const SEPARATORS = /^[\s·:.\-–—,]+|[\s·:.\-–—,]+$/g;

/** Removes the Markdown emphasis around a heading's words. */
const plain = (s: string) => s.replace(/(\*\*|__|\*|_|`)/g, '').trim();

/** A week heading's words after the number: dates (« 22–28 déc », « 22-12-2026 ») dropped, parentheses opened. */
function weekLabel(rest: string): string {
  const inParens = /\(([^)]*)\)/.exec(rest)?.[1]?.trim();
  if (inParens) return inParens;
  const text = rest
    .replace(/\d{1,2}[-/.]\d{1,2}[-/.]\d{4}/g, '')
    .replace(
      /\b\d{1,2}(?:er)?\s*(?:[–—-]\s*\d{1,2}(?:er)?\s*)?(?:janv|févr?|fev|mars|avr|mai|juin|juil|août|aout|sept?|oct|nov|déc|dec)[a-zéû]*\.?(?:\s*[–—-]\s*\d{1,2}(?:er)?\s*(?:janv|févr?|fev|mars|avr|mai|juin|juil|août|aout|sept?|oct|nov|déc|dec)[a-zéû]*\.?)?/gi,
      '',
    )
    .replace(/\b(?:au|du)\b/gi, ' ')
    .replace(SEPARATORS, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return text;
}

const isoDay = (s: string | string[] | undefined): string | undefined => {
  if (typeof s !== 'string' || !s.trim()) return undefined;
  const d = toIsoDay(s);
  return /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined;
};

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

export const isProgram = (md: string) => getTemplateId(md) === PROGRAM_TEMPLATE;

/** Phases, weeks and steps of a programme note, undefined for any other note. */
export function parseProgram(noteId: string, noteName: string, md: string): Program | undefined {
  if (!isProgram(md)) return undefined;
  const props = getProps(md);
  const start = isoDay(props.get('debut'));
  const goal = typeof props.get('objectif') === 'string' ? (props.get('objectif') as string).trim() || undefined : undefined;
  const lines = md.split('\n');
  const bodyStart = splitFrontmatter(md).front.split('\n').length - 1;
  const tasks = parseTasks(noteId, noteName, md);
  const phases: Phase[] = [];
  const weeks: ProgramWeek[] = [];
  // Line ranges of each week, and heading levels that end a phase or a week.
  const ranges: { week: ProgramWeek; from: number; to: number }[] = [];
  let phaseLevel = 0;
  let phase: number | undefined;
  let open: { week: ProgramWeek; from: number; level: number } | undefined;
  let wantGoal = false;
  const close = (at: number) => {
    if (open) ranges.push({ week: open.week, from: open.from, to: at });
    open = undefined;
  };
  for (let i = bodyStart; i < lines.length; i++) {
    const line = lines[i];
    const h = HEADING.exec(line);
    const bold = h ? undefined : BOLD_LINE.exec(line);
    const text = h ? plain(h[2]) : bold ? plain(bold[1]) : undefined;
    if (text === undefined) {
      if (wantGoal && line.trim() && !/^\s*([-*+]|\d+\.|\|)/.test(line)) {
        const words = plain(line.replace(/^\s*>\s*(\[![^\]]*\]\s*)?/, '')).replace(/^Objectif\s*:\s*/i, '');
        if (words) phases[phases.length - 1].goal = words;
        wantGoal = false;
      }
      continue;
    }
    const level = h ? h[1].length : 7;
    const w = WEEK.exec(text);
    const p = !w && h ? PHASE.exec(text) : null;
    if (w) {
      close(i);
      wantGoal = false;
      const week: ProgramWeek = { n: Number(w[1]), label: weekLabel(w[2]), phase, items: [] };
      weeks.push(week);
      open = { week, from: i + 1, level };
    } else if (p && (p[1] || p[2])) {
      close(i);
      phases.push({ name: plain(p[2]).replace(SEPARATORS, '') || `Phase ${p[1]}` });
      phase = phases.length - 1;
      phaseLevel = level;
      wantGoal = true;
    } else if (h) {
      // Another heading ends the week under way when it is not below it, and the phase likewise.
      if (open && level <= open.level) close(i);
      if (phase !== undefined && level <= phaseLevel) {
        phase = undefined;
        close(i);
      }
      wantGoal = false;
    }
  }
  close(lines.length);
  for (const r of ranges) r.week.items = tasks.filter((t) => t.line >= r.from && t.line < r.to);
  weeks.sort((a, b) => a.n - b.n);
  if (start)
    for (const w of weeks) {
      w.start = addDays(start, (w.n - 1) * 7);
      w.end = addDays(w.start, 6);
    }
  const fin = isoDay(props.get('fin'));
  const last = weeks.at(-1)?.end;
  if (fin) for (const w of weeks) if (w.end && w.end > fin && w.start! <= fin) w.end = fin;
  return { noteId, noteName, start, end: fin ?? last, goal, phases, weeks };
}

/** Lines of the programme's undated checkboxes: steps, kept out of the task views. */
export function stepLines(md: string): Set<number> {
  if (!isProgram(md)) return new Set();
  return new Set(
    parseTasks('', '', md)
      .filter((t) => !t.date)
      .map((t) => t.line),
  );
}

export type Moment =
  | { state: 'before'; days: number; week?: ProgramWeek }
  | { state: 'during'; week?: ProgramWeek }
  | { state: 'after' }
  | { state: 'undated' };

/** Where `today` falls in the programme: before it (in how many days), in a week, or after its end. */
export function momentOf(p: Program, today: string): Moment {
  if (!p.start) return { state: 'undated' };
  if (today < p.start) return { state: 'before', days: daysBetween(today, p.start), week: p.weeks[0] };
  if (p.end && today > p.end) return { state: 'after' };
  const n = Math.floor(daysBetween(p.start, today) / 7) + 1;
  return { state: 'during', week: p.weeks.find((w) => w.n === n) };
}

/** The week a « Cette semaine » view shows: the current one, or the first one before the start. */
export const shownWeek = (p: Program, today: string): ProgramWeek | undefined => {
  const m = momentOf(p, today);
  return m.state === 'before' || m.state === 'during' ? m.week : undefined;
};

/** Ticked steps over all steps, for the whole programme or some weeks. */
export function count(weeks: ProgramWeek[]): { done: number; total: number } {
  const items = weeks.flatMap((w) => w.items);
  return { done: items.filter((t) => t.done).length, total: items.length };
}

/** Number of weeks of the programme: the highest week number. */
export const weekCount = (p: Program) => Math.max(0, ...p.weeks.map((w) => w.n));

/** « 22-12-2026 au 28-12-2026 ». */
export const range = (start?: string, end?: string) =>
  start && end ? `${frDay(start)} au ${frDay(end)}` : start ? `à partir du ${frDay(start)}` : '';

export interface NewProgram {
  start: string;
  goal?: string;
  /** A plan pasted from another document; replaces the empty skeleton. */
  pasted?: string;
  weeks?: number;
}

/**
 * Markdown of a new programme: its properties, then the pasted plan, or an empty skeleton of
 * phases and weeks. Properties already in a pasted plan are kept, the app's own ones added.
 */
export function programBody({ start, goal, pasted, weeks = 4 }: NewProgram): string {
  const text = pasted?.replace(/\r\n?/g, '\n').trim();
  if (text) {
    const { front, body } = splitFrontmatter(text);
    const own = front ? getProps(text) : new Map<string, string | string[]>();
    // The plan's own start and goal, when it has them, win over the form's defaults.
    const own1 = (k: string) => (typeof own.get(k) === 'string' && (own.get(k) as string).trim()) || undefined;
    const props: [string, string][] = [
      ['modele', PROGRAM_TEMPLATE],
      ['debut', isoDay(own1('debut')) ?? start],
    ];
    const aim = own1('objectif') ?? goal;
    if (aim) props.push(['objectif', aim]);
    // A first-level title duplicates the note's name: it goes.
    const rest = body.replace(/^\s*#\s+[^\n]*\n+/, '');
    const extra = [...own].filter(([k]) => !props.some(([p]) => p === k)).map(([k, v]) => [k, v] as [string, string | string[]]);
    return frontmatter([...props, ...extra]) + rest.trimEnd() + '\n';
  }
  const lines: string[] = [];
  for (let n = 1; n <= weeks; n++) lines.push(`### Semaine ${n}`, '', '- [ ] Première étape', '');
  return (
    frontmatter([
      ['modele', PROGRAM_TEMPLATE],
      ['debut', start],
      ['fin', ''],
      ['objectif', goal ?? ''],
    ]) +
    ['## Phase 1 · Premiers pas', '', 'Ce que cette phase doit installer.', '', ...lines].join('\n').trimEnd() +
    '\n'
  );
}

/** The title of a pasted plan (its first `# heading`), to name the note. */
export function pastedTitle(pasted: string): string | undefined {
  const m = /^\s*(?:---\n[\s\S]*?\n---\n\s*)?#\s+(.+)$/m.exec(pasted.replace(/\r\n?/g, '\n'));
  return m ? plain(m[1]) : undefined;
}

/** « Semaine 3 sur 12 · Exposition », or how far the start or the end is. */
export function whereText(p: Program, today: string): string {
  const m = momentOf(p, today);
  const total = weekCount(p);
  if (m.state === 'undated') return 'Sans date de début';
  if (m.state === 'after') return `Terminé le ${frDay(p.end!)}`;
  if (m.state === 'before')
    return m.days === 1 ? `Commence demain, le ${frDay(p.start!)}` : `Commence dans ${m.days} jours, le ${frDay(p.start!)}`;
  const phase = m.week?.phase !== undefined ? p.phases[m.week.phase]?.name : undefined;
  return m.week ? `Semaine ${m.week.n} sur ${total}${phase ? ` · ${phase}` : ''}` : 'Semaine sans étape';
}

/** « Semaine 1 · 22-12 au 28-12-2026 · allégée ». */
export function weekTitle(w: ProgramWeek): string {
  const dates = w.start && w.end ? `${frDay(w.start).slice(0, 5)} au ${frDay(w.end)}` : '';
  return [`Semaine ${w.n}`, dates, w.label].filter(Boolean).join(' · ');
}
