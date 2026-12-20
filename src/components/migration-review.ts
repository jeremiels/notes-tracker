import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { title } from '../storage/types';
import { frDay, isoDay, type Task } from '../tasks/parse';
import { parseRule, ruleLabel } from '../tasks/recur';
import { quickDates } from './inbox-view';

/** What happens to an overdue task: a new date, no date, abandoned, or (recurring) this occurrence skipped. */
export type Migration = { kind: 'date'; date: string } | { kind: 'undated' } | { kind: 'abandon' } | { kind: 'skip' };

/** Open tasks of the list whose date is past, oldest first. Exported for tests. */
export function overdueTasks(tasks: Task[], today = isoDay()): Task[] {
  const order = (t: Task) => `${t.date}${t.time ?? '99'}`;
  return tasks.filter((t) => !t.done && t.date && t.date < today).sort((a, b) => order(a).localeCompare(order(b)));
}

/** « hier », « 3 jours », « 2 semaines ». Exported for tests. */
export function lateLabel(date: string, today = isoDay()): string {
  const days = Math.round((Date.parse(`${today}T12:00:00`) - Date.parse(`${date}T12:00:00`)) / 864e5);
  if (days <= 1) return 'hier';
  if (days < 14) return `${days} jours`;
  if (days < 60) return `${Math.floor(days / 7)} semaines`;
  return `${Math.floor(days / 30)} mois`;
}

const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });

/**
 * « Faire le point » (bullet journal migration): each overdue task is moved to today, to another day,
 * left without a date, or abandoned (a recurring one skips this occurrence instead). Fires:
 *  - `migrate` { task, to: Migration }
 *  - `migrate-all` Task[] (all to today)
 *  - `undo-migration`
 *  - `open-note` noteId
 *  - `show-view` 'today'
 */
export class MigrationReview extends LitElement {
  static properties = {
    tasks: { attribute: false },
    canUndo: { attribute: false },
    bare: { type: Boolean },
    dating: { state: true },
    done: { state: true },
  };
  /** Tasks of the active space; the overdue ones are picked here. */
  declare tasks: Task[];
  /** Whether the last migration can be undone. */
  declare canUndo: boolean;
  /** Inside the « Tâches » page, which shows the title and the tabs itself. */
  declare bare: boolean;
  /** Key of the task whose new date is being picked. */
  declare dating?: string;
  /** What the last action did, shown with « Annuler ». */
  declare done: string;

  constructor() {
    super();
    this.tasks = [];
    this.canUndo = false;
    this.bare = false;
    this.done = '';
  }

