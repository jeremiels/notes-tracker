import { ancestors } from '../notes/folders';
import { title, type Config, type NoteMeta, type NoteStore } from './types';

/**
 * Offline write queue around a network store (Google Drive).
 *
 * Every note read is kept on the device, so the app opens and reads without a network.
 * A change that can't reach Drive (no network, Drive down, sign-in expired) is applied to the
 * device copy and queued in IndexedDB, then sent in order when the network is back. Nothing is
 * lost if the app is closed meanwhile.
 *
 * - A note created offline gets a temporary id (`local-…`), mapped to its Drive id once sent;
 *   the old id keeps working.
 * - Every change of a note's text goes through the queue, online too: it is on the device before it
 *   is sent. A change made while the note is being sent waits behind it, never lost nor sent out of order.
 * - A change to a note that was changed on another device meanwhile does not overwrite it: it is
 *   saved as a copy « Titre (conflit JJ-MM-AAAA HHhMM) » next to it. « Changed » is about the text:
 *   each queued change keeps the text it was made from, compared with the one on Drive.
 * - A note deleted on Drive meanwhile is created again with the queued text.
 * - Attachments (images) are kept on the device once seen or added: a path never changes what it
 *   points to (see attachments.ts), so the kept copy is always right.
 */

/** Small async key-value storage: IndexedDB in the app, a Map in tests. */
export interface Kv {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>;
}

export type Op =
  /** `content`: the text to send (queues kept by older versions don't have it: the device copy is sent). */
  | { kind: 'create'; id: string; name: string; folder: string; content?: string }
  /**
   * `from`: the text the change was made from, to spot a change made elsewhere. `base`: the Drive date
   * of that text when known: the same date on Drive spares reading the text again.
   */
  | { kind: 'write'; id: string; content?: string; from?: string; base?: string }
  | { kind: 'rename'; id: string; name: string }
  | { kind: 'move'; id: string; folder: string }
  | { kind: 'remove'; id: string }
  | { kind: 'folder'; path: string }
  /** An image added offline: its bytes wait on the device (`file:<path>`). */
  | { kind: 'attachment'; path: string }
  | { kind: 'config' };

export interface SyncStatus {
  /** ok: nothing waiting. syncing: sending. offline: no network. error: Drive refused, will retry. */
  state: 'ok' | 'syncing' | 'offline' | 'error';
  pending: number;
  error?: string;
}

export interface SyncedDetail {
  /** Temporary id → Drive id, for notes created offline. */
  remapped: Record<string, string>;
  /** Notes changed elsewhere meanwhile (`id`, which now holds the other device's text) and the copy holding the queued text. */
  conflicts: { id: string; copy: string; copyId: string }[];
}

interface State {
  queue: Op[];
  notes: NoteMeta[];
  folders: string[];
  aliases: Record<string, string>;
}

const TEMP = 'local-';
const pad = (n: number) => String(n).padStart(2, '0');
/** « Courses (conflit 20-12-2026 14h05) ». */
export const conflictName = (name: string, at: Date) =>
  `${title(name)} (conflit ${pad(at.getDate())}-${pad(at.getMonth() + 1)}-${at.getFullYear()} ${pad(at.getHours())}h${pad(at.getMinutes())})`;

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));
const notFound = (e: unknown) => /\b404\b/.test(message(e));
const hasId = (op: Op): op is Extract<Op, { id: string }> => 'id' in op;

export class OfflineStore extends EventTarget implements NoteStore {
  readonly label: string;
  status: SyncStatus = { state: 'ok', pending: 0 };
  private queue: Op[] = [];
  private notes = new Map<string, NoteMeta>();
  private folderList: string[] = [];
  private aliases: Record<string, string> = {};
  private cached = false;
  private loaded: Promise<void>;
  private chain: Promise<void> = Promise.resolve();
  /** The change being sent: still in the queue (the app may close), but no longer to be changed. */
  private sending?: Op;
  /** A note's text on its way to Drive while nothing else waits (see `write`). */
  private direct?: Promise<void>;
  /** The inner store reads its folder tree once before the first queued change (Drive needs it to move notes). */
  private walked = false;

  constructor(
    private inner: NoteStore,
    private kv: Kv = new IdbKv(),
    private online: () => boolean = () => globalThis.navigator?.onLine !== false,
    private now: () => Date = () => new Date(),
  ) {
    super();
    this.label = inner.label;
    this.loaded = this.load();
  }

