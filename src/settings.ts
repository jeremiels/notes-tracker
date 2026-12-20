/** Per-device settings. Cloud features are off unless the user turns them on. */
import type { PreviewMode } from './veille/preview';

export type StorageMode = 'browser' | 'folder' | 'drive';

const STORAGE = 'nt.storage';
const CALENDAR = 'nt.calendar';
const REMINDERS = 'nt.reminders';
const LEAD = 'nt.reminderLead';
const PREVIEWS = 'nt.linkPreviews';
const LAST_BACKUP = 'nt.lastBackup';
const HIDDEN = 'nt.hiddenCollections';
const TASK_TAB = 'nt.taskTab';
const JOURNAL_TAB = 'nt.journalTab';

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
  /** Collections (Habitudes, Sport…) left out of the sidebar on this device. They stay in Ctrl K. */
  get hiddenCollections(): Set<string> {
    try {
      const v: unknown = JSON.parse(localStorage.getItem(HIDDEN) ?? '[]');
      return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  },
  set hiddenCollections(v: Set<string>) {
    localStorage.setItem(HIDDEN, JSON.stringify([...v]));
  },
  /** The « Tâches » tab last shown, reopened from the sidebar. */
  get taskTab(): string {
    return localStorage.getItem(TASK_TAB) ?? 'today';
  },
  set taskTab(v: string) {
    localStorage.setItem(TASK_TAB, v);
  },
  /** The « Journal » tab last shown: the daily note or the month. */
  get journalTab(): 'day' | 'month' {
    return localStorage.getItem(JOURNAL_TAB) === 'month' ? 'month' : 'day';
  },
  set journalTab(v: 'day' | 'month') {
    localStorage.setItem(JOURNAL_TAB, v);
  },
};
