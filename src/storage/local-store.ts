import { ensureMd, type Config, type NoteMeta, type NoteStore } from './types';

/**
 * Notes kept in the browser (IndexedDB). Used when not signed in to Google,
 * so the app is usable offline and during development.
 */
interface Row extends NoteMeta {
  content: string;
}

const DB = 'notes-tracker';
const STORE = 'notes';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const meta = ({ id, name, modified }: Row): NoteMeta => ({ id, name, modified });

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

  async create(name: string, content: string) {
    const row: Row = { id: crypto.randomUUID(), name: ensureMd(name), modified: new Date().toISOString(), content };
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

  async getConfig(): Promise<Config> {
    return JSON.parse(localStorage.getItem('nt.config') ?? '{}');
  }

  async setConfig(config: Config) {
    localStorage.setItem('nt.config', JSON.stringify(config));
  }
}
