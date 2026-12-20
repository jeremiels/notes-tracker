/**
 * The reading list ("veille") is one Markdown note with a `veille::` line and one
 * item per saved link, newest first. It stays readable in Obsidian:
 *
 *   veille::
 *
 *   - 19-12-2026 [Titre de l'article](https://exemple.com/article)
 *     ![](https://exemple.com/og.jpg)
 *     > Courte description.
 *   - 18-12-2026 https://exemple.com/autre @lu 19-12-2026
 *
 * The date is when the link was saved; `@lu date` marks it read (the older `✅ date` is still read). The image and
 * description lines are optional: a link stays saved without a preview.
 */
import { DAY, frDay, toIsoDay } from '../dates';

export interface Bookmark {
  url: string;
  title?: string;
  image?: string;
  description?: string;
  added: string;
  /** Day it was marked read. */
  read?: string;
}

/** What a preview adds to a saved link. */
export type Preview = Pick<Bookmark, 'title' | 'image' | 'description'>;

const MARK = /^\s*veille::/im;
const ITEM = new RegExp(String.raw`^[-*+]\s+(${DAY})\s+(?:\[((?:\\.|[^\]\\])*)\]\((?:<([^>]+)>|(\S+?))\)|(\S+))(.*)$`);
const READ = new RegExp(String.raw`(?:✅\uFE0F?|@lu)\s*(${DAY})`, 'u');
const IMAGE = /^\s+!\[[^\]]*\]\((?:<([^>]+)>|(\S+))\)\s*$/;
const DESC = /^\s+>\s?(.*)$/;

export const isVeille = (markdown: string) => MARK.test(markdown);

/** Only web links are kept: a pasted `javascript:` or file path is not a link. */
export function cleanUrl(raw: string): string | undefined {
  const s = raw.trim().replace(/^<|>$/g, '');
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : undefined;
  } catch {
    return undefined;
  }
}

/** The first web link in shared or pasted text ("Regarde ça https://…"). */
export function findUrl(text: string): string | undefined {
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+/gi)) {
    const url = cleanUrl(m[0].replace(/[).,;!?»]+$/, ''));
    if (url) return url;
  }
  return undefined;
}

/** Same page, whatever the trailing slash or `#fragment`: used to avoid saving a link twice. */
export function urlKey(url: string): string {
  try {
    const u = new URL(url);
    u.hash = '';
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/$/, '')}${u.search}`.toLowerCase();
  } catch {
    return url.toLowerCase();
  }
}

export const hostname = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
};

const unescape = (s: string) => s.replace(/\\(.)/g, '$1');
const escapeTitle = (s: string) =>
  s
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/([\\[\]])/g, '\\$1');
const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

interface Located {
  item: Bookmark;
  start: number;
  end: number; // exclusive: the item line and its indented lines
}

function locate(markdown: string): Located[] {
  const lines = markdown.split('\n');
  const out: Located[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = ITEM.exec(lines[i]);
    if (!m) continue;
    const url = cleanUrl(m[3] ?? m[4] ?? m[5]);
    if (!url) continue;
    const rest = m[6];
    const item: Bookmark = { url, added: toIsoDay(m[1]) };
    if (m[2] !== undefined && unescape(m[2]).trim()) item.title = unescape(m[2]).trim();
    const read = READ.exec(rest);
    if (read) item.read = toIsoDay(read[1]);
    let j = i + 1;
    for (; j < lines.length; j++) {
      const img = IMAGE.exec(lines[j]);
      const desc = DESC.exec(lines[j]);
      if (img) item.image = cleanUrl(img[1] ?? img[2]) ?? item.image;
      else if (desc) item.description = [item.description, desc[1]].filter(Boolean).join(' ');
      else break;
    }
    out.push({ item, start: i, end: j });
    i = j - 1;
  }
  return out;
}

export function parseVeille(markdown: string): Bookmark[] {
  return locate(markdown).map((l) => l.item);
}

/** A link destination: in `<…>` when it holds parentheses, as CommonMark allows. */
const dest = (url: string) => (/[()]/.test(url) ? `<${url}>` : url);

export function formatItem(b: Bookmark): string[] {
  const link = b.title ? `[${escapeTitle(b.title)}](${dest(b.url)})` : b.url;
  const lines = [`- ${frDay(b.added)} ${link}${b.read ? ` @lu ${frDay(b.read)}` : ''}`];
  if (b.image) lines.push(`  ![](${dest(b.image)})`);
  if (b.description) lines.push(`  > ${oneLine(b.description)}`);
  return lines;
}

export const newVeille = () => 'veille::\n';

/** Saves a link at the top of the list. A link already there moves back to the top, unread. */
export function addBookmark(markdown: string, b: Bookmark): string {
  const existing = locate(markdown).find((l) => urlKey(l.item.url) === urlKey(b.url));
  const merged: Bookmark = existing ? { ...existing.item, ...stripEmpty(b), url: existing.item.url, read: undefined } : b;
  let lines = markdown.replace(/\n+$/, '').split('\n');
  if (existing) lines.splice(existing.start, existing.end - existing.start);
  const first = locate(lines.join('\n'))[0];
  if (first) {
    lines.splice(first.start, 0, ...formatItem(merged));
  } else {
    while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
    lines = [...lines, '', ...formatItem(merged)];
  }
  return `${lines.join('\n')}\n`;
}

const stripEmpty = (p: Partial<Bookmark>) => Object.fromEntries(Object.entries(p).filter(([, v]) => v)) as Partial<Bookmark>;

/** Rewrites one saved link, found by its URL. Unchanged text if it isn't there. */
export function updateBookmark(markdown: string, url: string, change: (b: Bookmark) => Bookmark | undefined): string {
  const at = locate(markdown).find((l) => urlKey(l.item.url) === urlKey(url));
  if (!at) return markdown;
  const next = change(at.item);
  const lines = markdown.split('\n');
  lines.splice(at.start, at.end - at.start, ...(next ? formatItem(next) : []));
  return lines.join('\n');
}

/** Adds what a preview found, keeping a title the user wrote. */
export const withPreview = (markdown: string, url: string, p: Preview) =>
  updateBookmark(markdown, url, (b) => ({
    ...b,
    title: b.title ?? p.title,
    image: p.image ?? b.image,
    description: b.description ?? p.description,
  }));

export const setRead = (markdown: string, url: string, day: string | undefined) =>
  updateBookmark(markdown, url, (b) => ({ ...b, read: day }));

export const removeBookmark = (markdown: string, url: string) => updateBookmark(markdown, url, () => undefined);
