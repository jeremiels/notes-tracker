import { ensureMd, type Config, type NoteMeta, type NoteStore } from './types';

/**
 * Notes stored as plain .md files in one Google Drive folder.
 * With Google Drive for desktop on Windows, the same folder is a normal local
 * folder, so Obsidian or any editor can open it too.
 */
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const FIELDS = 'id,name,modifiedTime';
const MIME = 'text/markdown';
const CONFIG = '.notes-tracker.json';

interface DriveFile {
  id: string;
  name: string;
  modifiedTime: string;
}

const meta = (f: DriveFile): NoteMeta => ({ id: f.id, name: f.name, modified: f.modifiedTime });
const q = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export class DriveStore implements NoteStore {
  readonly label: string;
  private folderId?: string;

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

  async list() {
    const query = `'${await this.folder()}' in parents and trashed=false and name contains '.md'`;
    const files: DriveFile[] = [];
    let pageToken = '';
    do {
      const page = await this.json<{ files: DriveFile[]; nextPageToken?: string }>(
        `${API}/files?q=${encodeURIComponent(query)}&fields=nextPageToken,files(${FIELDS})&pageSize=1000&pageToken=${pageToken}`,
      );
      files.push(...page.files);
      pageToken = page.nextPageToken ?? '';
    } while (pageToken);
    return files.filter((f) => f.name.toLowerCase().endsWith('.md')).map(meta);
  }

  async read(id: string) {
    return (await this.fetch(`${API}/files/${id}?alt=media`)).text();
  }

  async create(name: string, content: string, mime = MIME) {
    const boundary = `nt${crypto.randomUUID()}`;
    const metadata = { name: mime === MIME ? ensureMd(name) : name, mimeType: mime, parents: [await this.folder()] };
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\nContent-Type: ${mime}; charset=UTF-8\r\n\r\n${content}\r\n--${boundary}--`;
    return meta(
      await this.json<DriveFile>(`${UPLOAD}/files?uploadType=multipart&fields=${FIELDS}`, {
        method: 'POST',
        headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
        body,
      }),
    );
  }

  async write(id: string, content: string, mime = MIME) {
    return meta(
      await this.json<DriveFile>(`${UPLOAD}/files/${id}?uploadType=media&fields=${FIELDS}`, {
        method: 'PATCH',
        headers: { 'Content-Type': `${mime}; charset=UTF-8` },
        body: content,
      }),
    );
  }

  async rename(id: string, name: string) {
    return meta(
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
    else this.configId = (await this.create(CONFIG, body, 'application/json')).id;
  }
}
