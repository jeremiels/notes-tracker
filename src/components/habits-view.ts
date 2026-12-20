import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { title } from '../storage/types';
import { isoDay } from '../tasks/parse';
import { goalText, monthDays, progress, shiftMonth, type Goal, type Habit, type Period } from '../habits/habits';

const WEEKDAYS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const monthLabel = (ym: string) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

/**
 * Habit tracker, bullet journal style: one row per habit, one box per day of the month.
 * A click ticks the day or unticks it. The count on the right is this week's or this month's,
 * next to the goal, with no judgment on the pace. Fires:
 *  - `toggle-day` { habit, day, done }
 *  - `new-habit` { name, goal? }
 *  - `open-note` noteId (the habit's raw document)
 */
export class HabitsView extends LitElement {
  static properties = { habits: { attribute: false }, month: { state: true }, creating: { state: true }, per: { state: true } };
  declare habits: Habit[];
  declare month: string;
  declare creating: boolean;
  declare per: Period | '';
  private scrolledTo = '';

  constructor() {
    super();
    this.habits = [];
    this.month = isoDay().slice(0, 7);
    this.creating = false;
    this.per = 'semaine';
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  /** Brings today's column into view on narrow screens, once per month shown. */
  updated() {
    if (this.scrolledTo === this.month) return;
    const scroller = this.renderRoot.querySelector<HTMLElement>('.scroll');
    const today = this.renderRoot.querySelector<HTMLElement>('th.today');
    if (!scroller) return;
    this.scrolledTo = this.month;
    scroller.scrollLeft = today ? today.offsetLeft - scroller.clientWidth / 2 : 0;
  }

  private submit(e: SubmitEvent) {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const data = new FormData(form);
    const name = String(data.get('name') ?? '').trim();
    if (!name) return;
    const count = Number(data.get('count'));
    const goal: Goal | undefined = this.per && count > 0 ? { count, per: this.per } : undefined;
    this.emit('new-habit', { name, goal });
    form.reset();
    this.per = 'semaine';
    this.creating = false;
  }

  private renderForm() {
    return html` <form class="new" @submit=${this.submit}>
      <input
        class="field name"
        name="name"
        placeholder="Nom de l’habitude (Prise de parole, Lecture…)"
        aria-label="Nom de l’habitude"
        required
        autofocus
      />
      <span class="goal">
        <input
          class="field count"
          name="count"
          type="number"
          min="1"
          max=${this.per === 'mois' ? 31 : 7}
          value="3"
          aria-label="Objectif"
          ?hidden=${!this.per}
        />
        <select
          class="field"
          aria-label="Période"
          @change=${(e: Event) => (this.per = (e.target as HTMLSelectElement).value as Period | '')}
        >
          <option value="semaine" ?selected=${this.per === 'semaine'}>par semaine</option>
          <option value="mois" ?selected=${this.per === 'mois'}>par mois</option>
          <option value="" ?selected=${!this.per}>sans objectif</option>
        </select>
      </span>
      <button class="btn primary">Ajouter</button>
      <button type="button" class="link" @click=${() => (this.creating = false)}>Annuler</button>
    </form>`;
  }

  private renderRow(h: Habit, days: string[], today: string, current: boolean) {
    const per = h.goal?.per ?? 'semaine';
    const n = current ? progress(h, today, per) : days.filter((d) => h.done.has(d)).length;
    const reached = current && !!h.goal && n >= h.goal.count;
    const label = current ? (per === 'semaine' ? 'cette semaine' : 'ce mois') : 'ce mois-là';
    return html` <tr>
      <th class="name" scope="row">
        <button class="link-name" title="Modifier le document brut" @click=${() => this.emit('open-note', h.noteId)}>
          ${title(h.noteName)}
        </button>
        <small
          >${h.goal ? goalText(h.goal) : nothing}<span class="mini"
            >${h.goal ? ' · ' : ''}${n}${current && h.goal ? `/${h.goal.count}` : ''} ${label}</span
          ></small
        >
      </th>
      ${days.map((d) => {
        const on = h.done.has(d);
        return html`<td class=${weekday(d) === 1 ? 'mon' : ''}>
          <button
            class="box ${on ? 'on' : ''} ${d === today ? 'today' : ''}"
            ?disabled=${d > today}
            aria-pressed=${on}
            aria-label=${`${title(h.noteName)}, ${longDay(d)}`}
            @click=${() => this.emit('toggle-day', { habit: h, day: d, done: !on })}
          >
            ${on ? icon('check') : nothing}
          </button>
        </td>`;
      })}
      <td class="count ${reached ? 'reached' : ''}" title=${label}>
        <b>${n}</b>${current && h.goal ? html`<span>/${h.goal.count}</span>` : nothing}
        <small>${label}</small>
      </td>
    </tr>`;
  }

  render() {
    const today = isoDay();
    const thisMonth = today.slice(0, 7);
    const days = monthDays(this.month);
    const current = this.month === thisMonth;
    return html`
      <h1 class="page-title">Habitudes</h1>
      <div class="bar">
        <span class="month">
          <button class="icon-btn" aria-label="Mois précédent" @click=${() => (this.month = shiftMonth(this.month, -1))}>
            ${icon('chevron-left')}
          </button>
          <b>${monthLabel(this.month)}</b>
          <button
            class="icon-btn"
            aria-label="Mois suivant"
            ?disabled=${this.month >= thisMonth}
            @click=${() => (this.month = shiftMonth(this.month, 1))}
          >
            ${icon('chevron')}
          </button>
          ${current ? nothing : html`<button class="link" @click=${() => (this.month = thisMonth)}>Revenir à ce mois</button>`}
        </span>
        ${this.creating || !this.habits.length ? nothing : html`<button class="btn" @click=${() => (this.creating = true)}>${icon('plus')}Nouvelle habitude</button>`}
      </div>
      ${this.creating || !this.habits.length ? this.renderForm() : nothing}
      ${
        this.habits.length
          ? html`<div class="scroll">
                <table>
                  <thead>
                    <tr>
                      <th class="name"></th>
                      ${days.map(
                        (d) =>
                          html`<th
                            class=${`${d === today ? 'today' : ''} ${weekday(d) === 1 ? 'mon' : ''}`}
                            scope="col"
                            aria-label=${longDay(d)}
                          >
                            <span class="wd">${WEEKDAYS[weekday(d)]}</span><span class="dn">${Number(d.slice(8))}</span>
                          </th>`,
                      )}
                      <th class="count"></th>
                    </tr>
                  </thead>
                  <tbody>
                    ${repeat(
                      this.habits,
                      (h) => h.noteId,
                      (h) => this.renderRow(h, days, today, current),
                    )}
                  </tbody>
                </table>
              </div>
              <p class="hint">
                Une case par jour : un clic coche ou décoche. Un clic sur le nom ouvre le document de l’habitude, une ligne
                <code>- JJ-MM-AAAA</code> par jour fait.
              </p>`
          : html`<div class="empty">
              ${icon('calendar-check')}
              <p>
                Une habitude, c’est une routine à cocher chaque jour où tu la fais : prise de parole, lecture, méditation… Donne-lui un nom
                et, si tu veux, un objectif par semaine ou par mois.
              </p>
            </div>`
      }
    `;
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }
      .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        margin: 0 0 1rem;
        flex-wrap: wrap;
      }
      .month {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
      }
      .month b {
        min-width: 9.5rem;
        text-align: center;
        font-weight: 600;
        text-transform: capitalize;
      }
      .month .link {
        margin-left: 0.5rem;
        font-size: 0.8rem;
      }

