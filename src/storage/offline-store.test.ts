import { describe, expect, it } from 'vitest';
import { MemoryKv, OfflineStore, conflictName } from './offline-store';
import type { Config, NoteMeta, NoteStore } from './types';

/** A Drive-like store in memory, that throws like `fetch` does when `net.up` is false. */
function fakeRemote() {
  const net = { up: true };
  const files = new Map<string, NoteMeta & { content: string }>();
  let n = 0;
  let clock = 0;
  const stamp = () => `2026-12-20T10:00:${String(clock++).padStart(2, '0')}Z`;
  const check = () => {
    if (!net.up) throw new TypeError('Failed to fetch');
  };
  const get = (id: string) => {
    const f = files.get(id);
    if (!f) throw new Error('Drive 404: not found');
    return f;
  };
  const meta = ({ content: _c, ...m }: NoteMeta & { content: string }): NoteMeta => ({ ...m });
  let config: Config = {};
  const store: NoteStore = {
    label: 'Google Drive / Notes',
    async list() {
      check();
      return [...files.values()].map(meta);
    },
    async read(id) {
      check();
      return get(id).content;
    },
    async create(name, content, folder = '') {
      check();
      const f = { id: `d${++n}`, name: name.endsWith('.md') ? name : `${name}.md`, modified: stamp(), folder, content };
      files.set(f.id, f);
      return meta(f);
    },
    async write(id, content) {
      check();
      const f = get(id);
      Object.assign(f, { content, modified: stamp() });
      return meta(f);
    },
    async rename(id, name) {
      check();
      const f = get(id);
      Object.assign(f, { name, modified: stamp() });
      return meta(f);
    },
    async remove(id) {
      check();
      get(id);
      files.delete(id);
    },
    async folders() {
      check();
      return [];
    },
    async createFolder() {
      check();
    },
    async move(id, folder) {
      check();
      const f = get(id);
      f.folder = folder;
      return meta(f);
    },
    async renameFolder() {
      check();
    },
    async removeFolder() {
      check();
    },
    async getConfig() {
      check();
      return config;
    },
    async setConfig(c) {
      check();
      config = c;
    },
    async stat(id) {
      check();
      const f = files.get(id);
      return f && meta(f);
    },
  };
  return {
    net,
    files,
    store,
    edit: (id: string, content: string) => Object.assign(get(id), { content, modified: stamp() }),
    config: () => config,
  };
}

function setup() {
  const remote = fakeRemote();
  const kv = new MemoryKv();
  const make = () =>
    new OfflineStore(
      remote.store,
      kv,
      () => remote.net.up,
      () => new Date(2026, 11, 20, 14, 5),
    );
  return { ...remote, kv, make, store: make() };
}