  /** Whether notes of this store were kept on this device before (the app can then open offline). */
  static async hasCache(label: string, kv: Kv = new IdbKv()) {
    return (await kv.get(`${label}|state`)) !== undefined;
  }

  private key = (k: string) => `${this.label}|${k}`;
  private body = (id: string) => this.key(`body:${id}`);
  /** The Drive modified date of the kept text, when it was read from Drive: the same date in the list means the same text. */
  private seen = (id: string) => this.key(`seen:${id}`);
  private resolve = (id: string) => this.aliases[id] ?? id;
  private file = (path: string) => this.key(`file:${path}`);

  private async load() {
    const s = await this.kv.get<State>(this.key('state'));
    if (!s) return;
    this.cached = true;
    this.queue = s.queue;
    this.notes = new Map(s.notes.map((n) => [n.id, n]));
    this.folderList = s.folders;
    this.aliases = s.aliases;
    this.setStatus(this.queue.length ? (this.online() ? 'syncing' : 'offline') : 'ok');
  }

  private async save() {
    this.cached = true;
    const state: State = { queue: this.queue, notes: [...this.notes.values()], folders: this.folderList, aliases: this.aliases };
    await this.kv.set(this.key('state'), state);
  }

  private setStatus(state: SyncStatus['state'], error?: string) {
    const next = { state, pending: this.queue.length, error };
    if (next.state === this.status.state && next.pending === this.status.pending && next.error === this.status.error) return;
    this.status = next;
    this.dispatchEvent(new CustomEvent<SyncStatus>('status', { detail: next }));
  }

  /** Records a failed call: offline when the network is gone, else an error kept for the retry. */
  private failed(e: unknown) {
    this.setStatus(this.online() && !(e instanceof TypeError) ? 'error' : 'offline', message(e));
  }

  private live() {
    return this.online() && this.queue.length === 0;
  }

  /** The kept notes and queue are read, and a text being sent has arrived: other changes needn't be queued behind it. */
  private async ready() {
    await this.loaded;
    await this.direct;
  }

  private metaFor(callerId: string, id: string): NoteMeta {
    return { ...this.notes.get(id)!, id: callerId };
  }

  /** Sends the queued changes, in order. Safe to call any time; calls run one after the other. */
  sync(): Promise<void> {
    return this.send();
  }

  /** `quiet`: an ordinary save, which the app already shows as such: no « sending » status. */
  private send(quiet = false): Promise<void> {
    this.chain = this.chain.then(() => this.drain(quiet)).catch(() => {});
    return this.chain;
  }

  private async drain(quiet: boolean) {
    await this.loaded;
    if (!this.queue.length) return this.setStatus('ok');
    if (!this.online()) return this.setStatus('offline');
    if (!quiet) this.setStatus('syncing');
    const detail: SyncedDetail = { remapped: {}, conflicts: [] };
    try {
      if (!this.walked) {
        await this.inner.list();
        this.walked = true;
      }
      while (this.queue.length) {
        const op = this.queue[0];
        this.sending = op;
        await this.apply(op, detail);
        this.sending = undefined;
        // By identity: the queue may have changed while it was sent.
        this.queue = this.queue.filter((o) => o !== op);
        await this.save();
      }
    } catch (e) {
      this.sending = undefined;
      this.failed(e);
      await this.save();
      return this.announce(detail);
    }
    this.setStatus('ok');
    this.announce(detail);
  }

  private announce(detail: SyncedDetail) {
    if (Object.keys(detail.remapped).length || detail.conflicts.length)
      this.dispatchEvent(new CustomEvent<SyncedDetail>('synced', { detail }));
  }

  /** A note now known by another id: its body, its list entry and the queued changes follow. */
  private async remap(from: string, meta: NoteMeta, detail: SyncedDetail) {
    const content = await this.kv.get<string>(this.body(from));
    if (content !== undefined) await this.kv.set(this.body(meta.id), content);
    await this.kv.del(this.body(from));
    // Deleted while it was being sent: it stays out of the list, its removal is next in the queue.
    if (this.notes.delete(from)) this.notes.set(meta.id, meta);
    for (const [k, v] of Object.entries(this.aliases)) if (v === from) this.aliases[k] = meta.id;
    this.aliases[from] = meta.id;
    for (const op of this.queue) if (hasId(op) && op.id === from) op.id = meta.id;
    for (const [k, v] of Object.entries(detail.remapped)) if (v === from) detail.remapped[k] = meta.id;
    detail.remapped[from] = meta.id;
  }

