import { LitElement, css, html, nothing } from 'lit';
import { GoogleAuth } from '../auth/google';
import { DriveStore } from '../storage/drive-store';
import { LocalStore } from '../storage/local-store';
import { title, type NoteMeta, type NoteStore } from '../storage/types';
import { CalendarSync } from '../calendar/calendar-sync';
import { isoDay, setDone, type Task } from '../tasks/parse';
import { TaskIndex } from '../tasks/task-index';
import './note-editor';
import './task-list';
import './sport-view';
import type { TaskView } from './task-list';
import { addEntry, newTracker, type Entry, type Tracker } from '../sport/tracker';

type View = TaskView | 'sport';

type SaveState = 'saved' | 'pending' | 'saving' | 'error';
const SAVE_DELAY = 800;
const SYNC_DELAY = 5000;

export class AppShell extends LitElement {
  static properties = {
    notes: { state: true },
    current: { state: true },
    content: { state: true },
    filter: { state: true },
    save: { state: true },
    error: { state: true },
    signedIn: { state: true },
    view: { state: true },
    tasks: { state: true },
    trackers: { state: true },
    syncState: { state: true },
    menu: { state: true },
  };
  /** Mobile only: whether the sidebar is shown instead of the main pane. */
  declare menu: boolean;
  declare view: View | 'note';
  declare tasks: Task[];
  declare trackers: Tracker[];
  declare syncState: string;
  declare notes: NoteMeta[];
  declare current?: NoteMeta;
  declare content: string;
  declare filter: string;
  declare save: SaveState;
  declare error: string;
  declare signedIn: boolean;

  private auth = new GoogleAuth(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '');
  private store: NoteStore = new LocalStore();
  private timer?: number;
  private draft?: { id: string; content: string };
  private index = new TaskIndex();
  private calendar = new CalendarSync(this.auth.getToken);
  private syncTimer?: number;
  private indexReady = false;

  constructor() {
    super();
    this.notes = [];
    this.content = '';
    this.filter = '';
    this.save = 'saved';
    this.error = '';
    this.signedIn = false;
    this.view = 'today';
    this.tasks = [];
    this.trackers = [];
    this.syncState = '';
    this.menu = false;
  }

  connectedCallback() {
    super.connectedCallback();
    addEventListener('beforeunload', this.onUnload);
    if (this.auth.configured && this.auth.remembered) void this.useDrive(false);
    else void this.refresh();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    removeEventListener('beforeunload', this.onUnload);
  }

