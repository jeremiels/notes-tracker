import { getProps, splitFrontmatter } from './frontmatter';
import { WIKI_LINK } from './links';
import { hasTag, tagKey } from './tags';

/**
 * Full-text search over note contents, done in memory (no server, works offline).
 * Matching ignores case and accents; every word of the query must be in the note (title or text).
 * A `#tag` word keeps only notes with that tag (or a tag starting with it, while typing).
 */

/** A note as the search sees it. */
export interface SearchDoc {
  id: string;
  title: string;
  /** Plain text: Markdown markers dropped, front matter values kept. */
  text: string;
  tags: readonly string[];
  /** `norm(title)` and `norm(text)`, when the caller keeps them (the index folds each note once, not on every keystroke). */
  folded?: { title: string; text: string };
}

export interface SearchHit {
  id: string;
  title: string;
  /** A short passage around the first match. */
  snippet: string;
  /** [start, end) ranges of matched words inside `snippet`. */
  marks: [number, number][];
  /** Whether the title matched every word (shown first). */
  inTitle: boolean;
}

const fold = (c: string) =>
  c
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
/** Lower case without accents, for matching. One pass over the whole string: it runs on every note's text. */
export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Folds text one character at a time, keeping where each folded character came from,
 * so a match in the folded text maps back to the original (for snippets).
 */
function foldWithMap(s: string): { folded: string; from: number[] } {
  let folded = '';
  const from: number[] = [];
  let i = 0;
  for (const ch of s) {
    const f = fold(ch);
    for (let k = 0; k < f.length; k++) from.push(i);
    folded += f;
    i += ch.length;
  }
  from.push(i);
  return { folded, from };
}

/** A note's searchable text: body without Markdown syntax, plus front matter values. */
export function searchText(markdown: string): string {
  const { body } = splitFrontmatter(markdown);
  const props = [...getProps(markdown)].filter(([k]) => k !== 'icon' && k !== 'modele').flatMap(([, v]) => v);
  const lines = body.split('\n').map((l) =>
    l
      .replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+|#{1,6}\s+|>\s*(?:\[![\w-]+\]\s*)?)/, '')
      .replace(/^\s*(```|~~~).*$/, '')
      .replace(WIKI_LINK, (_, t: string, a?: string) => a ?? t)
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|__|~~|`)/g, '')
      .trim(),
  );
  return [...props, ...lines].filter(Boolean).join('\n');
}

/** Splits a query into plain words and `#tag` filters. */
export function parseQuery(query: string): { words: string[]; tags: string[] } {
  const parts = query.trim().split(/\s+/).filter(Boolean);
  return {
    words: parts.filter((p) => !p.startsWith('#')).map(norm),
    tags: parts.filter((p) => p.startsWith('#') && p.length > 1).map(tagKey),
  };
}

const SNIPPET_BEFORE = 30;
const SNIPPET_LENGTH = 110;

/** A passage of `text` around the first match of the words, with the matches marked. */
export function snippet(text: string, words: string[]): { snippet: string; marks: [number, number][] } {
  const flat = text.replace(/\s+/g, ' ');
  const { folded, from } = foldWithMap(flat);
  const firsts = words.map((w) => folded.indexOf(w)).filter((i) => i >= 0);
  const first = firsts.length ? Math.min(...firsts) : 0;
  let start = Math.max(0, from[first] - SNIPPET_BEFORE);
  if (start > 0) {
    const space = flat.indexOf(' ', start);
    if (space >= 0 && space < from[first]) start = space + 1;
  }
  let end = Math.min(flat.length, start + SNIPPET_LENGTH);
  if (end < flat.length) end = flat.lastIndexOf(' ', end) > start ? flat.lastIndexOf(' ', end) : end;
  const pre = start > 0 ? '…' : '';
  const out = `${pre}${flat.slice(start, end)}${end < flat.length ? '…' : ''}`;
  const marks: [number, number][] = [];
  for (const w of words) {
    // oxlint-disable-next-line no-unmodified-loop-condition -- `w` is the empty-word guard, `i` moves
    for (let i = folded.indexOf(w); i >= 0 && w; i = folded.indexOf(w, i + w.length)) {
      const s = from[i];
      const e = from[i + w.length];
      if (s >= start && e <= end) marks.push([s - start + pre.length, e - start + pre.length]);
    }
  }
  marks.sort((a, b) => a[0] - b[0]);
  // Overlapping words (« vel » and « velo ») make one mark.
  const merged = marks.reduce<[number, number][]>((acc, m) => {
    const last = acc[acc.length - 1];
    if (last && m[0] <= last[1]) last[1] = Math.max(last[1], m[1]);
    else acc.push([...m]);
    return acc;
  }, []);
  return { snippet: out, marks: merged };
}

/**
 * Notes holding every word of the query (in title or text) and every `#tag` of it.
 * Notes whose title holds the words come first, then by number of matches.
 */
export function searchNotes(docs: Iterable<SearchDoc>, query: string, limit = 20): SearchHit[] {
  const { words, tags } = parseQuery(query);
  if (!words.length && !tags.length) return [];
  const hits: (SearchHit & { score: number })[] = [];
  for (const d of docs) {
    if (!tags.every((t) => hasTag(d.tags, t) || d.tags.some((k) => tagKey(k).startsWith(t)))) continue;
    const title = d.folded?.title ?? norm(d.title);
    const text = d.folded?.text ?? norm(d.text);
    if (!words.every((w) => title.includes(w) || text.includes(w))) continue;
    const inTitle = words.length > 0 && words.every((w) => title.includes(w));
    let score = 0;
    for (const w of words) for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) score++;
    const inText = words.filter((w) => text.includes(w));
    const s = inText.length ? snippet(d.text, inText) : { snippet: d.text.split('\n')[0] ?? '', marks: [] };
    hits.push({ id: d.id, title: d.title, ...s, inTitle, score });
  }
  return hits
    .sort((a, b) => Number(b.inTitle) - Number(a.inTitle) || b.score - a.score || a.title.localeCompare(b.title))
    .slice(0, limit)
    .map(({ score: _, ...h }) => h);
}
