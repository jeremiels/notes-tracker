/**
 * What the PWA share target received (see public/share-target-sw.js): .fit files
 * for the Sport view, links for the reading list. Kept in IndexedDB by the
 * service worker, taken once by the app.
 */
const DB = 'notes-tracker-share';
const VERSION = 2;

export interface SharedLink {
  url: string;
  title?: string;
}

function take<T>(storeName: 'files' | 'links'): Promise<T[]> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      for (const s of ['files', 'links']) if (!req.result.objectStoreNames.contains(s)) req.result.createObjectStore(s, { autoIncrement: true });
    };
    req.onerror = () => reject(req.error);
    req.onsuccess = () => {
      const tx = req.result.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      const all = store.getAll();
      all.onsuccess = () => store.clear();
      tx.oncomplete = () => {
        req.result.close();
        resolve(all.result as T[]);
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

/** Returns the shared files and clears them, so they are imported once. */
export const takeSharedFiles = () => take<File>('files');

/** Returns the shared links and clears them. */
export const takeSharedLinks = () => take<SharedLink>('links');
