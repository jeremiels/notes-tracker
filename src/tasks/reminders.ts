import { title } from '../storage/types';
import type { Task } from './parse';
import { PushReminders, claim, type Planned } from './push';

/**
 * Task reminders as system notifications.
 * A task rings at its `@rappel` time, else at its own time (`@20-12-2026 16:00`) minus the chosen lead.
 *
 * Two ways to ring, both on: timers in the page (a tab, or the installed PWA in the background), and,
 * when the server has push set up, a Web Push at the reminder's time that wakes the service worker
 * even with the app closed (see push.ts and worker/push.ts). The server only gets the times; the text
 * stays on the device. Whichever comes first shows the reminder, once.
 */
const TIMERS = 24 * 3600e3;
/** How far ahead the server gets the times: the app may stay closed for a while. */
const PUSH_HORIZON = 30 * 864e5;
const MAX_PUSH = 500;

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

/** The reminders of the coming `horizon`, soonest first, as the notification will show them. */
export function planned(tasks: Task[], leadMinutes: number, now = Date.now(), horizon = PUSH_HORIZON): Planned[] {
  const out: Planned[] = [];
  for (const t of tasks) {
    const at = reminderTime(t, leadMinutes);
    if (at === undefined || at <= now || at - now > horizon) continue;
    const body = [t.time ? `À ${t.time}` : '', title(t.noteName)].filter(Boolean).join(' · ');
    out.push({ id: `${t.key}@${at}`, at, title: t.text, body, tag: t.key, noteId: t.noteId });
  }
  return out.sort((a, b) => a.at - b.at).slice(0, MAX_PUSH);
}

export class Reminders {
  private timers = new Map<string, number>();
  private push = new PushReminders();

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

  /** Whether reminders also ring with the app closed (push). */
  get closedApp() {
    return this.push.active;
  }

  /** Subscribes to push, if the server offers it. Returns whether it did. */
  startPush() {
    return Reminders.granted ? this.push.enable() : Promise.resolve(false);
  }

  stopPush() {
    return this.push.disable();
  }

  /** Replaces the timers with those of the coming 24 h, and hands the coming 30 days to push. */
  schedule(tasks: Task[], leadMinutes: number, now = Date.now()) {
    this.clear();
    if (!Reminders.granted) return;
    const list = planned(tasks, leadMinutes, now);
    void this.push.plan(list).catch(() => undefined);
    for (const p of list) {
      if (p.at - now > TIMERS) break;
      this.timers.set(
        p.id,
        window.setTimeout(() => void this.ring(p), p.at - now),
      );
    }
  }

  clear() {
    for (const id of this.timers.values()) clearTimeout(id);
    this.timers.clear();
  }

  private async ring(p: Planned) {
    this.timers.delete(p.id);
    // Already shown by the service worker (the push came first)?
    if (!(await claim(p.id).catch(() => true))) return;
    const options: NotificationOptions = {
      body: p.body,
      tag: p.tag,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: { noteId: p.noteId },
    };
    // Android only shows notifications through the service worker.
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(p.title, options);
    // oxlint-disable-next-line no-new -- the notification shows itself
    else new Notification(p.title, options);
  }
}
