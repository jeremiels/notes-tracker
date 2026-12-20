import type { NoteMeta, NoteStore } from '../storage/types';
import { parseTasks, type Task } from './parse';
import { parseTracker, type Tracker } from '../sport/tracker';
import { getProps, getTemplateId } from '../notes/frontmatter';
import { getSpace, type Space } from '../notes/spaces';
import { excerpt, wordCount } from '../home/stats';
import { linkKey, parseLinks, type WikiLink } from '../notes/links';
import { countTags, parseTags, type TagCount } from '../notes/tags';
import { norm, searchNotes, searchText, type SearchDoc, type SearchHit } from '../notes/search';
import { title } from '../storage/types';
import { isVeille, parseVeille, type Bookmark } from '../veille/veille';
import { parseEvent, type CulturalEvent } from '../events/events';
import { isInbox, parseInbox, type Idea } from '../inbox/inbox';
import { parseHabit, type Habit } from '../habits/habits';
import { journalDay } from '../journal/daily';
import { logMonth, parseMonth, type MonthLog } from '../journal/monthly';
import { parseProgram, stepLines, type Program } from '../programs/programs';

/** Lets input and rendering run before the next piece of work (scheduler.yield where it exists). */
const yieldToMain = (): Promise<void> => {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  return s?.yield ? s.yield() : new Promise((resolve) => setTimeout(resolve, 0));
};

/** A note that links to another one, with the lines the links sit on. */
export interface Backlink {
  noteId: string;
  noteName: string;
  contexts: string[];
}

/** What the index keeps of one note: everything its views need, without reading the note again. Plain data, so it can be stored (see storage/snapshot.ts). */
export interface IndexEntry {
  modified: string;
  tasks: Task[];
  tracker?: Tracker;
  event?: CulturalEvent;
  veille?: Bookmark[];
  inbox?: Idea[];
  habit?: Habit;
  program?: Program;
  taskDoc?: boolean;
  journal?: string;
  month?: MonthLog & { ym: string };
  template?: string;
  space: Space;
  excerpt: string;
  words: number;
  name: string;
  links: (WikiLink & { key: string })[];
  tags: string[];
  text: string;
  folded: { title: string; text: string };
}

/** Tasks, sport trackers, templates, wiki links, tags, searchable text and previews of every note, re-reading only notes whose modified date changed. */
export class TaskIndex {
  private byNote = new Map<string, IndexEntry>();

  /**
   * Lists derived from every note, kept until a note changes: the shell reads them on each
   * render (every keystroke), and the same array back means child views don't re-render.
   * Callers must not change them in place.
   */
  private cache = new Map<string, unknown>();
  private ver = 0;

  /** Goes up whenever a note is added, changed or removed. */
  get version(): number {
    return this.ver;
  }

  private changed() {
    this.ver++;
    this.cache.clear();
  }

  private memo<T>(key: string, make: () => T): T {
    if (!this.cache.has(key)) this.cache.set(key, make());
    return this.cache.get(key) as T;
  }

  get all(): Task[] {
    return this.memo('all', () => [...this.byNote.values()].flatMap((n) => n.tasks));
  }

  /** Sport trackers, by name. */
  get trackers(): Tracker[] {
    return this.memo('trackers', () =>
      [...this.byNote.values()].flatMap((n) => (n.tracker ? [n.tracker] : [])).sort((a, b) => a.noteName.localeCompare(b.noteName)),
    );
  }

  /** Cultural events: notes made from the « Événement » template. */
  get events(): CulturalEvent[] {
    return this.memo('events', () => [...this.byNote.values()].flatMap((n) => (n.event ? [n.event] : [])));
  }

  /** Habits of the space (`habitude::`), by name. */
  habits(space: Space = 'perso'): Habit[] {
    return this.memo(`habits:${space}`, () =>
      [...this.byNote.values()]
        .flatMap((n) => (n.habit && n.space === space ? [n.habit] : []))
        .sort((a, b) => a.noteName.localeCompare(b.noteName)),
    );
  }

  /** Programmes of the space (`modele: programme`), by start day then name. */
  programs(space: Space = 'perso'): Program[] {
    return this.memo(`programs:${space}`, () =>
      [...this.byNote.values()]
        .flatMap((n) => (n.program && n.space === space ? [n.program] : []))
        .sort((a, b) => (a.start ?? '9999').localeCompare(b.start ?? '9999') || a.noteName.localeCompare(b.noteName)),
    );
  }

  /** Whether the note is a habit: it lives on the Habitudes page, not among the notes. */
  isHabit(noteId: string): boolean {
    return !!this.byNote.get(noteId)?.habit;
  }

  /** Whether the note is a sport tracker (`suivi::`): it lives on the Sport page, not among the notes. */
  isTracker(noteId: string): boolean {
    return !!this.byNote.get(noteId)?.tracker;
  }