  /** After a note's text was sent: a change of it still waiting was made from this text. */
  private async sent(id: string, meta: NoteMeta, md: string) {
    const next = this.waiting(id, 'write');
    if (next) {
      next.from = md;
      next.base = meta.modified;
    } else await this.kv.set(this.seen(id), meta.modified);
  }

  /**
   * The note's text on Drive when it isn't the one the change was made from, so was changed elsewhere.
   * A text equal to the one to send is no conflict: it was sent before, and the answer got lost.
   */
  private async changedElsewhere(op: Extract<Op, { kind: 'write' }>, md: string, remote: NoteMeta): Promise<string | undefined> {
    if (remote.modified === op.base) return undefined;
    if (op.from === undefined && op.base === undefined) return undefined;
    const text = await this.inner.read(op.id);
    return text === op.from || text === md ? undefined : text;
  }

  /** The change is saved as a copy next to the note, which keeps the other device's text. */
  private async divert(op: Extract<Op, { kind: 'write' }>, md: string, remote: NoteMeta, text: string, detail: SyncedDetail) {
    const { id } = op;
    const folder = remote.folder ?? this.notes.get(id)?.folder;
    const copy = await this.inner.create(conflictName(remote.name, this.now()), md, folder ?? '');
    this.notes.set(copy.id, copy);
    // What was typed since goes on in the copy.
    const next = this.waiting(id, 'write');
    if (next) next.id = copy.id;
    op.id = copy.id;
    if (this.notes.has(id)) this.notes.set(id, { ...remote, folder });
    detail.conflicts.push({ id, copy: copy.name, copyId: copy.id });
    await Promise.all([
      this.kv.set(this.body(copy.id), next?.content ?? md),
      this.kv.set(this.body(id), text),
      this.kv.set(this.seen(id), remote.modified),
    ]);
    await this.sent(copy.id, copy, md);
  }

  private async apply(op: Op, detail: SyncedDetail) {
    const content = async (o: { id: string; content?: string }) => o.content ?? (await this.kv.get<string>(this.body(o.id))) ?? '';
    switch (op.kind) {
      case 'create': {
        const md = await content(op);
        const meta = await this.inner.create(op.name, md, op.folder);
        await this.remap(op.id, meta, detail);
        return this.sent(meta.id, meta, md);
      }
      case 'write': {
        const local = this.notes.get(op.id);
        const md = await content(op);
        const recreate = async () => {
          const meta = await this.inner.create(local?.name ?? 'Sans titre', md, local?.folder ?? '');
          await this.remap(op.id, meta, detail);
          await this.sent(meta.id, meta, md);
        };
        if (this.inner.stat) {
          const remote = await this.inner.stat(op.id);
          if (!remote) return recreate();
          const text = await this.changedElsewhere(op, md, remote);
          if (text !== undefined) return this.divert(op, md, remote, text, detail);
        }
        try {
          const meta = await this.inner.write(op.id, md);
          if (this.notes.has(op.id)) this.notes.set(op.id, { ...meta, folder: meta.folder ?? local?.folder });
          await this.sent(op.id, meta, md);
        } catch (e) {
          if (!notFound(e)) throw e;
          await recreate();
        }
        return;
      }
      case 'rename':
      case 'move':
      case 'remove':
        try {
          if (op.kind === 'remove') {
            this.notes.delete(op.id);
            return void (await this.inner.remove(op.id));
          }
          const meta = op.kind === 'rename' ? await this.inner.rename(op.id, op.name) : await this.inner.move(op.id, op.folder);
          if (meta.id !== op.id) await this.remap(op.id, meta, detail);
          else this.notes.set(op.id, meta);
        } catch (e) {
          // Gone from Drive: nothing left to rename, move or delete.
          if (!notFound(e)) throw e;
        }
        return;
      case 'folder':
        return this.inner.createFolder(op.path);
      case 'attachment': {
        const data = await this.kv.get<Blob>(this.file(op.path));
        if (data) await this.inner.writeAttachment!(op.path, data);
        return;
      }
      case 'config':
        return this.inner.setConfig((await this.kv.get<Config>(this.key('config'))) ?? {});
    }
  }

  private enqueue(op: Op) {
    this.queue.push(op);
  }

  private queuedFor(id: string) {
    return this.queue.filter((op) => hasId(op) && op.id === id);
  }

