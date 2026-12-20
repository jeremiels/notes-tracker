import { describe, expect, it } from 'vitest';
import { MemoryKv } from './offline-store';
import { Snapshots } from './snapshot';
import { TaskIndex } from '../tasks/task-index';
import type { NoteMeta, NoteStore } from './types';

const note: NoteMeta = { id: 'a', name: 'Courses.md', modified: '2026-12-01T10:00:00Z' };
const text = '- [ ] Acheter du pain @2026-12-20\n\nUne liste de courses.';

/** A store that counts reads: what refresh() re-reads after a restore. */
const storeOf = (files: Record<string, string>) => {
  const reads: string[] = [];
  const store = { read: async (id: string) => (reads.push(id), files[id]) } as unknown as NoteStore;
  return { store, reads };
};

describe('Snapshots', () => {
  it('gives back the notes, folders and index it saved, per storage', async () => {
    const kv = new MemoryKv();
    const index = new TaskIndex();
    index.set(note, text);
    await new Snapshots(kv, 'b1').save('Ce navigateur', { notes: [note], folders: ['Maison'], index: index.entries() });

    const snap = await new Snapshots(kv, 'b1').load('Ce navigateur');
    expect(snap?.notes).toEqual([note]);
    expect(snap?.folders).toEqual(['Maison']);
    const restored = new TaskIndex();
    restored.restore(snap!.index!);
    expect(restored.all.map((t) => t.text)).toEqual(['Acheter du pain']);
    expect(await new Snapshots(kv, 'b1').load('Google Drive / Notes')).toBeUndefined();
  });

  it('drops the index built by another version of the app, keeps the note list', async () => {
    const kv = new MemoryKv();
    const index = new TaskIndex();
    index.set(note, text);
    await new Snapshots(kv, 'b1').save('Ce navigateur', { notes: [note], folders: [], index: index.entries() });

    const snap = await new Snapshots(kv, 'b2').load('Ce navigateur');
    expect(snap?.notes).toEqual([note]);
    expect(snap?.index).toBeUndefined();
  });

  it('lets a restored index re-read only the notes changed since', async () => {
    const index = new TaskIndex();
    index.set(note, text);
    const restored = new TaskIndex();
    restored.restore(structuredClone(index.entries()));

    const changed: NoteMeta = { id: 'b', name: 'Idées.md', modified: '2026-12-02T10:00:00Z' };
    const { store, reads } = storeOf({ a: text, b: '- [ ] Écrire' });
    await restored.refresh(store, [note, changed]);
    expect(reads).toEqual(['b']);
    expect(restored.all.map((t) => t.text).sort()).toEqual(['Acheter du pain', 'Écrire']);
  });
});
