/**
 * Dates the user reads and types in Markdown are French, `JJ-MM-AAAA` (21-12-2026); the app
 * works on ISO days (2026-12-21) inside. ISO and `21/12/2026` are read too, for files written
 * before or elsewhere. Front matter dates stay ISO: Obsidian's date properties need it, and the
 * property panel shows them in words.
 */

/** A day as written in a file: French `21-12-2026` (or `21/12/2026`, `21.12.2026`), or ISO. */
export const DAY = String.raw`(?:\d{4}-\d{2}-\d{2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})`;

/** One written day as ISO: 21-12-2026 → 2026-12-21 (an ISO day stays as it is). */
export function toIsoDay(s: string): string {
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s.trim());
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : s.trim();
}

/** Every French date in the text as ISO, for parsing (21-12-2026 → 2026-12-21). */
export const isoDates = (s: string) =>
  s.replace(
    /(^|[^\d])(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})(?!\d)/g,
    (_, pre: string, d: string, m: string, y: string) => `${pre}${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`,
  );

/** An ISO day as written in files: 2026-12-21 → 21-12-2026. */
export const frDay = (iso: string) => iso.replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$3-$2-$1');

/**
 * The ISO dates of a data note (Inbox, Veille, sport tracker) in French: the one that starts a
 * list item (`- 2026-12-21 …`) and the one after `@lu`. Other text, links included, is left as is.
 */
export const frListDates = (md: string) =>
  md
    .replace(/^(\s*[-*+]\s+)(\d{4})-(\d{2})-(\d{2})(?=\s|$)/gm, '$1$4-$3-$2')
    .replace(/(@lu\s+)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, '$1$4-$3-$2');

const formats = new Map<string, Intl.DateTimeFormat>();

/**
 * A French date format, made once per set of options: `toLocaleDateString('fr-FR', options)`
 * builds a new formatter on every call, which adds up on pages that print hundreds of dates.
 */
export function frDate(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = JSON.stringify(options);
  let f = formats.get(key);
  if (!f) formats.set(key, (f = new Intl.DateTimeFormat('fr-FR', options)));
  return f;
}