describe('OfflineStore', () => {
  it('writes straight to Drive when online', async () => {
    const { store, files } = setup();
    const note = await store.create('Courses', 'pain');
    await store.write(note.id, 'pain, lait');
    expect(files.get(note.id)?.content).toBe('pain, lait');
    expect(store.status).toMatchObject({ state: 'ok', pending: 0 });
  });

  it('keeps notes readable offline and queues changes, sent in order when back online', async () => {
    const { store, files, net } = setup();
    const note = await store.create('Courses', 'pain');
    await store.list();
    await store.read(note.id);

    net.up = false;
    expect(await store.list()).toHaveLength(1);
    expect(await store.read(note.id)).toBe('pain');
    await store.write(note.id, 'pain, lait');
    await store.write(note.id, 'pain, lait, oeufs');
    const idea = await store.create('Idée', 'une idée');
    await store.write(idea.id, 'une idée, mieux dite');
    await store.rename(idea.id, 'Projet');
    expect(store.status).toMatchObject({ state: 'offline', pending: 2 });
    expect(await store.read(note.id)).toBe('pain, lait, oeufs');
    expect(files.get(note.id)?.content).toBe('pain');

    net.up = true;
    await store.sync();
    expect(store.status).toMatchObject({ state: 'ok', pending: 0 });
    expect(files.get(note.id)?.content).toBe('pain, lait, oeufs');
    const created = [...files.values()].find((f) => f.name === 'Projet.md');
    expect(created?.content).toBe('une idée, mieux dite');
    // The temporary id still works.
    expect(await store.read(idea.id)).toBe('une idée, mieux dite');
    expect((await store.list()).map((n) => n.name).sort()).toEqual(['Courses.md', 'Projet.md']);
  });

  it('keeps the queue when the app is closed offline', async () => {
    const { store, files, net, make } = setup();
    const note = await store.create('Courses', 'pain');
    await store.list();
    net.up = false;
    await store.write(note.id, 'hors ligne');

    const reopened = make();
    expect(await reopened.read(note.id)).toBe('hors ligne');
    net.up = true;
    await reopened.list();
    expect(files.get(note.id)?.content).toBe('hors ligne');
  });

  it('saves a copy instead of overwriting a note changed elsewhere meanwhile', async () => {
    const { store, files, net, edit } = setup();
    const note = await store.create('Courses', 'pain');
    await store.list();
    net.up = false;
    await store.write(note.id, 'version téléphone');
    edit(note.id, 'version ordinateur');

    const synced: unknown[] = [];
    store.addEventListener('synced', (e) => synced.push((e as CustomEvent).detail.conflicts));
    net.up = true;
    await store.sync();
    expect(files.get(note.id)?.content).toBe('version ordinateur');
    const copy = [...files.values()].find((f) => f.name === 'Courses (conflit 20-12-2026 14h05).md');
    expect(copy?.content).toBe('version téléphone');
    expect(synced).toEqual([[{ id: note.id, copy: 'Courses (conflit 20-12-2026 14h05).md', copyId: copy?.id }]]);
    expect(await store.read(note.id)).toBe('version ordinateur');
  });

  it('creates the note again when it was deleted elsewhere meanwhile', async () => {
    const { store, files, net } = setup();
    const note = await store.create('Courses', 'pain');
    await store.list();
    net.up = false;
    await store.write(note.id, 'à garder');
    files.delete(note.id);
    net.up = true;
    await store.sync();
    expect([...files.values()].map((f) => [f.name, f.content])).toEqual([['Courses.md', 'à garder']]);
  });

  it('drops a note created and deleted offline without touching Drive', async () => {
    const { store, files, net } = setup();
    await store.list();
    net.up = false;
    const tmp = await store.create('Brouillon', 'x');
    await store.remove(tmp.id);
    expect(store.status.pending).toBe(0);
    net.up = true;
    await store.sync();
    expect(files.size).toBe(0);
  });

  it('queues moves, deletions and settings', async () => {
    const { store, files, net, config } = setup();
    const a = await store.create('A', 'a');
    const b = await store.create('B', 'b');
    await store.list();
    net.up = false;
    await store.move(a.id, 'Projets');
    await store.remove(b.id);
    await store.setConfig({ goalKmMonth: '100' });
    expect(await store.getConfig()).toEqual({ goalKmMonth: '100' });
    expect(await store.folders()).toEqual(['Projets']);
    await expect(store.renameFolder('Projets', 'Archives')).rejects.toThrow('Pas de réseau');
    net.up = true;
    await store.sync();
    expect(files.get(a.id)?.folder).toBe('Projets');
    expect(files.has(b.id)).toBe(false);
    expect(config()).toEqual({ goalKmMonth: '100' });
  });

  it('says so when Drive notes were never loaded on this device', async () => {
    const { store, net } = setup();
    net.up = false;
    await expect(store.list()).rejects.toThrow('pas encore été chargées');
  });

  it('reads a note from Drive only when it changed since the kept copy', async () => {
    const { store, files, edit, make } = setup();
    const note = await store.create('Courses', 'pain');
    let reads = 0;
    expect(files.has(note.id)).toBe(true);
    await store.list();
    expect(await store.read(note.id)).toBe('pain');
    // Same modified date as the kept copy: no download, even after the app restarts.
    const again = make();
    const inner = (again as unknown as { inner: NoteStore }).inner;
    const original = inner.read.bind(inner);
    inner.read = async (id) => (reads++, original(id));
    await again.list();
    expect(await again.read(note.id)).toBe('pain');
    expect(reads).toBe(0);
    // Changed on another device: the list brings a new date, so the text is read again.
    edit(note.id, 'pain, beurre');
    await again.list();
    expect(await again.read(note.id)).toBe('pain, beurre');
    expect(reads).toBe(1);
  });

  describe('while a change is being sent', () => {
    /** Holds the next `method` call to Drive until `release` is called. */
    function hold(remote: NoteStore, method: 'write' | 'create' | 'setConfig') {
      const original = remote[method].bind(remote) as (...a: unknown[]) => Promise<unknown>;
      let release!: () => void;
      let reached!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const started = new Promise<void>((r) => (reached = r));
      (remote as unknown as Record<string, unknown>)[method] = async (...args: unknown[]) => {
        (remote as unknown as Record<string, unknown>)[method] = original;
        reached();
        await gate;
        return original(...args);
      };
      return { release, started };
    }
    const contents = (files: Map<string, { name: string; content: string }>) =>
      Object.fromEntries([...files.values()].map((f) => [f.name, f.content]));

    /** Notes A and B changed offline, then back online. */
    async function queued() {
      const s = setup();
      const a = await s.store.create('A', 'a0');
      const b = await s.store.create('B', 'b0');
      await s.store.list();
      s.net.up = false;
      await s.store.write(a.id, 'a1');
      await s.store.write(b.id, 'b1');
      s.net.up = true;
      return { ...s, a, b, remote: (s.store as unknown as { inner: NoteStore }).inner };
    }

    it('sends what is typed meanwhile after it, without a conflict', async () => {
      const { store, files, a, remote } = await queued();
      const { release, started } = hold(remote, 'write');
      const sync = store.sync();
      await started;
      await store.write(a.id, 'a2');
      expect(await store.read(a.id)).toBe('a2');
      release();
      await sync;
      await store.sync();
      expect(contents(files)).toEqual({ 'A.md': 'a2', 'B.md': 'b1' });
      await store.list();
      expect(await store.read(a.id)).toBe('a2');
      expect(store.status).toMatchObject({ state: 'ok', pending: 0 });
    });

    it('keeps what is typed in a note being created', async () => {
      const { store, files, net } = setup();
      await store.list();
      net.up = false;
      const note = await store.create('Idée', 'v1');
      net.up = true;
      const { release, started } = hold((store as unknown as { inner: NoteStore }).inner, 'create');
      const sync = store.sync();
      await started;
      await store.write(note.id, 'v2');
      await store.rename(note.id, 'Projet');
      release();
      await sync;
      await store.sync();
      expect(contents(files)).toEqual({ 'Projet.md': 'v2' });
      expect(await store.read(note.id)).toBe('v2');
    });

    it('deletes a note being sent without losing the next change', async () => {
      const { store, files, a, remote } = await queued();
      const { release, started } = hold(remote, 'write');
      const sync = store.sync();
      await started;
      await store.remove(a.id);
      release();
      await sync;
      await store.sync();
      expect(contents(files)).toEqual({ 'B.md': 'b1' });
      expect((await store.list()).map((n) => n.name)).toEqual(['B.md']);
    });

    it('sends the settings changed meanwhile', async () => {
      const { store, net, config } = setup();
      await store.list();
      net.up = false;
      await store.setConfig({ goalKmMonth: '100' });
      net.up = true;
      const { release, started } = hold((store as unknown as { inner: NoteStore }).inner, 'setConfig');
      const sync = store.sync();
      await started;
      await store.setConfig({ goalKmMonth: '200' });
      release();
      await sync;
      await store.sync();
      expect(config()).toEqual({ goalKmMonth: '200' });
    });

    it('sends quick saves in order, online', async () => {
      const { store, files } = setup();
      const note = await store.create('A', 'a0');
      const { release, started } = hold((store as unknown as { inner: NoteStore }).inner, 'write');
      const first = store.write(note.id, 'a1', 'a0');
      await started;
      const second = store.write(note.id, 'a2', 'a1');
      release();
      await Promise.all([first, second]);
      await store.sync();
      expect(contents(files)).toEqual({ 'A.md': 'a2' });
    });
  });

  describe('online, with another device', () => {
    it('saves a copy instead of overwriting the other device’s text, then goes on in it', async () => {
      const { store, files, edit } = setup();
      const note = await store.create('Courses', 'pain');
      await store.list();
      edit(note.id, 'pain, sel (téléphone)');
      const saved = await store.write(note.id, 'pain, lait', 'pain');
      expect(saved.name).toBe('Courses (conflit 20-12-2026 14h05).md');
      expect(files.get(note.id)?.content).toBe('pain, sel (téléphone)');
      expect(await store.read(note.id)).toBe('pain, sel (téléphone)');
      await store.write(saved.id, 'pain, lait, oeufs', 'pain, lait');
      expect([...files.values()].map((f) => f.content)).toEqual(['pain, sel (téléphone)', 'pain, lait, oeufs']);
    });

    it('sees the conflict when the new text was already read here, but not shown', async () => {
      const { store, files, edit } = setup();
      const note = await store.create('Courses', 'pain');
      edit(note.id, 'téléphone');
      await store.list();
      // The index reads every changed note; the editor still shows « pain ».
      await store.read(note.id);
      await store.write(note.id, 'pain, lait', 'pain');
      expect(files.get(note.id)?.content).toBe('téléphone');
      expect(files.size).toBe(2);
    });

    it('sees no conflict when only the date changed, or when the text had arrived', async () => {
      const { store, files, edit } = setup();
      const note = await store.create('Courses', 'pain');
      edit(note.id, 'pain');
      await store.write(note.id, 'pain, lait', 'pain');
      edit(note.id, 'pain, lait, sel');
      await store.write(note.id, 'pain, lait, sel', 'pain, lait');
      expect([...files.values()].map((f) => f.content)).toEqual(['pain, lait, sel']);
    });
  });

  it('sends a queue kept by an older version of the app', async () => {
    const { files, kv, make, store } = setup();
    const note = await store.create('Courses', 'pain');
    await store.list();
    const key = 'Google Drive / Notes|state';
    const state = await kv.get<{ queue: unknown[] }>(key);
    await kv.set(key, { ...state, queue: [{ kind: 'write', id: note.id, base: files.get(note.id)!.modified }] });
    await kv.set(`Google Drive / Notes|body:${note.id}`, 'pain, lait');
    await make().sync();
    expect([...files.values()].map((f) => f.content)).toEqual(['pain, lait']);
  });

  it('names conflict copies with a French date', () => {
    expect(conflictName('Courses.md', new Date(2026, 0, 3, 9, 7))).toBe('Courses (conflit 03-01-2026 09h07)');
  });
});
