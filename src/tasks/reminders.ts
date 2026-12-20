import { title } from '../storage/types';
import type { Task } from './parse';

/**
 * Task reminders as system notifications, computed on the device: no server, no cloud.
 * A task rings at its `⏰` time, else at its own time (`@2026-12-20 16:00`) minus the chosen lead.
 * Timers live in the page, so a reminder only rings while the app is open (a tab, or the installed
 * PWA in the background). Without a push server, a closed PWA can't wake up to ring.
 */
const HORIZON = 24 * 3600e3;

/** When the task should ring (ms since epoch), or undefined. Exported for tests. */
export function reminderTime(t: Task, leadMinutes: number): number | undefined {
  if (t.done) return undefined;
  if (t.remind) {
    const date = t.remind.date ?? t.date;
    return date ? new Date(`${date}T${t.remind.time}:00`).getTime() : undefined;
  }
  if (!t.date || !t.time) return undefined;
  return new Date(`${t.date}T${t.time}:00`).getTime() - leadMinutes * 60e3;
}

export class Reminders {
  private timers = new Map<string, number>();

  static get supported() {
    return 'Notification' in window && 'serviceWorker' in navigator;
  }

  static get granted() {
    return Reminders.supported && Notification.permission === 'granted';
  }

  /** Asks for notification permission (from a click). */
  static async ask(): Promise<boolean> {
    if (!Reminders.supported) return false;
    return (await Notification.requestPermission()) === 'granted';
  }

  /** Replaces the timers with those of the tasks ringing within the next 24 h. */
  schedule(tasks: Task[], leadMinutes: number, now = Date.now()) {
    this.clear();
    if (!Reminders.granted) return;
    for (const t of tasks) {
      const at = reminderTime(t, leadMinutes);
      if (at === undefined || at <= now || at - now > HORIZON) continue;
      this.timers.set(
        t.key,
        window.setTimeout(() => void this.ring(t), at - now),
      );
    }
  }

  clear() {
    for (const id of this.timers.values()) clearTimeout(id);
    this.timers.clear();
  }

  private async ring(t: Task) {
    this.timers.delete(t.key);
    const body = [t.time ? `À ${t.time}` : '', title(t.noteName)].filter(Boolean).join(' · ');
    const options: NotificationOptions = { body, tag: t.key, icon: '/icon-192.png', badge: '/badge-96.png', data: { noteId: t.noteId } };
    // Android only shows notifications through the service worker.
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(t.text, options);
    // oxlint-disable-next-line no-new -- the notification shows itself
    else new Notification(t.text, options);
  }
}
