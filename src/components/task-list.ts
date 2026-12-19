import { LitElement, css, html } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { title } from '../storage/types';
import { isoDay, type Task } from '../tasks/parse';

export type TaskView = 'today' | 'upcoming' | 'inbox';

const VIEWS: Record<TaskView, string> = { today: "Aujourd'hui", upcoming: 'À venir', inbox: 'Sans date' };
const dayLabel = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });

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

/**
 * Fires `toggle` (detail: { task, done }) and `open-note` (detail: noteId).
 */
export class TaskList extends LitElement {
  static properties = { tasks: { attribute: false }, view: {} };
  declare tasks: Task[];
  declare view: TaskView;

  constructor() {
    super();
    this.tasks = [];
    this.view = 'today';
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  render() {
    const groups = groupTasks(this.tasks, this.view).filter(([, ts]) => ts.length);
    return html`
      <h1>${VIEWS[this.view]}</h1>
      ${groups.length ? '' : html`<p class="muted">Rien ici. Ajoute <code>- [ ] tâche @${isoDay()}</code> dans une note.</p>`}
      ${groups.map(
        ([label, ts]) => html`
          ${label ? html`<h2>${label}</h2>` : ''}
          <ul>
            ${repeat(
              ts,
              (t) => t.key,
              (t) => html`<li class=${t.done ? 'done' : ''}>
                <input
                  type="checkbox"
                  .checked=${live(t.done)}
                  @change=${(e: Event) => this.emit('toggle', { task: t, done: (e.target as HTMLInputElement).checked })}
                  aria-label=${t.text}
                />
                <div>
                  <span>${t.text}</span>
                  <small>
                    ${t.date && this.view !== 'upcoming' && t.date !== isoDay() ? html`<b class="late">${t.date}</b>` : ''}
                    ${t.time ? html`<b>${t.time}</b>` : ''}
                    <button class="note" @click=${() => this.emit('open-note', t.noteId)}>${title(t.noteName)}</button>
                    ${t.tags.map((g) => html`<span class="tag">#${g}</span>`)}
                  </small>
                </div>
              </li>`,
            )}
          </ul>
        `,
      )}
    `;
  }

  static styles = css`
    h1 { font-size: 1.75rem; font-weight: 700; letter-spacing: -.02em; margin: 2rem 0 1.25rem; }
    h2 { font-size: .8rem; text-transform: uppercase; letter-spacing: .04em; color: var(--muted); margin: 1.5rem 0 .25rem; }
    ul { list-style: none; padding: 0; margin: 0; }
    li { display: flex; gap: .6rem; padding: .5rem 0; border-bottom: 1px solid var(--line); align-items: flex-start; }
    li input { margin-top: .25rem; width: 1.05rem; height: 1.05rem; }
    li > div { display: flex; flex-direction: column; gap: .15rem; }
    li.done span { text-decoration: line-through; color: var(--muted); }
    small { display: flex; flex-wrap: wrap; gap: .5rem; color: var(--muted); font-size: .8rem; align-items: center; }
    .late { color: var(--danger); font-weight: 500; }
    .note { border: 0; background: none; padding: 0; color: var(--accent); font: inherit; cursor: pointer; }
    .tag { background: var(--hover); border-radius: 4px; padding: 0 .3rem; }
    .muted { color: var(--muted); }
  `;
}
customElements.define('task-list', TaskList);
