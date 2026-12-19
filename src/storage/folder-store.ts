import { ensureMd, type Config, type NoteMeta, type NoteStore } from './types';

/**
 * Notes as .md files in a folder on this computer (File System Access API,
 * Chrome/Edge on desktop). No cloud involved; the folder can be an Obsidian vault.
 * Ids are paths relative to the folder ("Sport/Course.md"). Sub-folders are read;
 * hidden ones (.obsidian, .trash…) are skipped. Deleted notes go to `.trash/`.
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
    return { id: path, name: f.name, modified: new Date(f.lastModified).toISOString() };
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
    const out: NoteMeta[] = [];
    const walk = async (dir: Dir, prefix: string) => {
      for await (const h of dir.values()) {
        if (h.name.startsWith('.')) continue;
        if (h.kind === 'directory') await walk(h as Dir, `${prefix}${h.name}/`);
        else if (h.name.toLowerCase().endsWith('.md')) {
          const f = await (h as FileSystemFileHandle).getFile();
          out.push({ id: `${prefix}${h.name}`, name: h.name, modified: new Date(f.lastModified).toISOString() });
        }
      }
    };
    await walk(this.dir, '');
    return out;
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

  async create(name: string, content: string) {
    const base = ensureMd(name).replace(/[\\/:*?"<>|]/g, '-');
    let path = base;
    for (let i = 2; await this.exists(path); i++) path = base.replace(/\.md$/i, ` ${i}.md`);
    return this.write(path, content);
  }

  async rename(id: string, name: string) {
    const [dir] = await this.parentOf(id);
    const prefix = id.includes('/') ? id.slice(0, id.lastIndexOf('/') + 1) : '';
    const target = `${prefix}${ensureMd(name).replace(/[\\/:*?"<>|]/g, '-')}`;
    if (target === id) return this.meta(id);
    if (await this.exists(target)) throw new Error('Une note porte déjà ce nom');
    const content = await this.read(id);
    const meta = await this.write(target, content);
    await dir.removeEntry(id.slice(prefix.length));
    return meta;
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