  private onUnload = (e: BeforeUnloadEvent) => {
    if (this.draft) e.preventDefault();
  };

  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    try {
      this.error = '';
      return await fn();
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      return undefined;
    }
  }

  private async useDrive(interactive: boolean) {
    await this.run(async () => {
      if (interactive) await this.auth.signIn();
      else await this.auth.getToken();
      this.store = new DriveStore(this.auth.getToken, import.meta.env.VITE_NOTES_FOLDER || 'Notes');
      this.signedIn = true;
      this.current = undefined;
      this.index.clear();
    });
    await this.refresh();
  }

  private async signOut() {
    await this.flush();
    this.auth.signOut();
    this.store = new LocalStore();
    this.signedIn = false;
    this.current = undefined;
    this.index.clear();
    this.syncState = '';
    await this.refresh();
  }

  private async refresh() {
    const notes = await this.run(() => this.store.list());
    if (!notes) return;
    this.notes = notes.sort((a, b) => b.modified.localeCompare(a.modified));
    this.indexReady = false;
    if ((await this.run(() => this.index.refresh(this.store, this.notes))) === undefined && this.error) return;
    this.indexReady = true;
    this.syncIndex();
    this.scheduleSync(0);
  }

  private syncIndex() {
    this.tasks = this.index.all;
    this.trackers = this.index.trackers.sort((a, b) => a.noteName.localeCompare(b.noteName));
  }

  private async addEntry(e: CustomEvent<{ tracker: Tracker; entry: Entry }>) {
    const { tracker, entry } = e.detail;
    const note = this.notes.find((n) => n.id === tracker.noteId);
    if (!note) return;
    const meta = await this.run(async () => {
      const md = addEntry(await this.store.read(note.id), entry);
      const meta = await this.store.write(note.id, md);
      this.index.set(meta, md);
      return meta;
    });
    if (!meta) return;
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    this.syncIndex();
  }

  private async newTracker(e: CustomEvent<{ name: string; unit: string; goal?: number }>) {
    const { name, unit, goal } = e.detail;
    const md = newTracker(unit, goal);
    const meta = await this.run(() => this.store.create(name, md));
    if (!meta) return;
    this.index.set(meta, md);
    this.notes = [meta, ...this.notes];
    this.syncIndex();
  }

  /** Pushes dated tasks to Google Calendar, debounced. Only once every note is indexed. */
  private scheduleSync(delay = SYNC_DELAY) {
    if (!this.signedIn) return;
    clearTimeout(this.syncTimer);
    this.syncTimer = window.setTimeout(() => void this.syncCalendar(), delay);
  }

  private async syncCalendar() {
    if (!this.indexReady || !this.signedIn) return;
    this.syncState = 'Synchronisation de l’agenda…';
    const r = await this.run(() => this.calendar.sync(this.store, this.index.all));
    this.syncState = r
      ? `Agenda à jour ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
      : 'Agenda non synchronisé';
  }

  private async toggleTask(e: CustomEvent<{ task: Task; done: boolean }>) {
    const { task, done } = e.detail;
    const note = this.notes.find((n) => n.id === task.noteId);
    if (!note) return;
    if (this.current?.id === note.id) {
      this.content = setDone(this.content, task.line, done);
      this.draft = { id: note.id, content: this.content };
      await this.flush();
      return;
    }
    const meta = await this.run(async () => {
      const md = setDone(await this.store.read(note.id), task.line, done);
      const meta = await this.store.write(note.id, md);
      this.index.set(meta, md);
      return meta;
    });
    if (!meta) return;
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    this.syncIndex();
    this.scheduleSync();
  }

  private async openById(id: string) {
    const note = this.notes.find((n) => n.id === id);
    if (note) await this.open(note);
  }

  private async showView(view: View) {
    await this.flush();
    this.current = undefined;
    this.view = view;
    this.menu = false;
  }

  private async open(note: NoteMeta) {
    await this.flush();
    const text = await this.run(() => this.store.read(note.id));
    if (text === undefined) return;
    this.current = note;
    this.content = text;
    this.view = 'note';
    this.menu = false;
  }

  private async create() {
    await this.flush();
    const base = 'Sans titre';
    const taken = new Set(this.notes.map((n) => title(n.name)));
    let name = base;
    for (let i = 2; taken.has(name); i++) name = `${base} ${i}`;
    const note = await this.run(() => this.store.create(name, ''));
    if (!note) return;
    this.notes = [note, ...this.notes];
    this.current = note;
    this.content = '';
    this.view = 'note';
    this.menu = false;
  }

  private onChange(e: CustomEvent<string>) {
    if (!this.current) return;
    this.content = e.detail;
    this.draft = { id: this.current.id, content: e.detail };
    this.save = 'pending';
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), SAVE_DELAY);
  }

  /** Writes the pending draft, if any. */
  private async flush() {
    clearTimeout(this.timer);
    const draft = this.draft;
    if (!draft) return;
    this.draft = undefined;
    this.save = 'saving';
    const meta = await this.run(() => this.store.write(draft.id, draft.content));
    if (!meta) {
      this.draft ??= draft;
      this.save = 'error';
      return;
    }
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    if (this.current?.id === meta.id) this.current = meta;
    this.index.set(meta, draft.content);
    this.syncIndex();
    this.scheduleSync();
    this.save = this.draft ? 'pending' : 'saved';
  }

  private async rename(e: Event) {
    const input = e.target as HTMLInputElement;
    const name = input.value.trim();
    if (!this.current || !name || name === title(this.current.name)) return;
    const meta = await this.run(() => this.store.rename(this.current!.id, name));
    if (!meta) return;
    this.current = meta;
    this.notes = this.notes.map((n) => (n.id === meta.id ? meta : n));
    this.index.set(meta, this.content);
    this.syncIndex();
    this.scheduleSync();
  }

  private async removeNote() {
    const note = this.current;
    if (!note) return;
    this.draft = undefined;
    clearTimeout(this.timer);
    await this.run(() => this.store.remove(note.id));
    this.notes = this.notes.filter((n) => n.id !== note.id);
    this.current = undefined;
    this.view = 'today';
    this.save = 'saved';
    this.index.delete(note.id);
    this.syncIndex();
    this.scheduleSync();
  }

  private count(view: View) {
    const today = isoDay();
    if (view === 'inbox') return this.tasks.filter((t) => !t.done && !t.date).length;
    if (view === 'today') return this.tasks.filter((t) => !t.done && t.date && t.date <= today).length;
    return 0;
  }

  private get visible() {
    const f = this.filter.toLowerCase();
    return f ? this.notes.filter((n) => n.name.toLowerCase().includes(f)) : this.notes;
  }

  render() {
    const saveLabel = { saved: 'Enregistré', pending: 'Modifié…', saving: 'Enregistrement…', error: 'Non enregistré' }[this.save];
    return html`
      <aside class=${this.menu ? '' : 'hidden-mobile'}>
        <header>
          <strong>Notes</strong>
          <button @click=${this.create} title="Nouvelle note">＋</button>
        </header>
        <nav>
          ${(['today', 'upcoming', 'inbox', 'sport'] as const).map(
            (v) => html`<button class=${this.view === v ? 'active' : ''} @click=${() => this.showView(v)}>
              ${{ today: "Aujourd'hui", upcoming: 'À venir', inbox: 'Sans date', sport: 'Sport' }[v]}
              <span class="count">${this.count(v) || ''}</span>
            </button>`,
          )}
        </nav>
        <input
          type="search"
          placeholder="Rechercher…"
          .value=${this.filter}
          @input=${(e: Event) => (this.filter = (e.target as HTMLInputElement).value)}
        />
        <ul>
          ${this.visible.map(
            (n) => html`<li>
              <button class=${n.id === this.current?.id ? 'active' : ''} @click=${() => this.open(n)}>
                ${title(n.name)}
              </button>
            </li>`,
          )}
        </ul>
        <footer>
          <small>${this.store.label}</small>
          ${this.signedIn
            ? html`<button class="link" @click=${() => this.syncCalendar()} title="Synchroniser maintenant">
                ${this.syncState || 'Synchroniser l’agenda'}
              </button>`
            : nothing}
          ${!this.auth.configured
            ? html`<small class="muted">Ajoute VITE_GOOGLE_CLIENT_ID pour Google Drive</small>`
            : this.signedIn
              ? html`<button class="link" @click=${this.signOut}>Se déconnecter</button>`
              : html`<button class="link" @click=${() => this.useDrive(true)}>Se connecter à Google</button>`}
        </footer>
      </aside>
      <main class=${this.menu ? 'hidden-mobile' : ''}>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${this.current
          ? html`
              <div class="toolbar">
                <button class="back" @click=${async () => { await this.flush(); this.menu = true; }}>‹ Menu</button>
                <span class="status ${this.save}">${saveLabel}</span>
                <button class="link danger" @click=${this.removeNote}>Supprimer</button>
              </div>
              <input class="title" .value=${title(this.current.name)} @change=${this.rename} aria-label="Titre" />
              <note-editor .markdown=${this.content} @change=${this.onChange}></note-editor>
            `
          : html`
              <div class="toolbar"><button class="back" @click=${() => (this.menu = true)}>‹ Menu</button></div>
              ${this.view === 'sport'
                ? html`<sport-view
                    .trackers=${this.trackers}
                    @add-entry=${this.addEntry}
                    @new-tracker=${this.newTracker}
                    @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
                  ></sport-view>`
                : html`<task-list
                    .tasks=${this.tasks}
                    .view=${this.view === 'note' ? 'today' : this.view}
                    @toggle=${this.toggleTask}
                    @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
                  ></task-list>`}
            `}
      </main>
    `;
  }

  static styles = css`
    :host { display: grid; grid-template-columns: 260px 1fr; height: 100dvh; }
    aside { display: flex; flex-direction: column; gap: .5rem; padding: .75rem; background: var(--sidebar); border-right: 1px solid var(--line); min-height: 0; }
    header, footer, .toolbar { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
    footer { flex-direction: column; align-items: flex-start; margin-top: auto; }
    ul { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; }
    nav { display: flex; flex-direction: column; }
    nav button { display: flex; justify-content: space-between; }
    nav button, li button { width: 100%; text-align: left; padding: .4rem .5rem; border-radius: 6px; background: none; border: 0; color: inherit; font: inherit; cursor: pointer; }
    nav button:hover, nav button.active, li button:hover, li button.active { background: var(--hover); }
    .count { color: var(--muted); font-size: .8rem; }
    input[type='search'] { padding: .4rem .5rem; border: 1px solid var(--line); border-radius: 6px; background: var(--bg); color: inherit; font: inherit; }
    header button { border: 0; background: none; font-size: 1.2rem; cursor: pointer; color: inherit; }
    main { overflow: auto; padding: 1rem clamp(1rem, 5vw, 4rem); min-width: 0; }
    .title { width: 100%; font-size: 1.8rem; font-weight: 700; border: 0; outline: 0; background: none; color: inherit; margin: .5rem 0 1rem; }
    .status { font-size: .8rem; color: var(--muted); }
    .status.error { color: var(--danger); }
    .link { border: 0; background: none; color: var(--accent); cursor: pointer; font: inherit; padding: 0; }
    .danger { color: var(--danger); }
    .muted, .empty { color: var(--muted); }
    .error { color: var(--danger); background: var(--hover); padding: .5rem; border-radius: 6px; }
    .back { display: none; border: 0; background: none; color: var(--accent); font: inherit; cursor: pointer; }
    /* Editor content (note-editor renders in this shadow root) */
    .nt-editor .ProseMirror { outline: none; min-height: 60vh; line-height: 1.6; }
    .nt-editor p.is-editor-empty:first-child::before { content: attr(data-placeholder); color: var(--muted); float: left; height: 0; pointer-events: none; }
    .nt-editor ul[data-type='taskList'] { list-style: none; padding-left: .2rem; }
    .nt-editor ul[data-type='taskList'] li { display: flex; gap: .5rem; align-items: flex-start; }
    .nt-editor ul[data-type='taskList'] li > label { margin-top: .3rem; }
    .nt-editor ul[data-type='taskList'] li p { margin: 0; }
    .nt-editor ul[data-type='taskList'] li[data-checked='true'] > div { text-decoration: line-through; color: var(--muted); }
    .nt-editor pre { background: var(--hover); padding: .75rem; border-radius: 6px; overflow: auto; }
    .nt-editor code { font-family: ui-monospace, monospace; }
    .nt-editor blockquote { border-left: 3px solid var(--line); margin-left: 0; padding-left: 1rem; color: var(--muted); }
    @media (max-width: 720px) {
      :host { grid-template-columns: 1fr; }
      .hidden-mobile { display: none; }
      .back { display: inline; }
    }
  `;
}
customElements.define('app-shell', AppShell);
