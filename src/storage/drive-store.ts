import { ancestors, baseName, joinPath, parentPath, rebase, within } from '../notes/folders';
import { cleanName, ensureMd, type Config, type NoteMeta, type NoteStore } from './types';
import { ATTACHMENTS } from './attachments';

/**
 * Notes stored as plain .md files in one Google Drive folder.
 * With Google Drive for desktop on Windows, the same folder is a normal local
 * folder, so Obsidian or any editor can open it too.
 * Sub-folders are real Drive folders; the app keeps a path → folder id map.
 */
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FIELDS = 'id,name,modifiedTime';
const FOLDER = 'application/vnd.google-apps.folder';
const MIME = 'text/markdown';
const CONFIG = '.notes-tracker.json';

interface DriveFile {
  id: string;
  name: string;
  modifiedTime: string;
  mimeType?: string;
}

const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export class DriveStore implements NoteStore {
  readonly label: string;
  private folderId?: string;
  /** Folder path ("" = the notes folder) → Drive folder id, filled by `walk`. */
  private dirs = new Map<string, string>();
  /** Note id → its folder path. */
  private noteFolder = new Map<string, string>();

  constructor(
    private token: () => Promise<string>,
    private folderName: string,
  ) {
    this.label = `Google Drive / ${folderName}`;
  }

  private async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${await this.token()}`);
    const res = await fetch(url, { ...init, headers });
    if (!res.ok) throw new Error(`Drive ${res.status}: ${await res.text()}`);
    return res;
  }

  private async json<T>(url: string, init?: RequestInit): Promise<T> {
    return (await this.fetch(url, init)).json() as Promise<T>;
  }

  /** Finds the notes folder at the Drive root, creating it the first time. */
  private async folder(): Promise<string> {
    if (this.folderId) return this.folderId;
    const query = `name='${q(this.folderName)}' and mimeType='application/vnd.google-apps.folder' and 'root' in parents and trashed=false`;
    const found = await this.json<{ files: DriveFile[] }>(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id)`);
    if (found.files[0]) return (this.folderId = found.files[0].id);
    const created = await this.json<DriveFile>(`${API}/files?fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: this.folderName, mimeType: 'application/vnd.google-apps.folder' }),
    });
    return (this.folderId = created.id);
  }

  private meta(f: DriveFile, folder = this.noteFolder.get(f.id) ?? ''): NoteMeta {
    this.noteFolder.set(f.id, folder);
    return { id: f.id, name: f.name, modified: f.modifiedTime, folder };
  }

  /** Every page of a files query. */
  private async query(query: string, fields = FIELDS): Promise<DriveFile[]> {
    const files: DriveFile[] = [];
    let pageToken = '';
    do {
      const page = await this.json<{ files: DriveFile[]; nextPageToken?: string }>(
        `${API}/files?q=${encodeURIComponent(query)}&fields=nextPageToken,files(${fields})&pageSize=1000&pageToken=${pageToken}`,
      );
      files.push(...page.files);
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return files;
  }

  /** Reads the folder tree (one query per folder level) and every note in it. */
  private async walk(): Promise<NoteMeta[]> {
    this.dirs = new Map([['', await this.folder()]]);
    this.noteFolder.clear();
    const notes: NoteMeta[] = [];
    let level = [''];
    while (level.length) {
      const byId = new Map(level.map((p) => [this.dirs.get(p)!, p]));
      const next: string[] = [];
      // A few parents per query keeps the query short.
      const ids = [...byId.keys()];
      for (let i = 0; i < ids.length; i += 20) {
        const parents = ids
          .slice(i, i + 20)
          .map((id) => `'${id}' in parents`)
          .join(' or ');
        const query = `(${parents}) and trashed=false and (mimeType='${FOLDER}' or name contains '.md')`;
        for (const f of (await this.query(query, `${FIELDS},mimeType,parents`)) as (DriveFile & { parents: string[] })[]) {
          const folder = byId.get(f.parents.find((p) => byId.has(p))!)!;
          if (f.mimeType === FOLDER) {
            if (f.name.startsWith('.')) continue;
            const path = joinPath(folder, f.name);
            this.dirs.set(path, f.id);
            next.push(path);
          } else if (f.name.toLowerCase().endsWith('.md')) notes.push(this.meta(f, folder));
        }
      }
      level = next;
    }
    return notes;
  }

  async list() {
    return this.walk();
  }

  async folders() {
    if (this.dirs.size === 0) await this.walk();
    // The images folder isn't a folder of notes.
    return [...this.dirs.keys()].filter((p) => p && !within(p, ATTACHMENTS)).sort();
  }

  private async dirId(path: string): Promise<string> {
    if (this.dirs.size === 0) await this.walk();
    const id = this.dirs.get(path);
    if (!id) throw new Error(`Dossier introuvable : ${path}`);
    return id;
  }

  async createFolder(path: string) {
    if (this.dirs.size === 0) await this.walk();
    for (const p of ancestors(path)) {
      if (this.dirs.has(p)) continue;
      const created = await this.json<DriveFile>(`${API}/files?fields=id`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: baseName(p), mimeType: FOLDER, parents: [await this.dirId(parentPath(p))] }),
      });
      this.dirs.set(p, created.id);
    }
  }

  async move(id: string, folder: string) {
    const from = this.noteFolder.get(id) ?? '';
    if (from === folder) return this.meta(await this.json<DriveFile>(`${API}/files/${id}?fields=${FIELDS}`));
    await this.createFolder(folder);
    const params = `addParents=${await this.dirId(folder)}&removeParents=${await this.dirId(from)}&fields=${FIELDS}`;
    return this.meta(
      await this.json<DriveFile>(`${API}/files/${id}?${params}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }),
      folder,
    );
  }

  async renameFolder(path: string, name: string) {
    const to = joinPath(parentPath(path), cleanName(name));
    if (to === path) return;
    if (this.dirs.has(to)) throw new Error('Un dossier porte déjà ce nom');
    await this.fetch(`${API}/files/${await this.dirId(path)}?fields=id`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: cleanName(name) }),
    });
    this.dirs = new Map([...this.dirs].map(([p, id]) => [rebase(p, path, to), id]));
    for (const [note, f] of this.noteFolder) if (within(f, path)) this.noteFolder.set(note, rebase(f, path, to));
  }

  /** Moves the folder to the Drive trash, only when nothing is left in it. */
  async removeFolder(path: string) {
    const id = await this.dirId(path);
    const inside = await this.json<{ files: DriveFile[] }>(
      `${API}/files?q=${encodeURIComponent(`'${id}' in parents and trashed=false`)}&fields=files(id)&pageSize=1`,
    );
    if (inside.files.length) throw new Error('Le dossier n’est pas vide');
    await this.fetch(`${API}/files/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    });
    // oxlint-disable-next-line unicorn/no-useless-spread -- copy the keys before deleting from the map
    for (const p of [...this.dirs.keys()]) if (within(p, path)) this.dirs.delete(p);
  }

  async stat(id: string) {
    const res = await fetch(`${API}/files/${id}?fields=${FIELDS},trashed`, { headers: { Authorization: `Bearer ${await this.token()}` } });
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(`Drive ${res.status}: ${await res.text()}`);
    const f = (await res.json()) as DriveFile & { trashed?: boolean };
    return f.trashed ? undefined : this.meta(f);
  }

  async read(id: string) {
    return (await this.fetch(`${API}/files/${id}?alt=media`)).text();
  }

  async create(name: string, content: string, folder = '', mime = MIME) {
    const boundary = `nt${crypto.randomUUID()}`;
    if (folder) await this.createFolder(folder);
    const parent = folder ? await this.dirId(folder) : await this.folder();
    const metadata = { name: mime === MIME ? ensureMd(name) : name, mimeType: mime, parents: [parent] };
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
    return this.meta(
      await this.json<DriveFile>(`${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      }),
      folder,
    );
  }

  async write(id: string, content: string, mime = MIME) {
    return this.meta(
      await this.json<DriveFile>(`${UPLOAD}/files/${id}?uploadType=media&fields=${FIELDS}`, {
        method: 'PATCH',
        headers: { 'Content-Type': `${mime}; charset=UTF-8` },
        body: content,
      }),
    );
  }

  async rename(id: string, name: string) {
    return this.meta(
      await this.json<DriveFile>(`${API}/files/${id}?fields=${FIELDS}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: ensureMd(name) }),
      }),
    );
  }

  /** Moves the file to the Drive trash rather than deleting it for good. */
  async remove(id: string) {
    await this.fetch(`${API}/files/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trashed: true }),
    });
  }

  /** Attachment path → Drive file id, as found or uploaded. */
  private files = new Map<string, string>();

  async writeAttachment(path: string, data: Blob) {
    const folder = parentPath(path);
    await this.createFolder(folder);
    const boundary = `nt${crypto.randomUUID()}`;
    const metadata = { name: baseName(path), parents: [await this.dirId(folder)] };
    const body = new Blob([
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
      `--${boundary}\r\nContent-Type: ${data.type || 'application/octet-stream'}\r\n\r\n`,
      data,
      `\r\n--${boundary}--`,
    ]);
    const f = await this.json<DriveFile>(`${UPLOAD}/files?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
    this.files.set(path, f.id);
  }

  private async fileId(path: string): Promise<string | undefined> {
    const known = this.files.get(path);
    if (known) return known;
    if (this.dirs.size === 0) await this.walk();
    const dir = this.dirs.get(parentPath(path));
    if (!dir) return undefined;
    const query = `'${dir}' in parents and name='${q(baseName(path))}' and trashed=false`;
    const id = (await this.json<{ files: DriveFile[] }>(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id)`)).files[0]?.id;
    if (id) this.files.set(path, id);
    return id;
  }

  async readAttachment(path: string) {
    const id = await this.fileId(path);
    return id ? (await this.fetch(`${API}/files/${id}?alt=media`)).blob() : undefined;
  }

  async listAttachments() {
    if (this.dirs.size === 0) await this.walk();
    const dir = this.dirs.get(ATTACHMENTS);
    if (!dir) return [];
    const files = await this.query(`'${dir}' in parents and trashed=false and mimeType!='${FOLDER}'`, 'id,name');
    return files.map((f) => {
      const path = `${ATTACHMENTS}/${f.name}`;
      this.files.set(path, f.id);
      return path;
    });
  }

  private configId?: string;

  private async findConfig(): Promise<string | undefined> {
    if (this.configId) return this.configId;
    const query = `'${await this.folder()}' in parents and name='${CONFIG}' and trashed=false`;
    const found = await this.json<{ files: DriveFile[] }>(`${API}/files?q=${encodeURIComponent(query)}&fields=files(id)`);
    return (this.configId = found.files[0]?.id);
  }

  async getConfig(): Promise<Config> {
    const id = await this.findConfig();
    return id ? JSON.parse(await this.read(id)) : {};
  }

  async setConfig(config: Config) {
    const id = await this.findConfig();
    const body = JSON.stringify(config, null, 2);
    if (id) await this.write(id, body, 'application/json');
    else this.configId = (await this.create(CONFIG, body, '', 'application/json')).id;
  }
}