  /** The note's queued change of one of these kinds, not being sent yet: it can still be changed. */
  private waiting<K extends Extract<Op, { id: string }>['kind']>(id: string, ...kinds: K[]): Extract<Op, { kind: K }> | undefined {
    return this.queuedFor(id).find((op) => op !== this.sending && (kinds as string[]).includes(op.kind)) as
      | Extract<Op, { kind: K }>
      | undefined;
  }

  private textQueued(id: string) {
    return this.queuedFor(id).some((op) => op.kind === 'create' || op.kind === 'write');
  }

  async list() {
    await this.loaded;
    await this.sync();
    if (this.live()) {
      try {
        const listed = await this.inner.list();
        this.walked = true;
        const notes = new Map(listed.map((n) => [n.id, n]));
        // Changed here while Drive was answering: Drive doesn't know yet.
        for (const op of this.queue) {
          if (!hasId(op)) continue;
          const mine = this.notes.get(op.id);
          if (mine) notes.set(op.id, mine);
          else notes.delete(op.id);
        }
        this.notes = notes;
        await this.prune();
        await this.save();
        if (!this.queue.length) this.setStatus('ok');
        return [...notes.values()];
      } catch (e) {
        if (!this.cached) throw e;
        this.failed(e);
      }
    }
    if (!this.cached) throw new Error('Pas de réseau : tes notes Drive n’ont pas encore été chargées sur cet appareil.');
    return [...this.notes.values()];
  }

  /** Forgets the kept text of notes no longer on Drive. */
  private async prune() {
    for (const prefix of [this.key('body:'), this.key('seen:')]) {
      for (const k of await this.kv.keys(prefix)) {
        if (!this.notes.has(k.slice(prefix.length))) await this.kv.del(k);
      }
    }
  }

  async folders() {
    await this.ready();
    if (this.live()) {
      try {
        this.folderList = await this.inner.folders();
        await this.save();
        return this.folderList;
      } catch (e) {
        if (!this.cached) throw e;
        this.failed(e);
      }
    }
    return [...this.folderList];
  }

  async read(callerId: string) {
    await this.loaded;
    const id = this.resolve(callerId);
    if (!this.textQueued(id) && this.online()) {
      // Unchanged on Drive since it was read: the kept copy, without a download (every note is read at launch).
      const modified = this.notes.get(id)?.modified;
      if (modified && (await this.kv.get<string>(this.seen(id))) === modified) {
        const kept = await this.kv.get<string>(this.body(id));
        if (kept !== undefined) return kept;
      }
      try {
        const md = await this.inner.read(id);
        // Changed here during the download: that text is the note's now, not the downloaded one.
        if (this.textQueued(id) || this.notes.get(id)?.modified !== modified) return (await this.kv.get<string>(this.body(id))) ?? md;
        await Promise.all([this.kv.set(this.body(id), md), modified && this.kv.set(this.seen(id), modified)]);
        return md;
      } catch (e) {
        if (notFound(e)) throw e;
        this.failed(e);
      }
    }
    const md = await this.kv.get<string>(this.body(id));
    if (md === undefined) throw new Error('Pas de réseau : cette note n’a pas encore été chargée sur cet appareil.');
    return md;
  }

  async create(name: string, content: string, folder = '') {
    await this.ready();
    if (this.live()) {
      try {
        const meta = await this.inner.create(name, content, folder);
        this.notes.set(meta.id, meta);
        await Promise.all([this.kv.set(this.body(meta.id), content), this.kv.set(this.seen(meta.id), meta.modified)]);
        await this.save();
        return meta;
      } catch (e) {
        this.failed(e);
      }
    }
    // Any failure: the text must not be lost, it waits on the device.
    const meta: NoteMeta = {
      id: `${TEMP}${crypto.randomUUID()}`,
      name: name.toLowerCase().endsWith('.md') ? name : `${name}.md`,
      modified: this.now().toISOString(),
      folder,
    };
    this.notes.set(meta.id, meta);
    await this.kv.set(this.body(meta.id), content);
    this.enqueue({ kind: 'create', id: meta.id, name, folder, content });
    if (folder) this.addFolders(folder);
    await this.save();
    this.pendingStatus();
    return meta;
  }

