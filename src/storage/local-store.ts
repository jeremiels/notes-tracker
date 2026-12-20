import { ancestors, joinPath, parentPath, rebase, within } from '../notes/folders';
import { cleanName, ensureMd, type Config, type NoteMeta, type NoteStore } from './types';

/**
 * Notes kept in the browser (IndexedDB). Used when not signed in to Google,
 * so the app is usable offline and during development.
 */
interface Row extends NoteMeta {
  content: string;
}

const DB = 'notes-tracker';
const STORE = 'notes';
/** Folder paths, kept apart so empty folders survive. */
const FOLDERS = 'nt.folders';

let db: Promise<IDBDatabase> | undefined;

/** One connection for the whole session (opening one per call cost a round trip on every read at launch). */
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => {
      const conn = req.result;
      // Another tab upgrading the database, or the browser closing it: the next call opens a new one.
      conn.onversionchange = () => {
        conn.close();
        db = undefined;
      };
      conn.onclose = () => (db = undefined);
      resolve(conn);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => {
    db = undefined;
    throw e;
  }));
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const meta = ({ id, name, modified, folder }: Row): NoteMeta => ({ id, name, modified, folder: folder ?? '' });

export class LocalStore implements NoteStore {
  readonly label = 'Ce navigateur';

  async list() {
    const rows = await tx<Row[]>('readonly', (s) => s.getAll());
    return rows.map(meta);
  }

  async read(id: string) {
    const row = await tx<Row | undefined>('readonly', (s) => s.get(id));
    return row?.content ?? '';
  }

  async create(name: string, content: string, folder = '') {
    const row: Row = { id: crypto.randomUUID(), name: ensureMd(name), modified: new Date().toISOString(), content, folder };
    await tx('readwrite', (s) => s.put(row));
    return meta(row);
  }

  async write(id: string, content: string) {
    const row = await tx<Row>('readonly', (s) => s.get(id));
    const next = { ...row, content, modified: new Date().toISOString() };
    await tx('readwrite', (s) => s.put(next));
    return meta(next);
  }

  async rename(id: string, name: string) {
    const row = await tx<Row>('readonly', (s) => s.get(id));
    const next = { ...row, name: ensureMd(name), modified: new Date().toISOString() };
    await tx('readwrite', (s) => s.put(next));
    return meta(next);
  }

  async remove(id: string) {
    await tx('readwrite', (s) => s.delete(id));
  }

  private savedFolders(): string[] {
    return JSON.parse(localStorage.getItem(FOLDERS) ?? '[]');
  }

  private saveFolders(paths: string[]) {
    localStorage.setItem(FOLDERS, JSON.stringify([...new Set(paths)].sort()));
  }

  private rows() {
    return tx<Row[]>('readonly', (s) => s.getAll());
  }

  async folders() {
    const fromNotes = (await this.rows()).flatMap((r) => ancestors(r.folder ?? ''));
    return [...new Set([...this.savedFolders(), ...fromNotes])].sort();
  }

  async createFolder(path: string) {
    this.saveFolders([...this.savedFolders(), ...ancestors(path)]);
  }

  async move(id: string, folder: string) {
    const row = await tx<Row>('readonly', (s) => s.get(id));
    const next = { ...row, folder };
    await tx('readwrite', (s) => s.put(next));
    if (folder) await this.createFolder(folder);
    return meta(next);
  }

  async renameFolder(path: string, name: string) {
    const to = joinPath(parentPath(path), cleanName(name));
    if (to === path) return;
    if ((await this.folders()).includes(to)) throw new Error('Un dossier porte déjà ce nom');
    for (const row of await this.rows()) {
      if (row.folder && within(row.folder, path)) await tx('readwrite', (s) => s.put({ ...row, folder: rebase(row.folder!, path, to) }));
    }
    this.saveFolders(this.savedFolders().map((f) => rebase(f, path, to)));
  }

  async removeFolder(path: string) {
    if ((await this.rows()).some((r) => r.folder && within(r.folder, path))) throw new Error('Le dossier contient encore des notes');
    this.saveFolders(this.savedFolders().filter((f) => !within(f, path)));
  }

  async getConfig(): Promise<Config> {
    return JSON.parse(localStorage.getItem('nt.config') ?? '{}');
  }

  async setConfig(config: Config) {
    localStorage.setItem('nt.config', JSON.stringify(config));
  }
}
