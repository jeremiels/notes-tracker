/** A note is a plain Markdown file. `id` is backend-specific (Drive file id, or local key). */
export interface NoteMeta {
  id: string;
  name: string; // file name, e.g. "Courses.md"
  modified: string; // ISO date
  /** Folder path from the notes root, "Projets/Client" ("" or absent = root). */
  folder?: string;
}

export interface NoteStore {
  readonly label: string;
  list(): Promise<NoteMeta[]>;
  read(id: string): Promise<string>;
  /** Creates the note in `folder` (default: the root). */
  create(name: string, content: string, folder?: string): Promise<NoteMeta>;
  /**
   * `base`: the text this one was edited from (default: the one last read). A store shared with other
   * devices compares it with what it holds now: if that changed, `content` is saved as a new note next
   * to it, whose metadata (another id) is returned.
   */
  write(id: string, content: string, base?: string): Promise<NoteMeta>;
  rename(id: string, name: string): Promise<NoteMeta>;
  remove(id: string): Promise<void>;
  /** Every folder path under the notes root, empty ones included (hidden ones like `.trash` left out). */
  folders(): Promise<string[]>;
  /** Creates the folder and any missing parent. */
  createFolder(path: string): Promise<void>;
  /** Moves the note into the folder ("" = root). The id may change (local folder: ids are paths). */
  move(id: string, folder: string): Promise<NoteMeta>;
  /** Renames the folder's last segment. Ids of notes inside may change. */
  renameFolder(path: string, name: string): Promise<void>;
  /** Removes the folder; refuses if it still holds notes. */
  removeFolder(path: string): Promise<void>;
  /** Small JSON settings shared across devices (e.g. the Google Calendar id). */
  getConfig(): Promise<Config>;
  setConfig(config: Config): Promise<void>;
  /** The note as it is now on the backend, undefined if it was deleted (only network stores: spots changes made elsewhere). */
  stat?(id: string): Promise<NoteMeta | undefined>;
  /** Writes a file (an image) at `path`, from the notes root: `attachments/…` (see attachments.ts). */
  writeAttachment?(path: string, data: Blob): Promise<void>;
  /** The file at `path`, undefined if there is none. */
  readAttachment?(path: string): Promise<Blob | undefined>;
  /** Every file of the attachments folder, as paths from the notes root. */
  listAttachments?(): Promise<string[]>;
}

export type Config = Record<string, string>;

export const ensureMd = (name: string) => (name.toLowerCase().endsWith('.md') ? name : `${name}.md`);
export const title = (name: string) => name.replace(/\.md$/i, '');
export const folderOf = (note: NoteMeta) => note.folder ?? '';
/** A folder or file name that the three backends (and Windows) accept. */
export const cleanName = (name: string) => name.replace(/[\\/:*?"<>|]/g, '-').trim();