  async write(callerId: string, content: string, base?: string) {
    await this.loaded;
    const id = this.resolve(callerId);
    const [kept, seen] = await Promise.all([this.kv.get<string>(this.body(id)), this.kv.get<string>(this.seen(id))]);
    // From here to the queue without waiting: a change can't slip in between.
    const live = this.live();
    const known = this.notes.get(id);
    const before = this.queuedFor(id).findLast((op) => op.kind === 'create' || op.kind === 'write');
    let op = this.waiting(id, 'create', 'write');
    if (op) op.content = content;
    else {
      // Behind a text being sent, this one was made from it; else from `base`, or the text last read.
      const from = before && 'content' in before ? before.content : (base ?? kept);
      op = { kind: 'write', id, content, from, base: from === kept ? seen : undefined };
      this.enqueue(op);
    }
    this.notes.set(id, { id, name: known?.name ?? `${id}.md`, folder: known?.folder ?? '', modified: this.now().toISOString() });
    await Promise.all([this.kv.set(this.body(id), content), this.save()]);
    if (live) {
      const direct = this.send(true);
      this.direct = direct;
      await direct;
      if (this.direct === direct) this.direct = undefined;
    } else this.pendingStatus();
    // Changed elsewhere meanwhile: the text went to a copy.
    const now = this.resolve(callerId);
    return op.id !== now && this.notes.has(op.id) ? this.notes.get(op.id)! : this.metaFor(callerId, now);
  }

  /** After a change was queued: shows it, and sends it now if the network seems there (not after a Drive refusal: that retries later). */
  private pendingStatus() {
    const { state, error } = this.status;
    this.setStatus(state === 'ok' || state === 'syncing' ? (this.online() ? 'syncing' : 'offline') : state, error);
    if (this.online() && this.status.state !== 'error') void this.sync();
  }

  /** Runs a rename, move or delete on Drive when possible; queues it when the network is the problem. */
  private async attempt<T>(direct: () => Promise<T>): Promise<{ done: true; value: T } | { done: false }> {
    if (!this.live()) return { done: false };
    try {
      return { done: true, value: await direct() };
    } catch (e) {
      if (this.online() && !(e instanceof TypeError)) throw e;
      this.failed(e);
      return { done: false };
    }
  }

  async rename(callerId: string, name: string) {
    await this.ready();
    const id = this.resolve(callerId);
    const r = await this.attempt(() => this.inner.rename(id, name));
    const known = this.notes.get(id);
    if (r.done) this.notes.set(id, { ...r.value, folder: r.value.folder ?? known?.folder });
    else {
      const fileName = name.toLowerCase().endsWith('.md') ? name : `${name}.md`;
      const pending = this.waiting(id, 'create', 'rename');
      if (pending) pending.name = fileName;
      else this.enqueue({ kind: 'rename', id, name: fileName });
      this.notes.set(id, { ...known, id, name: fileName, modified: this.now().toISOString() });
      this.pendingStatus();
    }
    await this.save();
    return this.metaFor(callerId, id);
  }

  async move(callerId: string, folder: string) {
    await this.ready();
    const id = this.resolve(callerId);
    const r = await this.attempt(() => this.inner.move(id, folder));
    if (r.done) {
      // A local folder gives the note a new id; Drive keeps it.
      if (r.value.id !== id) this.notes.delete(id);
      this.notes.set(r.value.id, r.value);
      await this.save();
      return r.value.id === id ? this.metaFor(callerId, id) : r.value;
    }
    const pending = this.waiting(id, 'create', 'move');
    if (pending) pending.folder = folder;
    else this.enqueue({ kind: 'move', id, folder });
    this.notes.set(id, { ...this.notes.get(id)!, folder });
    this.addFolders(folder);
    await this.save();
    this.pendingStatus();
    return this.metaFor(callerId, id);
  }

  async remove(callerId: string) {
    await this.ready();
    const id = this.resolve(callerId);
    const r = await this.attempt(() => this.inner.remove(id));
    const createdHere = !!this.waiting(id, 'create');
    this.queue = this.queue.filter((op) => op === this.sending || !(hasId(op) && op.id === id));
    if (!r.done && !createdHere) this.enqueue({ kind: 'remove', id });
    this.notes.delete(id);
    await this.kv.del(this.body(id));
    await this.save();
    if (r.done || createdHere) this.setStatus(this.queue.length ? this.status.state : 'ok', this.status.error);
    else this.pendingStatus();
  }

  private addFolders(path: string) {
    this.folderList = [...new Set([...this.folderList, ...ancestors(path)])].sort();
  }

  async createFolder(path: string) {
    await this.ready();
    const r = await this.attempt(() => this.inner.createFolder(path));
    this.addFolders(path);
    if (!r.done && !this.queue.some((op) => op.kind === 'folder' && op.path === path)) {
      this.enqueue({ kind: 'folder', path });
      this.pendingStatus();
    }
    await this.save();
  }

