// Loaded by the generated service worker (workbox importScripts).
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
