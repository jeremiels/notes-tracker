/** Per-device settings. Cloud features are off unless the user turns them on. */
import type { PreviewMode } from './veille/preview';

export type StorageMode = 'browser' | 'folder' | 'drive';

const STORAGE = 'nt.storage';
const CALENDAR = 'nt.calendar';
const REMINDERS = 'nt.reminders';
const LEAD = 'nt.reminderLead';
const PREVIEWS = 'nt.linkPreviews';
const LAST_BACKUP = 'nt.lastBackup';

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
  /** Task reminders as notifications on this device. */
  get reminders(): boolean {
    return localStorage.getItem(REMINDERS) === '1';
  },
  set reminders(v: boolean) {
    localStorage.setItem(REMINDERS, v ? '1' : '0');
  },
  /** Minutes before a task's time that its reminder rings (when it has no ⏰ of its own). */
  get reminderLead(): number {
    return Number(localStorage.getItem(LEAD) ?? 10) || 0;
  },
  set reminderLead(v: number) {
    localStorage.setItem(LEAD, String(v));
  },
  /** Where reading-list link previews come from (see veille/preview.ts). */
  get previews(): PreviewMode {
    const v = localStorage.getItem(PREVIEWS);
    return v === 'off' || v === 'microlink' ? v : 'app';
  },
  set previews(v: PreviewMode) {
    localStorage.setItem(PREVIEWS, v);
  },
  /** When a .zip backup was last downloaded on this device (ISO date), if ever. */
  get lastBackup(): string | undefined {
    return localStorage.getItem(LAST_BACKUP) ?? undefined;
  },
  set lastBackup(v: string | undefined) {
    if (v) localStorage.setItem(LAST_BACKUP, v);
  },
};
