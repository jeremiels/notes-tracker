/**
 * Reminders with the app closed (Web Push, see worker/push.ts).
 *
 * The app keeps the coming reminders on the device, in IndexedDB, with their text; the server only
 * gets their times. At a reminder's time, the server sends an empty push, and the service worker
 * (public/share-target-sw.js) shows the reminders that are due from this list.
 *
 * A reminder is shown once, by whichever comes first: the page's timer (app open) or the push.
 * The check-and-mark is one IndexedDB transaction, so the two never both show it.
 */
const DB = 'notes-tracker-push';
const STORE = 'reminders';
/** The list last sent to the server, to send it again only when it changes. */
const SENT = 'nt.pushSent';

/** One reminder as the service worker reads it. */
export interface Planned {
  /** Task key + time: a task moved to another time is another reminder. */
  id: string;
  at: number;
  title: string;
  body: string;
  /** Notification tag: the task's key (one notification per task). */
  tag: string;
  noteId: string;
  shown?: boolean;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore, done: (v: T) => void) => void): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    let value: T;
    fn(tx.objectStore(STORE), (v) => (value = v));
    tx.oncomplete = () => {
      db.close();
      resolve(value);
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

/** Replaces the list, keeping which ones were shown already (and those shown in the last day: the worker's late fallback). */
export function savePlanned(list: Planned[], now = Date.now()): Promise<void> {
  return withStore<void>('readwrite', (s) => {
    const req = s.getAll();
    req.onsuccess = () => {
      const old = new Map((req.result as Planned[]).map((p) => [p.id, p]));
      s.clear();
      for (const p of list) s.put({ ...p, shown: old.get(p.id)?.shown ?? false });
      for (const p of old.values()) if (p.shown && p.at > now - 864e5 && !list.some((q) => q.id === p.id)) s.put(p);
    };
  });
}

/** Marks the reminder shown; false if it already was (by the service worker, or another tab). */
export function claim(id: string): Promise<boolean> {
  return withStore<boolean>('readwrite', (s, done) => {
    const req = s.get(id);
    req.onsuccess = () => {
      const p = req.result as Planned | undefined;
      if (p?.shown) return done(false);
      done(true);
      if (p) s.put({ ...p, shown: true });
    };
  });
}

const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sameKey = (a: ArrayBuffer | null, b: Uint8Array) => !!a && new Uint8Array(a).every((x, i) => x === b[i]) && a.byteLength === b.length;

/** The push subscription of this device, and the list of times the server has for it. */
export class PushReminders {
  private sub?: PushSubscription;
  private sending?: Promise<void>;
  /** The list last kept on the device: the index changes on every save, the reminders rarely. */
  private kept?: string;

  static get supported() {
    return typeof window !== 'undefined' && 'PushManager' in window && 'serviceWorker' in navigator;
  }

  /** Whether reminders reach this device with the app closed. */
  get active() {
    return !!this.sub;
  }

  /**
   * Subscribes (notification permission must be granted). False when the server has no push set up,
   * or the browser refuses: the page's timers then ring alone, app open.
   */
  async enable(): Promise<boolean> {
    if (!PushReminders.supported) return false;
    try {
      const res = await fetch('/api/push/key');
      if (!res.ok || !res.headers.get('content-type')?.includes('json')) return false;
      const key = fromB64url(((await res.json()) as { key: string }).key);
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      // Subscribed with an older server key (a new VAPID key): the push service would refuse it.
      if (sub && !sameKey(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe();
        sub = null;
      }
      this.sub = sub ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }));
      return true;
    } catch {
      this.sub = undefined;
      return false;
    }
  }

  /** Unsubscribes, and asks the server to forget the times. */
  async disable() {
    const sub =
      this.sub ?? (PushReminders.supported ? await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null);
    this.sub = undefined;
    this.kept = undefined;
    localStorage.removeItem(SENT);
    await savePlanned([]).catch(() => undefined);
    if (!sub) return;
    await fetch('/api/push', { method: 'DELETE', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined);
    await sub.unsubscribe().catch(() => undefined);
  }

  /** Keeps the list on the device for the service worker, and sends its times when they changed. */
  async plan(list: Planned[]) {
    const kept = JSON.stringify(list);
    if (kept !== this.kept) {
      await savePlanned(list);
      this.kept = kept;
    }
    if (!this.sub) return;
    const endpoint = this.sub.endpoint;
    const times = [...new Set(list.map((p) => p.at))].sort((a, b) => a - b);
    const signature = JSON.stringify([endpoint, times]);
    if (localStorage.getItem(SENT) === signature) return;
    // One request at a time: the last list wins.
    await this.sending;
    this.sending = (async () => {
      const res = await fetch('/api/push', { method: 'PUT', body: JSON.stringify({ endpoint, times }) }).catch(() => undefined);
      if (res?.ok) localStorage.setItem(SENT, signature);
    })();
    await this.sending;
  }
}
