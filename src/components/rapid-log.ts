import { LitElement, css, html } from 'lit';
import { base } from '../ui/base';
import { icon, type IconName } from '../ui/icon';
import { KINDS, parseEntry, typedKind, type EntryKind } from '../journal/rapid-log';

const KIND_KEY = 'nt.logKind';

const LABELS: Record<EntryKind, { label: string; sign: string; icon: IconName; placeholder: string }> = {
  task: { label: 'Tâche', sign: '.', icon: 'square', placeholder: 'Une chose à faire…' },
  event: { label: 'Événement', sign: 'o', icon: 'circle', placeholder: 'Un rendez-vous, un moment…' },
  note: { label: 'Note', sign: '-', icon: 'minus', placeholder: 'Une idée, une pensée…' },
};

/**
 * The rapid log bar of a daily note: pick a kind (tâche, événement, note) or type its
 * bullet journal sign (`. `, `o `, `- `), write a line, Entrée. Fires `log-entry` with
 * `{ kind, text }`; the kind stays chosen for the next line.
 */
export class RapidLogBar extends LitElement {
  static properties = { kind: { state: true }, typed: { state: true } };
  declare kind: EntryKind;
  /** Kind given by the sign being typed, shown instead of `kind` until the line is added. */
  declare typed: EntryKind | undefined;

  constructor() {
    super();
    const saved = localStorage.getItem(KIND_KEY) as EntryKind | null;
    this.kind = saved && KINDS.includes(saved) ? saved : 'task';
    this.typed = undefined;
  }

  private get input() {
    return this.renderRoot.querySelector('input')!;
  }

  private pick(kind: EntryKind) {
    this.kind = kind;
    localStorage.setItem(KIND_KEY, kind);
    this.input.focus();
  }

  private submit = (e: Event) => {
    e.preventDefault();
    const { kind, text } = parseEntry(this.input.value, this.kind);
    if (!text) return;
    this.input.value = '';
    this.typed = undefined;
    this.dispatchEvent(new CustomEvent('log-entry', { detail: { kind, text }, bubbles: true, composed: true }));
  };

  private onKey = (e: KeyboardEvent) => {
    // Alt + flèches: change of kind without leaving the line.
    if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
    e.preventDefault();
    const i = KINDS.indexOf(this.kind) + (e.key === 'ArrowDown' ? 1 : KINDS.length - 1);
    this.pick(KINDS[i % KINDS.length]);
  };

  render() {
    const shown = this.typed ?? this.kind;
    return html`
      <form @submit=${this.submit}>
        <div class="kinds" role="radiogroup" aria-label="Type de puce">
          ${KINDS.map(
            (k) =>
              html` <button
                type="button"
                role="radio"
                class="kind ${k} ${shown === k ? 'on' : ''}"
                aria-checked=${shown === k}
                title="${LABELS[k].label} (tape « ${LABELS[k].sign} » au début)"
                @click=${() => this.pick(k)}
              >
                ${icon(LABELS[k].icon)}<span>${LABELS[k].label}</span>
              </button>`,
          )}
        </div>
        <input
          class="line"
          aria-label="Nouvelle puce"
          enterkeyhint="done"
          autocomplete="off"
          placeholder=${LABELS[shown].placeholder}
          @input=${() => {
            this.typed = typedKind(this.input.value);
          }}
          @keydown=${this.onKey}
        />
        <button class="add icon-btn" aria-label="Ajouter au journal" title="Ajouter (Entrée)">${icon('plus')}</button>
      </form>
    `;
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
        margin: 4px 0 18px;
      }
      form {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 6px 6px 6px 6px;
        border-radius: var(--radius-lg);
        background: var(--bg-sunken);
        box-shadow: inset 0 0 0 1px var(--line);
        transition: box-shadow var(--fast) var(--ease);
      }
      form:focus-within {
        box-shadow:
          inset 0 0 0 1px var(--accent),
          0 0 0 3px var(--accent-soft);
      }
      .kinds {
        display: flex;
        gap: 2px;
        padding: 2px;
        border-radius: var(--radius);
        background: var(--hover);
        flex: none;
      }
      .kind {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-height: 26px;
        padding: 0 8px;
        border: 0;
        border-radius: calc(var(--radius) - 2px);
        background: none;
        color: var(--muted);
        font-size: 0.89rem;
        font-weight: 500;
        cursor: pointer;
      }
      .kind .icon {
        width: 13px;
        height: 13px;
        stroke-width: 2.4;
      }
      .kind:hover {
        color: var(--text);
      }
      .kind.on {
        background: var(--bg-elev);
        color: var(--text);
        box-shadow: var(--shadow-sm);
      }
      .kind.on .icon {
        color: var(--accent);
      }
      .line {
        flex: 1;
        min-width: 0;
        min-height: 30px;
        border: 0;
        outline: 2px solid transparent;
        background: none;
        font-size: 1.07rem;
        padding: 0 4px;
      }
      .line:focus-visible {
        outline: 2px solid transparent;
      }
      .line::placeholder {
        color: var(--muted);
      }
      @media (max-width: 720px) {
        .kind span {
          display: none;
        }
        .kind {
          padding: 0 7px;
        }
        .line {
          font-size: 1.143rem; /* 16px: iOS zooms into a field under 16px */
        }
      }
    `,
  ];
}
customElements.define('rapid-log', RapidLogBar);

declare global {
  interface HTMLElementTagNameMap {
    'rapid-log': RapidLogBar;
  }
}
