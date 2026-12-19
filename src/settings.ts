/** Per-device settings. Cloud features are off unless the user turns them on. */
export type StorageMode = 'browser' | 'folder' | 'drive';

const STORAGE = 'nt.storage';
const CALENDAR = 'nt.calendar';

export const settings = {
  get storage(): StorageMode {
    const v = localStorage.getItem(STORAGE);
    return v === 'folder' || v === 'drive' ? v : 'browser';
  },
  set storage(v: StorageMode) {
    localStorage.setItem(STORAGE, v);
  },
  get calendar(): boolean {
    return localStorage.getItem(CALENDAR) === '1';
  },
  set calendar(v: boolean) {
    localStorage.setItem(CALENDAR, v ? '1' : '0');
  },
};
