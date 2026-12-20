import { describe, expect, it } from 'vitest';
import { persistStorage } from './persist';

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) } as Storage;
};
const storage = (persisted: boolean, grant: boolean) => {
  const calls = { persist: 0 };
  const s = {
    persisted: async () => persisted,
    persist: async () => (calls.persist++, grant),
  } as unknown as StorageManager;
  return { s, calls };
};

describe('persistStorage', () => {
  it('does not ask again when storage is already persistent', async () => {
    const { s, calls } = storage(true, true);
    expect(await persistStorage(s, memory())).toBe(true);
    expect(calls.persist).toBe(0);
  });
  it('asks once, and not again after a refusal', async () => {
    const m = memory();
    const { s, calls } = storage(false, false);
    expect(await persistStorage(s, m)).toBe(false);
    expect(await persistStorage(s, m)).toBe(false);
    expect(calls.persist).toBe(1);
  });
  it('works without the Storage API', async () => {
    expect(await persistStorage(undefined, memory())).toBe(false);
  });
});
