// Loaded by the generated service worker (workbox importScripts): share target and reminder clicks.
// Receives what another app shares (Android share sheet): .fit files for the Sport
// view, a link for the reading list, or plain text (an idea) for the Inbox. Keeps them in IndexedDB (see src/share/shared.ts),
// then opens the app, which takes them.
const DB = 'notes-tracker-share';

function save(storeName, items) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 3);
    req.onupgradeneeded = () => {
      for (const s of ['files', 'links', 'texts'])
        if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { autoIncrement: true });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction(storeName, 'readwrite');
      for (const item of items) tx.objectStore(storeName).add(item);
      tx.oncomplete = () => {
        req.result.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

// Apps put the link in `url`, or often inside `text` ("Look at this https://…").
function sharedLink(form) {
  const url = String(form.get('url') || '');
  const text = String(form.get('text') || '');
  const match = /https?:\/\/[^\s<>"]+/i.exec(url) || /https?:\/\/[^\s<>"]+/i.exec(text);
  if (!match) return undefined;
  const title = String(form.get('title') || '').trim() || text.replace(match[0], '').trim();
  return { url: match[0], title: title || undefined };
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') return;
  event.respondWith(
    (async () => {
      // Whatever fails (a form the browser can't read, IndexedDB full), the app opens and says so,
      // rather than the browser's error page.
      try {
        return await receive(event.request);
      } catch {
        return Response.redirect('/?shared=error', 303);
      }
    })(),
  );
});

/** Keeps what was shared for the app to pick up, and sends the app to it. */
async function receive(request) {
  const form = await request.formData();
  const files = form.getAll('file').filter((f) => f instanceof File && f.size > 0);
  if (files.length) {
    await save('files', files);
    return Response.redirect('/?shared=1', 303);
  }
  const link = sharedLink(form);
  if (link) {
    await save('links', [link]);
    return Response.redirect('/?shared=link', 303);
  }
  // Text without a link (a note app, a message, a selection): an idea for the Inbox.
  const text = [form.get('title'), form.get('text')]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join('\n');
  if (text) await save('texts', [text]);
  return Response.redirect('/?shared=text', 303);
}

// A click on a task reminder (see src/tasks/reminders.ts): focus the app and open the note,
// or start the app on it if it is closed.
self.addEventListener('notificationclick', (event) => {
  const noteId = event.notification.data?.noteId;
  event.notification.close();
  if (!noteId) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      // The window in use, if there are several (a tab and the installed app).
      const app = windows.find((w) => w.focused) ?? windows.find((w) => w.visibilityState === 'visible') ?? windows[0];
      if (app) {
        await app.focus();
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Client.postMessage has no targetOrigin
        app.postMessage({ type: 'open-note', noteId });
      } else {
        await self.clients.openWindow(`/?note=${encodeURIComponent(noteId)}`);
      }
    })(),
  );
});

// Reminders with the app closed (see src/tasks/push.ts and worker/push.ts). The push carries no data:
// the server only knows the times. The reminders and their text are in IndexedDB, left there by the app.
const PUSH_DB = 'notes-tracker-push';
const EARLY = 60e3;
const LATE = 2 * 3600e3;

/** In one transaction: the reminders due now and not shown yet, marked shown; and the last one shown. */
function takeDue(now) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(PUSH_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('reminders', { keyPath: 'id' });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('reminders', 'readwrite');
      const store = tx.objectStore('reminders');
      const due = [];
      let last;
      const all = store.getAll();
      all.onsuccess = () => {
        for (const r of all.result) {
          if (r.at > now + EARLY) continue;
          if (!r.shown && r.at >= now - LATE) {
            due.push(r);
            store.put({ ...r, shown: true });
          } else if (r.shown && (!last || r.at > last.at)) last = r;
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve({ due, last });
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

const showReminder = (r, extra = {}) =>
  self.registration.showNotification(r.title, {
    body: r.body,
    tag: r.tag,
    icon: '/icon-192.png',
    badge: '/badge-96.png',
    data: { noteId: r.noteId },
    ...extra,
  });

self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      const { due, last } = await takeDue(Date.now()).catch(() => ({ due: [] }));
      if (due.length) return Promise.all(due.map((r) => showReminder(r)));
      // Nothing new (the open app rang first, or the task changed meanwhile). Browsers want a
      // notification for every push (Safari stops the pushes otherwise), unless the app is in front:
      // the last reminder is shown again, silently, in place of itself.
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      if (windows.some((w) => w.focused)) return;
      if (last) return showReminder(last, { silent: true });
      await self.registration.showNotification('Rappels à jour', {
        tag: 'nt-push',
        silent: true,
        icon: '/icon-192.png',
        badge: '/badge-96.png',
      });
    })(),
  );
});
