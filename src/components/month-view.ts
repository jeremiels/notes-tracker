import { LitElement, css, html, nothing } from 'lit';
import { live } from 'lit/directives/live.js';
import { repeat } from 'lit/directives/repeat.js';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { title } from '../storage/types';
import { isoDay, type Task } from '../tasks/parse';
import { monthDays, shiftMonth } from '../habits/habits';
import { monthLabel, type MonthLog } from '../journal/monthly';
import type { CulturalEvent } from '../events/events';

const WEEKDAYS = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const longDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

/** A month's log as the page needs it: the note's id and what it holds. */
export interface MonthEntry {
  noteId: string;
  log: MonthLog;
}

/**
 * The monthly log, bullet journal style, as a two-page spread: the calendar on the left (one line
 * per day, a few words written on it, plus the tasks and events of that day), the month's goals
 * and tasks on the right. Everything is written in the month's note (see journal/monthly.ts),
 * created on the first write. Fires:
 *  - `set-day` { month, day, text }
 *  - `add-item` { month, section: 'goals' | 'tasks', text }
 *  - `toggle` { task, done } (a goal or a task)
 *  - `carry-over` { from, to } (the previous month's open tasks)
 *  - `open-note` noteId, `open-daily` day, `open-month` month (the note itself)
 */
export class MonthView extends LitElement {
  static properties = {
    month: { attribute: false },
    entry: { attribute: false },
    tasks: { attribute: false },
    events: { attribute: false },
    dailyNotes: { attribute: false },
  };
  /** The month shown ("2026-12"); the arrows change it here. */
  declare month: string;
  /** Finds the log of a month, if its note exists. */
  declare entry: (month: string) => MonthEntry | undefined;
  /** Tasks of the space (those dated in the month go on the calendar). */
  declare tasks: Task[];
  declare events: CulturalEvent[];
  /** The space's daily notes by ISO day. */
  declare dailyNotes: Map<string, string>;

