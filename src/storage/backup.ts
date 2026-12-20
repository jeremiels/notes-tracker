import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { ancestors, joinPath, parentPath } from '../notes/folders';
import { cleanName, ensureMd, folderOf, type Config, type NoteStore } from './types';

/**
 * Backup as a .zip of plain Markdown files, folders kept: the same layout as a
 * notes folder (an Obsidian vault), so it can be unzipped and opened anywhere.
 * The shared settings ride along in `.notes-tracker.json`, as in a notes folder.
 */

export const CONFIG_FILE = '.notes-tracker.json';

export interface BackupNote {
  folder: string;
  name: string;
  content: string;
}

export interface Backup {
  notes: BackupNote[];
  /** Every folder, empty ones included. */
  folders: string[];
  config: Config;
}

/** "notes-2026-12-19": the zip's name and its top folder. */
export const backupName = (d = new Date()) =>
  `notes-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Reads every note of the store. */
export async function collect(store: NoteStore): Promise<Backup> {
  const metas = await store.list();
  // A few reads at a time (one by one took a round trip per note on Drive), kept in the list's order.
  const notes: BackupNote[] = [];
  let next = 0;
  const worker = async () => {
    for (let i = next++; i < metas.length; i = next++) {
      const m = metas[i];
      notes[i] = { folder: folderOf(m), name: ensureMd(m.name), content: await store.read(m.id) };
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  return { notes, folders: await store.folders(), config: await store.getConfig() };
}

export function toZip(backup: Backup, root = backupName()): Uint8Array {
  const files: Zippable = {};
  const at = (path: string) => joinPath(root, path);
  for (const f of backup.folders) files[`${at(f)}/`] = new Uint8Array();
  for (const n of backup.notes) {
    let path = at(joinPath(n.folder, n.name));
    // Two notes with the same name in one folder (possible in Drive): keep both.
    for (let i = 2; path in files; i++) path = at(joinPath(n.folder, n.name.replace(/\.md$/i, ` (${i}).md`)));
    files[path] = strToU8(n.content);
  }
  if (Object.keys(backup.config).length) files[at(CONFIG_FILE)] = strToU8(JSON.stringify(backup.config, null, 2));
  return zipSync(files, { level: 6 });
}

const hidden = (path: string) => path.split('/').some((p) => p.startsWith('.') || p === '__MACOSX');

/**
 * Reads a backup zip, or any zip of .md files (an Obsidian vault zipped by hand).
 * A single top folder wrapping everything is dropped. Other files are ignored.
 */
export function fromZip(data: Uint8Array): Backup {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(data);
  } catch {
    throw new Error("Ce fichier n'est pas un .zip lisible");
  }
  const raw = Object.fromEntries(
    Object.entries(entries)
      .map(([p, bytes]) => [p.replace(/\\/g, '/'), bytes] as const)
      .filter(([p]) => !p.startsWith('__MACOSX/')),
  );
  const paths = Object.keys(raw);
  const tops = new Set(paths.map((p) => p.split('/')[0]));
  const strip = tops.size === 1 && paths.every((p) => p.includes('/')) ? `${[...tops][0]}/` : '';

  const notes: BackupNote[] = [];
  const folders = new Set<string>();
  let config: Config = {};
  for (const p of paths) {
    const path = p.slice(strip.length);
    if (!path) continue;
    if (path === CONFIG_FILE) {
      try {
        const c = JSON.parse(strFromU8(raw[p]));
        if (c && typeof c === 'object' && !Array.isArray(c)) config = Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v)]));
      } catch {
        /* a broken settings file is not worth failing the restore */
      }
      continue;
    }
    if (hidden(path)) continue;
    const clean = path.replace(/\/$/, '').split('/').map(cleanName).filter(Boolean).join('/');
    if (path.endsWith('/')) {
      for (const a of ancestors(clean)) folders.add(a);
    } else if (/\.md$/i.test(clean)) {
      const folder = parentPath(clean);
      for (const a of ancestors(folder)) folders.add(a);
      notes.push({ folder, name: clean.slice(folder ? folder.length + 1 : 0), content: strFromU8(raw[p]) });
    }
  }
  if (!notes.length && !folders.size) throw new Error('Aucune note .md dans ce fichier');
  return { notes, folders: [...folders].sort(), config };
}

const key = (folder: string, name: string) => `${folder}/${name}`.toLowerCase();

export interface RestorePlan {
  /** Notes not in the store yet. */
  added: BackupNote[];
  /** Notes with the same folder and name whose text differs: their text is replaced. */
  replaced: (BackupNote & { id: string })[];
  /** Already identical. */
  same: number;
}

/** What a restore would do. Nothing in the store is ever deleted. */
export async function plan(store: NoteStore, backup: Backup): Promise<RestorePlan> {
  const existing = new Map((await store.list()).map((m) => [key(folderOf(m), ensureMd(m.name)), m]));
  const result: RestorePlan = { added: [], replaced: [], same: 0 };
  for (const n of backup.notes) {
    const m = existing.get(key(n.folder, n.name));
    if (!m) result.added.push(n);
    else if ((await store.read(m.id)) === n.content) result.same++;
    else result.replaced.push({ ...n, id: m.id });
  }
  return result;
}

export async function restore(store: NoteStore, backup: Backup, p: RestorePlan, onProgress?: (done: number, total: number) => void) {
  const have = new Set(await store.folders());
  for (const f of backup.folders) if (!have.has(f)) await store.createFolder(f);
  const total = p.added.length + p.replaced.length;
  let done = 0;
  for (const n of p.replaced) {
    await store.write(n.id, n.content);
    onProgress?.(++done, total);
  }
  for (const n of p.added) {
    await store.create(n.name, n.content, n.folder);
    onProgress?.(++done, total);
  }
  // Settings from the backup fill in, the device's current ones win.
  if (Object.keys(backup.config).length) await store.setConfig({ ...backup.config, ...(await store.getConfig()) });
}
