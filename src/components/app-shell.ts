import { LitElement, css, html, nothing } from 'lit';
import { CALENDAR_SCOPE, DRIVE_SCOPE, GoogleAuth } from '../auth/google';
import { FolderStore } from '../storage/folder-store';
import { settings, type StorageMode } from '../settings';
import { DriveStore } from '../storage/drive-store';
import { LocalStore } from '../storage/local-store';
import { title, type NoteMeta, type NoteStore } from '../storage/types';
import { CalendarSync } from '../calendar/calendar-sync';
import { isoDay, setDone, type Task } from '../tasks/parse';
import { TaskIndex } from '../tasks/task-index';
import './note-editor';
import './task-list';
import './sport-view';
import type { SportView } from './sport-view';
import { takeSharedFiles } from '../sport/shared-files';
import type { TaskView } from './task-list';
import { addEntry, newTracker, type Entry, type Tracker } from '../sport/tracker';
import { icon, type IconName } from '../ui/icon';
import { base } from '../ui/base';

type View = TaskView | 'sport' | 'settings';

/** Shown instead of the app when storage needs a click (folder permission, Google sign-in). */
interface Blocker {
  text: string;
  action: string;
  run: () => Promise<void>;
}

type SaveState = 'saved' | 'pending' | 'saving' | 'error';
const SAVE_DELAY = 800;
const SYNC_DELAY = 5000;
const TOAST_DELAY = 8000;
const VIEW_LABELS: Record<View, string> = { today: "Aujourd'hui", upcoming: 'À venir', inbox: 'Sans date', sport: 'Sport', settings: 'Réglages' };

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
    blocker: { state: true },
    notesOpen: { state: true },
    more: { state: true },
  };
  /** Whether the sidebar's Notes section is expanded. */
  declare notesOpen: boolean;
  /** Whether the note's ⋯ menu is open. */
  declare more: boolean;
  private toastTimer?: number;
  declare blocker?: Blocker;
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
    this.notesOpen = true;
    this.more = false;
  }

  connectedCallback() {
    super.connectedCallback();
    addEventListener('beforeunload', this.onUnload);
    void this.openStore().then(() => this.importShared());
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    removeEventListener('beforeunload', this.onUnload);
    removeEventListener('pointerdown', this.closeMore);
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

  /**
   * Opens the storage chosen in settings. Google is only contacted when Drive
   * storage or Calendar sync is turned on. `interactive` is true from a click.
   */
  private async openStore(interactive = false, picked?: FolderStore) {
    await this.flush();
    this.current = undefined;
    this.blocker = undefined;
    this.index.clear();
    this.notes = [];
    this.syncIndex();
    this.syncState = '';
    // Without a Google Client ID, Drive can't work: fall back to the browser.
    const mode = settings.storage === 'drive' && !this.auth.configured ? 'browser' : settings.storage;
    this.auth.setScopes([...(mode === 'drive' ? [DRIVE_SCOPE] : []), ...(settings.calendar ? [CALENDAR_SCOPE] : [])]);
    this.signedIn = false;
    if (this.auth.configured && this.auth.needed && (interactive || this.auth.remembered)) {
      this.signedIn = (await this.run(() => (interactive ? this.auth.signIn() : this.auth.getToken()))) !== undefined;
    }
    const signIn = { text: 'Connecte-toi à Google pour ouvrir tes notes Drive.', action: 'Se connecter', run: () => this.openStore(true) };
    if (mode === 'drive') {
      if (!this.signedIn) return void (this.blocker = signIn);
      this.store = new DriveStore(this.auth.getToken, import.meta.env.VITE_NOTES_FOLDER || 'Notes');
    } else if (mode === 'folder') {
      const store = picked ?? (await this.run(() => FolderStore.restore().then((r) => r.store ?? r)));
      if (store instanceof FolderStore) this.store = store;
      else if (store?.grant) {
        const grant = store.grant;
        return void (this.blocker = {
          text: `Autorise l'accès au dossier « ${store.name} ».`,
          action: 'Autoriser',
          run: async () => {
            const s = await this.run(grant);
            if (s) await this.openStore(false, s);
          },
        });
      } else {
        return void (this.blocker = { text: 'Choisis le dossier de tes notes.', action: 'Choisir un dossier', run: () => this.pickFolder() });
      }
    } else {
      this.store = new LocalStore();
    }
    await this.refresh();
  }

  /** Opened from the Android share sheet with .fit files: show them in the Sport view. */
  private async importShared() {
    if (!new URLSearchParams(location.search).has('shared')) return;
    history.replaceState(null, '', location.pathname);
    const files = await this.run(takeSharedFiles);
    if (!files?.length) return;
    await this.showView('sport');
    await this.updateComplete;
    await this.shadowRoot!.querySelector<SportView>('sport-view')?.importFileList(files);
  }

  private async pickFolder() {
    const store = await this.run(() => FolderStore.pick());
    if (!store) return;
    settings.storage = 'folder';
    await this.openStore(false, store);
  }

  private async setStorage(mode: StorageMode) {
    if (mode === settings.storage && !this.blocker) return;
    if (mode === 'folder') return this.pickFolder();
    settings.storage = mode;
    await this.openStore(mode === 'drive');
  }

  private async setCalendar(on: boolean) {
    settings.calendar = on;
    if (!on && settings.storage !== 'drive') this.auth.signOut();
    await this.openStore(on);
  }

  private async signOut() {
    this.auth.signOut();
    await this.openStore();
  }

  private async refresh() {
    if (this.blocker) return;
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
    if (!this.signedIn || !settings.calendar) return;
    clearTimeout(this.syncTimer);
    this.syncTimer = window.setTimeout(() => void this.syncCalendar(), delay);
  }

  private async syncCalendar() {
    if (!this.indexReady || !this.signedIn || !settings.calendar) return;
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

  private renderSettings() {
    const mode = settings.storage;
    const google = this.auth.configured;
    const option = (value: StorageMode, label: string, hint: string, disabled = false) => html`
      <label class="option ${disabled ? 'disabled' : ''}">
        <input type="radio" name="storage" .checked=${mode === value} ?disabled=${disabled} @change=${() => this.setStorage(value)} />
        <span><b>${label}</b><small>${hint}</small></span>
      </label>`;
    return html`
      <section class="settings">
        <h1 class="page-title">Réglages</h1>
        <h2 class="section-label">Stockage des notes</h2>
        <div class="card">
          ${option('browser', 'Ce navigateur', 'Aucun compte, hors ligne. Les notes restent sur cet appareil.')}
          ${option('folder', 'Un dossier sur cet ordinateur', FolderStore.supported
            ? 'De vrais fichiers .md (un coffre Obsidian par exemple). Aucun cloud.'
            : 'Disponible dans Chrome ou Edge sur ordinateur.', !FolderStore.supported)}
          ${mode === 'folder' && this.store instanceof FolderStore
            ? html`<p class="sub">${this.store.label} · <button class="link" @click=${this.pickFolder}>Changer de dossier</button></p>`
            : nothing}
          ${option('drive', 'Google Drive', google
            ? 'Fichiers .md dans un dossier Drive, accessibles depuis le PC et le mobile.'
            : 'Nécessite un Client ID Google (voir README).', !google)}
        </div>
        <p class="hint">Changer de stockage ne déplace pas les notes existantes.</p>
        <h2 class="section-label">Google Agenda</h2>
        <div class="card">
          <label class="option ${google ? '' : 'disabled'}">
            <input type="checkbox" .checked=${settings.calendar} ?disabled=${!google} @change=${(e: Event) => this.setCalendar((e.target as HTMLInputElement).checked)} />
            <span><b>Copier les tâches datées dans Google Agenda</b><small>Dans un agenda dédié « Tâches (Notes) ». Désactivé par défaut.</small></span>
          </label>
          ${this.auth.needed && google
            ? html`<p class="sub">${this.signedIn
                ? html`Compte Google connecté · <button class="link" @click=${this.signOut}>Se déconnecter</button>`
                : html`Non connecté · <button class="link" @click=${() => this.openStore(true)}>Se connecter</button>`}</p>`
            : nothing}
        </div>
      </section>
    `;
  }

  private get visible() {
    const f = this.filter.toLowerCase();
    return f ? this.notes.filter((n) => n.name.toLowerCase().includes(f)) : this.notes;
  }

  updated(changed: Map<string, unknown>) {
    if (changed.has('error') && this.error) {
      clearTimeout(this.toastTimer);
      this.toastTimer = window.setTimeout(() => (this.error = ''), TOAST_DELAY);
    }
  }

  private closeMore = (e: Event) => {
    if (e.composedPath().some((el) => el instanceof HTMLElement && el.classList.contains('more'))) return;
    this.more = false;
    removeEventListener('pointerdown', this.closeMore);
  };

  private toggleMore() {
    this.more = !this.more;
    if (this.more) addEventListener('pointerdown', this.closeMore);
    else removeEventListener('pointerdown', this.closeMore);
  }

  private async deleteFromMenu() {
    this.more = false;
    removeEventListener('pointerdown', this.closeMore);
    await this.removeNote();
  }

  private renderSidebar() {
    const navItem = (v: View, name: IconName) => html`
      <button class="item ${this.view === v && !this.current ? 'active' : ''}" @click=${() => this.showView(v)}>
        ${icon(name)}<span class="label">${VIEW_LABELS[v]}</span>
        ${this.count(v) ? html`<span class="count">${this.count(v)}</span>` : nothing}
      </button>`;
    return html`
      <aside class=${this.menu ? '' : 'hidden-mobile'}>
        <header>
          <span class="brand"><span class="logo">N</span>Notes</span>
          <button class="icon-btn" @click=${this.create} title="Nouvelle note" aria-label="Nouvelle note" ?disabled=${!!this.blocker}>${icon('compose')}</button>
        </header>
        <label class="search">
          ${icon('search')}
          <input
            type="search"
            placeholder="Rechercher"
            .value=${this.filter}
            @input=${(e: Event) => (this.filter = (e.target as HTMLInputElement).value)}
          />
        </label>
        <nav>
          ${navItem('today', 'sun')}
          ${navItem('upcoming', 'calendar')}
          ${navItem('inbox', 'inbox')}
          ${navItem('sport', 'activity')}
        </nav>
        <div class="section">
          <button class="section-head" @click=${() => (this.notesOpen = !this.notesOpen)} aria-expanded=${this.notesOpen}>
            <span class="chev ${this.notesOpen ? 'open' : ''}">${icon('chevron')}</span>Notes
          </button>
          <button class="icon-btn small" @click=${this.create} title="Nouvelle note" aria-label="Nouvelle note" ?disabled=${!!this.blocker}>${icon('plus')}</button>
        </div>
        <ul ?hidden=${!this.notesOpen}>
          ${this.visible.map(
            (n) => html`<li>
              <button class="item ${n.id === this.current?.id ? 'active' : ''}" @click=${() => this.open(n)}>
                ${icon('file')}<span class="label">${title(n.name)}</span>
              </button>
            </li>`,
          )}
          ${this.filter && !this.visible.length ? html`<li class="none">Aucune note</li>` : nothing}
        </ul>
        <footer>
          ${this.signedIn && settings.calendar
            ? html`<button class="item" @click=${() => this.syncCalendar()} title="Synchroniser maintenant">
                ${icon('sync')}<span class="label">${this.syncState || 'Synchroniser l’agenda'}</span>
              </button>`
            : nothing}
          <button class="item ${this.view === 'settings' && !this.current ? 'active' : ''}" @click=${() => this.showView('settings')}>
            ${icon('settings')}<span class="label">Réglages</span>
          </button>
          <small class="store">${this.blocker ? 'Stockage non ouvert' : this.store.label}</small>
        </footer>
      </aside>
    `;
  }

  private renderTopbar() {
    const menuBtn = html`<button class="icon-btn back" @click=${async () => { await this.flush(); this.menu = true; }} aria-label="Menu">${icon('panel')}</button>`;
    if (this.current && !this.blocker) {
      const save = {
        saved: { name: 'cloud', label: 'Enregistré' },
        pending: { name: 'cloud', label: 'Modifié' },
        saving: { name: 'loader', label: 'Enregistrement…' },
        error: { name: 'cloud-off', label: 'Non enregistré' },
      }[this.save] as { name: IconName; label: string };
      return html`
        <div class="topbar">
          ${menuBtn}
          <nav class="crumbs" aria-label="Fil d'Ariane">
            <span class="muted">Notes</span><span class="sep">/</span><span class="crumb">${title(this.current.name)}</span>
          </nav>
          <span class="status ${this.save}" title=${save.label}>${icon(save.name)}<span>${save.label}</span></span>
          <div class="more">
            <button class="icon-btn" @click=${this.toggleMore} aria-label="Plus d'actions" aria-expanded=${this.more}>${icon('more')}</button>
            ${this.more
              ? html`<div class="menu" role="menu">
                  <button role="menuitem" class="danger" @click=${this.deleteFromMenu}>${icon('trash')}Supprimer la note</button>
                </div>`
              : nothing}
          </div>
        </div>`;
    }
    const v = this.view === 'note' ? 'today' : this.view;
    return html`
      <div class="topbar">
        ${menuBtn}
        <nav class="crumbs"><span class="crumb">${VIEW_LABELS[v]}</span></nav>
      </div>`;
  }

  private renderMain() {
    if (this.blocker) {
      return html`
        <div class="page">
          <div class="blocker"><p>${this.blocker.text}</p><button class="btn primary" @click=${this.blocker.run}>${this.blocker.action}</button></div>
          ${this.view === 'settings' ? this.renderSettings() : nothing}
        </div>`;
    }
    if (this.current) {
      return html`
        <div class="page doc">
          <input class="title" .value=${title(this.current.name)} @change=${this.rename} aria-label="Titre" placeholder="Sans titre" />
          <note-editor .markdown=${this.content} @change=${this.onChange}></note-editor>
        </div>`;
    }
    if (this.view === 'settings') return html`<div class="page">${this.renderSettings()}</div>`;
    if (this.view === 'sport') {
      return html`<div class="page wide"><sport-view
        .trackers=${this.trackers}
        @add-entry=${this.addEntry}
        @new-tracker=${this.newTracker}
        @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
      ></sport-view></div>`;
    }
    return html`<div class="page wide"><task-list
      .tasks=${this.tasks}
      .view=${this.view === 'note' ? 'today' : this.view}
      @toggle=${this.toggleTask}
      @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
    ></task-list></div>`;
  }

  render() {
    return html`
      ${this.renderSidebar()}
      <main class=${this.menu ? 'hidden-mobile' : ''}>
        ${this.renderTopbar()}
        <div class="scroll">${this.renderMain()}</div>
      </main>
      ${this.error
        ? html`<div class="toast" role="alert">
            ${icon('alert')}<span>${this.error}</span>
            <button class="icon-btn small" @click=${() => (this.error = '')} aria-label="Fermer">${icon('x')}</button>
          </div>`
        : nothing}
    `;
  }

  static styles = [base, css`
    :host { display: grid; grid-template-columns: 248px 1fr; height: 100dvh; }

    /* Sidebar */
    aside { display: flex; flex-direction: column; gap: 2px; padding: 8px; background: var(--sidebar); border-right: 1px solid var(--line); min-height: 0; color: var(--text-2); }
    aside header { display: flex; align-items: center; justify-content: space-between; height: 36px; padding: 0 2px 0 6px; margin-bottom: 4px; }
    .brand { display: flex; align-items: center; gap: 8px; font-weight: 600; color: var(--text); }
    .logo { display: grid; place-items: center; width: 20px; height: 20px; border-radius: 5px; background: var(--accent); color: var(--on-accent); font-size: 11px; font-weight: 700; }
    .item { display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; padding: 0 8px; border: 0; border-radius: var(--radius); background: none; color: inherit; text-align: left; cursor: pointer; transition: background var(--fast) var(--ease); }
    .item .icon { color: var(--muted); }
    .item:hover { background: var(--hover); }
    .item.active { background: var(--active); color: var(--text); font-weight: 500; }
    .item.active .icon { color: var(--text); }
    .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .count { font-size: 12px; color: var(--muted); font-variant-numeric: tabular-nums; }
    .search { display: flex; align-items: center; gap: 8px; height: 30px; padding: 0 8px; border-radius: var(--radius); color: var(--muted); cursor: text; transition: background var(--fast) var(--ease); }
    .search:hover, .search:focus-within { background: var(--hover); }
    .search input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; padding: 0; color: var(--text); }
    .search input::placeholder { color: var(--muted); }
    nav { display: flex; flex-direction: column; gap: 1px; }
    .section { display: flex; align-items: center; justify-content: space-between; margin-top: 14px; padding-right: 2px; }
    .section-head { display: flex; align-items: center; gap: 4px; height: 26px; padding: 0 6px 0 4px; border: 0; border-radius: var(--radius); background: none; color: var(--muted); font-size: 12px; font-weight: 500; cursor: pointer; }
    .section-head:hover { background: var(--hover); color: var(--text-2); }
    .section .icon-btn { opacity: 0; }
    .section:hover .icon-btn, .section .icon-btn:focus-visible { opacity: 1; }
    .chev { display: inline-grid; transition: transform var(--fast) var(--ease); }
    .chev .icon { width: 12px; height: 12px; }
    .chev.open { transform: rotate(90deg); }
    .icon-btn.small { width: 22px; height: 22px; }
    .icon-btn.small .icon { width: 14px; height: 14px; }
    ul { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; display: flex; flex-direction: column; gap: 1px; }
    ul[hidden] { display: none; }
    .none { padding: 4px 8px; color: var(--muted); font-size: 13px; }
    aside footer { display: flex; flex-direction: column; gap: 1px; margin-top: auto; padding-top: 8px; border-top: 1px solid var(--line); }
    .store { padding: 4px 8px 0; color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

    /* Main */
    main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
    .topbar { display: flex; align-items: center; gap: 8px; height: 44px; padding: 0 12px; flex: none; }
    .crumbs { display: flex; flex-direction: row; align-items: center; gap: 6px; flex: 1; min-width: 0; font-size: 13px; }
    .crumb { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .sep { color: var(--muted); opacity: .6; }
    .status { display: flex; align-items: center; gap: 6px; font-size: 12px; color: var(--muted); }
    .status .icon { width: 14px; height: 14px; }
    .status.saving .icon { animation: spin 1s linear infinite; }
    .status.error { color: var(--danger); }
    @keyframes spin { to { transform: rotate(360deg); } }
    .more { position: relative; }
    .menu { position: absolute; right: 0; top: calc(100% + 4px); z-index: 20; min-width: 200px; padding: 4px; background: var(--bg-elev); border-radius: 8px; box-shadow: var(--shadow-pop); animation: pop var(--fast) var(--ease); }
    .menu button { display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; padding: 0 8px; border: 0; border-radius: var(--radius-sm); background: none; cursor: pointer; text-align: left; }
    .menu button:hover { background: var(--hover); }
    .danger { color: var(--danger); }
    @keyframes pop { from { opacity: 0; transform: translateY(-4px) scale(.98); } }
    .scroll { flex: 1; overflow: auto; }
    .page { max-width: 720px; margin: 0 auto; padding: 0 clamp(16px, 5vw, 48px) 30vh; }
    .page.wide { max-width: 880px; padding-bottom: 4rem; }
    .doc { padding-top: 6vh; }
    .title { width: 100%; font-size: 2.5rem; font-weight: 700; letter-spacing: -.025em; line-height: 1.2; border: 0; outline: 0; background: none; color: var(--text); padding: 0; margin: 0 0 .75rem; font-family: inherit; }
    .title::placeholder { color: var(--muted); opacity: .6; }

    /* Toast */
    .toast { position: fixed; right: 16px; bottom: 16px; z-index: 30; display: flex; align-items: center; gap: 10px; max-width: min(420px, calc(100vw - 32px)); padding: 10px 8px 10px 12px; background: var(--bg-elev); border-radius: 8px; box-shadow: var(--shadow-pop); font-size: 13px; animation: pop var(--fast) var(--ease); }
    .toast > .icon { color: var(--danger); }
    .toast span { flex: 1; }

    /* Blocker and settings */
    .blocker { margin-top: 2rem; padding: 16px; border: 1px solid var(--line); border-radius: var(--radius-lg); }
    .blocker p { margin-top: 0; }
    .card { border: 1px solid var(--line); border-radius: var(--radius-lg); padding: 4px 14px; }
    .option { display: flex; gap: 10px; align-items: flex-start; padding: 10px 0; cursor: pointer; }
    .option + .option, .sub + .option { border-top: 1px solid var(--line); }
    .option input { margin-top: 3px; accent-color: var(--accent); }
    .option span { display: flex; flex-direction: column; gap: 2px; }
    .option b { font-weight: 500; }
    .option small { color: var(--muted); font-size: 13px; }
    .option.disabled { opacity: .55; cursor: default; }
    .sub { margin: -4px 0 10px 24px; font-size: 13px; color: var(--text-2); }
    .hint { color: var(--muted); font-size: 13px; margin: 8px 2px; }

    /* Editor content (note-editor renders in this shadow root) */
    /* ProseMirror base styles: TipTap injects them in <head>, which doesn't reach this shadow root. */
    .ProseMirror { position: relative; word-wrap: break-word; white-space: pre-wrap; white-space: break-spaces; font-variant-ligatures: none; }
    .ProseMirror [contenteditable='false'] { white-space: normal; }
    .ProseMirror [contenteditable='false'] [contenteditable='true'], .ProseMirror pre { white-space: pre-wrap; }
    .ProseMirror-hideselection *::selection { background: transparent; }
    .ProseMirror-gapcursor { display: none; pointer-events: none; position: absolute; }
    img.ProseMirror-separator { display: inline !important; border: none !important; margin: 0 !important; width: 0 !important; height: 0 !important; }
    .nt-editor .ProseMirror { outline: none; min-height: 50vh; font-size: 16px; line-height: 1.65; }
    .nt-editor p { margin: 2px 0; padding: 3px 0; }
    .nt-editor h1, .nt-editor h2, .nt-editor h3 { letter-spacing: -.015em; line-height: 1.3; margin: 1.4em 0 .2em; }
    .nt-editor h1 { font-size: 1.875em; }
    .nt-editor h2 { font-size: 1.5em; }
    .nt-editor h3 { font-size: 1.25em; }
    .nt-editor a { color: inherit; text-decoration: underline; text-decoration-color: var(--muted); text-underline-offset: 2px; }
    .nt-editor hr { border: 0; border-top: 1px solid var(--line-strong); margin: 1.2em 0; }
    .nt-editor p.is-editor-empty:first-child::before { content: attr(data-placeholder); color: var(--muted); float: left; height: 0; pointer-events: none; }
    .nt-editor ul, .nt-editor ol { padding-left: 1.6em; margin: 2px 0; }
    .nt-editor li p { margin: 0; }
    .nt-editor ul[data-type='taskList'] { list-style: none; padding-left: .1em; }
    .nt-editor ul[data-type='taskList'] li { display: flex; gap: .55em; align-items: flex-start; padding: 2px 0; }
    .nt-editor ul[data-type='taskList'] li > label { margin-top: .32em; }
    .nt-editor ul[data-type='taskList'] input { width: 16px; height: 16px; margin: 0; accent-color: var(--accent); cursor: pointer; }
    .nt-editor ul[data-type='taskList'] li[data-checked='true'] > div { text-decoration: line-through; color: var(--muted); }
    .nt-editor pre { background: var(--hover); padding: 14px 16px; border-radius: var(--radius); overflow: auto; font-size: 14px; }
    .nt-editor code { font-family: var(--mono); font-size: .85em; background: var(--hover); color: var(--danger); padding: .15em .35em; border-radius: var(--radius-sm); }
    .nt-editor pre code { background: none; color: inherit; padding: 0; font-size: inherit; }
    .nt-editor blockquote { border-left: 3px solid var(--text); margin: 4px 0; padding: 0 0 0 14px; }

    /* Slash menu */
    .slash-menu { position: fixed; z-index: 10; width: 280px; max-height: 340px; overflow: auto; padding: 4px; background: var(--bg-elev); border-radius: 8px; box-shadow: var(--shadow-pop); font-size: 14px; animation: pop var(--fast) var(--ease); }
    .slash-menu button { display: flex; justify-content: space-between; align-items: center; width: 100%; height: 32px; padding: 0 8px; border: 0; border-radius: var(--radius-sm); background: none; color: inherit; font: inherit; text-align: left; cursor: pointer; }
    .slash-menu button.active, .slash-menu button:hover { background: var(--hover); }
    .slash-menu small { color: var(--muted); font-family: var(--mono); font-size: 12px; }
    .slash-menu p { margin: 6px 8px; color: var(--muted); }

    @media (max-width: 720px) {
      :host { grid-template-columns: 1fr; }
      .hidden-mobile { display: none; }
      .status span { display: none; }
      .title { font-size: 2rem; }
    }
    @media (min-width: 721px) {
      .back { display: none; }
    }
  `];
}
customElements.define('app-shell', AppShell);
