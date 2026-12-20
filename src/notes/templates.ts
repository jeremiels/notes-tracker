import { frDay, isoDay } from '../tasks/parse';
import { frontmatter, type PropValue } from './frontmatter';
import type { IconName } from '../ui/icon';
import { EVENT_STATUSES, EVENT_TEMPLATE, EVENT_TYPES, WISH, eventNote } from '../events/events';
import { PROGRAM_TEMPLATE, programBody } from '../programs/programs';

/**
 * Note templates offered on an empty note and in the Ctrl+K palette.
 * A template gives the note a default title and a Markdown body; it is plain text,
 * so the note stays an ordinary Markdown file once created.
 */
export type FieldType = 'text' | 'date' | 'select' | 'list';

export interface Option {
  value: string;
  /** A CSS color for the option's dot. */
  color: string;
}

/** A property a template asks for, shown as a real input above the note body. */
export interface Field {
  key: string;
  label: string;
  type: FieldType;
  icon: IconName;
  options?: Option[];
  placeholder?: string;
  /** Takes the full width of the property block. */
  wide?: boolean;
}

export interface Template {
  id: string;
  label: string;
  /** Illustration of the template: on its card, and on notes made from it. */
  glyph: IconName;
  /** Card color (CSS). */
  hue: string;
  /** Short hint shown under the label. */
  hint: string;
  fields: Field[];
  /** Default note title, before de-duplication. */
  name(now: Date): string;
  /** Full Markdown, front matter included ('' for a blank note). */
  body(now: Date): string;
}

/** ISO 8601 week number (weeks start on Monday, week 1 holds the first Thursday). */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const jan1 = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - jan1) / 86400000 + 1) / 7);
}

/** Monday (offset 0) or Sunday (offset 6) of the week of `d`. */
function weekDay(d: Date, offset: number): Date {
  const s = new Date(d);
  s.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset);
  return s;
}

const GRAY = 'var(--muted)';
const BLUE = 'var(--accent)';
const PLUM = 'var(--plum)';
const WINE = 'var(--wine)';
const GREEN = 'var(--success)';
const AMBER = 'var(--warning)';
const RED = 'var(--danger)';
const opts = (...o: [string, string][]): Option[] => o.map(([value, color]) => ({ value, color }));

const STATUS = opts(['À démarrer', GRAY], ['En cours', BLUE], ['En pause', AMBER], ['Terminé', GREEN]);
const MOOD = opts(['Super', GREEN], ['Bien', BLUE], ['Moyen', AMBER], ['Difficile', RED]);
const READING = opts(['À lire', GRAY], ['En cours', BLUE], ['Lu', GREEN]);
const MEDIA = opts(['Livre', WINE], ['Article', BLUE], ['Podcast', PLUM], ['Vidéo', AMBER]);

const date = (key: string, label: string): Field => ({ key, label, type: 'date', icon: 'calendar' });

/** Front matter (template id, properties with defaults) followed by the body lines. */
function note(t: { id: string }, props: [string, PropValue][], lines: string[]) {
  return frontmatter([['modele', t.id], ...props]) + lines.join('\n') + '\n';
}

