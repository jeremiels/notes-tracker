import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { cleanIdea, stamp, type Idea } from '../inbox/inbox';
import { isoDay } from '../tasks/parse';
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
  return d.toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'short',
    ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
  });
}

const key = (i: Idea) => `${i.added}\n${i.text}`;

/** Quick dates offered for a task: today, tomorrow, next Monday (in a week on Sundays, when Monday is tomorrow). */
export function quickDates(today = new Date()): { label: string; date: string }[] {
  const at = (n: number) => isoDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + n));
  const toMonday = (8 - today.getDay()) % 7 || 7;
  return [
    { label: 'Aujourd’hui', date: at(0) },
    { label: 'Demain', date: at(1) },
    ...(toMonday > 1 ? [{ label: 'Lundi', date: at(toMonday) }] : [{ label: 'Dans une semaine', date: at(7) }]),
  ];
}

/**
 * The Inbox: ideas captured in a hurry, to sort later. Fires:
 *  - `add-idea` text
 *  - `idea-to-note` Idea
 *  - `idea-to-task` { idea, date? } (the task goes to the « Tâches » note)
 *  - `remove-idea` Idea
 *  - `restore-idea` Idea (undo a removal)
 *  - `open-note` noteId (the raw document)
 */
export class InboxView extends LitElement {
  static properties = {
    ideas: { attribute: false },
    noteId: { attribute: false },
    removed: { state: true },
    dating: { state: true },
  };
  /** The idea whose task date is being picked. */
  declare dating?: string;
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

  private async pickDate(idea: Idea) {
    this.removed = undefined;
    this.dating = this.dating === key(idea) ? undefined : key(idea);
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLButtonElement>('.when button')?.focus();
  }

  private toTask(idea: Idea, date?: string) {
    this.dating = undefined;
    this.emit('idea-to-task', { idea, date });
  }

