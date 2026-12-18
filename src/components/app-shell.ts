import { LitElement, css, html, nothing } from 'lit';
import { GoogleAuth } from '../auth/google';
import { DriveStore } from '../storage/drive-store';
import { LocalStore } from '../storage/local-store';
import { title, type NoteMeta, type NoteStore } from '../storage/types';
import './note-editor';

type SaveState = 'saved' | 'pending' | 'saving' | 'error';
const SAVE_DELAY = 800;

export class AppShell extends LitElement {
  static properties = {
    notes: { state: true },
    current: { state: true },
    content: { state: true },
    filter: { state: true },
    save: { state: true },
    error: { state: true },
    signedIn: { state: true },
  };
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

  constructor() {
    super();
    this.notes = [];
    this.content = '';
    this.filter = '';
    this.save = 'saved';
    this.error = '';
    this.signedIn = false;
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
    });
    await this.refresh();
  }

  private async signOut() {
    await this.flush();
    this.auth.signOut();
    this.store = new LocalStore();
    this.signedIn = false;
    this.current = undefined;
    await this.refresh();
  }

  private async refresh() {
    const notes = await this.run(() => this.store.list());
    if (notes) this.notes = notes.sort((a, b) => b.modified.localeCompare(a.modified));
  }

  private async open(note: NoteMeta) {
    await this.flush();
    const text = await this.run(() => this.store.read(note.id));
    if (text === undefined) return;
    this.current = note;
    this.content = text;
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
  }

  private async removeNote() {
    const note = this.current;
    if (!note) return;
    this.draft = undefined;
    clearTimeout(this.timer);
    await this.run(() => this.store.remove(note.id));
    this.notes = this.notes.filter((n) => n.id !== note.id);
    this.current = undefined;
    this.save = 'saved';
  }

  private get visible() {
    const f = this.filter.toLowerCase();
    return f ? this.notes.filter((n) => n.name.toLowerCase().includes(f)) : this.notes;
  }

  render() {
    const saveLabel = { saved: 'Enregistré', pending: 'Modifié…', saving: 'Enregistrement…', error: 'Non enregistré' }[this.save];
    return html`
      <aside class=${this.current ? 'hidden-mobile' : ''}>
        <header>
          <strong>Notes</strong>
          <button @click=${this.create} title="Nouvelle note">＋</button>
        </header>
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
          ${!this.auth.configured
            ? html`<small class="muted">Ajoute VITE_GOOGLE_CLIENT_ID pour Google Drive</small>`
            : this.signedIn
              ? html`<button class="link" @click=${this.signOut}>Se déconnecter</button>`
              : html`<button class="link" @click=${() => this.useDrive(true)}>Se connecter à Google</button>`}
        </footer>
      </aside>
      <main class=${this.current ? '' : 'hidden-mobile'}>
        ${this.error ? html`<p class="error" role="alert">${this.error}</p>` : nothing}
        ${this.current
          ? html`
              <div class="toolbar">
                <button class="back" @click=${async () => { await this.flush(); this.current = undefined; }}>‹ Notes</button>
                <span class="status ${this.save}">${saveLabel}</span>
                <button class="link danger" @click=${this.removeNote}>Supprimer</button>
              </div>
              <input class="title" .value=${title(this.current.name)} @change=${this.rename} aria-label="Titre" />
              <note-editor .markdown=${this.content} @change=${this.onChange}></note-editor>
            `
          : html`<p class="empty">Choisis une note ou crée‑en une.</p>`}
      </main>
    `;
  }

  static styles = css`
    :host { display: grid; grid-template-columns: 260px 1fr; height: 100dvh; }
    aside { display: flex; flex-direction: column; gap: .5rem; padding: .75rem; background: var(--sidebar); border-right: 1px solid var(--line); min-height: 0; }
    header, footer, .toolbar { display: flex; align-items: center; justify-content: space-between; gap: .5rem; }
    footer { flex-direction: column; align-items: flex-start; margin-top: auto; }
    ul { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; }
    li button { width: 100%; text-align: left; padding: .4rem .5rem; border-radius: 6px; background: none; border: 0; color: inherit; font: inherit; cursor: pointer; }
    li button:hover, li button.active { background: var(--hover); }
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
