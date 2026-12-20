import { getProps, splitFrontmatter } from './frontmatter';

/**
 * Obsidian-style tags: `#projet`, `#sport/vélo` (nested), and the `tags:` front matter list.
 * A tag is `#` then letters, digits, `_`, `-` or `/`, with at least one non-digit (`#2026` is not a tag),
 * at the start of a line or after a space. Tags are case-insensitive: `#Sport` and `#sport` are the same.
 */
export const TAG = /(^|[\s(])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu;

/** The key tags are compared on: lower case, no `#`, no leading or trailing `/`. */
export const tagKey = (tag: string) =>
  tag
    .replace(/^#/, '')
    .replace(/^\/+|\/+$/g, '')
    .toLowerCase();

/** Tags of one line of text, outside inline code. */
export function lineTags(line: string): string[] {
  const code = line.replace(/`[^`]*`/g, (m) => ' '.repeat(m.length));
  return [...code.matchAll(TAG)].map((m) => m[2].replace(/\/+$/, '')).filter(Boolean);
}

/** Every tag of a note, front matter first, each once (first spelling wins), outside code blocks. */
export function parseTags(markdown: string): string[] {
  const { body } = splitFrontmatter(markdown);
  const fm = getProps(markdown);
  const raw = fm.get('tags') ?? fm.get('tag') ?? [];
  const found = (Array.isArray(raw) ? raw : raw.split(/[,\s]+/)).map((t) => t.replace(/^#/, '').trim()).filter(Boolean);
  let fence = false;
  for (const line of body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    else if (!fence && line.includes('#')) found.push(...lineTags(line));
  }
  const seen = new Map<string, string>();
  for (const t of found) if (tagKey(t) && !seen.has(tagKey(t))) seen.set(tagKey(t), t);
  return [...seen.values()];
}

/** Whether a note with these tags is shown under `filter`: same tag, or a nested one (`sport` shows `sport/vélo`). */
export const hasTag = (tags: readonly string[], filter: string) => {
  const f = tagKey(filter);
  return tags.some((t) => {
    const k = tagKey(t);
    return k === f || k.startsWith(`${f}/`);
  });
};

export interface TagCount {
  /** Spelling shown (the first one met). */
  tag: string;
  key: string;
  count: number;
}

/** How many notes use each tag, most used first, then by name. */
export function countTags(byNote: Iterable<readonly string[]>): TagCount[] {
  const counts = new Map<string, TagCount>();
  for (const tags of byNote) {
    for (const tag of tags) {
      const key = tagKey(tag);
      const c = counts.get(key);
      if (c) c.count++;
      else counts.set(key, { tag, key, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}