  constructor() {
    super();
    this.month = isoDay().slice(0, 7);
    this.entry = () => undefined;
    this.tasks = [];
    this.events = [];
    this.dailyNotes = new Map();
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  /** Shows another month; the page's URL follows (`month-change`). */
  private go(month: string) {
    this.month = month;
    this.emit('month-change', month);
  }

  private setDay(day: string, input: HTMLInputElement, current: string) {
    const text = input.value.replace(/\s+/g, ' ').trim();
    if (text !== current) this.emit('set-day', { month: this.month, day, text });
  }

  private addItem(e: SubmitEvent, section: 'goals' | 'tasks') {
    e.preventDefault();
    const input = (e.target as HTMLFormElement).querySelector('input')!;
    const text = input.value.trim();
    if (!text) return;
    this.emit('add-item', { month: this.month, section, text });
    input.value = '';
  }

  private renderDay(day: string, written: string, today: string) {
    const tasks = this.tasks.filter((t) => t.date === day);
    const events = this.events.filter((e) => e.date && e.date <= day && day <= (e.end || e.date));
    const daily = this.dailyNotes.get(day);
    const wd = weekday(day);
    return html` <li class="day ${day === today ? 'today' : ''} ${wd === 0 || wd === 6 ? 'weekend' : ''} ${wd === 1 ? 'mon' : ''}">
      <button
        class="date"
        title=${daily ? 'Ouvrir la note du jour' : 'Créer la note du jour'}
        aria-label=${`${cap(longDay(day))}, note du jour`}
        @click=${() => this.emit('open-daily', day)}
      >
        <span class="wd">${WEEKDAYS[wd]}</span><span class="dn">${Number(day.slice(8))}</span>
        ${daily ? html`<span class="has-daily" title="Note du jour écrite">${icon('notebook')}</span>` : nothing}
      </button>
      <div class="line">
        <input
          class="write"
          .value=${live(written)}
          placeholder=${day === today ? 'Ce qui se passe aujourd’hui…' : ''}
          aria-label=${cap(longDay(day))}
          @change=${(e: Event) => this.setDay(day, e.target as HTMLInputElement, written)}
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          }}
        />
        ${
          tasks.length || events.length
            ? html`<span class="extras">
                ${events.map((ev) => html`<button class="chip event" @click=${() => this.emit('open-note', ev.noteId)} title=${`${ev.type} : ${title(ev.noteName)}`}>${icon('ticket')}<span>${title(ev.noteName)}</span></button>`)}
                ${tasks.map(
                  (t) =>
                    html`<span class="chip task ${t.done ? 'done' : ''}">
                      <button
                        class="check round"
                        role="checkbox"
                        aria-checked=${live(String(t.done))}
                        aria-label=${t.text}
                        @click=${() => this.emit('toggle', { task: t, done: !t.done })}
                      >
                        ${t.done ? icon('check') : nothing}
                      </button>
                      <button class="chip-text" title=${title(t.noteName)} @click=${() => this.emit('open-note', t.noteId)}>
                        ${t.text}
                      </button>
                    </span>`,
                )}
              </span>`
            : nothing
        }
      </div>
    </li>`;
  }

  private renderList(items: Task[], kind: 'goals' | 'tasks') {
    return html`<ul class="items ${kind}">
        ${repeat(
          items,
          (t) => t.key,
          (t) =>
            html`<li class=${t.done ? 'done' : ''}>
              <button
                class="check ${kind === 'goals' ? 'square' : 'round'}"
                role="checkbox"
                aria-checked=${live(String(t.done))}
                aria-label=${t.text}
                @click=${() => this.emit('toggle', { task: t, done: !t.done })}
              >
                ${t.done ? icon('check') : nothing}
              </button>
              <span class="text">${t.text}</span>
              ${t.date ? html`<span class="when">${shortDay(t.date)}</span>` : nothing}
            </li>`,
        )}
      </ul>
      <form class="add" @submit=${(e: SubmitEvent) => this.addItem(e, kind)}>
        ${icon('plus')}<input
          placeholder=${kind === 'goals' ? 'Ajouter un objectif' : 'Ajouter une tâche du mois'}
          aria-label=${kind === 'goals' ? 'Nouvel objectif' : 'Nouvelle tâche du mois'}
        />
      </form>`;
  }

  render() {
    const today = isoDay();
    const thisMonth = today.slice(0, 7);
    const entry = this.entry(this.month);
    const log = entry?.log;
    const goals = log?.goals ?? [];
    const tasks = log?.tasks ?? [];
    const reached = goals.filter((g) => g.done).length;
    const prev = shiftMonth(this.month, -1);
    const leftover = this.month >= thisMonth ? (this.entry(prev)?.log.tasks ?? []).filter((t) => !t.done) : [];
    return html`
      <div class="head">
        <h1 class="page-title">${cap(monthLabel(this.month))}</h1>
        <span class="nav">
          ${this.month === thisMonth ? nothing : html`<button class="link" @click=${() => this.go(thisMonth)}>Revenir à ce mois</button>`}
          <button class="icon-btn" aria-label="Mois précédent" @click=${() => this.go(shiftMonth(this.month, -1))}>
            ${icon('chevron-left')}
          </button>
          <button class="icon-btn" aria-label="Mois suivant" @click=${() => this.go(shiftMonth(this.month, 1))}>${icon('chevron')}</button>
        </span>
      </div>

      <div class="spread">
        <section class="calendar" aria-label="Calendrier">
          <h2>Calendrier</h2>
          <ol>
            ${monthDays(this.month).map((d) => this.renderDay(d, log?.days.get(d) ?? '', today))}
          </ol>
        </section>

        <div class="side">
          ${
            leftover.length
              ? html`<div class="carry">
                  <p>
                    <b>${leftover.length}</b> ${leftover.length > 1 ? 'tâches non faites' : 'tâche non faite'} en
                    ${monthLabel(prev).split(' ')[0]}.
                  </p>
                  <button class="btn" @click=${() => this.emit('carry-over', { from: prev, to: this.month })}>
                    ${icon('skip-forward')}Les reprendre ce mois-ci
                  </button>
                </div>`
              : nothing
          }
          <section aria-label="Objectifs du mois">
            <h2>Objectifs ${goals.length ? html`<small>${reached} sur ${goals.length}</small>` : nothing}</h2>
            ${this.renderList(goals, 'goals')}
          </section>
          <section aria-label="Tâches du mois">
            <h2>
              Tâches du mois ${tasks.length ? html`<small>${tasks.filter((t) => t.done).length} sur ${tasks.length}</small>` : nothing}
            </h2>
            ${this.renderList(tasks, 'tasks')}
          </section>
          <p class="hint">
            Tout s’écrit dans la note
            <button class="link" @click=${() => this.emit('open-month', this.month)}>
              ${entry ? 'du mois' : 'du mois (créée au premier ajout)'}</button
            >, rangée dans Journal. Un clic sur un jour ouvre sa note du jour.
          </p>
        </div>
      </div>
    `;
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }
      .head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
      }
      .nav {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
      }
      .nav .link {
        font-size: 0.8rem;
        margin-right: 0.5rem;
      }

