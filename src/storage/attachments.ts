/**
 * Attachments: images pasted, dropped or picked in a note, kept as files in the notes folder's
 * `attachments/` folder, next to the notes (as Obsidian does with an attachment folder), and
 * written in the note as a plain Markdown image: `![](attachments/20261220-143005-photo.png)`.
 * The path is from the notes root; Obsidian finds it too (it falls back on the file name).
 *
 * Each file gets a new name (a timestamp in front), so a path never changes what it points to:
 * a copy kept on the device never goes stale.
 */
export const ATTACHMENTS = 'attachments';

/** Largest file accepted: phone photos fit, a video doesn't. */
export const MAX_ATTACHMENT = 20 * 1024 * 1024;

const EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/svg+xml': 'svg',
  'image/heic': 'heic',
};

const pad = (n: number, w = 2) => String(n).padStart(w, '0');

/** `attachments/20261220-143005-photo.png`: a timestamp, then the file's name in plain letters (or « image »). */
export function attachmentPath(fileName: string, type: string, now = new Date()): string {
  const dot = fileName.lastIndexOf('.');
  const ext = (dot > 0 ? fileName.slice(dot + 1) : (EXT[type] ?? 'bin')).toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
  const base =
    (dot > 0 ? fileName.slice(0, dot) : fileName)
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^\w-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40)
      .toLowerCase() || 'image';
  const stamp =
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-` +
    `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}${pad(now.getMilliseconds(), 3)}`;
  return `${ATTACHMENTS}/${stamp}-${base}.${ext}`;
}

/** Whether a Markdown image source is a file of the notes folder (not a web or data URL). */
export const isAttachment = (src: string) => !/^[a-z][a-z0-9+.-]*:/i.test(src) && !src.startsWith('//');

/** The path from the notes root of an image source as written in Markdown (`attachments/a%20b.png`, `./attachments/…`). */
export function attachmentKey(src: string): string {
  let path = src
    .trim()
    .replace(/^<|>$/g, '')
    .replace(/^\.?\//, '');
  try {
    path = decodeURI(path);
  } catch {
    /* not percent-encoded */
  }
  return path;
}

/** A MIME type from a path, for files read back without one (local folder, zip). */
export function mimeOf(path: string): string {
  const ext = path.slice(path.lastIndexOf('.') + 1).toLowerCase();
  const found = Object.entries(EXT).find(([, e]) => e === ext || (ext === 'jpeg' && e === 'jpg'));
  return found?.[0] ?? 'application/octet-stream';
}
