import { IdbKv, type Kv } from './offline-store';
import type { NoteMeta } from './types';
import type { IndexEntry } from '../tasks/task-index';

/**
 * What the app showed last time for a storage: the note list, the folders and the index (tasks,
 * word counts, excerpts…). Shown as soon as the app opens, while the storage is read again, so a
 * reload doesn't start from zero. Kept in IndexedDB, next to the offline copy of Drive notes.
 */
export interface Snapshot {
  notes: NoteMeta[];
  folders: string[];
  /** Missing when it was built by another version of the app: its parsing may have changed. */
  index?: [string, IndexEntry][];
}

interface Saved extends Snapshot {
  build: string;
}

/** Changes with every build (see vite.config.ts). */
const BUILD: string = import.meta.env.VITE_BUILD_ID ?? 'dev';

export class Snapshots {
  constructor(
    private kv: Kv = new IdbKv(),
    private build = BUILD,
  ) {}

  private key = (label: string) => `${label}|snapshot`;

  /** The last snapshot of the storage named `label`; undefined when there is none or it can't be read. */
  async load(label: string): Promise<Snapshot | undefined> {
    const saved = await this.kv.get<Saved>(this.key(label)).catch(() => undefined);
    if (!saved) return undefined;
    return { notes: saved.notes, folders: saved.folders, index: saved.build === this.build ? saved.index : undefined };
  }

  async save(label: string, snapshot: Snapshot) {
    await this.kv.set(this.key(label), { ...snapshot, build: this.build } satisfies Saved);
  }
}