      .new {
        display: flex;
        align-items: center;
        gap: 0.5rem;
        flex-wrap: wrap;
        margin: 0 0 1.25rem;
        padding: 0.75rem;
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
      }
      .new .name {
        flex: 1 1 16rem;
      }
      .goal {
        display: inline-flex;
        gap: 0.35rem;
      }
      .count[hidden] {
        display: none;
      }
      input.count {
        width: 4rem;
      }
      .new .link {
        font-size: 0.85rem;
      }

      .scroll {
        overflow-x: auto;
        padding-bottom: 6px;
      }
      table {
        border-collapse: separate;
        border-spacing: 0;
      }
      th,
      td {
        padding: 0;
      }
      thead th {
        font-weight: 500;
        color: var(--muted);
        padding-bottom: 6px;
      }
      thead th span {
        display: block;
        text-align: center;
        line-height: 1.25;
      }
      .wd {
        font-size: 0.62rem;
        letter-spacing: 0.04em;
      }
      .dn {
        font-size: 0.72rem;
        font-variant-numeric: tabular-nums;
      }
      thead th.today {
        color: var(--accent);
      }
      thead th.today .dn {
        font-weight: 700;
      }
      th.mon,
      td.mon {
        padding-left: 6px;
      }

      th.name {
        position: sticky;
        left: 0;
        z-index: 1;
        background: var(--bg);
        text-align: left;
        padding: 0 12px 0 0;
        min-width: 9rem;
        max-width: 13rem;
      }
      tbody th.name {
        font-weight: 500;
      }
      .link-name {
        display: block;
        max-width: 100%;
        padding: 0;
        border: 0;
        background: none;
        text-align: left;
        font-weight: 550;
        cursor: pointer;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .link-name:hover {
        color: var(--accent);
      }
      th.name small {
        display: block;
        color: var(--muted);
        font-size: 0.72rem;
        font-weight: 400;
      }
      tbody tr + tr > * {
        border-top: 1px solid var(--line);
      }
      tbody td,
      tbody th {
        min-height: 42px;
      }

      .box {
        display: grid;
        place-items: center;
        width: 22px;
        height: 22px;
        margin: 0 1px;
        padding: 0;
        border: 1.5px solid var(--line-strong);
        border-radius: 5px;
        background: none;
        color: var(--on-accent);
        cursor: pointer;
        transition:
          background var(--fast) var(--ease),
          border-color var(--fast) var(--ease);
      }
      .box:hover:not(:disabled) {
        border-color: var(--accent);
      }
      .box.today {
        border-color: var(--accent);
        box-shadow: 0 0 0 3px var(--accent-soft);
      }
      .box.on {
        background: var(--accent);
        border-color: var(--accent);
      }
      .box .icon {
        width: 14px;
        height: 14px;
        stroke-width: 3;
      }
      .box:disabled {
        opacity: 0.35;
        cursor: default;
        border-style: dashed;
      }

      td.count {
        padding-left: 14px;
        white-space: nowrap;
        font-variant-numeric: tabular-nums;
      }
      td.count b {
        font-size: 1rem;
        font-weight: 650;
      }
      td.count span {
        color: var(--muted);
      }
      td.count small {
        display: block;
        color: var(--muted);
        font-size: 0.68rem;
      }
      td.count.reached b,
      td.count.reached span {
        color: var(--accent);
      }

      .mini {
        display: none;
      }
      @container (max-width: 640px) {
        td.count {
          display: none;
        }
        .mini {
          display: inline;
        }
        th.name {
          min-width: 8rem;
          max-width: 9.5rem;
          box-shadow: 6px 0 6px -6px light-dark(rgb(0 0 0 / 0.15), rgb(0 0 0 / 0.5));
        }
      }
      .hint {
        margin: 1rem 0 0;
        font-size: 0.8rem;
        color: var(--muted);
      }
      .empty {
        display: flex;
        align-items: center;
        gap: 0.8rem;
        padding: 1rem 0;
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
    `,
  ];
}
customElements.define('habits-view', HabitsView);
