import { LitElement, css, html, nothing } from 'lit';
import { icon } from '../ui/icon';
import { base } from '../ui/base';
import type { PropValue } from '../notes/frontmatter';
import type { Field, Option } from '../notes/templates';

/** `samedi 19 décembre 2026`, or '' for an empty or invalid date. */
export function formatDay(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return '';
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

const asText = (v: PropValue | undefined) => (Array.isArray(v) ? v.join(', ') : (v ?? ''));
const asList = (v: PropValue | undefined) => (Array.isArray(v) ? v : v ? [v] : []);

/**
 * Notion-style property panel above a note: one row per field (icon, label, value).
 * Fields are a template's, plus any other front matter key as text.
 * Fires `prop-change` with `{ key, value }`.
 */
export class NoteProperties extends LitElement {
  static properties = {
    fields: { attribute: false },
    values: { attribute: false },
    open: { state: true },
  };

  declare fields: Field[];
  declare values: Map<string, PropValue>;
  /** Key of the select whose menu is open. */
  declare open?: string;

  constructor() {
    super();
    this.fields = [];
    this.values = new Map();
  }

  connectedCallback() {
    super.connectedCallback();
    document.addEventListener('pointerdown', this.outside);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('pointerdown', this.outside);
  }

  private outside = (e: Event) => {
    if (this.open && !e.composedPath().some((el) => el instanceof HTMLElement && el.classList.contains('select'))) this.open = undefined;
  };

  private emit(key: string, value: PropValue) {
    this.dispatchEvent(new CustomEvent('prop-change', { detail: { key, value }, bubbles: true, composed: true }));
  }

  private renderText(f: Field) {
    return html`<input
      class="value input"
      .value=${asText(this.values.get(f.key))}
      placeholder=${f.placeholder ?? 'Vide'}
      aria-label=${f.label}
      @change=${(e: Event) => this.emit(f.key, (e.target as HTMLInputElement).value.trim())}
      @keydown=${(e: KeyboardEvent) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    />`;
  }

  private renderDate(f: Field) {
    const v = asText(this.values.get(f.key));
    const pick = (e: Event) => {
      const input = (e.currentTarget as HTMLElement).querySelector('input')!;
      try {
        input.showPicker();
      } catch {
        input.focus();
      }
    };
    return html`<label class="value date" @click=${pick}>
      <span class=${formatDay(v) ? '' : 'empty'}>${formatDay(v) || 'Choisir une date'}</span>
      <input
        type="date"
        .value=${v}
        aria-label=${f.label}
        @change=${(e: Event) => this.emit(f.key, (e.target as HTMLInputElement).value)}
      />
    </label>`;
  }

  private pill(o: Option | undefined, value: string) {
    return html`<span class="pill" style="--c: ${o?.color ?? 'var(--muted)'}"><span class="dot"></span>${value}</span>`;
  }

  private renderSelect(f: Field) {
    const v = asText(this.values.get(f.key));
    const options = f.options ?? [];
    const pick = (value: string) => {
      this.open = undefined;
      this.emit(f.key, value);
    };
    return html`<div class="value select">
      <button
        class="select-btn"
        aria-haspopup="listbox"
        aria-expanded=${this.open === f.key}
        aria-label=${f.label}
        @click=${() => (this.open = this.open === f.key ? undefined : f.key)}
      >
        ${
          v
            ? this.pill(
                options.find((o) => o.value === v),
                v,
              )
            : html`<span class="empty">Choisir</span>`
        }
      </button>
      ${
        this.open === f.key
          ? html`<div class="menu" role="listbox" @keydown=${(e: KeyboardEvent) => e.key === 'Escape' && (this.open = undefined)}>
              ${options.map(
                (o) =>
                  html`<button role="option" aria-selected=${o.value === v} @click=${() => pick(o.value)}>
                    ${this.pill(o, o.value)}${o.value === v ? html`<span class="check">${icon('check')}</span>` : nothing}
                  </button>`,
              )}
              ${v ? html`<button class="clear" @click=${() => pick('')}>Effacer</button>` : nothing}
            </div>`
          : nothing
      }
    </div>`;
  }

  private renderList(f: Field) {
    const items = asList(this.values.get(f.key));
    const add = (input: HTMLInputElement) => {
      const news = input.value
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s && !items.includes(s));
      input.value = '';
      if (news.length) this.emit(f.key, [...items, ...news]);
    };
    const keydown = (e: KeyboardEvent) => {
      const input = e.target as HTMLInputElement;
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        add(input);
      } else if (e.key === 'Backspace' && !input.value && items.length) this.emit(f.key, items.slice(0, -1));
    };
    return html`<div class="value list">
      ${items.map(
        (it) =>
          html`<span class="chip"
            ><span class="avatar">${it.slice(0, 1).toUpperCase()}</span>${it}
            <button
              aria-label="Retirer ${it}"
              @click=${() =>
                this.emit(
                  f.key,
                  items.filter((x) => x !== it),
                )}
            >
              ${icon('x')}
            </button></span
          >`,
      )}
      <input
        class="input"
        placeholder=${items.length ? '' : (f.placeholder ?? 'Ajouter')}
        aria-label=${f.label}
        @keydown=${keydown}
        @blur=${(e: Event) => add(e.target as HTMLInputElement)}
      />
    </div>`;
  }

  render() {
    if (!this.fields.length) return nothing;
    return html`<div class="props" role="group" aria-label="Propriétés">
      ${this.fields.map(
        (f) =>
          html`<div class="row">
            <span class="label">${icon(f.icon)}<span>${f.label}</span></span>
            ${f.type === 'date' ? this.renderDate(f) : f.type === 'select' ? this.renderSelect(f) : f.type === 'list' ? this.renderList(f) : this.renderText(f)}
          </div>`,
      )}
    </div>`;
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
      }
      .props {
        margin: 6px 0 30px;
        border-top: 1px solid var(--line-strong);
        border-bottom: 1px solid var(--line-strong);
      }
      .row {
        display: grid;
        grid-template-columns: 168px 1fr;
        align-items: center;
        min-height: 42px;
        padding: 4px 0;
      }
      .row + .row {
        border-top: 1px solid var(--line);
      }
      .label {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--muted);
        font-size: 11px;
        font-weight: 500;
        letter-spacing: 0.14em;
        text-transform: uppercase;
      }
      .label .icon {
        width: 14px;
        height: 14px;
        opacity: 0.8;
      }
      .value {
        margin-left: -8px;
        min-height: 30px;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 0 8px;
        border-radius: var(--radius);
        font-size: 14px;
        min-width: 0;
        transition: background var(--fast) var(--ease);
      }
      .value:hover {
        background: var(--hover);
      }
      .input {
        border: 0;
        outline: 0;
        background: none;
        padding: 0;
        min-width: 0;
        flex: 1;
        height: 30px;
        font-size: 14px;
      }
      input.value {
        width: calc(100% + 8px);
        box-sizing: border-box;
        padding: 0 8px;
      }
      input.value:focus,
      .list:focus-within {
        background: var(--bg-elev);
        box-shadow:
          0 0 0 1px var(--line-strong),
          0 0 0 3px var(--accent-soft);
      }
      .input::placeholder,
      .empty {
        color: var(--muted);
        opacity: 0.8;
      }
      .date {
        position: relative;
        cursor: pointer;
        width: fit-content;
      }
      .date span::first-letter {
        text-transform: uppercase;
      }
      .date input {
        position: absolute;
        inset: 0;
        opacity: 0;
        pointer-events: none;
        width: 100%;
      }
      .select {
        position: relative;
        padding: 0;
        width: fit-content;
      }
      .select-btn {
        display: flex;
        align-items: center;
        height: 30px;
        padding: 0 8px;
        border: 0;
        background: none;
        cursor: pointer;
        border-radius: var(--radius);
      }
      .pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 22px;
        padding: 0 8px 0 7px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 500;
        background: color-mix(in srgb, var(--c) 14%, transparent);
        color: color-mix(in srgb, var(--c) 75%, var(--text));
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--c);
      }
      .menu {
        position: absolute;
        z-index: 30;
        top: calc(100% + 4px);
        left: 0;
        min-width: 200px;
        padding: 4px;
        background: var(--bg-elev);
        border-radius: 8px;
        box-shadow: var(--shadow-pop);
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .menu button {
        display: flex;
        align-items: center;
        justify-content: space-between;
        height: 32px;
        padding: 0 8px;
        border: 0;
        border-radius: var(--radius);
        background: none;
        cursor: pointer;
        text-align: left;
      }
      .menu button:hover {
        background: var(--hover);
      }
      .check {
        color: var(--accent);
      }
      .clear {
        color: var(--muted);
        font-size: 13px;
        border-top: 1px solid var(--line) !important;
      }
      .list {
        flex-wrap: wrap;
        padding: 3px 8px;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 24px;
        padding: 0 4px 0 3px;
        border-radius: 999px;
        background: var(--active);
        font-size: 13px;
      }
      .avatar {
        display: grid;
        place-items: center;
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: var(--accent);
        color: var(--on-accent);
        font-size: 10px;
        font-weight: 600;
      }
      .chip button {
        display: grid;
        place-items: center;
        width: 16px;
        height: 16px;
        padding: 0;
        border: 0;
        border-radius: 50%;
        background: none;
        color: var(--muted);
        cursor: pointer;
      }
      .chip button:hover {
        background: var(--hover);
        color: var(--text);
      }
      .chip .icon {
        width: 12px;
        height: 12px;
      }
      .list .input {
        min-width: 120px;
        height: 24px;
      }
      @media (max-width: 720px) {
        .row {
          grid-template-columns: 120px 1fr;
        }
        .label {
          letter-spacing: 0.08em;
        }
      }
    `,
  ];
}
customElements.define('note-properties', NoteProperties);

declare global {
  interface HTMLElementTagNameMap {
    'note-properties': NoteProperties;
  }
}
