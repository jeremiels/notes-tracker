import { LitElement, css, html } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { title } from '../storage/types';
import { frDay, isoDay, type Task } from '../tasks/parse';
import { parseRule, ruleLabel } from '../tasks/recur';
import { icon } from '../ui/icon';
import { base } from '../ui/base';
import { liveAfterFirstPaint } from '../ui/motion';

export type TaskView = 'today' | 'upcoming' | 'inbox';

const VIEWS: Record<TaskView, string> = { today: "Aujourd'hui", upcoming: 'À venir', inbox: 'Sans date' };
/** How long a just-checked task stays in the list, done, before it leaves: the check mark has time to show. */
const CHECK_SHOWN = 450;
const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

/** Picks and groups the tasks a view shows. Exported for tests. */
export function groupTasks(tasks: Task[], view: TaskView, today = isoDay()): [string, Task[]][] {
  const open = tasks.filter((t) => !t.done || t.date === today);
  const byTime = (a: Task, b: Task) => `${a.date}${a.time ?? '99'}`.localeCompare(`${b.date}${b.time ?? '99'}`);
  if (view === 'inbox') return [['', open.filter((t) => !t.date && !t.done)]];
  if (view === 'today') {
    const overdue = open.filter((t) => t.date && t.date < today && !t.done).sort(byTime);
    const now = open.filter((t) => t.date === today).sort(byTime);
    return [
      ['En retard', overdue],
      ["Aujourd'hui", now],
    ];
  }
  const groups = new Map<string, Task[]>();
  for (const t of open.filter((t) => t.date && t.date > today && !t.done).sort(byTime)) {
    groups.set(t.date!, [...(groups.get(t.date!) ?? []), t]);
  }
  return [...groups].map(([d, ts]) => [dayLabel(d), ts]);
}

/** A stable hue per tag, so a tag keeps its color everywhere. Exported for tests. */
export function tagHue(tag: string): number {
  let h = 0;
  for (const c of tag.toLowerCase()) h = (h * 31 + c.codePointAt(0)!) % 360;
  return h;
}

const shortDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const recurLabel = (r: string) => {
  const rule = parseRule(r);
  return rule ? ruleLabel(rule) : r;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Linear-style task rows. Keyboard: ↑/↓ or j/k to move, x or Space to toggle,
 * Enter to open the note.
 * Fires `toggle` (detail: { task, done }), `open-note` (detail: noteId), and `review` (« Faire le point » on overdue tasks).
 */
export class TaskList extends LitElement {
  static properties = { tasks: { attribute: false }, view: {}, bare: { type: Boolean }, checking: { state: true } };
  declare tasks: Task[];
  declare view: TaskView;
  /** Inside the « Tâches » page, which shows the title and the tabs itself. */
  declare bare: boolean;
  /** Tasks just checked: shown done for a moment (the check springs in) before the list lets them go. */
  declare checking: Set<string>;

  constructor() {
    super();
    this.tasks = [];
    this.view = 'today';
    this.bare = false;
    this.checking = new Set();
  }

  /** Checking a task shows it done first, then sends the change; unchecking (and reduced motion) sends it at once. */
  private toggle(t: Task) {
    if (t.done || this.checking.has(t.key) || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return this.emit('toggle', { task: t, done: !t.done });
    }
    this.checking = new Set(this.checking).add(t.key);
    setTimeout(() => {
      this.emit('toggle', { task: t, done: true });
      const rest = new Set(this.checking);
      rest.delete(t.key);
      this.checking = rest;
    }, CHECK_SHOWN);
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private rows() {
    return [...this.renderRoot.querySelectorAll<HTMLElement>('li.row')];
  }

  private onKey(e: KeyboardEvent, t: Task) {
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    const rows = this.rows();
    const i = rows.indexOf(e.currentTarget as HTMLElement);
    const move = (d: number) => rows[Math.max(0, Math.min(rows.length - 1, i + d))]?.focus();
    if (e.key === 'ArrowDown' || e.key === 'j') move(1);
    else if (e.key === 'ArrowUp' || e.key === 'k') move(-1);
    else if (e.key === 'x' || e.key === ' ') this.toggle(t);
    else if (e.key === 'Enter') this.emit('open-note', t.noteId);
    else return;
    e.preventDefault();
  }

  private row(t: Task, first: boolean) {
    const today = isoDay();
    const late = !!t.date && t.date < today && !t.done;
    return html`<li
      class="row ${t.done || this.checking.has(t.key) ? 'done' : ''}"
      tabindex=${first ? 0 : -1}
      @keydown=${(e: KeyboardEvent) => this.onKey(e, t)}
      @click=${() => this.emit('open-note', t.noteId)}
      @focus=${(e: FocusEvent) => {
        for (const r of this.rows()) r.tabIndex = r === e.currentTarget ? 0 : -1;
      }}
    >
      <button
        class="check"
        role="checkbox"
        aria-checked=${live(String(t.done || this.checking.has(t.key)))}
        aria-label=${t.text}
        tabindex="-1"
        @click=${(e: Event) => {
          e.stopPropagation();
          this.toggle(t);
        }}
      >
        ${icon('check')}
      </button>
      <span class="text">${t.text}</span>
      <span class="meta">
        ${t.tags.map((g) => html`<span class="tag" style="--h:${tagHue(g)}"><i></i>${g}</span>`)}
        ${
          t.date && this.view !== 'upcoming' && t.date !== today
            ? html`<span class="chip ${late ? 'late' : ''}">${icon('calendar')}${shortDay(t.date)}</span>`
            : ''
        }
        ${t.time ? html`<span class="chip time">${t.time}</span>` : ''}
        ${t.recur && !t.done ? html`<span class="chip" title=${`Répétition : ${t.recur}`}>${icon('repeat')}${recurLabel(t.recur)}</span>` : ''}
        ${t.remind && !t.done ? html`<span class="chip" title="Rappel">${icon('bell')}${t.remind.time}</span>` : ''}
        <span class="chip note" title=${title(t.noteName)}>${icon('file')}<span>${title(t.noteName)}</span></span>
      </span>
    </li>`;
  }

  render() {
    const groups = groupTasks(this.tasks, this.view).filter(([, ts]) => ts.length);
    const open = groups.reduce((n, [, ts]) => n + ts.filter((t) => !t.done).length, 0);
    let first = true;
    return html`
      ${this.bare ? '' : html`<h1 class="page-title">${VIEWS[this.view]}${open ? html`<span class="total">${open}</span>` : ''}</h1>`}
      ${
        groups.length
          ? ''
          : html`<div class="empty">
              ${icon(this.view === 'inbox' ? 'inbox' : this.view === 'upcoming' ? 'calendar' : 'sun')}
              <p>Rien ici.</p>
              <p class="muted">Ajoute <code>- [ ] tâche @${frDay(isoDay())}</code> dans une note.</p>
            </div>`
      }
      ${groups.map(
        ([label, ts]) => html`
          <section>
            ${
              label
                ? html`<h2 class=${label === 'En retard' ? 'late' : label === "Aujourd'hui" ? 'now' : ''}>
                    ${cap(label)}<span>${ts.length}</span>${
                      label === 'En retard'
                        ? html`<button
                            class="review"
                            @click=${() => this.emit('review', undefined)}
                            title="Reporter, replanifier ou abandonner chaque tâche en retard"
                          >
                            ${icon('calendar-clock')}Faire le point
                          </button>`
                        : ''
                    }
                  </h2>`
                : ''
            }
            <ul>
              ${repeat(
                ts,
                (t) => t.key,
                (t) => {
                  const r = this.row(t, first);
                  first = false;
                  return r;
                },
              )}
            </ul>
          </section>
        `,
      )}
    `;
  }

  firstUpdated() {
    liveAfterFirstPaint(this);
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
        /* Its layout follows the width it gets, not the window's. */
        container-type: inline-size;
      }
      .total {
        margin-left: 0.6rem;
        font-size: 1rem;
        font-weight: 600;
        color: var(--accent);
        letter-spacing: 0;
        vertical-align: middle;
      }
      section {
        margin-bottom: 1.25rem;
      }
      h2 {
        position: sticky;
        top: 0;
        z-index: 1;
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 32px;
        margin: 0;
        padding: 0 8px;
        background: var(--hover);
        border-radius: var(--radius);
        font-size: 0.93rem;
        font-weight: 500;
        color: var(--text);
        backdrop-filter: blur(8px);
      }
      h2 span {
        color: var(--muted);
        font-weight: 400;
        font-variant-numeric: tabular-nums;
      }
      h2.late {
        color: var(--danger);
        background: color-mix(in srgb, var(--danger) 9%, transparent);
      }
      h2.now {
        color: var(--accent);
        background: var(--accent-soft);
      }
      h2.now span,
      h2.late span {
        color: inherit;
        opacity: 0.7;
      }
      h2 .review {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        min-height: 24px;
        margin-left: auto;
        padding: 0 8px;
        border: 0;
        border-radius: var(--radius-sm);
        background: none;
        color: inherit;
        font: 500 0.86rem var(--font);
        cursor: pointer;
      }
      h2 .review:hover {
        background: color-mix(in srgb, var(--danger) 12%, transparent);
      }
      h2 .review .icon {
        width: 13px;
        height: 13px;
      }
      ul {
        list-style: none;
        padding: 0;
        margin: 2px 0 0;
      }
      .row {
        display: flex;
        align-items: center;
        gap: 10px;
        min-height: 38px;
        padding: 0 8px;
        border-radius: var(--radius);
        cursor: pointer;
        transition: background var(--fast) var(--ease);
      }
      .row:hover {
        background: var(--hover);
      }
      ul {
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .row:focus-visible {
        outline: 2px solid transparent;
        background: var(--active);
        box-shadow: inset 2px 0 0 var(--accent);
      }
      .check {
        display: grid;
        place-items: center;
        flex: none;
        width: 16px;
        height: 16px;
        padding: 0;
        border: 1.5px solid color-mix(in srgb, var(--muted) 80%, transparent);
        border-radius: 50%;
        background: none;
        color: var(--on-accent);
        cursor: pointer;
        transition:
          border-color var(--fast) var(--ease),
          background var(--fast) var(--ease),
          box-shadow var(--fast) var(--ease);
      }
      .check:hover {
        border-color: var(--accent);
        background: var(--accent-soft);
      }
      .check .icon {
        width: 10px;
        height: 10px;
        stroke-width: 3;
        /* Drawn only once done: it springs in. */
        scale: 0;
        transition: scale var(--medium) var(--spring);
      }
      .done .check .icon {
        scale: 1;
      }
      .done .check {
        background: var(--accent);
        border-color: var(--accent);
        box-shadow: 0 0 0 3px var(--accent-soft);
      }
      .text {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        /* The strike is always there, see-through until the task is done: it then fades in. */
        text-decoration: line-through transparent;
        transition:
          color var(--medium) var(--ease),
          text-decoration-color var(--medium) var(--ease);
      }
      .done .text {
        color: var(--muted);
        text-decoration-color: currentColor;
      }
      .meta {
        display: flex;
        align-items: center;
        gap: 6px;
        flex: none;
        max-width: 55%;
        overflow: hidden;
      }
      .chip,
      .tag {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        min-height: 22px;
        padding: 0 7px;
        border: 0;
        box-shadow: inset 0 0 0 1px var(--line-strong);
        border-radius: 11px;
        font-size: 0.86rem;
        color: var(--text-2);
        white-space: nowrap;
      }
      .chip .icon {
        width: 12px;
        height: 12px;
        color: var(--muted);
      }
      .chip.late {
        color: var(--danger);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--danger) 35%, transparent);
        background: color-mix(in srgb, var(--danger) 6%, transparent);
      }
      .chip.late .icon {
        color: var(--danger);
      }
      .chip.time {
        color: var(--accent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent);
        background: var(--accent-softer);
        font-weight: 500;
      }
      .row:hover .chip.note {
        color: var(--accent);
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent) 40%, transparent);
      }
      .row:hover .chip.note .icon {
        color: var(--accent);
      }
      .chip.note {
        max-width: 160px;
      }
      .chip.note span {
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .tag i {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: hsl(var(--h) 65% 55%);
      }
      .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 4rem 1rem;
        text-align: center;
        color: var(--text-2);
      }
      .empty .icon {
        width: 28px;
        height: 28px;
        color: var(--muted);
        margin-bottom: 0.5rem;
      }
      .empty p {
        margin: 0.2rem 0;
      }
      @container (width < 600px) {
        .chip.note,
        .tag {
          display: none;
        }
      }
      /* An item added while the list is on screen slides in. */
      :host([data-live]) .row {
        transition:
          background var(--fast) var(--ease),
          opacity var(--medium) var(--ease),
          translate var(--medium) var(--ease);
        @starting-style {
          opacity: 0;
          translate: 0 6px;
        }
      }
    `,
  ];
}
customElements.define('task-list', TaskList);
