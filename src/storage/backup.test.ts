import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { backupName, collect, fromZip, plan, restore, toZip } from './backup';
import type { Config, NoteMeta, NoteStore } from './types';

/** A minimal in-memory store. */
function memoryStore(seed: { name: string; folder?: string; content: string }[] = [], config: Config = {}) {
  let n = 0;
  const rows = new Map<string, NoteMeta & { content: string }>();
  const folders = new Set<string>();
  let cfg = { ...config };
  const put = (name: string, content: string, folder = '') => {
    const row = { id: `n${++n}`, name, folder, modified: '2026-12-19T10:00:00Z', content };
    rows.set(row.id, row);
    return row;
  };
  for (const s of seed) put(s.name, s.content, s.folder);
  const store: NoteStore = {
    label: 'mémoire',
    list: async () => [...rows.values()].map(({ content: _, ...m }) => m),
    read: async (id) => rows.get(id)!.content,
    create: async (name, content, folder) => put(name, content, folder),
    write: async (id, content) => Object.assign(rows.get(id)!, { content }),
    rename: async () => {
      throw new Error('unused');
    },
    remove: async (id) => void rows.delete(id),
    folders: async () => [...new Set([...folders, ...[...rows.values()].map((r) => r.folder!).filter(Boolean)])].sort(),
    createFolder: async (p) => void folders.add(p),
    move: async () => {
      throw new Error('unused');
    },
    renameFolder: async () => {},
    removeFolder: async () => {},
    getConfig: async () => cfg,
    setConfig: async (c) => void (cfg = c),
  };
  return { store, rows };
}

describe('backup', () => {
  it('names the file by date', () => {
    expect(backupName(new Date(2026, 0, 5))).toBe('notes-2026-01-05');
  });

  it('zips notes in their folders, empty folders and settings', async () => {
    const { store } = memoryStore(
      [
        { name: 'Courses.md', content: '# Courses' },
        { name: 'Client.md', folder: 'Projets/Pro', content: 'x' },
      ],
      { goalKmMonth: '200' },
    );
    await store.createFolder('Vide');
    const files = unzipSync(toZip(await collect(store), 'notes'));
    expect(Object.keys(files).sort()).toEqual([
      'notes/.notes-tracker.json',
      'notes/Courses.md',
      'notes/Projets/Pro/',
      'notes/Projets/Pro/Client.md',
      'notes/Vide/',
    ]);
  });

  it('round-trips into an empty store', async () => {
    const { store } = memoryStore(
      [
        { name: 'Été 🌞.md', folder: 'A/B', content: 'accents é à ✓' },
        { name: 'Racine.md', content: 'r' },
      ],
      { goalKmYear: '3000' },
    );
    await store.createFolder('Vide');
    const backup = fromZip(toZip(await collect(store)));
    const target = memoryStore();
    const p = await plan(target.store, backup);
    expect(p.added).toHaveLength(2);
    await restore(target.store, backup, p);
    const copy = await collect(target.store);
    expect(copy.notes.map((n) => [n.folder, n.name, n.content]).sort()).toEqual([
      ['', 'Racine.md', 'r'],
      ['A/B', 'Été 🌞.md', 'accents é à ✓'],
    ]);
    expect(copy.folders).toContain('Vide');
    expect(copy.config).toEqual({ goalKmYear: '3000' });
  });

  it('replaces changed notes, skips identical ones, deletes nothing, keeps current settings', async () => {
    const backup = fromZip(
      toZip({
        notes: [
          { folder: '', name: 'A.md', content: 'new' },
          { folder: '', name: 'B.md', content: 'same' },
        ],
        folders: [],
        config: { k: 'old', other: '1' },
      }),
    );
    const { store, rows } = memoryStore(
      [
        { name: 'a.md', content: 'old' },
        { name: 'B.md', content: 'same' },
        { name: 'Seule.md', content: 's' },
      ],
      { k: 'mine' },
    );
    const p = await plan(store, backup);
    expect([p.added.length, p.replaced.length, p.same]).toEqual([0, 1, 1]);
    await restore(store, backup, p);
    expect([...rows.values()].map((r) => r.content).sort()).toEqual(['new', 's', 'same']);
    expect(await store.getConfig()).toEqual({ k: 'mine', other: '1' });
  });

  it('reads a hand-made zip of a vault, without a wrapping folder, ignoring other files', () => {
    const zip = zipSync({
      'Note.md': strToU8('n'),
      'Dossier/Autre.MD': strToU8('o'),
      '.obsidian/app.json': strToU8('{}'),
      '__MACOSX/._Note.md': strToU8('junk'),
      'image.png': new Uint8Array([1, 2]),
    });
    const b = fromZip(zip);
    expect(b.notes.map((n) => `${n.folder}|${n.name}`).sort()).toEqual(['Dossier|Autre.MD', '|Note.md']);
    expect(b.folders).toEqual(['Dossier']);
  });

  it('rejects a file that is not a zip, or holds no note', () => {
    expect(() => fromZip(strToU8('hello'))).toThrow(/zip/);
    expect(() => fromZip(zipSync({ 'a.png': new Uint8Array([1]) }))).toThrow(/Aucune note/);
  });
});

describe('attachments', () => {
  it('backs up the images of attachments/ and restores those missing', async () => {
    const { store } = memoryStore([{ name: 'Photo.md', content: '![](attachments/20261220-chat.png)' }]);
    const files = new Map<string, Blob>([
      ['attachments/20261220-chat.png', new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' })],
    ]);
    Object.assign(store, {
      listAttachments: async () => [...files.keys()],
      readAttachment: async (p: string) => files.get(p),
      writeAttachment: async (p: string, b: Blob) => void files.set(p, b),
    });
    const zip = toZip(await collect(store), 'notes');
    expect(Object.keys(unzipSync(zip))).toContain('notes/attachments/20261220-chat.png');

    const back = fromZip(zip);
    expect(back.folders).not.toContain('attachments');
    expect(back.files?.map((f) => f.path)).toEqual(['attachments/20261220-chat.png']);

    const { store: empty } = memoryStore();
    const restored = new Map<string, Blob>();
    Object.assign(empty, {
      listAttachments: async () => [...restored.keys()],
      writeAttachment: async (p: string, b: Blob) => void restored.set(p, b),
    });
    await restore(empty, back, await plan(empty, back));
    const png = restored.get('attachments/20261220-chat.png');
    expect(png?.type).toBe('image/png');
    expect([...new Uint8Array(await png!.arrayBuffer())]).toEqual([137, 80, 78, 71]);
  });
});
