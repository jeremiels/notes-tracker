import { ancestors, baseName, joinPath, parentPath } from '../notes/folders';
import { cleanName, ensureMd, type Config, type NoteMeta, type NoteStore } from './types';
import { ATTACHMENTS, mimeOf } from './attachments';

/**
 * Notes as .md files in a folder on this computer (File System Access API,
 * Chrome/Edge on desktop). No cloud involved; the folder can be an Obsidian vault.
 * Ids are paths relative to the folder ("Sport/Course.md"). Sub-folders are read;
 * hidden ones (.obsidian, .trash…) are skipped. Deleted notes go to `.trash/`.
 * Folders made in the app are real sub-folders, as in Obsidian.
 */
type Dir = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
};
declare global {
  interface Window {
    showDirectoryPicker?: (o?: { id?: string; mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
  }
}

const CONFIG = '.notes-tracker.json';
const DB = 'notes-tracker-folder';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idb<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const req = fn(d.transaction('handles', mode).objectStore('handles'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export class FolderStore implements NoteStore {
  static get supported() {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  }

  readonly label: string;
  private constructor(private dir: Dir) {
    this.label = `Dossier ${dir.name}`;
  }

  /** Asks the user to pick a folder (needs a click). */
  static async pick(): Promise<FolderStore> {
    const dir = (await window.showDirectoryPicker!({ id: 'notes', mode: 'readwrite' })) as Dir;
    await idb('readwrite', (s) => s.put(dir, 'root'));
    return new FolderStore(dir);
  }

  /**
   * Reopens the last folder. Browsers ask again for permission after a restart:
   * `grant` must then be called from a click.
   */
  static async restore(): Promise<{ store?: FolderStore; grant?: () => Promise<FolderStore>; name?: string }> {
    const dir = await idb<Dir | undefined>('readonly', (s) => s.get('root'));
    if (!dir) return {};
    if ((await dir.queryPermission({ mode: 'readwrite' })) === 'granted') return { store: new FolderStore(dir) };
    return {
      name: dir.name,
      grant: async () => {
        if ((await dir.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('Accès au dossier refusé');
        return new FolderStore(dir);
      },
    };
  }

  private async parentOf(path: string, create = false): Promise<[FileSystemDirectoryHandle, string]> {
    const parts = path.split('/');
    const name = parts.pop()!;
    let dir: FileSystemDirectoryHandle = this.dir;
    for (const p of parts) dir = await dir.getDirectoryHandle(p, { create });
    return [dir, name];
  }

  private async file(path: string, create = false) {
    const [dir, name] = await this.parentOf(path, create);
    return dir.getFileHandle(name, { create });
  }

  private async meta(path: string): Promise<NoteMeta> {
    const f = await (await this.file(path)).getFile();
    return { id: path, name: f.name, modified: new Date(f.lastModified).toISOString(), folder: parentPath(path) };
  }

  private async exists(path: string) {
    try {
      await this.file(path);
      return true;
    } catch {
      return false;
    }
  }

  async list() {
    // Files and subfolders are read side by side (one at a time took a round trip per note), in folder order.
    const walk = async (dir: Dir, prefix: string): Promise<NoteMeta[]> => {
      const parts: Promise<NoteMeta[]>[] = [];
      for await (const h of dir.values()) {
        if (h.name.startsWith('.')) continue;
        if (h.kind === 'directory') parts.push(walk(h as Dir, `${prefix}${h.name}/`));
        else if (h.name.toLowerCase().endsWith('.md')) {
          parts.push(
            (h as FileSystemFileHandle)
              .getFile()
              .then((f) => [
                { id: `${prefix}${h.name}`, name: h.name, modified: new Date(f.lastModified).toISOString(), folder: prefix.slice(0, -1) },
              ]),
          );
        }
      }
      return (await Promise.all(parts)).flat();
    };
    return walk(this.dir, '');
  }

  async read(id: string) {
    return (await (await this.file(id)).getFile()).text();
  }

  async write(id: string, content: string) {
    const w = await (await this.file(id, true)).createWritable();
    await w.write(content);
    await w.close();
    return this.meta(id);
  }

  /** A free path for `name` in `folder`: "Note.md", else "Note 2.md"… */
  private async freePath(folder: string, name: string) {
    const base = joinPath(folder, cleanName(ensureMd(name)));
    let path = base;
    for (let i = 2; await this.exists(path); i++) path = base.replace(/\.md$/i, ` ${i}.md`);
    return path;
  }

  async create(name: string, content: string, folder = '') {
    return this.write(await this.freePath(folder, name), content);
  }

  /** Moves a note by copying it, then deleting the old file (no move in the File System Access API). */
  private async relocate(id: string, target: string) {
    if (target === id) return this.meta(id);
    if (await this.exists(target)) throw new Error('Une note porte déjà ce nom à cet endroit');
    const meta = await this.write(target, await this.read(id));
    const [dir, file] = await this.parentOf(id);
    await dir.removeEntry(file);
    return meta;
  }

  async rename(id: string, name: string) {
    return this.relocate(id, joinPath(parentPath(id), cleanName(ensureMd(name))));
  }

  async move(id: string, folder: string) {
    return this.relocate(id, joinPath(folder, baseName(id)));
  }

  private async folderHandle(path: string, create = false): Promise<Dir> {
    let dir = this.dir as FileSystemDirectoryHandle;
    for (const p of ancestors(path).map(baseName)) dir = await dir.getDirectoryHandle(p, { create });
    return dir as Dir;
  }

  async folders() {
    const out: string[] = [];
    const walk = async (dir: Dir, prefix: string) => {
      for await (const h of dir.values()) {
        if (h.kind !== 'directory' || h.name.startsWith('.')) continue;
        // The images folder isn't a folder of notes.
        if (!prefix && h.name === ATTACHMENTS) continue;
        out.push(prefix + h.name);
        await walk(h as Dir, `${prefix}${h.name}/`);
      }
    };
    await walk(this.dir, '');
    return out.sort();
  }

  async createFolder(path: string) {
    await this.folderHandle(path, true);
  }

  /** Copies the whole folder (attachments too) under its new name, then deletes the old one. */
  async renameFolder(path: string, name: string) {
    const to = joinPath(parentPath(path), cleanName(name));
    if (to === path) return;
    const parent = await this.folderHandle(parentPath(path));
    const taken = await parent.getDirectoryHandle(cleanName(name)).then(
      () => true,
      () => false,
    );
    if (taken) throw new Error('Un dossier porte déjà ce nom');
    const copy = async (from: Dir, into: FileSystemDirectoryHandle) => {
      for await (const h of from.values()) {
        if (h.kind === 'directory') await copy(h as Dir, await into.getDirectoryHandle(h.name, { create: true }));
        else {
          const w = await (await into.getFileHandle(h.name, { create: true })).createWritable();
          await w.write(await (h as FileSystemFileHandle).getFile());
          await w.close();
        }
      }
    };
    await copy(await this.folderHandle(path), await parent.getDirectoryHandle(cleanName(name), { create: true }));
    await parent.removeEntry(baseName(path), { recursive: true });
  }

  async removeFolder(path: string) {
    // Without `recursive`, the browser refuses to delete a folder that still holds files.
    await (await this.folderHandle(parentPath(path))).removeEntry(baseName(path)).catch(() => {
      throw new Error('Le dossier n’est pas vide');
    });
  }

  async remove(id: string) {
    const content = await this.read(id);
    const trash = await this.dir.getDirectoryHandle('.trash', { create: true });
    const name = `${Date.now()}-${id.replace(/\//g, '_')}`;
    const w = await (await trash.getFileHandle(name, { create: true })).createWritable();
    await w.write(content);
    await w.close();
    const [dir, file] = await this.parentOf(id);
    await dir.removeEntry(file);
  }

  async writeAttachment(path: string, data: Blob) {
    const w = await (await this.file(path, true)).createWritable();
    await w.write(data);
    await w.close();
  }

  async readAttachment(path: string) {
    try {
      const f = await (await this.file(path)).getFile();
      // A file read from disk has a type from its extension only when the OS knows it.
      return f.type ? f : new Blob([f], { type: mimeOf(path) });
    } catch {
      return undefined;
    }
  }

  async listAttachments() {
    const out: string[] = [];
    try {
      for await (const h of (await this.folderHandle(ATTACHMENTS)).values()) if (h.kind === 'file') out.push(`${ATTACHMENTS}/${h.name}`);
    } catch {
      /* no attachments folder yet */
    }
    return out.sort();
  }

  async getConfig(): Promise<Config> {
    try {
      return JSON.parse(await this.read(CONFIG));
    } catch {
      return {};
    }
  }

  async setConfig(config: Config) {
    await this.write(CONFIG, JSON.stringify(config, null, 2));
  }
}
