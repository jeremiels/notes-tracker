// Loaded by the generated service worker (workbox importScripts): share target and reminder clicks.
// Receives .fit files shared from another app (Android share sheet), keeps them
// in IndexedDB, then opens the app, which imports them in the Sport view.
const DB = 'notes-tracker-share';

function saveFiles(files) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files', { autoIncrement: true });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('files', 'readwrite');
      for (const f of files) tx.objectStore('files').add(f);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    };
  });
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'POST' || url.pathname !== '/share-target') return;
  event.respondWith(
    (async () => {
      const form = await event.request.formData();
      const files = form.getAll('file').filter((f) => f instanceof File);
      await saveFiles(files);
      return Response.redirect('/?shared=1', 303);
    })(),
  );
});

// A click on a task reminder (see src/tasks/reminders.ts): focus the app and open the note,
// or start the app on it if it is closed.
self.addEventListener('notificationclick', (event) => {
  const noteId = event.notification.data?.noteId;
  event.notification.close();
  if (!noteId) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const app = windows[0];
      if (app) {
        await app.focus();
        app.postMessage({ type: 'open-note', noteId });
      } else {
        await self.clients.openWindow(`/?note=${encodeURIComponent(noteId)}`);
      }
    })(),
  );
});