  /** The space's reading list note (`veille::`, with `espace: pro` for pro), the first by name if there are several. */
  veilleId(space: Space = 'perso'): string | undefined {
    return this.memo(`veilleId:${space}`, () => {
      const docs = [...this.byNote].filter(([, n]) => n.veille && n.space === space).sort(([, a], [, b]) => a.name.localeCompare(b.name));
      return docs[0]?.[0];
    });
  }

  /** Saved links of the space's reading list, newest first as written. */
  bookmarks(space: Space = 'perso'): Bookmark[] {
    const id = this.veilleId(space);
    return id ? this.byNote.get(id)!.veille! : [];
  }

  /** The space's Inbox note (`inbox::`, with `espace: pro` for pro), the first by name if there are several. */
  inboxId(space: Space = 'perso'): string | undefined {
    return this.memo(`inboxId:${space}`, () => {
      const docs = [...this.byNote].filter(([, n]) => n.inbox && n.space === space).sort(([, a], [, b]) => a.name.localeCompare(b.name));
      return docs[0]?.[0];
    });
  }

  /** Ideas waiting in the space's Inbox, newest first as written. */
  ideas(space: Space = 'perso'): Idea[] {
    const id = this.inboxId(space);
    return id ? this.byNote.get(id)!.inbox! : [];
  }

  /** The space's « Tâches » note (front matter `role: taches`), where ideas from the Inbox become tasks. */
  taskDocId(space: Space = 'perso'): string | undefined {
    return this.memo(`taskDocId:${space}`, () => {
      const docs = [...this.byNote].filter(([, n]) => n.taskDoc && n.space === space).sort(([, a], [, b]) => a.name.localeCompare(b.name));
      return docs[0]?.[0];
    });
  }

  /** Whether the note is a « Tâches » note: its tasks show in the task views, the note itself stays out of the notes. */
  isTaskDoc(noteId: string): boolean {
    return !!this.byNote.get(noteId)?.taskDoc;
  }

  /** Whether the note is an Inbox. */
  isInbox(noteId: string): boolean {
    return !!this.byNote.get(noteId)?.inbox;
  }

  /** Whether the note is a cultural event (perso, like sport). */
  isEvent(noteId: string): boolean {
    return !!this.byNote.get(noteId)?.event;
  }

  /** Whether the note is the reading list. */
  isVeille(noteId: string): boolean {
    return !!this.byNote.get(noteId)?.veille;
  }

  /** Sport trackers, habits, the reading list and the Inbox are data, shown on their own pages, not among the notes. */
  isData(noteId: string): boolean {
    const n = this.byNote.get(noteId);
    return !!(n?.tracker || n?.veille || n?.inbox || n?.habit || n?.taskDoc);
  }

  /** Every note but trackers, habits, the reading list, the Inbox and the « Tâches » notes. */
  private get prose() {
    return this.memo('prose', () => [...this.byNote].filter(([, n]) => !n.tracker && !n.veille && !n.inbox && !n.habit && !n.taskDoc));
  }

  /** The space's daily notes by ISO day (journal notes with a `date:`), the first by name when a day has several. */
  dailyNotes(space: Space = 'perso'): ReadonlyMap<string, string> {
    return this.memo(`daily:${space}`, () => {
      const out = new Map<string, string>();
      const docs = this.prose.filter(([, n]) => n.journal && n.space === space).sort(([, a], [, b]) => a.name.localeCompare(b.name));
      for (const [id, n] of docs) if (!out.has(n.journal!)) out.set(n.journal!, id);
      return out;
    });
  }

  /** The space's monthly logs by month ("2026-12"), the first by name when a month has several. */
  monthlyNotes(space: Space = 'perso'): ReadonlyMap<string, string> {
    return this.memo(`monthly:${space}`, () => {
      const out = new Map<string, string>();
      const docs = this.prose.filter(([, n]) => n.month && n.space === space).sort(([, a], [, b]) => a.name.localeCompare(b.name));
      for (const [id, n] of docs) if (!out.has(n.month!.ym)) out.set(n.month!.ym, id);
      return out;
    });
  }

  /** Goals, tasks and calendar lines of a monthly log. */
  monthLog(noteId: string): MonthLog | undefined {
    return this.byNote.get(noteId)?.month;
  }

  /** Id of the template the note was made from, if any. */
  template(noteId: string): string | undefined {
    return this.byNote.get(noteId)?.template;
  }

  /** The note's space (front matter `espace:`); sport trackers and events are perso. */
  space(noteId: string): Space {
    const n = this.byNote.get(noteId);
    return n && !n.tracker && !n.event ? n.space : 'perso';
  }