  /** « Pour quand ? » Today, tomorrow, Monday, any day, or no date. */
  private renderWhen(idea: Idea) {
    return html`<div
      class="when"
      role="group"
      aria-label="Date de la tâche"
      @keydown=${(e: KeyboardEvent) => e.key === 'Escape' && (this.dating = undefined)}
    >
      <span class="when-label">Pour quand ?</span>
      ${quickDates().map((d) => html`<button class="chip" @click=${() => this.toTask(idea, d.date)}>${d.label}</button>`)}
      <label class="chip pick"
        >${icon('calendar')}<input
          type="date"
          aria-label="Choisir une date"
          min=${isoDay()}
          @change=${(e: Event) => {
            const v = (e.target as HTMLInputElement).value;
            if (v) this.toTask(idea, v);
          }}
      /></label>
      <button class="chip" @click=${() => this.toTask(idea)}>Sans date</button>
      <button class="icon-btn small" aria-label="Annuler" title="Annuler" @click=${() => (this.dating = undefined)}>${icon('x')}</button>
    </div>`;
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
        <button
          class="act"
          title="En faire une note"
          @click=${() => {
            this.removed = undefined;
            this.emit('idea-to-note', idea);
          }}
        >
          ${icon('file-plus')}<span>Note</span>
        </button>
        <button class="act" title="En faire une tâche" aria-expanded=${this.dating === key(idea)} @click=${() => this.pickDate(idea)}>
          ${icon('list-todo')}<span>Tâche</span>
        </button>
        <button class="icon-btn small danger" title="Supprimer" aria-label="Supprimer l’idée" @click=${() => this.removeIdea(idea)}>
          ${icon('trash')}
        </button>
      </span>
      ${this.dating === key(idea) ? this.renderWhen(idea) : nothing}
    </li>`;
  }

  render() {
    const now = stamp();
    return html`
      <h1 class="page-title">Inbox${this.ideas.length ? html` <small>${this.ideas.length}</small>` : nothing}</h1>
      <form
        class="add"
        @submit=${(e: Event) => {
          e.preventDefault();
          this.add();
        }}
      >
        ${icon('zap')}
        <textarea
          rows="1"
          placeholder="Note une idée, puis Entrée"
          aria-label="Nouvelle idée"
          enterkeyhint="done"
          @keydown=${this.onKey}
          @input=${() => this.fit()}
        ></textarea>
        <button class="btn">Ajouter</button>
      </form>
      <p class="hint">
        Partout dans l’app : <kbd>${CAPTURE_KEY}</kbd>. Sur Android, appui long sur l’icône de l’app › « Capturer », ou partage un texte
        vers « Notes ».
      </p>
      ${
        this.removed
          ? html`<div class="undo" role="status">
              Idée supprimée.<button class="link" @click=${this.restore}>${icon('undo')}Annuler</button>
            </div>`
          : nothing
      }
      ${
        this.ideas.length
          ? html`<ul class="ideas">
              ${repeat(this.ideas, key, (i) => this.renderIdea(i, now))}
            </ul>`
          : html`<div class="empty">
              ${icon('inbox')}
              <p>Inbox vide. Les idées notées en vitesse attendent ici que tu en fasses une note, une tâche, ou rien du tout.</p>
            </div>`
      }
      ${this.noteId ? html`<button class="link raw" @click=${() => this.emit('open-note', this.noteId)}>Modifier le document brut</button>` : nothing}
    `;
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
      }
      .page-title small {
        font-size: 0.55em;
        font-weight: 550;
        color: var(--accent);
        vertical-align: middle;
      }
      .add {
        display: flex;
        align-items: flex-start;
        gap: 0.5rem;
        min-height: 44px;
        padding: 4px 4px 4px 12px;
        border-radius: var(--radius);
        background: var(--bg-sunken);
        box-shadow: inset 0 0 0 1px var(--line-strong);
        color: var(--accent);
        transition: box-shadow var(--fast) var(--ease);
      }
      .add:focus-within {
        box-shadow:
          inset 0 0 0 1px var(--accent),
          0 0 0 3px var(--accent-soft);
      }
      .add > .icon {
        margin-top: 10px;
        flex: none;
      }
      .add textarea {
        flex: 1;
        min-width: 0;
        padding: 8px 0;
        border: 0;
        outline: 0;
        resize: none;
        background: none;
        color: var(--text);
        font: inherit;
        line-height: 1.45;
      }
      .add textarea:focus,
      .add textarea:focus-visible {
        outline: none;
        box-shadow: none;
      }
      .add textarea::placeholder {
        color: var(--muted);
      }
      .add .btn {
        height: 34px;
        flex: none;
      }
      .hint {
        margin: 0.5rem 0 1.5rem;
        font-size: 0.8rem;
        color: var(--muted);
      }
      kbd {
        font: 11px var(--font);
        padding: 1px 5px;
        box-shadow:
          0 0 0 1px var(--line-strong),
          0 1px 0 var(--line-strong);
        border-radius: var(--radius-sm);
      }
      .undo {
        display: flex;
        align-items: center;
        gap: 0.75rem;
        margin: 0 0 1rem;
        padding: 0.5rem 0.8rem;
        border-radius: var(--radius);
        background: var(--accent-softer);
        font-size: 0.85rem;
      }
      .undo .link {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        font-weight: 550;
      }
      .undo .icon {
        width: 14px;
        height: 14px;
      }

      .ideas {
        list-style: none;
        margin: 0 0 1.5rem;
        padding: 0;
      }
      .idea {
        display: grid;
        grid-template-columns: 14px 1fr auto;
        grid-template-areas: 'b text side';
        column-gap: 0.75rem;
        align-items: start;
        padding: 0.6rem 0.5rem;
        border-radius: var(--radius);
      }
      .idea + .idea {
        box-shadow: 0 -1px 0 var(--line);
      }
      .idea:hover {
        background: var(--hover);
        box-shadow: none;
      }
      .idea:hover + .idea {
        box-shadow: none;
      }
      .bullet {
        grid-area: b;
        width: 7px;
        height: 7px;
        margin: 0.55em 0 0 3px;
        border-radius: 50%;
        background: var(--accent);
        opacity: 0.8;
      }
      .text {
        grid-area: text;
        min-width: 0;
      }
      .text p {
        margin: 0;
        overflow-wrap: anywhere;
      }
      .first {
        line-height: 1.45;
      }
      .rest {
        white-space: pre-line;
        font-size: 0.875rem;
        line-height: 1.45;
        color: var(--text-2);
        margin-top: 0.15rem !important;
      }
      time {
        grid-area: side;
        justify-self: end;
        align-self: start;
        font-size: 0.75rem;
        color: var(--muted);
        white-space: nowrap;
        padding-top: 0.15rem;
      }
      .actions {
        grid-area: side;
        justify-self: end;
        align-self: start;
        display: flex;
        align-items: center;
        gap: 2px;
        margin-top: -2px;
        opacity: 0;
        visibility: hidden;
        transition: opacity var(--fast) var(--ease);
      }
      .idea:hover .actions,
      .idea:focus-within .actions {
        opacity: 1;
        visibility: visible;
      }
      .idea:hover time,
      .idea:focus-within time {
        visibility: hidden;
      }
      .act {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        height: 26px;
        padding: 0 0.5rem;
        border: 0;
        border-radius: var(--radius-sm);
        background: none;
        color: var(--text-2);
        font: 500 0.78rem var(--font);
        cursor: pointer;
      }
      .act:hover {
        background: var(--accent-soft);
        color: var(--accent);
      }
      .act .icon {
        width: 14px;
        height: 14px;
      }
      .icon-btn.small {
        width: 26px;
        height: 26px;
      }
      .icon-btn.small .icon {
        width: 14px;
        height: 14px;
      }
      .icon-btn.danger:hover {
        color: var(--danger);
        background: color-mix(in srgb, var(--danger) 10%, transparent);
      }
      .empty {
        display: flex;
        align-items: center;
        gap: 0.8rem;
        padding: 1.5rem 0;
        color: var(--text-2);
      }
      .empty .icon {
        width: 32px;
        height: 32px;
        padding: 7px;
        border-radius: 50%;
        background: var(--accent-soft);
        color: var(--accent);
        flex: none;
      }
      .empty p {
        margin: 0;
      }
      .raw {
        font-size: 0.8rem;
      }
      .idea:has(.when) {
        background: var(--hover);
        box-shadow: none;
      }
      .idea:has(.when) .actions {
        opacity: 1;
        visibility: visible;
      }
      .idea:has(.when) time {
        visibility: hidden;
      }
      .when {
        grid-column: 2 / -1;
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin-top: 0.6rem;
      }
      .when-label {
        font-size: 0.78rem;
        font-weight: 550;
        color: var(--muted);
        margin-right: 2px;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        height: 28px;
        padding: 0 0.65rem;
        border: 0;
        border-radius: 999px;
        background: var(--bg-elev);
        box-shadow: inset 0 0 0 1px var(--line-strong);
        color: var(--text-2);
        font: 500 0.8rem var(--font);
        cursor: pointer;
      }
      .chip:hover,
      .chip:focus-within {
        color: var(--accent);
        box-shadow: inset 0 0 0 1px var(--accent);
      }
      .chip .icon {
        width: 14px;
        height: 14px;
      }
      .pick input {
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        padding: 0;
        width: 8.2em;
      }
      .pick input::-webkit-calendar-picker-indicator {
        opacity: 0.6;
        cursor: pointer;
      }
      /* Touch screens: no hover, so the actions stay shown, under the text. */
      @media (hover: none) {
        .idea {
          grid-template-areas: 'b text time' 'b actions actions';
        }
        time {
          grid-area: time;
          visibility: visible !important;
        }
        .actions {
          grid-area: actions;
          justify-self: start;
          margin: 0.3rem 0 0 -0.5rem;
          opacity: 1;
          visibility: visible;
        }
      }
    `,
  ];
}
customElements.define('inbox-view', InboxView);
