import { isoDay } from '../tasks/parse';
import { setIcon } from './frontmatter';

/**
 * Note templates offered on an empty note and in the Ctrl+K palette.
 * A template gives the note a default title and a Markdown body; it is plain text,
 * so the note stays an ordinary Markdown file once created.
 */
export interface Template {
  id: string;
  label: string;
  emoji: string;
  /** Short hint shown under the label. */
  hint: string;
  /** Default note title, before de-duplication. */
  name(now: Date): string;
  /** Full Markdown, front matter included ('' for a blank note). */
  body(now: Date): string;
}

/** `19 décembre 2026` */
const longDay = (d: Date) => d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });

/** ISO 8601 week number (weeks start on Monday, week 1 holds the first Thursday). */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  const jan1 = Date.UTC(t.getUTCFullYear(), 0, 1);
  return Math.ceil(((t.getTime() - jan1) / 86400000 + 1) / 7);
}

/** Date of the Sunday ending the week of `d`. */
function sunday(d: Date): Date {
  const s = new Date(d);
  s.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return s;
}

const withIcon = (emoji: string, lines: string[]) => setIcon(lines.join('\n') + '\n', emoji);

export const TEMPLATES: Template[] = [
  {
    id: 'blank',
    label: 'Vierge',
    emoji: '📄',
    hint: 'Une page vide',
    name: () => 'Sans titre',
    body: () => '',
  },
  {
    id: 'meeting',
    label: 'Réunion',
    emoji: '👥',
    hint: 'Ordre du jour, décisions, actions',
    name: (d) => `Réunion ${isoDay(d)}`,
    body: (d) => withIcon('👥', [
      `**Date :** ${longDay(d)}`,
      '',
      '**Participants :** ',
      '',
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
      `- [ ] À faire @${isoDay(d)}`,
    ]),
  },
  {
    id: 'journal',
    label: 'Journal',
    emoji: '📔',
    hint: 'La note du jour',
    name: (d) => isoDay(d),
    body: (d) => withIcon('📔', [
      `*${longDay(d)}*`,
      '',
      '## Priorités du jour',
      '',
      `- [ ] Priorité 1 @${isoDay(d)}`,
      '',
      '## Notes',
      '',
      '- Une idée, un moment',
      '',
      '## Bilan',
      '',
      '> [!tip] Ce qui s’est bien passé',
      '> Une victoire, même petite.',
    ]),
  },
  {
    id: 'project',
    label: 'Projet',
    emoji: '🚀',
    hint: 'Objectif, tâches, ressources',
    name: () => 'Nouveau projet',
    body: (d) => withIcon('🚀', [
      '> [!info] Objectif',
      '> Ce que ce projet doit accomplir, et pour quand.',
      '',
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
    ]),
  },
  {
    id: 'weekly',
    label: 'Revue de la semaine',
    emoji: '🗓️',
    hint: 'Bilan et objectifs de la semaine',
    name: (d) => `Semaine ${isoWeek(d)}`,
    body: (d) => withIcon('🗓️', [
      `*Semaine ${isoWeek(d)}, jusqu’au ${longDay(sunday(d))}*`,
      '',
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
      `- [ ] Objectif 1 @${isoDay(sunday(d))}`,
    ]),
  },
  {
    id: 'reading',
    label: 'Lecture',
    emoji: '📚',
    hint: 'Livre ou article : idées, citations',
    name: () => 'Nouvelle lecture',
    body: () => withIcon('📚', [
      '**Auteur :** ',
      '',
      '**Statut :** à lire',
      '',
      '## En bref',
      '',
      'Le livre en deux phrases.',
      '## Idées clés',
      '',
      '- Idée 1',
      '',
      '## Citations',
      '',
      '> « Une phrase marquante » (p. )',
    ]),
  },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id);

/** `base`, or `base 2`, `base 3`… if that title is taken. */
export function uniqueName(base: string, taken: Set<string>): string {
  let name = base;
  for (let i = 2; taken.has(name); i++) name = `${base} ${i}`;
  return name;
}
