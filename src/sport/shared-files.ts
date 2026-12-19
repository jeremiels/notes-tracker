/** Files received through the PWA share target (see public/share-target-sw.js). */
const DB = 'notes-tracker-share';

/** Returns the shared files and clears them, so they are imported once. */
export function takeSharedFiles(): Promise<File[]> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files', { autoIncrement: true });
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction('files', 'readwrite');
      const store = tx.objectStore('files');
      const all = store.getAll();
      all.onsuccess = () => store.clear();
      tx.oncomplete = () => resolve(all.result as File[]);
      tx.onerror = () => reject(tx.error);
    };
  });
}
