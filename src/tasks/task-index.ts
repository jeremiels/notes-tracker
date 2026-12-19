import type { NoteMeta, NoteStore } from '../storage/types';
import { parseTasks, type Task } from './parse';
import { parseTracker, type Tracker } from '../sport/tracker';
import { getIcon, getTemplateId } from '../notes/frontmatter';

/** Tasks, sport trackers and page icons of every note, re-reading only notes whose modified date changed. */
export class TaskIndex {
  private byNote = new Map<string, { modified: string; tasks: Task[]; tracker?: Tracker; icon?: string; template?: string }>();

  get all(): Task[] {
    return [...this.byNote.values()].flatMap((n) => n.tasks);
  }

  get trackers(): Tracker[] {
    return [...this.byNote.values()].flatMap((n) => (n.tracker ? [n.tracker] : []));
  }

  /** The note's page icon (front matter `icon:`), if any. */
  icon(noteId: string): string | undefined {
    return this.byNote.get(noteId)?.icon;
  }

  /** Id of the template the note was made from, if any. */
  template(noteId: string): string | undefined {
    return this.byNote.get(noteId)?.template;
  }

  /** Updates the index from known content (after an edit), without a read. */
  set(note: NoteMeta, markdown: string) {
    this.byNote.set(note.id, {
      modified: note.modified,
      tasks: parseTasks(note.id, note.name, markdown),
      tracker: parseTracker(note.id, note.name, markdown),
      icon: getIcon(markdown),
      template: getTemplateId(markdown),
    });
  }

  delete(noteId: string) {
    this.byNote.delete(noteId);
  }

  async refresh(store: NoteStore, notes: NoteMeta[]) {
    const ids = new Set(notes.map((n) => n.id));
    for (const id of this.byNote.keys()) if (!ids.has(id)) this.byNote.delete(id);
    const stale = notes.filter((n) => this.byNote.get(n.id)?.modified !== n.modified);
    const queue = [...stale];
    const worker = async () => {
      for (let n = queue.shift(); n; n = queue.shift()) this.set(n, await store.read(n.id));
    };
    await Promise.all(Array.from({ length: 4 }, worker));
  }

  clear() {
    this.byNote.clear();
  }
}
