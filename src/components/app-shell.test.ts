// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { MemoryKv, OfflineStore } from '../storage/offline-store';
import type { NoteMeta, NoteStore } from '../storage/types';
import './app-shell';

/** The parts of the shell that open, edit and save a note. Not put in the page: no launch, no storage of its own. */
interface Shell {
  store: NoteStore;
  notes: NoteMeta[];
  current?: NoteMeta;
  content: string;
  error: string;
  save: string;
  open(note: NoteMeta): Promise<void>;
  onChange(e: CustomEvent<string>): void;
  flush(): Promise<void>;
  renameTo(name: string): Promise<void>;
  reloadNotes(): Promise<boolean>;
  watchStore(store: OfflineStore): OfflineStore;
}

function memoryStore() {
  const files = new Map<string, NoteMeta & { content: string }>();
  let n = 0;
  const failing = new Set<string>();
  const stamp = () => `2026-12-20T10:00:${String(n++).padStart(2, '0')}Z`;
  const meta = (id: string): NoteMeta => {
    const f = files.get(id);
    if (!f) throw new Error('Drive 404');
    return { id, name: f.name, modified: f.modified, folder: '' };
  };
  const put = (id: string, name: string, content: string) => {
    files.set(id, { id, name, content, modified: stamp(), folder: '' });
    return meta(id);
  };
  const store = {
    label: 'mémoire',
    list: async () => [...files.keys()].map(meta),
    folders: async () => [],
    read: async (id: string) => files.get(id)!.content,
    stat: async (id: string) => (files.has(id) ? meta(id) : undefined),
    create: async (name: string, content: string) => put(`n${n}`, name, content),
    write: async (id: string, content: string) => {
      if (failing.has(id)) throw new Error('disque plein');
      // Like a local folder: writing to a path that is gone makes the file.
      return put(id, files.get(id)?.name ?? id, content);
    },
    rename: async (id: string, name: string) => {
      const { content } = files.get(id)!;
      files.delete(id);
      return put(`${name}.md`, `${name}.md`, content);
    },
    getConfig: async () => ({}),
    setConfig: async () => {},
  } as unknown as NoteStore;
  return { store, files, failing, put };
}

async function shellWith(store: NoteStore) {
  const shell = document.createElement('app-shell') as unknown as Shell;
  shell.store = store instanceof OfflineStore ? shell.watchStore(store) : store;
  await shell.reloadNotes();
  return {
    shell,
    note: (id: string) => shell.notes.find((x) => x.id === id)!,
    type: (text: string) => shell.onChange(new CustomEvent('change', { detail: text })),
  };
}

describe('saving a note', () => {
  it('keeps the text of a failed save when another note is opened and edited', async () => {
    const { store, files, failing, put } = memoryStore();
    put('a', 'A.md', 'aaa');
    put('b', 'B.md', 'bbb');
    const { shell, note, type } = await shellWith(store);
    failing.add('a');
    await shell.open(note('a'));
    type('aaa, pas enregistré');
    await shell.flush();
    expect(shell.save).toBe('error');

    await shell.open(note('b'));
    expect(shell.error).toContain('« A » n’est pas enregistrée');
    type('bbb modifié');
    await shell.flush();
    expect(files.get('b')?.content).toBe('bbb modifié');
    expect(shell.save).toBe('saved');

    // Opened again: what was typed shows, not the old text; then it is saved once the storage works.
    await shell.open(note('a'));
    expect(shell.content).toBe('aaa, pas enregistré');
    failing.clear();
    await shell.flush();
    expect(files.get('a')?.content).toBe('aaa, pas enregistré');
  });

  it('saves the typing before a rename that changes the note’s id', async () => {
    const { store, files, put } = memoryStore();
    put('A.md', 'A.md', 'aaa');
    const { shell, note, type } = await shellWith(store);
    await shell.open(note('A.md'));
    type('aaa bbb');
    await shell.renameTo('B');
    await shell.flush();
    expect([...files.values()].map((f) => [f.name, f.content])).toEqual([['B.md', 'aaa bbb']]);
  });

  it('goes on in the copy when the open note was changed on another device', async () => {
    const { store, files, put } = memoryStore();
    put('a', 'A.md', 'base');
    const { shell, note, type } = await shellWith(new OfflineStore(store, new MemoryKv(), () => true));
    await shell.open(note('a'));
    put('a', 'A.md', 'téléphone');
    type('ordinateur');
    await shell.flush();
    await vi.waitFor(() => expect(shell.current?.name).toMatch(/^A \(conflit/));
    type('ordinateur, suite');
    await shell.flush();
    expect(shell.content).toBe('ordinateur, suite');
    expect([...files.values()].map((f) => f.content).sort()).toEqual(['ordinateur, suite', 'téléphone']);
  });

  it('shows the other device’s text in an open note that isn’t being edited', async () => {
    const { store, files, put } = memoryStore();
    put('a', 'A.md', 'base');
    const { shell, note, type } = await shellWith(new OfflineStore(store, new MemoryKv(), () => true));
    await shell.open(note('a'));
    put('a', 'A.md', 'téléphone');
    await shell.reloadNotes();
    expect(shell.content).toBe('téléphone');
    type('téléphone, ordinateur');
    await shell.flush();
    expect([...files.values()].map((f) => f.content)).toEqual(['téléphone, ordinateur']);
  });
});
