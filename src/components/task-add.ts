import { LitElement, css, html, nothing } from 'lit';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { isoDay } from '../tasks/parse';
import { quickDates } from '../tasks/quick-dates';

/** « Aujourd’hui », « Demain », « lun. 22 déc. », or « Sans date ». Exported for tests. */
export function whenLabel(date: string | undefined, today = new Date()): string {
  if (!date) return 'Sans date';
  const quick = quickDates(today).find((d) => d.date === date && d.label !== 'Dans une semaine');
  if (quick) return quick.label;
  const d = new Date(`${date}T12:00:00`);
  return d.toLocaleDateString('fr-FR', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/**
 * Quick add on top of the « Tâches » page: a line of text, Enter, and the task goes to the
 * space's « Tâches » note. Its date starts from the tab (`date`) and can be changed with
 * « Pour quand ? », the same choices as the Inbox. Fires `add-task` { text, date? }.
 */
export class TaskAdd extends LitElement {
  static properties = {
    date: {},
    picked: { state: true },
    choosing: { state: true },
  };
  /** The tab's default date (ISO), or empty for « Sans date ». */
  declare date: string;
  /** The date chosen for the next tasks, until the tab changes. */
  declare picked: string;
  declare choosing: boolean;

  constructor() {
    super();
    this.date = '';
    this.picked = '';
    this.choosing = false;
  }

  willUpdate(changed: Map<string, unknown>) {
    if (changed.has('date')) this.picked = this.date;
  }

  private get input() {
    return this.renderRoot.querySelector('input[type=text]') as HTMLInputElement | null;
  }

  private add = (e: Event) => {
    e.preventDefault();
    const input = this.input!;
    const text = input.value.trim();
    if (!text) return;
    this.dispatchEvent(new CustomEvent('add-task', { detail: { text, date: this.picked || undefined }, bubbles: true, composed: true }));
    input.value = '';
    this.choosing = false;
  };

  private async choose(date: string) {
    this.picked = date;
    this.choosing = false;
    await this.updateComplete;
    this.input?.focus();
  }

  private async toggle() {
    this.choosing = !this.choosing;
    await this.updateComplete;
    if (this.choosing) this.renderRoot.querySelector<HTMLButtonElement>('.when button')?.focus();
  }

  /** « Pour quand ? » Today, tomorrow, Monday, any day, or no date. */
  private renderWhen() {
    const chip = (label: string, date: string) =>
      html`<button
        type="button"
        class="chip ${this.picked === date ? 'on' : ''}"
        aria-pressed=${this.picked === date}
        @click=${() => this.choose(date)}
      >
        ${label}
      </button>`;
    return html`<div
      class="when"
      role="group"
      aria-label="Date de la tâche"
      @keydown=${(e: KeyboardEvent) => {
        if (e.key === 'Escape') {
          this.choosing = false;
          this.input?.focus();
        }
      }}
    >
      <span class="when-label">Pour quand ?</span>
      ${quickDates().map((d) => chip(d.label, d.date))}
      <label class="chip pick"
        >${icon('calendar')}<input
          type="date"
          aria-label="Choisir une date"
          min=${isoDay()}
          @change=${(e: Event) => {
            const v = (e.target as HTMLInputElement).value;
            if (v) void this.choose(v);
          }}
      /></label>
      ${chip('Sans date', '')}
    </div>`;
  }

  render() {
    return html`
      <form class="add" @submit=${this.add}>
        ${icon('plus')}
        <input
          type="text"
          placeholder="Ajouter une tâche, puis Entrée"
          aria-label="Nouvelle tâche"
          enterkeyhint="done"
          autocomplete="off"
          @keydown=${(e: KeyboardEvent) => e.key === 'Escape' && (this.choosing = false)}
        />
        <button
          type="button"
          class="date ${this.picked ? 'set' : ''}"
          aria-expanded=${this.choosing}
          title="Pour quand ?"
          @click=${this.toggle}
        >
          ${icon(this.picked ? 'calendar' : 'calendar-off')}<span>${whenLabel(this.picked)}</span>
        </button>
        <button class="btn">Ajouter</button>
      </form>
      ${this.choosing ? this.renderWhen() : nothing}
    `;
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
        /* Its layout follows the width it gets, not the window's. */
        container-type: inline-size;
        margin: 0 0 1.25rem;
      }
      .add {
        display: flex;
        align-items: center;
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
        flex: none;
      }
      .add input {
        flex: 1;
        min-width: 0;
        min-height: 34px;
        padding: 0;
        border: 0;
        outline: 2px solid transparent;
        background: none;
        color: var(--text);
        font: inherit;
      }
      .add input:focus,
      .add input:focus-visible {
        outline: 2px solid transparent;
        box-shadow: none;
      }
      .add input::placeholder {
        color: var(--muted);
      }
      .add .btn {
        min-height: 34px;
        flex: none;
      }
      .date {
        display: inline-flex;
        align-items: center;
        gap: 0.35rem;
        flex: none;
        min-height: 28px;
        padding: 0 0.65rem;
        border: 0;
        border-radius: 999px;
        background: none;
        box-shadow: inset 0 0 0 1px var(--line-strong);
        color: var(--muted);
        font: 500 0.8rem var(--font);
        white-space: nowrap;
        cursor: pointer;
      }
      .date.set {
        color: var(--accent);
        background: var(--accent-softer);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent);
      }
      .date:hover,
      .date[aria-expanded='true'] {
        color: var(--accent);
        box-shadow: inset 0 0 0 1px var(--accent);
      }
      .date .icon {
        width: 14px;
        height: 14px;
      }
      .when {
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
        min-height: 28px;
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
      .chip.on {
        color: var(--accent);
        background: var(--accent-softer);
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
      @container (width < 470px) {
        .add .btn {
          display: none;
        }
        .date span {
          max-width: 6.5em;
          overflow: hidden;
          text-overflow: ellipsis;
        }
      }
    `,
  ];
}
customElements.define('task-add', TaskAdd);