export const TEMPLATES: Template[] = [
  {
    id: 'blank',
    label: 'Vierge',
    glyph: 'file',
    hue: GRAY,
    hint: 'Une page vide',
    fields: [],
    name: () => 'Sans titre',
    body: () => '',
  },
  {
    id: 'meeting',
    label: 'Réunion',
    glyph: 'users',
    hue: BLUE,
    hint: 'Ordre du jour, décisions, actions',
    fields: [
      date('date', 'Date'),
      { key: 'lieu', label: 'Lieu', type: 'text', icon: 'pin', placeholder: 'Salle, visio…' },
      { key: 'participants', label: 'Participants', type: 'list', icon: 'user', placeholder: 'Ajouter un participant', wide: true },
    ],
    name: (d) => `Réunion ${isoDay(d)}`,
    body(d) {
      return note(
        this,
        [
          ['date', isoDay(d)],
          ['lieu', ''],
          ['participants', []],
        ],
        [
          '## Ordre du jour',
          '',
          '1. Premier sujet',
          '',
          '## Notes',
          '',
          '- Point important',
          '',
          '## Décisions',
          '',
          '- Décision prise',
          '',
          '## Actions',
          '',
          `- [ ] À faire @${frDay(isoDay(d))}`,
        ],
      );
    },
  },
  {
    id: 'journal',
    label: 'Journal',
    glyph: 'notebook',
    hue: AMBER,
    hint: 'La note du jour',
    fields: [date('date', 'Date'), { key: 'humeur', label: 'Humeur', type: 'select', icon: 'smile', options: MOOD }],
    name: (d) => frDay(isoDay(d)),
    body(d) {
      return note(
        this,
        [
          ['date', isoDay(d)],
          ['humeur', ''],
        ],
        [
          '## Priorités du jour',
          '',
          `- [ ] Priorité 1 @${frDay(isoDay(d))}`,
          '',
          '## Journal',
          '',
          '- ○ Un rendez-vous, un moment',
          '- Une idée, une pensée',
          '',
          '## Bilan',
          '',
          '> [!tip] Ce qui s’est bien passé',
          '> Une victoire, même petite.',
        ],
      );
    },
  },
  {
    id: 'project',
    label: 'Projet',
    glyph: 'rocket',
    hue: PLUM,
    hint: 'Objectif, tâches, ressources',
    fields: [
      { key: 'statut', label: 'Statut', type: 'select', icon: 'status', options: STATUS },
      date('echeance', 'Échéance'),
      { key: 'objectif', label: 'Objectif', type: 'text', icon: 'target', placeholder: 'Ce que le projet doit accomplir', wide: true },
    ],
    name: () => 'Nouveau projet',
    body(d) {
      return note(
        this,
        [
          ['statut', 'À démarrer'],
          ['echeance', ''],
          ['objectif', ''],
        ],
        [
          '## Contexte',
          '',
          '- Pourquoi ce projet',
          '',
          '## Tâches',
          '',
          '- [ ] Première étape',
          '',
          '## Ressources',
          '',
          '- Liens, documents',
          '',
          '## Journal',
          '',
          `- ${isoDay(d)} Lancement`,
        ],
      );
    },
  },
  {
    id: 'weekly',
    label: 'Revue de la semaine',
    glyph: 'calendar-range',
    hue: GREEN,
    hint: 'Bilan et objectifs de la semaine',
    fields: [date('debut', 'Du'), date('fin', 'Au')],
    name: (d) => `Semaine ${isoWeek(d)}`,
    body(d) {
      return note(
        this,
        [
          ['debut', isoDay(weekDay(d, 0))],
          ['fin', isoDay(weekDay(d, 6))],
        ],
        [
          '## Ce qui s’est bien passé',
          '',
          '- Une réussite',
          '',
          '## À améliorer',
          '',
          '- Une chose à changer',
          '',
          '## Objectifs de la semaine',
          '',
          `- [ ] Objectif 1 @${frDay(isoDay(weekDay(d, 6)))}`,
        ],
      );
    },
  },
  {
    id: 'reading',
    label: 'Lecture',
    glyph: 'book',
    hue: WINE,
    hint: 'Livre ou article : idées, citations',
    fields: [
      { key: 'auteur', label: 'Auteur', type: 'text', icon: 'user', placeholder: 'Nom de l’auteur' },
      { key: 'type', label: 'Type', type: 'select', icon: 'tag', options: MEDIA },
      { key: 'statut', label: 'Statut', type: 'select', icon: 'status', options: READING },
    ],
    name: () => 'Nouvelle lecture',
    body() {
      return note(
        this,
        [
          ['auteur', ''],
          ['type', 'Livre'],
          ['statut', 'À lire'],
        ],
        [
          '## En bref',
          '',
          'Le livre en deux phrases.',
          '',
          '## Idées clés',
          '',
          '- Idée 1',
          '',
          '## Citations',
          '',
          '> « Une phrase marquante » (p. )',
        ],
      );
    },
  },
  {
    id: EVENT_TEMPLATE,
    label: 'Événement',
    glyph: 'ticket',
    hue: PLUM,
    hint: 'Concert, festival, spectacle, expo',
    fields: [
      { key: 'type', label: 'Type', type: 'select', icon: 'tag', options: EVENT_TYPES },
      date('date', 'Date'),
      date('fin', 'Jusqu’au'),
      { key: 'lieu', label: 'Lieu', type: 'text', icon: 'pin', placeholder: 'Salle, ville' },
      { key: 'statut', label: 'Statut', type: 'select', icon: 'status', options: EVENT_STATUSES },
      { key: 'lien', label: 'Lien', type: 'text', icon: 'link', placeholder: 'Billetterie, programme…', wide: true },
    ],
    name: () => 'Nouvel événement',
    body(d) {
      return eventNote({ type: 'Concert', date: isoDay(d), end: '', place: '', status: WISH, link: '' });
    },
  },
  {
    id: PROGRAM_TEMPLATE,
    label: 'Programme',
    glyph: 'milestone',
    hue: GREEN,
    hint: 'Un plan sur plusieurs semaines, par phases',
    fields: [
      date('debut', 'Début'),
      date('fin', 'Fin'),
      { key: 'objectif', label: 'Objectif', type: 'text', icon: 'target', placeholder: 'Ce que le programme doit permettre', wide: true },
    ],
    name: () => 'Nouveau programme',
    body(d) {
      return programBody({ start: isoDay(d) });
    },
  },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/** `base`, or `base 2`, `base 3`… if that title is taken. */
export function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base} ${i}`;
  return name;
}

export type PreviewKind = 'heading' | 'task' | 'bullet' | 'number' | 'quote' | 'text';

/** The first blocks of a template's body, for the miniature on its card. `width` is in %. */
export function previewBlocks(md: string, max = 7): { kind: PreviewKind; width: number }[] {
  const body = md.replace(/^---\n[\s\S]*?\n---\n/, '');
  const blocks: { kind: PreviewKind; width: number }[] = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line || (line.startsWith('>') && blocks.at(-1)?.kind === 'quote')) continue;
    const kind: PreviewKind = line.startsWith('#')
      ? 'heading'
      : /^- \[[ x]\]/.test(line)
        ? 'task'
        : line.startsWith('- ')
          ? 'bullet'
          : /^\d+\. /.test(line)
            ? 'number'
            : line.startsWith('>')
              ? 'quote'
              : 'text';
    const text = line.replace(/^(#+|- \[[ x]\]|-|\d+\.|>)\s*/, '').replace(/\[!\w+\]\s*/, '');
    blocks.push({ kind, width: Math.max(18, Math.min(kind === 'heading' ? 55 : 85, text.length * 3)) });
    if (blocks.length >= max) break;
  }
  return blocks;
}
