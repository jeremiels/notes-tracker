import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { icon, type IconName } from '../ui/icon';
import { base } from '../ui/base';

export interface Command {
  id: string;
  label: string;
  section: string;
  icon?: IconName;
  /** CSS color of the icon (a template's color). */
  color?: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Keeps the commands whose label or keywords hold every word of the query,
 * grouped by section, labels that start with the query first. Exported for tests.
 */
export function filterCommands(commands: Command[], query: string, limit = 50): Command[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return commands.slice(0, limit);
  const q = words.join(' ');
  const sections = [...new Set(commands.map((c) => c.section))];
  return commands
    .map((c) => ({ c, label: norm(c.label), all: norm(`${c.label} ${c.keywords ?? ''}`) }))
    .filter(({ all }) => words.every((w) => all.includes(w)))
    .map(({ c, label }) => ({ c, section: sections.indexOf(c.section), score: label.startsWith(q) ? 0 : label.includes(q) ? 1 : 2 }))
    // Sections stay together (one heading each); best matches first inside a section.
    .sort((a, b) => a.section - b.section || a.score - b.score)
    .slice(0, limit)
    .map(({ c }) => c);
}

/**
 * Linear-style command palette (Ctrl/⌘ K). Set `commands`, call `show()`.
 * Runs the picked command and closes.
 */
export class CommandPalette extends LitElement {
  static properties = { commands: { attribute: false }, open: { state: true }, query: { state: true }, active: { state: true } };
  declare commands: Command[];
  declare open: boolean;
  declare query: string;
  declare active: number;
  private opener?: Element | null;

  constructor() {
    super();
    this.commands = [];
    this.open = false;
    this.query = '';
    this.active = 0;
  }

  async show() {
    this.opener = document.activeElement;
    this.query = '';
    this.active = 0;
    this.open = true;
    await this.updateComplete;
    this.renderRoot.querySelector('input')?.focus();
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    (this.opener as HTMLElement | null)?.focus?.();
  }

  private get results() {
    return filterCommands(this.commands, this.query);
  }

  private pick(c: Command | undefined) {
    if (!c) return;
    this.open = false;
    c.run();
  }

  private onKey(e: KeyboardEvent) {
    const n = this.results.length;
    if (e.key === 'ArrowDown') this.active = n ? (this.active + 1) % n : 0;
    else if (e.key === 'ArrowUp') this.active = n ? (this.active - 1 + n) % n : 0;
    else if (e.key === 'Enter') this.pick(this.results[this.active]);
    else if (e.key === 'Escape') this.hide();
    else return;
    e.preventDefault();
  }

  updated() {
    this.renderRoot.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }

  render() {
    if (!this.open) return nothing;
    const results = this.results;
    let section = '';
    return html`
      <div class="backdrop" @pointerdown=${(e: Event) => e.target === e.currentTarget && this.hide()}>
        <div class="panel" role="dialog" aria-label="Palette de commandes">
          <label class="search">
            ${icon('search')}
            <input
              placeholder="Chercher une note, une tâche ou une action…"
              .value=${this.query}
              @input=${(e: Event) => {
                this.query = (e.target as HTMLInputElement).value;
                this.active = 0;
              }}
              @keydown=${this.onKey}
              role="combobox"
              aria-expanded="true"
              aria-controls="results"
            />
            <kbd>Esc</kbd>
          </label>
          <ul id="results" role="listbox">
            ${results.length ? '' : html`<li class="none">Aucun résultat</li>`}
            ${repeat(results, (c) => c.id, (c, i) => {
              const head = c.section !== section ? html`<li class="head" role="presentation">${c.section}</li>` : '';
              section = c.section;
              return html`${head}<li
                  role="option"
                  aria-selected=${i === this.active}
                  class=${i === this.active ? 'active' : ''}
                  @pointermove=${() => (this.active = i)}
                  @click=${() => this.pick(c)}
                >
                  <span class="ic" style=${c.color ? `--ic: ${c.color}` : ''}>${icon(c.icon ?? 'file')}</span>
                  <span class="label">${c.label}</span>
                  ${c.hint ? html`<span class="hint">${c.hint}</span>` : ''}
                </li>`;
            })}
          </ul>
        </div>
      </div>
    `;
  }

  static styles = [base, css`
    .backdrop { position: fixed; inset: 0; z-index: 50; display: flex; justify-content: center; align-items: flex-start; padding-top: 14vh; background: light-dark(rgb(0 0 0 / .18), rgb(0 0 0 / .45)); backdrop-filter: blur(2px); animation: fade var(--fast) var(--ease); }
    .panel { width: min(640px, calc(100vw - 24px)); max-height: 60vh; display: flex; flex-direction: column; background: var(--bg-elev); border-radius: 12px; box-shadow: inset 0 1px 0 var(--highlight), 0 0 0 1px color-mix(in srgb, var(--accent) 30%, var(--line-strong)), 0 4px 8px rgb(0 0 0 / .08), 0 24px 64px -8px color-mix(in srgb, var(--accent) 25%, rgb(0 0 0 / .45)); overflow: hidden; animation: pop var(--fast) var(--ease); }
    .search { flex: none; display: flex; align-items: center; gap: 10px; height: 52px; padding: 0 16px; border-bottom: 1px solid var(--line); color: var(--accent); }
    .search input { flex: 1; min-width: 0; border: 0; outline: 0; background: none; font-size: 15px; color: var(--text); }
    .search input::placeholder { color: var(--muted); }
    kbd { font: 11px var(--font); padding: 2px 6px; box-shadow: 0 0 0 1px var(--line-strong), 0 1px 0 var(--line-strong); border-radius: var(--radius-sm); color: var(--muted); }
    ul { list-style: none; margin: 0; padding: 6px; overflow: auto; }
    li { display: flex; align-items: center; gap: 10px; height: 38px; padding: 0 10px; border-radius: var(--radius); cursor: pointer; color: var(--text-2); }
    .ic { display: inline-flex; flex: none; color: var(--ic, var(--muted)); }
    li.active { background: var(--accent-soft); color: var(--accent); box-shadow: inset 2px 0 0 var(--accent); }
    li.active .hint, li.active .ic:not([style*='--ic']) { color: var(--accent); }
    li.head { height: 28px; padding-top: 6px; font-size: 12px; font-weight: 500; color: var(--muted); cursor: default; }
    li.none { color: var(--muted); cursor: default; }
    .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .hint { font-size: 12px; color: var(--muted); }
    @keyframes fade { from { opacity: 0; } }
    @keyframes pop { from { opacity: 0; transform: translateY(-6px) scale(.98); } }
    @media (max-width: 720px) { .backdrop { padding-top: 8px; } .panel { max-height: 70vh; } }
  `];
}
customElements.define('command-palette', CommandPalette);
