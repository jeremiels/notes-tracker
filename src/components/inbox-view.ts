import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { cleanIdea, stamp, type Idea } from '../inbox/inbox';
import { CAPTURE_KEY } from './quick-capture';

/** « 19:02 », « hier 08:15 », « lun. 08:15 », then the date. */
export function capturedLabel(added: string, now = stamp()): string {
  const [day, time] = added.split(' ');
  const today = now.slice(0, 10);
  const days = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${day}T12:00:00`)) / 864e5);
  if (days <= 0) return time;
  if (days === 1) return `hier ${time}`;
  const d = new Date(`${day}T12:00:00`);
  if (days < 7) return `${d.toLocaleDateString('fr-FR', { weekday: 'short' })} ${time}`;
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });
}

/**
 * The Inbox: ideas captured in a hurry, to sort later. Fires:
 *  - `add-idea` text
 *  - `idea-to-note` Idea
 *  - `idea-to-task` Idea
 *  - `remove-idea` Idea
 *  - `restore-idea` Idea (undo a removal)
 *  - `open-note` noteId (the raw document)
 */
export class InboxView extends LitElement {
  static properties = {
    ideas: { attribute: false },
    noteId: { attribute: false },
    removed: { state: true },
  };
  declare ideas: Idea[];
  /** The Inbox note, once it exists. */
  declare noteId?: string;
  /** The last removed idea, for « Annuler ». */
  declare removed?: Idea;

  constructor() {
    super();
    this.ideas = [];
  }

  private emit(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private get area() {
    return this.renderRoot.querySelector('textarea');
  }

  private add = () => {
    const area = this.area!;
    const text = cleanIdea(area.value);
    if (!text) return;
    this.emit('add-idea', text);
    area.value = '';
    this.fit();
  };

  private fit() {
    const area = this.area;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight, 200)}px`;
  }

  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      this.add();
    }
  };

  private removeIdea(idea: Idea) {
    this.removed = idea;
    this.emit('remove-idea', idea);
  }

  private restore() {
    if (this.removed) this.emit('restore-idea', this.removed);
    this.removed = undefined;
  }

  private renderIdea(idea: Idea, now: string) {
    const [first, ...rest] = idea.text.split('\n');
    return html`<li class="idea">
      <span class="bullet" aria-hidden="true"></span>
      <div class="text">
        <p class="first">${first}</p>
        ${rest.length ? html`<p class="rest">${rest.join('\n')}</p>` : nothing}
      </div>
      <time datetime=${idea.added.replace(' ', 'T')}>${capturedLabel(idea.added, now)}</time>
      <span class="actions">
        <button class="act" title="En faire une note" @click=${() => { this.removed = undefined; this.emit('idea-to-note', idea); }}>${icon('file-plus')}<span>Note</span></button>
        <button class="act" title="En faire une tâche (Sans date)" @click=${() => { this.removed = undefined; this.emit('idea-to-task', idea); }}>${icon('list-todo')}<span>Tâche</span></button>
        <button class="icon-btn small danger" title="Supprimer" aria-label="Supprimer l’idée" @click=${() => this.removeIdea(idea)}>${icon('trash')}</button>
      </span>
    </li>`;
  }

  render() {
    const now = stamp();
    return html`
      <h1 class="page-title">Inbox${this.ideas.length ? html` <small>${this.ideas.length}</small>` : nothing}</h1>
      <form class="add" @submit=${(e: Event) => { e.preventDefault(); this.add(); }}>
        ${icon('zap')}
        <textarea rows="1" placeholder="Note une idée, puis Entrée" aria-label="Nouvelle idée" enterkeyhint="done" @keydown=${this.onKey} @input=${() => this.fit()}></textarea>
        <button class="btn">Ajouter</button>
      </form>
      <p class="hint">Partout dans l’app : <kbd>${CAPTURE_KEY}</kbd>. Sur Android, appui long sur l’icône de l’app › « Capturer », ou partage un texte vers « Notes ».</p>
      ${this.removed
        ? html`<div class="undo" role="status">Idée supprimée.<button class="link" @click=${this.restore}>${icon('undo')}Annuler</button></div>`
        : nothing}
      ${this.ideas.length
        ? html`<ul class="ideas">${repeat(this.ideas, (i) => `${i.added}\n${i.text}`, (i) => this.renderIdea(i, now))}</ul>`
        : html`<div class="empty">${icon('inbox')}<p>Inbox vide. Les idées notées en vitesse attendent ici que tu en fasses une note, une tâche, ou rien du tout.</p></div>`}
      ${this.noteId ? html`<button class="link raw" @click=${() => this.emit('open-note', this.noteId)}>Modifier le document brut</button>` : nothing}
    `;
  }

  static styles = [base, css`
    :host { display: block; }
    .page-title small { font-size: .55em; font-weight: 550; color: var(--accent); vertical-align: middle; }
    .add { display: flex; align-items: flex-start; gap: .5rem; min-height: 44px; padding: 4px 4px 4px 12px; border-radius: var(--radius); background: var(--bg-sunken); box-shadow: inset 0 0 0 1px var(--line-strong); color: var(--accent); transition: box-shadow var(--fast) var(--ease); }
    .add:focus-within { box-shadow: inset 0 0 0 1px var(--accent), 0 0 0 3px var(--accent-soft); }
    .add > .icon { margin-top: 10px; flex: none; }
    .add textarea { flex: 1; min-width: 0; padding: 8px 0; border: 0; outline: 0; resize: none; background: none; color: var(--text); font: inherit; line-height: 1.45; }
    .add textarea:focus, .add textarea:focus-visible { outline: none; box-shadow: none; }
    .add textarea::placeholder { color: var(--muted); }
    .add .btn { height: 34px; flex: none; }
    .hint { margin: .5rem 0 1.5rem; font-size: .8rem; color: var(--muted); }
    kbd { font: 11px var(--font); padding: 1px 5px; box-shadow: 0 0 0 1px var(--line-strong), 0 1px 0 var(--line-strong); border-radius: var(--radius-sm); }
    .undo { display: flex; align-items: center; gap: .75rem; margin: 0 0 1rem; padding: .5rem .8rem; border-radius: var(--radius); background: var(--accent-softer); font-size: .85rem; }
    .undo .link { display: inline-flex; align-items: center; gap: .3rem; font-weight: 550; }
    .undo .icon { width: 14px; height: 14px; }

    .ideas { list-style: none; margin: 0 0 1.5rem; padding: 0; }
    .idea { display: grid; grid-template-columns: 14px 1fr auto; grid-template-areas: 'b text side'; column-gap: .75rem; align-items: start; padding: .6rem .5rem; border-radius: var(--radius); }
    .idea + .idea { box-shadow: 0 -1px 0 var(--line); }
    .idea:hover { background: var(--hover); box-shadow: none; }
    .idea:hover + .idea { box-shadow: none; }
    .bullet { grid-area: b; width: 7px; height: 7px; margin: .55em 0 0 3px; border-radius: 50%; background: var(--accent); opacity: .8; }
    .text { grid-area: text; min-width: 0; }
    .text p { margin: 0; overflow-wrap: anywhere; }
    .first { line-height: 1.45; }
    .rest { white-space: pre-line; font-size: .875rem; line-height: 1.45; color: var(--text-2); margin-top: .15rem !important; }
    time { grid-area: side; justify-self: end; align-self: start; font-size: .75rem; color: var(--muted); white-space: nowrap; padding-top: .15rem; }
    .actions { grid-area: side; justify-self: end; align-self: start; display: flex; align-items: center; gap: 2px; margin-top: -2px; opacity: 0; visibility: hidden; transition: opacity var(--fast) var(--ease); }
    .idea:hover .actions, .idea:focus-within .actions { opacity: 1; visibility: visible; }
    .idea:hover time, .idea:focus-within time { visibility: hidden; }
    .act { display: inline-flex; align-items: center; gap: .3rem; height: 26px; padding: 0 .5rem; border: 0; border-radius: var(--radius-sm); background: none; color: var(--text-2); font: 500 .78rem var(--font); cursor: pointer; }
    .act:hover { background: var(--accent-soft); color: var(--accent); }
    .act .icon { width: 14px; height: 14px; }
    .icon-btn.small { width: 26px; height: 26px; }
    .icon-btn.small .icon { width: 14px; height: 14px; }
    .icon-btn.danger:hover { color: var(--danger); background: color-mix(in srgb, var(--danger) 10%, transparent); }
    .empty { display: flex; align-items: center; gap: .8rem; padding: 1.5rem 0; color: var(--text-2); }
    .empty .icon { width: 32px; height: 32px; padding: 7px; border-radius: 50%; background: var(--accent-soft); color: var(--accent); flex: none; }
    .empty p { margin: 0; }
    .raw { font-size: .8rem; }
    /* Touch screens: no hover, so the actions stay shown, under the text. */
    @media (hover: none) {
      .idea { grid-template-areas: 'b text time' 'b actions actions'; }
      time { grid-area: time; visibility: visible !important; }
      .actions { grid-area: actions; justify-self: start; margin: .3rem 0 0 -.5rem; opacity: 1; visibility: visible; }
    }
  `];
}
customElements.define('inbox-view', InboxView);
