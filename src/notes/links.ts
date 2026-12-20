/**
 * Obsidian-style wiki links: `[[Note]]`, `[[Note|alias]]`, `[[Note#Heading]]`, `[[Folder/Note]]`.
 * A link points to a note by its title (file name without `.md`); a folder prefix is allowed
 * but, as in Obsidian, the last segment is enough to find the note.
 */
export interface WikiLink {
  /** What is between the brackets, before `|`: `Folder/Note#Heading`. */
  target: string;
  alias?: string;
  /** The line the link sits on, without Markdown markers, for backlink previews. */
  context: string;
}

/** `[[target]]` or `[[target|alias]]`, no brackets or line breaks inside. */
export const WIKI_LINK = /\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/g;

/** The key a link target and a note title are compared on: last path segment, no heading or `.md`, lower case. */
export function linkKey(target: string): string {
  return target.split('#')[0].split('/').pop()!.replace(/\.md$/i, '').trim().toLowerCase();
}

/** A line as plain text: list, heading, quote and checkbox markers dropped, links shown as their label. */
function plainLine(line: string): string {
  return line
    .replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,6}\s+|>\s*(?:\[![\w-]+\]\s*)?)/, '')
    .replace(WIKI_LINK, (_, t: string, a?: string) => a ?? t)
    .replace(/[*_`~]/g, '')
    .trim();
}

/** Every wiki link of a note, outside code blocks and inline code. */
export function parseLinks(markdown: string): WikiLink[] {
  const links: WikiLink[] = [];
  let fence = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence || !line.includes('[[')) continue;
    const code = line.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
    for (const m of code.matchAll(WIKI_LINK)) {
      const target = m[1].trim();
      if (target) links.push({ target, alias: m[2]?.trim(), context: plainLine(line) });
    }
  }
  return links;
}

/**
 * Points links aimed at the note titled `from` to `to`, keeping any folder prefix, heading and alias.
 * Used when a note is renamed, like Obsidian does.
 */
export function renameLinks(markdown: string, from: string, to: string): string {
  const key = from.toLowerCase();
  let fence = false;
  return markdown
    .split('\n')
    .map((line) => {
      if (/^\s*(```|~~~)/.test(line)) fence = !fence;
      if (fence) return line;
      return line.replace(WIKI_LINK, (whole, target: string, alias?: string) => {
        if (linkKey(target) !== key) return whole;
        const hash = target.indexOf('#');
        const path = hash < 0 ? target : target.slice(0, hash);
        const slash = path.lastIndexOf('/');
        const renamed = `${path.slice(0, slash + 1)}${to}${hash < 0 ? '' : target.slice(hash)}`;
        return `[[${renamed}${alias === undefined ? '' : `|${alias}`}]]`;
      });
    })
    .join('\n');
}

/** The note a link points to: an exact path match first (`Folder/Note`), else the first note with that title. */
export function resolveLink<T extends { id: string; name: string }>(target: string, notes: readonly T[]): T | undefined {
  const key = linkKey(target);
  const path = target.split('#')[0].replace(/\.md$/i, '').trim().toLowerCase();
  const same = notes.filter((n) => linkKey(n.name) === key);
  return same.find((n) => n.id.replace(/\.md$/i, '').toLowerCase() === path) ?? same[0];
}
