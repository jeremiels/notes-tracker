import { frDay } from '../dates';
import { frontmatter, getProps, getTemplateId } from '../notes/frontmatter';
import type { Space } from '../notes/spaces';

/**
 * The daily note: one journal note per day and per space, made from the « Journal » template.
 * It is found by its front matter (`modele: journal` and `date:`), not by its name, so a note
 * renamed or moved elsewhere (or written in Obsidian with the same keys) still counts.
 * New ones go to the `Journal` folder, named after the day in French (`20-12-2026`, `20-12-2026 pro`).
 */
export const DAILY_FOLDER = 'Journal';

/** File title of a new daily note: the day in French, with « pro » in the pro space (titles stay unique for wiki links). */
export const dailyName = (day: string, space: Space) => (space === 'pro' ? `${frDay(day)} pro` : frDay(day));

/** Markdown of a new daily note: the journal's properties and empty sections, no placeholder task.
 * « Journal » holds the rapid log (src/journal/rapid-log.ts). */
export function dailyBody(day: string, space: Space): string {
  return (
    frontmatter([
      ['modele', 'journal'],
      ['date', day],
      ['humeur', ''],
      ...(space === 'pro' ? [['espace', 'pro'] as [string, string]] : []),
    ]) +
    ['## Priorités du jour', '', '- [ ] ', '', '## Journal', '', '', '## Bilan', ''].join('\n') +
    '\n'
  );
}

/** The ISO day of a daily note (journal template with an ISO `date:`), undefined for any other note. */
export function journalDay(md: string): string | undefined {
  if (getTemplateId(md) !== 'journal') return undefined;
  const d = getProps(md).get('date');
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.trim()) ? d.trim() : undefined;
}