  private emit(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private migrate(task: Task, to: Migration) {
    this.dating = undefined;
    const today = isoDay();
    this.done = `« ${task.text} » : ${
      to.kind === 'abandon'
        ? 'abandonnée, barrée dans sa note'
        : to.kind === 'skip'
          ? 'passée cette fois'
          : to.kind === 'undated'
            ? 'sans date'
            : to.date === today
              ? 'reportée à aujourd’hui'
              : `replanifiée au ${frDay(to.date)}`
    }.`;
    this.emit('migrate', { task, to });
  }

  private async pick(t: Task) {
    this.dating = this.dating === t.key ? undefined : t.key;
    await this.updateComplete;
    this.renderRoot.querySelector<HTMLButtonElement>('.when button')?.focus();
  }

  /** « Pour quand ? » Tomorrow, Monday, any day, or no date. Today has its own button. */
  private renderWhen(t: Task) {
    const later = quickDates().slice(1);
    return html`<div
      class="when"
      role="group"
      aria-label="Nouvelle date"
      @keydown=${(e: KeyboardEvent) => e.key === 'Escape' && (this.dating = undefined)}
    >
      <span class="when-label">Pour quand ?</span>
      ${later.map((d) => html`<button class="chip" @click=${() => this.migrate(t, { kind: 'date', date: d.date })}>${d.label}</button>`)}
      <label class="chip pick"
        >${icon('calendar')}<input
          type="date"
          aria-label="Choisir une date"
          min=${isoDay()}
          @change=${(e: Event) => {
            const v = (e.target as HTMLInputElement).value;
            if (v) this.migrate(t, { kind: 'date', date: v });
          }}
      /></label>
      <button class="chip" @click=${() => this.migrate(t, { kind: 'undated' })}>Sans date</button>
      <button class="icon-btn small" aria-label="Fermer" title="Fermer" @click=${() => (this.dating = undefined)}>${icon('x')}</button>
    </div>`;
  }

  private renderTask(t: Task, today: string) {
    const rule = t.recur ? parseRule(t.recur) : undefined;
    return html`<li class="task">
      <span class="ring" aria-hidden="true"></span>
      <div class="body">
        <p class="text">${t.text}</p>
        <p class="meta">
          <span class="late" title=${`Prévue le ${frDay(t.date!)}`}
            >${longDay(t.date!)}${t.time ? ` ${t.time}` : ''} · ${lateLabel(t.date!, today)}</span
          >
          ${rule ? html`<span class="m">${icon('repeat')}${ruleLabel(rule)}</span>` : nothing}
          <button class="m note" title="Ouvrir la note" @click=${() => this.emit('open-note', t.noteId)}>
            ${icon('file')}<span>${title(t.noteName)}</span>
          </button>
        </p>
      </div>
      <span class="actions">
        <button class="act primary" title="Reporter à aujourd’hui" @click=${() => this.migrate(t, { kind: 'date', date: today })}>
          ${icon('sun')}<span>Aujourd’hui</span>
        </button>
        <button class="act" title="Choisir une autre date" aria-expanded=${this.dating === t.key} @click=${() => this.pick(t)}>
          ${icon('calendar')}<span>Replanifier</span>
        </button>
        ${
          rule
            ? html`<button
                class="act"
                title="Passer cette fois : la tâche revient à sa prochaine date"
                @click=${() => this.migrate(t, { kind: 'skip' })}
              >
                ${icon('skip-forward')}<span>Passer</span>
              </button>`
            : html`<button
                class="act quiet"
                title="Abandonner : la tâche est barrée dans sa note"
                @click=${() => this.migrate(t, { kind: 'abandon' })}
              >
                ${icon('x')}<span>Abandonner</span>
              </button>`
        }
      </span>
      ${this.dating === t.key ? this.renderWhen(t) : nothing}
    </li>`;
  }

  render() {
    const today = isoDay();
    const late = overdueTasks(this.tasks, today);
    return html`
      ${this.bare ? nothing : html`<h1 class="page-title">Faire le point${late.length ? html` <small>${late.length}</small>` : nothing}</h1>`}
      <p class="lede">
        Chaque tâche en retard mérite une décision : la refaire aujourd’hui, la replanifier, ou l’abandonner si elle ne compte plus.
      </p>
      ${
        this.canUndo
          ? html`<div class="undo" role="status">
              <span>${this.done}</span><button class="link" @click=${() => this.emit('undo-migration')}>${icon('undo')}Annuler</button>
            </div>`
          : nothing
      }
      ${
        late.length
          ? html` <ul class="tasks">
                ${repeat(
                  late,
                  (t) => t.key,
                  (t) => this.renderTask(t, today),
                )}
              </ul>
              ${
                late.length > 1
                  ? html`<div class="all">
                      <button
                        class="btn"
                        @click=${() => {
                          this.done = `${late.length} tâches reportées à aujourd’hui.`;
                          this.emit('migrate-all', late);
                        }}
                      >
                        ${icon('sun')}Tout reporter à aujourd’hui
                      </button>
                    </div>`
                  : nothing
              }`
          : html`<div class="empty">
              ${icon('check')}
              <div>
                <p>Tout est à jour.</p>
                <p class="muted">Plus aucune tâche en retard dans cet espace.</p>
                <button class="link" @click=${() => this.emit('show-view', 'today')}>Voir Aujourd’hui</button>
              </div>
            </div>`
      }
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
        color: var(--danger);
        vertical-align: middle;
      }
      :host([bare]) .lede {
        margin-top: 0;
      }
      .lede {
        margin: -0.25rem 0 1.5rem;
        max-width: 36rem;
        color: var(--text-2);
        line-height: 1.5;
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
        flex: none;
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        font-weight: 550;
      }
      .undo .icon {
        width: 14px;
        height: 14px;
      }

      .tasks {
        list-style: none;
        margin: 0 0 1rem;
        padding: 0;
      }
      .task {
        display: grid;
        grid-template-columns: 16px 1fr auto;
        column-gap: 0.75rem;
        align-items: start;
        padding: 0.65rem 0.5rem;
        border-radius: var(--radius);
      }
      .task + .task {
        box-shadow: 0 -1px 0 var(--line);
      }
      .task:hover,
      .task:has(.when) {
        background: var(--hover);
        box-shadow: none;
      }
      .task:hover + .task,
      .task:has(.when) + .task {
        box-shadow: none;
      }
      .ring {
        width: 14px;
        height: 14px;
        margin-top: 0.2em;
        border: 1.5px solid color-mix(in srgb, var(--danger) 70%, transparent);
        border-radius: 50%;
      }
      .body {
        min-width: 0;
      }
      .text {
        margin: 0;
        line-height: 1.45;
        overflow-wrap: anywhere;
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.35rem 0.8rem;
        margin: 0.2rem 0 0;
        font-size: 0.78rem;
        color: var(--muted);
      }
      .late {
        color: var(--danger);
      }
      .m {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        min-width: 0;
      }
      .m .icon {
        width: 12px;
        height: 12px;
      }
      .note {
        max-width: 14rem;
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .note span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .note:hover {
        color: var(--accent);
      }
      .actions {
        display: flex;
        align-items: center;
        gap: 2px;
      }
      .act {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        height: 28px;
        padding: 0 0.55rem;
        border: 0;
        border-radius: var(--radius-sm);
        background: none;
        color: var(--text-2);
        font: 500 0.8rem var(--font);
        cursor: pointer;
        white-space: nowrap;
      }
      .act:hover,
      .act[aria-expanded='true'] {
        background: var(--accent-soft);
        color: var(--accent);
      }
      .act.primary {
        color: var(--accent);
      }
      .act.quiet:hover {
        background: color-mix(in srgb, var(--danger) 10%, transparent);
        color: var(--danger);
      }
      .act .icon {
        width: 14px;
        height: 14px;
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
      .icon-btn.small {
        width: 26px;
        height: 26px;
      }
      .icon-btn.small .icon {
        width: 14px;
        height: 14px;
      }
      .all {
        display: flex;
        justify-content: flex-end;
      }
      .empty {
        display: flex;
        align-items: flex-start;
        gap: 0.8rem;
        padding: 1.5rem 0;
        color: var(--text-2);
      }
      .empty > .icon {
        width: 32px;
        height: 32px;
        padding: 7px;
        border-radius: 50%;
        background: var(--accent-soft);
        color: var(--accent);
        flex: none;
      }
      .empty p {
        margin: 0 0 0.2rem;
      }
      .empty .link {
        margin-top: 0.4rem;
        font-size: 0.85rem;
      }
      @media (max-width: 720px) {
        .task {
          grid-template-columns: 16px 1fr;
        }
        .actions {
          grid-column: 2;
          margin: 0.45rem 0 0 -0.55rem;
          flex-wrap: wrap;
        }
      }
    `,
  ];
}
customElements.define('migration-review', MigrationReview);
