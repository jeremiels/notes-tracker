import type { NoteMeta, NoteStore } from '../storage/types';
import { parseTasks, type Task } from './parse';
import { parseTracker, type Tracker } from '../sport/tracker';
import { getTemplateId } from '../notes/frontmatter';
import { excerpt, wordCount } from '../home/stats';
import { linkKey, parseLinks, type WikiLink } from '../notes/links';
import { countTags, parseTags, type TagCount } from '../notes/tags';
import { searchNotes, searchText, type SearchHit } from '../notes/search';
import { title } from '../storage/types';
import { isVeille, parseVeille, type Bookmark } from '../veille/veille';
import { parseEvent, type CulturalEvent } from '../events/events';

/** A note that links to another one, with the lines the links sit on. */
export interface Backlink {
  noteId: string;
  noteName: string;
  contexts: string[];
}

/** Tasks, sport trackers, templates, wiki links, tags, searchable text and previews of every note, re-reading only notes whose modified date changed. */
export class TaskIndex {
  private byNote = new Map<string, { modified: string; tasks: Task[]; tracker?: Tracker; event?: CulturalEvent; veille?: Bookmark[]; template?: string; excerpt: string; words: number; name: string; links: WikiLink[]; tags: string[]; text: string }>();

  get all(): Task[] {
    return [...this.byNote.values()].flatMap((n) => n.tasks);
  }

  get trackers(): Tracker[] {
    return [...this.byNote.values()].flatMap((n) => (n.tracker ? [n.tracker] : []));
  }

  /** Cultural events: notes made from the « Événement » template. */
  get events(): CulturalEvent[] {
    return [...this.byNote.values()].flatMap((n) => (n.event ? [n.event] : []));
  }

  /** Whether the note is a sport tracker (`suivi::`): it lives on the Sport page, not among the notes. */
  isTracker(noteId: string): boolean {
    return !!this.byNote.get(noteId)?.tracker;
  }

  /** The reading list's note (`veille::`), the first by name if there are several. */
  get veilleId(): string | undefined {
    const docs = [...this.byNote].filter(([, n]) => n.veille).sort(([, a], [, b]) => a.name.localeCompare(b.name));
    return docs[0]?.[0];
  }

  /** Saved links of the reading list, newest first as written. */
  get bookmarks(): Bookmark[] {
    const id = this.veilleId;
    return id ? this.byNote.get(id)!.veille! : [];
  }

  /** Whether the note is the reading list. */
  isVeille(noteId: string): boolean {
    return !!this.byNote.get(noteId)?.veille;
  }

  /** Sport trackers and the reading list are data, shown on their own pages, not among the notes. */
  isData(noteId: string): boolean {
    const n = this.byNote.get(noteId);
    return !!(n?.tracker || n?.veille);
  }

  /** Every note but trackers and the reading list. */
  private get prose() {
    return [...this.byNote].filter(([, n]) => !n.tracker && !n.veille);
  }

  /** Id of the template the note was made from, if any. */
  template(noteId: string): string | undefined {
    return this.byNote.get(noteId)?.template;
  }

  /** The note's first line of prose, for previews. */
  excerpt(noteId: string): string {
    return this.byNote.get(noteId)?.excerpt ?? '';
  }

  /** Words written across every note (trackers and the reading list aside). */
  get words(): number {
    let n = 0;
    for (const [, v] of this.prose) n += v.words;
    return n;
  }

  /** The note's tags (`#tag` and front matter `tags:`). */
  tags(noteId: string): string[] {
    return this.byNote.get(noteId)?.tags ?? [];
  }

  /** Every tag in use, with how many notes carry it. */
  get tagCounts(): TagCount[] {
    return countTags(this.prose.map(([, n]) => n.tags));
  }

  /** Full-text search over every note but data notes (see notes/search.ts). */
  search(query: string, limit?: number): SearchHit[] {
    const docs = this.prose.map(([id, n]) => ({ id, title: title(n.name), text: n.text, tags: n.tags }));
    return searchNotes(docs, query, limit);
  }

  /** Notes linking to the note named `name` (by title, as Obsidian resolves `[[Note]]`), itself excepted. */
  backlinks(noteId: string, name: string): Backlink[] {
    const key = linkKey(name);
    const out: Backlink[] = [];
    for (const [id, n] of this.byNote) {
      if (id === noteId) continue;
      const contexts = n.links.filter((l) => linkKey(l.target) === key).map((l) => l.context);
      if (contexts.length) out.push({ noteId: id, noteName: n.name, contexts: [...new Set(contexts)] });
    }
    return out.sort((a, b) => a.noteName.localeCompare(b.noteName));
  }

  /** Updates the index from known content (after an edit), without a read. */
  set(note: NoteMeta, markdown: string) {
    this.byNote.set(note.id, {
      modified: note.modified,
      tasks: parseTasks(note.id, note.name, markdown),
      tracker: parseTracker(note.id, note.name, markdown),
      veille: isVeille(markdown) ? parseVeille(markdown) : undefined,
      event: parseEvent(note.id, note.name, markdown),
      template: getTemplateId(markdown),
      excerpt: excerpt(markdown),
      words: wordCount(markdown),
      name: note.name,
      links: parseLinks(markdown),
      tags: parseTags(markdown),
      text: searchText(markdown),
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