  /** The note's first line of prose, for previews. */
  excerpt(noteId: string): string {
    return this.byNote.get(noteId)?.excerpt ?? '';
  }

  /** Words written across every note (in one space, if given; trackers and the reading list aside). */
  words(space?: Space): number {
    return this.memo(`words:${space ?? ''}`, () => {
      let n = 0;
      for (const [, v] of this.prose) if (!space || v.space === space) n += v.words;
      return n;
    });
  }

  /** The note's tags (`#tag` and front matter `tags:`). */
  tags(noteId: string): string[] {
    return this.byNote.get(noteId)?.tags ?? [];
  }

  /** Every tag in use (in one space, if given), with how many notes carry it. */
  tagCounts(space?: Space): TagCount[] {
    return this.memo(`tags:${space ?? ''}`, () =>
      countTags(this.prose.filter(([, n]) => !space || n.space === space).map(([, n]) => n.tags)),
    );
  }

  /** Full-text search over every note but data notes (see notes/search.ts). */
  search(query: string, limit?: number): SearchHit[] {
    const docs = this.memo('searchDocs', () =>
      this.prose.map(([id, n]): SearchDoc => ({ id, title: title(n.name), text: n.text, tags: n.tags, folded: n.folded })),
    );
    return searchNotes(docs, query, limit);
  }

  /** Notes linking to the note named `name` (by title, as Obsidian resolves `[[Note]]`), itself excepted. */
  backlinks(noteId: string, name: string): Backlink[] {
    const key = linkKey(name);
    return this.memo(`backlinks:${noteId}\n${key}`, () => {
      const out: Backlink[] = [];
      for (const [id, n] of this.byNote) {
        if (id === noteId) continue;
        const contexts = n.links.filter((l) => l.key === key).map((l) => l.context);
        if (contexts.length) out.push({ noteId: id, noteName: n.name, contexts: [...new Set(contexts)] });
      }
      return out.sort((a, b) => a.noteName.localeCompare(b.noteName));
    });
  }

  /** Updates the index from known content (after an edit), without a read. */
  set(note: NoteMeta, markdown: string) {
    const ym = logMonth(markdown);
    const month = ym ? { ym, ...parseMonth(note.id, note.name, markdown) } : undefined;
    // A monthly log's goals are checkboxes, not tasks: they stay out of the task views.
    const goals = new Set(month?.goals.map((g) => g.line));
    // A programme's undated checkboxes are its steps, not tasks.
    for (const l of stepLines(markdown)) goals.add(l);
    const text = searchText(markdown);
    this.byNote.set(note.id, {
      modified: note.modified,
      tasks: parseTasks(note.id, note.name, markdown).filter((t) => !goals.has(t.line)),
      month,
      tracker: parseTracker(note.id, note.name, markdown),
      veille: isVeille(markdown) ? parseVeille(markdown) : undefined,
      inbox: isInbox(markdown) ? parseInbox(markdown) : undefined,
      habit: parseHabit(note.id, note.name, markdown),
      program: parseProgram(note.id, note.name, markdown),
      taskDoc: getProps(markdown).get('role') === 'taches' || undefined,
      event: parseEvent(note.id, note.name, markdown),
      journal: journalDay(markdown),
      template: getTemplateId(markdown),
      space: getSpace(markdown),
      excerpt: excerpt(markdown),
      words: wordCount(markdown),
      name: note.name,
      links: parseLinks(markdown).map((l) => ({ ...l, key: linkKey(l.target) })),
      tags: parseTags(markdown),
      text,
      folded: { title: norm(title(note.name)), text: norm(text) },
    });
    this.changed();
  }

  delete(noteId: string) {
    if (this.byNote.delete(noteId)) this.changed();
  }

  async refresh(store: NoteStore, notes: NoteMeta[]) {
    const ids = new Set(notes.map((n) => n.id));
    for (const id of this.byNote.keys()) if (!ids.has(id)) this.delete(id);
    const stale = notes.filter((n) => this.byNote.get(n.id)?.modified !== n.modified);
    const queue = [...stale];
    // Parsing hundreds of notes in one go blocks the page: the main thread gets a turn every ~40 ms.
    let slice = performance.now();
    const worker = async () => {
      for (let n = queue.shift(); n; n = queue.shift()) {
        this.set(n, await store.read(n.id));
        if (performance.now() - slice > 40) {
          await yieldToMain();
          slice = performance.now();
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
  }

  clear() {
    this.byNote.clear();
    this.changed();
  }

  /** Every note's entry, to keep until the next visit. */
  entries(): [string, IndexEntry][] {
    return [...this.byNote];
  }

  /** Puts back entries kept from a previous visit: refresh() then re-reads only the notes changed since. */
  restore(entries: [string, IndexEntry][]) {
    this.byNote = new Map(entries);
    this.changed();
  }
}
