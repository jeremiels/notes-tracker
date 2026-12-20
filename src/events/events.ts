import { frontmatter, getProps, type PropValue } from '../notes/frontmatter';

/**
 * A cultural event (concert, festival, show…) is an ordinary note made from the
 * « Événement » template: its front matter holds the type, dates, place, status
 * and link, and the body is free for notes and memories.
 *
 *   ---
 *   modele: evenement
 *   type: Concert
 *   date: 2027-03-14
 *   fin:
 *   lieu: Zénith, Paris
 *   statut: Billet pris
 *   lien: https://…
 *   ---
 */
export const EVENT_TEMPLATE = 'evenement';

export interface EventOption {
  value: string;
  color: string;
}

const opt = (value: string, color: string): EventOption => ({ value, color });

export const EVENT_TYPES: EventOption[] = [
  opt('Concert', 'var(--plum)'),
  opt('Festival', 'var(--warning)'),
  opt('Spectacle', 'var(--wine)'),
  opt('Expo', 'var(--success)'),
  opt('Cinéma', 'var(--accent)'),
  opt('Autre', 'var(--muted)'),
];

export const WISH = 'Envie';
export const TICKET = 'Billet pris';
export const ATTENDED = "J'y étais";
export const MISSED = 'Raté';

export const EVENT_STATUSES: EventOption[] = [
  opt(WISH, 'var(--muted)'),
  opt(TICKET, 'var(--accent)'),
  opt(ATTENDED, 'var(--success)'),
  opt(MISSED, 'var(--danger)'),
];

export interface CulturalEvent {
  noteId: string;
  noteName: string;
  type: string;
  /** Start day, `AAAA-MM-JJ`, or '' when not set yet. */
  date: string;
  /** Last day of a multi-day event (festival), or ''. */
  end: string;
  place: string;
  status: string;
  link: string;
}

export interface EventFields {
  type: string;
  date: string;
  end: string;
  place: string;
  status: string;
  link: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const text = (v: PropValue | undefined) => (Array.isArray(v) ? v.join(', ') : (v ?? '')).trim();
const day = (v: PropValue | undefined) => (DAY.test(text(v)) ? text(v) : '');

export function parseEvent(noteId: string, noteName: string, markdown: string): CulturalEvent | undefined {
  const p = getProps(markdown);
  if (p.get('modele') !== EVENT_TEMPLATE) return undefined;
  const date = day(p.get('date'));
  const end = day(p.get('fin'));
  return {
    noteId,
    noteName,
    type: text(p.get('type')),
    date,
    end: end && end > date ? end : '',
    place: text(p.get('lieu')),
    status: text(p.get('statut')) || WISH,
    link: text(p.get('lien')),
  };
}

/** The Markdown of a new event note. */
export function eventNote(f: EventFields): string {
  return (
    frontmatter([
      ['modele', EVENT_TEMPLATE],
      ['type', f.type],
      ['date', f.date],
      ['fin', f.end],
      ['lieu', f.place],
      ['statut', f.status],
      ['lien', f.link],
    ]) + ['## Infos pratiques', '', '- Horaires, accès, billets', '', '## Souvenirs', '', '- Moments forts, setlist, photos', ''].join('\n')
  );
}

/** Whether the event is over: its last day is before `today`. Undated events never are. */
export const isPast = (e: CulturalEvent, today: string) => !!e.date && (e.end || e.date) < today;

/** A past event still marked as planned: the page asks whether you went. */
export const needsAnswer = (e: CulturalEvent, today: string) => isPast(e, today) && (e.status === WISH || e.status === TICKET);

/**
 * Upcoming events soonest first (undated ones last), and past events most recent first.
 * An event happening today, or a festival still running, is upcoming.
 */
export function splitEvents(events: CulturalEvent[], today: string): { upcoming: CulturalEvent[]; past: CulturalEvent[] } {
  const upcoming = events
    .filter((e) => !isPast(e, today))
    .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.noteName.localeCompare(b.noteName));
  const past = events.filter((e) => isPast(e, today)).sort((a, b) => b.date.localeCompare(a.date) || a.noteName.localeCompare(b.noteName));
  return { upcoming, past };
}

/** Events grouped by month (`2027-03`), keeping their order; undated ones under ''. */
export function byMonth(events: CulturalEvent[]): [string, CulturalEvent[]][] {
  const groups = new Map<string, CulturalEvent[]>();
  for (const e of events) {
    const k = e.date.slice(0, 7);
    groups.set(k, [...(groups.get(k) ?? []), e]);
  }
  return [...groups];
}

/** A link worth showing as a link: http(s) only. */
export const safeLink = (s: string) => (/^https?:\/\/\S+$/i.test(s) ? s : '');
