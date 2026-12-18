/** A note is a plain Markdown file. `id` is backend-specific (Drive file id, or local key). */
export interface NoteMeta {
  id: string;
  name: string; // file name, e.g. "Courses.md"
  modified: string; // ISO date
}

export interface NoteStore {
  readonly label: string;
  list(): Promise<NoteMeta[]>;
  read(id: string): Promise<string>;
  create(name: string, content: string): Promise<NoteMeta>;
  write(id: string, content: string): Promise<NoteMeta>;
  rename(id: string, name: string): Promise<NoteMeta>;
  remove(id: string): Promise<void>;
  /** Small JSON settings shared across devices (e.g. the Google Calendar id). */
  getConfig(): Promise<Config>;
  setConfig(config: Config): Promise<void>;
}

export type Config = Record<string, string>;

export const ensureMd = (name: string) => (name.toLowerCase().endsWith('.md') ? name : `${name}.md`);
export const title = (name: string) => name.replace(/\.md$/i, '');