      .spread {
        display: grid;
        grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
        gap: 2.5rem;
        align-items: start;
      }
      @container (max-width: 760px) {
        .spread {
          grid-template-columns: minmax(0, 1fr);
          gap: 1.75rem;
        }
        .side {
          order: -1;
        }
      }
      h2 {
        display: flex;
        align-items: baseline;
        gap: 0.6rem;
        margin: 0 0 0.6rem;
        font-size: 0.78rem;
        font-weight: 600;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--muted);
      }
      h2 small {
        font-size: 0.75rem;
        font-weight: 500;
        letter-spacing: 0;
        text-transform: none;
        font-variant-numeric: tabular-nums;
      }

      ol {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .day {
        display: flex;
        align-items: flex-start;
        gap: 0.6rem;
        min-height: 34px;
        border-top: 1px solid var(--line);
      }
      .day:first-child {
        border-top: 0;
      }
      .day.mon:not(:first-child) {
        border-top: 1px solid var(--line-strong);
      }
      .date {
        position: relative;
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        flex: none;
        width: 4.2rem;
        min-height: 34px;
        padding: 0 0 0 4px;
        border: 0;
        background: none;
        text-align: left;
        color: var(--text-2);
        cursor: pointer;
        font-variant-numeric: tabular-nums;
      }
      .date:hover .dn {
        color: var(--accent);
      }
      .wd {
        width: 0.8rem;
        font-size: 0.68rem;
        font-weight: 500;
        color: var(--muted);
      }
      .dn {
        width: 1.3rem;
        font-size: 0.88rem;
        font-weight: 600;
        text-align: right;
      }
      .weekend .wd,
      .weekend .dn {
        color: var(--muted);
      }
      .today .date .dn {
        color: var(--accent);
      }
      .today .date::before {
        content: '';
        position: absolute;
        left: -6px;
        top: 8px;
        bottom: 8px;
        width: 2px;
        border-radius: 2px;
        background: var(--accent);
      }
      .has-daily {
        display: inline-grid;
        margin-left: 0.15rem;
        color: var(--accent);
      }
      .has-daily .icon {
        width: 12px;
        height: 12px;
      }
      .line {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.25rem 0.5rem;
        flex: 1;
        min-width: 0;
        padding: 3px 0;
      }
      .write {
        flex: 1 1 10rem;
        min-width: 8rem;
        min-height: 28px;
        padding: 0 0.4rem;
        border: 1px solid transparent;
        border-radius: var(--radius);
        background: none;
        color: var(--text);
        font: inherit;
      }
      .write:hover {
        background: var(--hover);
      }
      .write:focus {
        outline: 2px solid transparent;
        border-color: var(--accent);
        background: var(--bg-sunken);
        box-shadow: 0 0 0 3px var(--accent-soft);
      }
      .write::placeholder {
        color: var(--muted);
      }
      .extras {
        display: contents;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        max-width: 100%;
        min-height: 24px;
        padding: 0 0.5rem;
        border: 0;
        border-radius: 999px;
        background: var(--bg-sunken);
        color: var(--text-2);
        font-size: 0.78rem;
      }
      .chip .icon {
        width: 12px;
        height: 12px;
      }
      .chip span,
      .chip-text {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .chip.event {
        cursor: pointer;
        color: var(--plum, var(--accent));
      }
      .chip.event:hover {
        background: var(--hover);
      }
      .chip.task {
        padding-left: 0.3rem;
      }
      .chip-text {
        padding: 0;
        border: 0;
        background: none;
        color: inherit;
        font: inherit;
        cursor: pointer;
      }
      .chip-text:hover {
        color: var(--accent);
      }
      .chip.task.done .chip-text {
        text-decoration: line-through;
        color: var(--muted);
      }

      .check {
        display: grid;
        place-items: center;
        flex: none;
        width: 16px;
        height: 16px;
        padding: 0;
        border: 1.5px solid color-mix(in srgb, var(--muted) 80%, transparent);
        background: none;
        color: var(--on-accent);
        cursor: pointer;
        transition:
          border-color var(--fast) var(--ease),
          background var(--fast) var(--ease);
      }
      .check.round {
        border-radius: 50%;
      }
      .check.square {
        width: 18px;
        height: 18px;
        border-radius: 5px;
      }
      .check:hover {
        border-color: var(--accent);
        background: var(--accent-soft);
      }
      .check .icon {
        width: 10px;
        height: 10px;
        stroke-width: 3;
      }
      .done > .check,
      .chip.done .check {
        background: var(--accent);
        border-color: var(--accent);
      }

      .side {
        display: flex;
        flex-direction: column;
        gap: 1.75rem;
      }
      .items {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .items li {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        min-height: 36px;
        border-bottom: 1px solid var(--line);
      }
      .items .text {
        flex: 1;
        min-width: 0;
      }
      .items .done .text {
        color: var(--muted);
        text-decoration: line-through;
      }
      .items.goals .text {
        font-weight: 550;
      }
      .when {
        font-size: 0.75rem;
        color: var(--muted);
        font-variant-numeric: tabular-nums;
      }
      .add {
        display: flex;
        align-items: center;
        gap: 0.6rem;
        min-height: 36px;
        color: var(--muted);
      }
      .add .icon {
        width: 16px;
        margin: 0 1px;
      }
      .add input {
        flex: 1;
        min-width: 0;
        min-height: 30px;
        padding: 0;
        border: 0;
        background: none;
        color: var(--text);
        font: inherit;
      }
      .add input:focus {
        outline: 2px solid transparent;
      }
      .add:focus-within {
        color: var(--accent);
      }

      .carry {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.6rem;
        padding: 0.9rem 1rem;
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
      }
      .carry p {
        margin: 0;
        color: var(--text-2);
      }
      .hint {
        margin: 0;
        font-size: 0.8rem;
        color: var(--muted);
      }
    `,
  ];
}
customElements.define('month-view', MonthView);