  /** Renaming or removing a folder touches many notes: only with the network, once the queue is empty. */
  private async needLive(what: string) {
    await this.loaded;
    await this.sync();
    if (!this.live()) throw new Error(`Pas de réseau : ${what} se fera quand la connexion reviendra.`);
  }

  async renameFolder(path: string, name: string) {
    await this.needLive('renommer un dossier');
    await this.inner.renameFolder(path, name);
    await this.list();
    await this.folders();
  }

  async removeFolder(path: string) {
    await this.needLive('supprimer un dossier');
    await this.inner.removeFolder(path);
    await this.folders();
  }

  async writeAttachment(path: string, data: Blob) {
    await this.ready();
    if (!this.inner.writeAttachment) throw new Error('Ce stockage ne garde pas les images');
    await this.kv.set(this.file(path), data);
    const r = await this.attempt(() => this.inner.writeAttachment!(path, data));
    if (r.done) return;
    this.enqueue({ kind: 'attachment', path });
    await this.save();
    this.pendingStatus();
  }

  async readAttachment(path: string) {
    await this.loaded;
    const kept = await this.kv.get<Blob>(this.file(path));
    if (kept || !this.online() || !this.inner.readAttachment) return kept;
    try {
      const data = await this.inner.readAttachment(path);
      if (data) await this.kv.set(this.file(path), data);
      return data;
    } catch (e) {
      this.failed(e);
      return undefined;
    }
  }

  /** The attachments on Drive and those still waiting on the device. */
  async listAttachments() {
    await this.ready();
    const prefix = this.file('');
    const kept = (await this.kv.keys(prefix)).map((k) => k.slice(prefix.length));
    let remote: string[] = [];
    if (this.live() && this.inner.listAttachments) {
      try {
        remote = await this.inner.listAttachments();
      } catch (e) {
        if (!this.cached) throw e;
        this.failed(e);
      }
    }
    return [...new Set([...remote, ...kept])].sort();
  }

  async getConfig(): Promise<Config> {
    await this.ready();
    if (this.live()) {
      try {
        const config = await this.inner.getConfig();
        await this.kv.set(this.key('config'), config);
        return config;
      } catch (e) {
        if (!this.cached) throw e;
        this.failed(e);
      }
    }
    return (await this.kv.get<Config>(this.key('config'))) ?? {};
  }

  async setConfig(config: Config) {
    await this.ready();
    await this.kv.set(this.key('config'), config);
    if (this.live()) {
      try {
        return await this.inner.setConfig(config);
      } catch (e) {
        this.failed(e);
      }
    }
    if (!this.queue.some((op) => op.kind === 'config' && op !== this.sending)) this.enqueue({ kind: 'config' });
    await this.save();
    this.pendingStatus();
  }
}

/** The queue and the kept notes, in their own IndexedDB database. */
export class IdbKv implements Kv {
  private db?: Promise<IDBDatabase>;

  private open() {
    return (this.db ??= new Promise((resolve, reject) => {
      const req = indexedDB.open('notes-tracker-offline', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  }

  private async req<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const r = fn(db.transaction('kv', mode).objectStore('kv'));
      r.onsuccess = () => resolve(r.result as T);
      r.onerror = () => reject(r.error);
    });
  }

  get<T>(key: string) {
    return this.req<T | undefined>('readonly', (s) => s.get(key));
  }

  async set(key: string, value: unknown) {
    await this.req('readwrite', (s) => s.put(value, key));
  }

  async del(key: string) {
    await this.req('readwrite', (s) => s.delete(key));
  }

  async keys(prefix: string) {
    const range = IDBKeyRange.bound(prefix, `${prefix}\uffff`);
    return (await this.req<IDBValidKey[]>('readonly', (s) => s.getAllKeys(range))).map(String);
  }
}

/** For tests. */
export class MemoryKv implements Kv {
  data = new Map<string, unknown>();
  async get<T>(key: string) {
    const v = this.data.get(key);
    return v === undefined ? undefined : (structuredClone(v) as T);
  }
  async set(key: string, value: unknown) {
    this.data.set(key, structuredClone(value));
  }
  async del(key: string) {
    this.data.delete(key);
  }
  async keys(prefix: string) {
    return [...this.data.keys()].filter((k) => k.startsWith(prefix));
  }
}
