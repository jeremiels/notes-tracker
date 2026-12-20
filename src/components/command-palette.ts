import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { icon, type IconName } from '../ui/icon';
import { base } from '../ui/base';
import { motionEnd } from '../ui/motion';

export interface Command {
  id: string;
  label: string;
  section: string;
  icon?: IconName;
  /** CSS color of the icon (a template's color). */
  color?: string;
  hint?: string;
  keywords?: string;
  /** The note the command opens, so a note found by title is not listed again among content matches. */
  target?: string;
  /** A second line: a passage of the note, with matched words marked as [start, end) ranges. */
  detail?: { text: string; marks: [number, number][] };
  run: () => void;
}

/** Splits text into plain and marked parts. Exported for tests. */
export function markParts(text: string, marks: [number, number][]): { text: string; mark: boolean }[] {
  const parts: { text: string; mark: boolean }[] = [];
  let at = 0;
  for (const [s, e] of marks) {
    if (s > at) parts.push({ text: text.slice(at, s), mark: false });
    if (e > s) parts.push({ text: text.slice(s, e), mark: true });
    at = Math.max(at, e);
  }
  if (at < text.length) parts.push({ text: text.slice(at), mark: false });
  return parts;
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/**
 * Keeps the commands whose label or keywords hold every word of the query,
 * grouped by section, labels that start with the query first. Exported for tests.
 */
export function filterCommands(commands: Command[], query: string, limit = 50): Command[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return commands.slice(0, limit);
  const q = words.join(' ');
  const sections = [...new Set(commands.map((c) => c.section))];
  return (
    commands
      .map((c) => ({ c, label: norm(c.label), all: norm(`${c.label} ${c.keywords ?? ''}`) }))
      .filter(({ all }) => words.every((w) => all.includes(w)))
      .map(({ c, label }) => ({ c, section: sections.indexOf(c.section), score: label.startsWith(q) ? 0 : label.includes(q) ? 1 : 2 }))
      // Sections stay together (one heading each); best matches first inside a section.
      .sort((a, b) => a.section - b.section || a.score - b.score)
      .slice(0, limit)
      .map(({ c }) => c)
  );
}

/** Pause in typing before the full-text search runs. */
const SEARCH_DELAY = 120;

/**
 * Linear-style command palette (Ctrl/⌘ K). Set `commands`, call `show()`.
 * `search`, if set, adds results computed from the query (full-text matches), after the commands.
 * Runs the picked command and closes.
 */
export class CommandPalette extends LitElement {
  static properties = {
    commands: { attribute: false },
    search: { attribute: false },
    open: { state: true },
    closing: { state: true },
    query: { state: true },
    searched: { state: true },
    active: { state: true },
  };
  declare commands: Command[];
  declare search?: (query: string) => Command[];
  private cache?: { query: string; searched: string; commands: Command[]; search?: unknown; results: Command[] };
  declare open: boolean;
  /** Closed, still rendered while its exit transition runs. */
  declare closing: boolean;
  declare query: string;
  /** The query the full-text search last ran on: it follows `query` once typing pauses (it reads every note). */
  declare searched: string;
  private searchTimer?: number;
  declare active: number;

  constructor() {
    super();
    this.commands = [];
    this.open = false;
    this.closing = false;
    this.query = '';
    this.searched = '';
    this.active = 0;
  }

  private get dialog() {
    return this.renderRoot.querySelector('dialog');
  }

  /**
   * Opens the palette as a native modal dialog: the page behind is inert, Escape closes it, and the
   * browser puts the focus back where it was.
   */
  async show() {
    if (this.open) return this.renderRoot.querySelector('input')?.focus();
    this.query = '';
    this.searched = '';
    this.active = 0;
    this.open = true;
    await this.updateComplete;
    const d = this.dialog;
    if (d && !d.open) d.showModal();
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.closing = true;
    this.dialog?.close();
  }

  /** Esc, a click outside or hide(): stays rendered until the exit transition ends. */
  private onClose = async (e: Event) => {
    this.open = false;
    this.closing = true;
    await motionEnd(e.currentTarget as Element);
    if (!this.open) this.closing = false;
  };

  private get results() {
    const c = this.cache;
    if (c && c.query === this.query && c.searched === this.searched && c.commands === this.commands && c.search === this.search)
      return c.results;
    const found = filterCommands(this.commands, this.query);
    const shown = new Set(found.map((r) => r.target).filter(Boolean));
    const extra =
      this.query.trim().length > 1 && this.searched.trim().length > 1
        ? (this.search?.(this.searched) ?? []).filter((r) => !r.target || !shown.has(r.target))
        : [];
    const results = [...found, ...extra];
    this.cache = { query: this.query, searched: this.searched, commands: this.commands, search: this.search, results };
    return results;
  }

  private pick(c: Command | undefined) {
    if (!c) return;
    this.hide();
    c.run();
  }

  private onKey(e: KeyboardEvent) {
    const n = this.results.length;
    if (e.key === 'ArrowDown') this.active = n ? (this.active + 1) % n : 0;
    else if (e.key === 'ArrowUp') this.active = n ? (this.active - 1 + n) % n : 0;
    else if (e.key === 'Enter') this.pick(this.results[this.active]);
    else return;
    e.preventDefault();
  }

  updated() {
    this.renderRoot.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }

  render() {
    if (!this.open && !this.closing) return nothing;
    const results = this.results;
    let section = '';
    return html`
      <dialog
        aria-label="Palette de commandes"
        @close=${this.onClose}
        @pointerdown=${(e: Event) => e.target === e.currentTarget && this.hide()}
      >
        <div class="panel">
          <label class="search">
            ${icon('search')}
            <input
              placeholder="Chercher dans les notes, un #tag, une tâche ou une action…"
              .value=${this.query}
              @input=${(e: Event) => {
                this.query = (e.target as HTMLInputElement).value;
                this.active = 0;
                clearTimeout(this.searchTimer);
                this.searchTimer = window.setTimeout(() => (this.searched = this.query), SEARCH_DELAY);
              }}
              @keydown=${this.onKey}
              role="combobox"
              aria-label="Rechercher"
              aria-expanded="true"
              aria-controls="results"
              aria-activedescendant=${results.length ? `opt-${this.active}` : ''}
              autofocus
            />
            <kbd>Esc</kbd>
          </label>
          <ul id="results" role="listbox">
            ${results.length ? '' : html`<li class="none">Aucun résultat</li>`}
            ${repeat(
              results,
              (c) => c.id,
              (c, i) => {
                const head = c.section !== section ? html`<li class="head" role="presentation">${c.section}</li>` : '';
                section = c.section;
                return html`${head}
                  <li
                    id=${`opt-${i}`}
                    role="option"
                    aria-selected=${i === this.active}
                    class="${i === this.active ? 'active' : ''} ${c.detail ? 'two' : ''}"
                    @pointermove=${() => (this.active = i)}
                    @click=${() => this.pick(c)}
                  >
                    <span class="ic" style=${c.color ? `--ic: ${c.color}` : ''}>${icon(c.icon ?? 'file')}</span>
                    ${
                      c.detail
                        ? html`<span class="text"
                            ><span class="label">${c.label}</span
                            ><span class="detail"
                              >${markParts(c.detail.text, c.detail.marks).map((p) => (p.mark ? html`<mark>${p.text}</mark>` : p.text))}</span
                            ></span
                          >`
                        : html`<span class="label">${c.label}</span>`
                    }
                    ${c.hint ? html`<span class="hint">${c.hint}</span>` : ''}
                  </li>`;
              },
            )}
          </ul>
        </div>
      </dialog>
    `;
  }

  static styles = [
    base,
    css`
      /* The dialog covers the viewport; a click on it outside the panel closes it, as on the old backdrop. */
      dialog {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        margin: 0;
        border: 0;
        padding: 14dvh 0 0;
        background: none;
        color: inherit;
        overscroll-behavior: contain;
        /* Stays shown, in the top layer, while the panel's exit runs. */
        transition-property: display, overlay;
        transition-duration: var(--fast);
        transition-behavior: allow-discrete;
      }
      dialog[open] {
        display: flex;
        justify-content: center;
        align-items: flex-start;
      }
      dialog::backdrop {
        background: light-dark(rgb(0 0 0 / 0.18), rgb(0 0 0 / 0.45));
        backdrop-filter: blur(2px);
        overflow: hidden;
        overscroll-behavior: contain;
        opacity: 0;
        transition-property: opacity, display, overlay;
        transition-duration: var(--fast);
        transition-timing-function: var(--ease);
        transition-behavior: allow-discrete;
      }
      dialog[open]::backdrop {
        opacity: 1;
        @starting-style {
          opacity: 0;
        }
      }
      .panel {
        width: min(640px, calc(100vw - 24px));
        max-height: 60dvh;
        display: flex;
        flex-direction: column;
        background: var(--bg-elev);
        border-radius: 12px;
        box-shadow:
          inset 0 1px 0 var(--highlight),
          0 0 0 1px color-mix(in srgb, var(--accent) 30%, var(--line-strong)),
          0 4px 8px rgb(0 0 0 / 0.08),
          0 24px 64px -8px color-mix(in srgb, var(--accent) 25%, rgb(0 0 0 / 0.45));
        overflow: hidden;
        /* Closed state: the exit runs to it, @starting-style below starts the entry from it. */
        opacity: 0;
        translate: 0 -6px;
        scale: 0.98;
        transition-property: opacity, translate, scale;
        transition-duration: var(--fast);
        transition-timing-function: var(--ease);
      }
      dialog[open] .panel {
        opacity: 1;
        translate: 0 0;
        scale: 1;
        @starting-style {
          opacity: 0;
          translate: 0 -6px;
          scale: 0.98;
        }
      }
      .search {
        flex: none;
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 52px;
        padding: 0 16px;
        border-bottom: 1px solid var(--line);
        color: var(--accent);
      }
      .search input {
        flex: 1;
        min-width: 0;
        border: 0;
        outline: 2px solid transparent;
        background: none;
        font-size: 1.07rem;
        color: var(--text);
      }
      .search input::placeholder {
        color: var(--muted);
      }
      kbd {
        font: 0.79rem var(--font);
        padding: 2px 6px;
        box-shadow:
          0 0 0 1px var(--line-strong),
          0 1px 0 var(--line-strong);
        border-radius: var(--radius-sm);
        color: var(--muted);
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 6px;
        overflow: auto;
      }
      li {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 38px;
        padding: 0 10px;
        border-radius: var(--radius);
        cursor: pointer;
        color: var(--text-2);
      }
      .ic {
        display: inline-flex;
        flex: none;
        color: var(--ic, var(--muted));
      }
      li.active {
        background: var(--accent-soft);
        color: var(--accent);
        box-shadow: inset 2px 0 0 var(--accent);
      }
      li.active .hint,
      li.active .ic:not([style*='--ic']) {
        color: var(--accent);
      }
      li.head {
        min-height: 28px;
        padding-top: 6px;
        font-size: 0.86rem;
        font-weight: 500;
        color: var(--muted);
        cursor: default;
      }
      li.none {
        color: var(--muted);
        cursor: default;
      }
      .label {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .hint {
        font-size: 0.86rem;
        color: var(--muted);
      }
      li.two {
        height: auto;
        min-height: 38px;
        padding-block: 7px;
        align-items: flex-start;
      }
      li.two .ic {
        padding-top: 1px;
      }
      .text {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .detail {
        font-size: 0.89rem;
        line-height: 1.45;
        color: var(--muted);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      mark {
        background: none;
        color: var(--accent);
        font-weight: 600;
      }
      li.active .detail {
        color: var(--text-2);
      }
      @media (max-width: 720px) {
        dialog {
          padding-top: 8px;
        }
        .panel {
          max-height: 70dvh;
        }
      }
    `,
  ];
}
customElements.define('command-palette', CommandPalette);
