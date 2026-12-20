/**
 * Automatic backups, on this device, while the app is open (no server, no cloud).
 *
 * - With a backup folder (Chrome/Edge on a computer, File System Access API), a
 *   .zip is written there on its own once the backup is due, and only the last
 *   {@link KEEP} are kept.
 * - Without one (Android, Firefox, Safari, or no folder chosen), the app shows a
 *   reminder when the backup is due, and a tap downloads the .zip.
 *
 * "Due" means the last backup on this device (manual or automatic) is older than
 * the chosen frequency. « Plus tard » hides the reminder until the next day.
 */

export type BackupFrequency = 'daily' | 'weekly' | 'off';

const FREQUENCY = 'nt.backupFrequency';
const SNOOZE = 'nt.backupSnooze';
const DB = 'notes-tracker-backup';

/** Automatic backups kept in the backup folder; older ones are deleted. */
export const KEEP = 10;

const DAY_MS = 24 * 3600e3;
const PERIOD: Record<Exclude<BackupFrequency, 'off'>, number> = { daily: DAY_MS, weekly: 7 * DAY_MS };

export const autoBackupSettings = {
  get frequency(): BackupFrequency {
    const v = localStorage.getItem(FREQUENCY);
    return v === 'daily' || v === 'off' ? v : 'weekly';
  },
  set frequency(v: BackupFrequency) {
    localStorage.setItem(FREQUENCY, v);
  },
  /** Until when the reminder stays hidden (ISO time). */
  get snoozedUntil(): string | undefined {
    return localStorage.getItem(SNOOZE) ?? undefined;
  },
  set snoozedUntil(v: string | undefined) {
    if (v) localStorage.setItem(SNOOZE, v);
    else localStorage.removeItem(SNOOZE);
  },
};

/**
 * Whether a backup is due. A device that never made one is due at once.
 * A few minutes of slack so "every day" doesn't drift later each day.
 */
export function isDue(frequency: BackupFrequency, last: string | undefined, now = new Date()): boolean {
  if (frequency === 'off') return false;
  if (!last) return true;
  const t = Date.parse(last);
  return Number.isNaN(t) || now.getTime() - t >= PERIOD[frequency] - 10 * 60e3;
}

/** Whole days since the last backup, if there was one. */
export function daysSince(last: string | undefined, now = new Date()): number | undefined {
  if (!last) return undefined;
  const t = Date.parse(last);
  return Number.isNaN(t) ? undefined : Math.max(0, Math.floor((now.getTime() - t) / DAY_MS));
}

/** "Dernière sauvegarde il y a 9 jours", for the reminder. */
export function reminderText(last: string | undefined, now = new Date()): string {
  const d = daysSince(last, now);
  if (d === undefined) return 'Aucune sauvegarde de tes notes sur cet appareil.';
  if (d === 0) return 'Sauvegarde de tes notes à faire.';
  return `Dernière sauvegarde il y a ${d === 1 ? '1 jour' : `${d} jours`}.`;
}

/** The next morning, for « Plus tard ». */
export const snoozeEnd = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 6).toISOString();

export const snoozed = (now = new Date()) => {
  const until = autoBackupSettings.snoozedUntil;
  return !!until && Date.parse(until) > now.getTime();
};

/** Backup zips of the app, oldest first, beyond the {@link KEEP} newest: the ones to delete. */
export function toPrune(names: string[], keep = KEEP): string[] {
  const order = (n: string) => {
    const m = /^notes-(\d{4}-\d{2}-\d{2})(?: (\d+))?\.zip$/.exec(n);
    return m ? `${m[1]} ${(m[2] ?? '1').padStart(4, '0')}` : undefined;
  };
  const ours = names
    .map((n) => [n, order(n)] as const)
    .filter((e): e is readonly [string, string] => !!e[1])
    .sort((a, b) => (a[1] < b[1] ? -1 : 1))
    .map(([n]) => n);
  return ours.slice(0, Math.max(0, ours.length - keep));
}

// ---- The backup folder (File System Access API) ----

type Dir = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
};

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

export class BackupFolder {
  static get supported() {
    return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
  }

  private constructor(private dir: Dir) {}

  get name() {
    return this.dir.name;
  }

  /** Asks the user to pick the folder (needs a click). */
  static async pick(): Promise<BackupFolder> {
    const dir = (await window.showDirectoryPicker!({ id: 'backups', mode: 'readwrite' })) as Dir;
    await idb('readwrite', (s) => s.put(dir, 'backups'));
    return new BackupFolder(dir);
  }

  /** The chosen folder, if any. `ready` is false when the browser wants a click to allow writing again (after a restart). */
  static async load(): Promise<{ folder: BackupFolder; ready: boolean } | undefined> {
    if (!BackupFolder.supported) return undefined;
    const dir = await idb<Dir | undefined>('readonly', (s) => s.get('backups')).catch(() => undefined);
    if (!dir) return undefined;
    return { folder: new BackupFolder(dir), ready: (await dir.queryPermission({ mode: 'readwrite' })) === 'granted' };
  }

  static async forget() {
    await idb('readwrite', (s) => s.delete('backups'));
  }

  /** Asks again for write access (needs a click). */
  async allow(): Promise<boolean> {
    return (await this.dir.requestPermission({ mode: 'readwrite' })) === 'granted';
  }

  /** Writes `name`.zip (adds " 2", " 3"… if one already exists that day), then deletes the oldest beyond {@link KEEP}. */
  async write(name: string, data: Uint8Array): Promise<string> {
    const existing = new Set<string>();
    for await (const h of this.dir.values()) if (h.kind === 'file') existing.add(h.name);
    let file = `${name}.zip`;
    for (let i = 2; existing.has(file); i++) file = `${name} ${i}.zip`;
    const handle = await this.dir.getFileHandle(file, { create: true });
    const w = await handle.createWritable();
    await w.write(data as Uint8Array<ArrayBuffer>);
    await w.close();
    existing.add(file);
    for (const old of toPrune([...existing])) await this.dir.removeEntry(old).catch(() => {});
    return file;
  }
}
