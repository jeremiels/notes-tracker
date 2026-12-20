const ASKED = 'nt.persistAsked';

/**
 * Asks the browser to keep this site's IndexedDB when the device runs short of space: without it,
 * notes kept in the browser (and Drive changes still waiting to be sent) can be evicted. Chrome
 * answers on its own (yes for an installed app); Firefox may ask the user, so a refusal is asked
 * only once.
 */
export async function persistStorage(
  storage: StorageManager | undefined = navigator.storage,
  memory: Storage = localStorage,
): Promise<boolean> {
  if (!storage?.persist) return false;
  try {
    if (await storage.persisted()) return true;
    if (memory.getItem(ASKED)) return false;
    memory.setItem(ASKED, '1');
    return await storage.persist();
  } catch {
    return false;
  }
}
