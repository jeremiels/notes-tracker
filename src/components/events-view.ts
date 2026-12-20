import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { base } from '../ui/base';
import { liveAfterFirstPaint } from '../ui/motion';
import { Popup } from '../ui/popup';
import { icon } from '../ui/icon';
import { title } from '../storage/types';
import { isoDay } from '../tasks/parse';
import {
  ATTENDED,
  EVENT_STATUSES,
  EVENT_TYPES,
  MISSED,
  TICKET,
  WISH,
  byMonth,
  needsAnswer,
  safeLink,
  splitEvents,
  type CulturalEvent,
  type EventFields,
  type EventOption,
} from '../events/events';

const PAST_SHOWN = 8;

const at = (d: string) => new Date(`${d}T12:00:00`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthLabel = (ym: string) =>
  ym ? cap(at(`${ym}-01`).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })) : 'Date à fixer';
const weekday = (d: string) => at(d).toLocaleDateString('fr-FR', { weekday: 'short' }).replace('.', '');
const dayMonth = (d: string) => at(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
const daysBetween = (from: string, to: string) => Math.round((at(to).getTime() - at(from).getTime()) / 864e5);

/** « aujourd'hui », « demain », « dans 12 jours », or '' when far away or past. */
function relative(e: CulturalEvent, today: string): string {
  if (!e.date) return '';
  if (e.date <= today) return e.end && e.end >= today ? 'en cours' : e.date === today ? "aujourd'hui" : '';
  const n = daysBetween(today, e.date);
  return n === 1 ? 'demain' : n <= 60 ? `dans ${n} jours` : '';
}

/** The dates of an event as text: « 14 mars », or « 14 mars → 16 mars » for a festival. */
const dates = (e: CulturalEvent) => (e.end ? `${dayMonth(e.date)} → ${dayMonth(e.end)}` : e.date ? dayMonth(e.date) : '');

const color = (options: EventOption[], value: string) => options.find((o) => o.value === value)?.color ?? 'var(--muted)';

/**
 * Concerts, festivals and other cultural events to go to. Each event is a note
 * from the « Événement » template; this page lists them and edits their status.
 * Fires:
 *  - `new-event` { name, fields: EventFields }
 *  - `set-event` { noteId, key, value } (a front matter property)
 *  - `open-note` noteId
 */
export class EventsView extends LitElement {
  static properties = {
    events: { attribute: false },
    adding: { state: true },
    typeFilter: { state: true },
    allPast: { state: true },
    draft: { state: true },
  };
  declare events: CulturalEvent[];
  declare adding: boolean;
  /** Type shown, or '' for every type. */
  declare typeFilter: string;
  /** The event whose status menu is open, by note id. */
  private menu = new Popup<string>(this, '.menu');
  declare allPast: boolean;
  /** The add form's type and status choices. */
  declare draft: { type: string; status: string };

  constructor() {
    super();
    this.events = [];
    this.adding = false;
    this.typeFilter = '';
    this.allPast = false;
    this.draft = { type: 'Concert', status: WISH };
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private setStatus(e: CulturalEvent, status: string) {
    this.menu.close();
    if (status !== e.status) this.emit('set-event', { noteId: e.noteId, key: 'statut', value: status });
  }

  private submit(ev: SubmitEvent) {
    ev.preventDefault();
    const form = ev.target as HTMLFormElement;
    const data = new FormData(form);
    const get = (k: string) => String(data.get(k) ?? '').trim();
    const name = get('name');
    if (!name) return;
    const date = get('date');
    const end = get('end');
    const fields: EventFields = { ...this.draft, date, end: end > date ? end : '', place: get('place'), link: get('link') };
    this.emit('new-event', { name, fields });
    form.reset();
    this.draft = { type: this.draft.type, status: WISH };
    this.adding = false;
  }

  /** Pills to pick one option (type or status) in the add form. */
  private choices(label: string, options: EventOption[], value: string, pick: (v: string) => void) {
    return html`<div class="choices" role="radiogroup" aria-label=${label}>
      ${options.map(
        (o) =>
          html`<button
            type="button"
            role="radio"
            aria-checked=${o.value === value}
            class="pill ${o.value === value ? 'on' : ''}"
            style="--c: ${o.color}"
            @click=${() => pick(o.value)}
          >
            <span class="dot"></span>${o.value}
          </button>`,
      )}
    </div>`;
  }

  private renderForm() {
    return html` <form class="add card" @submit=${this.submit}>
      <input name="name" class="name-input" placeholder="Nom de l’événement (ex. Fontaines D.C.)" aria-label="Nom" required autofocus />
      <div class="row">
        <span class="lbl">Type</span>${this.choices('Type', EVENT_TYPES, this.draft.type, (type) => (this.draft = { ...this.draft, type }))}
      </div>
      <div class="row">
        <span class="lbl">Date</span>
        <span class="inline">
          <input name="date" type="date" aria-label="Date" />
          <span class="muted">jusqu’au</span>
          <input name="end" type="date" aria-label="Jusqu’au (optionnel)" title="Pour un festival sur plusieurs jours (optionnel)" />
        </span>
      </div>
      <div class="row"><span class="lbl">Lieu</span><input name="place" placeholder="Salle, ville" aria-label="Lieu" /></div>
      <div class="row">
        <span class="lbl">Statut</span
        >${this.choices('Statut', EVENT_STATUSES, this.draft.status, (status) => (this.draft = { ...this.draft, status }))}
      </div>
      <div class="row">
        <span class="lbl">Lien</span><input name="link" type="url" placeholder="Billetterie, programme… (optionnel)" aria-label="Lien" />
      </div>
      <div class="actions">
        <button type="button" class="btn" @click=${() => (this.adding = false)}>Annuler</button>
        <button class="btn primary">Ajouter</button>
      </div>
    </form>`;
  }

  private renderStatus(e: CulturalEvent) {
    const open = this.menu.is(e.noteId);
    return html`<div class="status">
      <button
        class="pill"
        style="--c: ${color(EVENT_STATUSES, e.status)}"
        aria-haspopup="listbox"
        aria-expanded=${open}
        aria-label=${`Statut : ${e.status}`}
        @pointerdown=${this.menu.press}
        @click=${(ev: Event) => this.menu.toggle(e.noteId, ev)}
      >
        <span class="dot"></span>${e.status}
      </button>
      ${
        open
          ? html`<div class="menu popup end" popover role="listbox" aria-label="Statut" @toggle=${this.menu.toggled}>
              ${EVENT_STATUSES.map(
                (o) =>
                  html`<button role="option" aria-selected=${o.value === e.status} @click=${() => this.setStatus(e, o.value)}>
                    <span class="pill" style="--c: ${o.color}"><span class="dot"></span>${o.value}</span>
                    ${o.value === e.status ? html`<span class="check">${icon('check')}</span>` : nothing}
                  </button>`,
              )}
            </div>`
          : nothing
      }
    </div>`;
  }

  private renderRow(e: CulturalEvent, today: string) {
    const link = safeLink(e.link);
    const when = relative(e, today);
    const ask = needsAnswer(e, today);
    return html` <li class="event ${e.status === MISSED ? 'missed' : ''}">
      <span class="tile" style="--c: ${color(EVENT_TYPES, e.type)}">
        ${e.date ? html`<b>${at(e.date).getDate()}</b><small>${weekday(e.date)}</small>` : html`<b>?</b>`}
      </span>
      <span class="main">
        <button class="title" @click=${() => this.emit('open-note', e.noteId)}>${title(e.noteName)}</button>
        <span class="meta">
          ${e.type ? html`<span class="type" style="--c: ${color(EVENT_TYPES, e.type)}">${e.type}</span>` : nothing}
          ${e.end ? html`<span>${dates(e)}</span>` : nothing}
          ${e.place ? html`<span class="place">${icon('pin')}${e.place}</span>` : nothing}
          ${when ? html`<span class="when">${when}</span>` : nothing}
        </span>
      </span>
      ${link ? html`<a class="icon-link" href=${link} target="_blank" rel="noopener noreferrer" title="Ouvrir le lien" aria-label="Ouvrir le lien">${icon('arrow-up-right')}</a>` : nothing}
      ${
        ask
          ? html`<span class="ask"
              ><span class="muted">Tu y étais ?</span>
              <button class="pill" style="--c: var(--success)" @click=${() => this.setStatus(e, ATTENDED)}>Oui</button>
              <button class="pill" style="--c: var(--danger)" @click=${() => this.setStatus(e, MISSED)}>Non</button>
            </span>`
          : this.renderStatus(e)
      }
    </li>`;
  }

  private renderList(events: CulturalEvent[], today: string) {
    return byMonth(events).map(
      ([month, list]) =>
        html` <h3 class="month">${monthLabel(month)}</h3>
          <ul>
            ${repeat(
              list,
              (e) => e.noteId,
              (e) => this.renderRow(e, today),
            )}
          </ul>`,
    );
  }

  render() {
    const today = isoDay();
    const types = EVENT_TYPES.filter((t) => this.events.some((e) => e.type === t.value));
    const shown = this.typeFilter ? this.events.filter((e) => e.type === this.typeFilter) : this.events;
    const { upcoming, past } = splitEvents(shown, today);
    const year = today.slice(0, 4);
    const attended = this.events.filter((e) => e.status === ATTENDED && e.date.startsWith(year)).length;
    const tickets = upcoming.filter((e) => e.status === TICKET).length;
    const pastShown = this.allPast ? past : past.slice(0, PAST_SHOWN);
    return html`
      <div class="head">
        <h1 class="page-title">Événements</h1>
        ${this.adding ? nothing : html`<button class="btn primary" @click=${() => (this.adding = true)}>${icon('plus')}Ajouter</button>`}
      </div>
      ${
        this.events.length
          ? html`<p class="summary">
              <span><b>${upcoming.length}</b> à venir</span>
              ${tickets ? html`<span><b>${tickets}</b> billet${tickets > 1 ? 's' : ''} pris</span>` : nothing}
              <span><b>${attended}</b> vu${attended > 1 ? 's' : ''} en ${year}</span>
            </p>`
          : nothing
      }
      ${this.adding ? this.renderForm() : nothing}
      ${
        types.length > 1
          ? html`<div class="filters" role="radiogroup" aria-label="Filtrer par type">
              <button
                role="radio"
                aria-checked=${!this.typeFilter}
                class="chip ${this.typeFilter ? '' : 'on'}"
                @click=${() => (this.typeFilter = '')}
              >
                Tout
              </button>
              ${types.map(
                (t) =>
                  html`<button
                    role="radio"
                    aria-checked=${this.typeFilter === t.value}
                    class="chip ${this.typeFilter === t.value ? 'on' : ''}"
                    style="--c: ${t.color}"
                    @click=${() => (this.typeFilter = this.typeFilter === t.value ? '' : t.value)}
                  >
                    <span class="dot"></span>${t.value}
                  </button>`,
              )}
            </div>`
          : nothing
      }
      ${
        !this.events.length && !this.adding
          ? html`<div class="empty card">
              <span class="empty-icon">${icon('ticket')}</span>
              <p>
                <b>Aucun événement pour l’instant.</b><br />Ajoute les concerts, festivals, spectacles ou expos qui te tentent, puis marque
                ceux où tu es allé.
              </p>
              <button class="btn primary" @click=${() => (this.adding = true)}>${icon('plus')}Ajouter un événement</button>
            </div>`
          : nothing
      }
      ${
        upcoming.length
          ? html`<section>
              <h2 class="section-label">À venir</h2>
              ${this.renderList(upcoming, today)}
            </section>`
          : this.events.length
            ? html`<p class="muted">Rien de prévu${this.typeFilter ? ` en ${this.typeFilter.toLowerCase()}` : ''}.</p>`
            : nothing
      }
      ${
        past.length
          ? html`<section class="past">
              <h2 class="section-label">Passés</h2>
              ${this.renderList(pastShown, today)}
              ${
                past.length > PAST_SHOWN
                  ? html`<button class="link" @click=${() => (this.allPast = !this.allPast)}>
                      ${this.allPast ? 'Moins' : `Voir les ${past.length} événements passés`}
                    </button>`
                  : nothing
              }
            </section>`
          : nothing
      }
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
        padding-bottom: 3rem;
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
      }
      .summary {
        display: flex;
        flex-wrap: wrap;
        gap: 1.25rem;
        margin: -0.5rem 0 1.25rem;
        color: var(--muted);
        font-size: 0.9rem;
      }
      .summary b {
        color: var(--text);
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .card {
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
      }

      .add {
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
        padding: 0.9rem 1rem;
        margin-bottom: 1.25rem;
      }
      .add .row {
        display: grid;
        grid-template-columns: 80px 1fr;
        align-items: center;
        gap: 0.5rem;
        min-height: 34px;
      }
      .lbl {
        font-size: 0.8rem;
        color: var(--muted);
      }
      input {
        padding: 0.4rem 0.55rem;
        border: 1px solid var(--line-strong);
        border-radius: var(--radius);
        background: var(--bg-sunken);
        color: inherit;
        font: inherit;
        min-width: 0;
      }
      input:focus {
        outline: 2px solid transparent;
        border-color: var(--accent);
        box-shadow: 0 0 0 3px var(--accent-soft);
      }
      .name-input {
        font-size: 1.1rem;
        font-weight: 600;
        border-color: transparent;
        background: none;
        padding: 0.3rem 0;
        margin-bottom: 0.25rem;
      }
      .name-input:focus {
        box-shadow: none;
        border-color: transparent;
      }
      .inline {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.5rem;
      }
      .actions {
        display: flex;
        justify-content: flex-end;
        gap: 0.5rem;
        margin-top: 0.4rem;
      }
      .choices {
        display: flex;
        flex-wrap: wrap;
        gap: 0.3rem;
      }

      .pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 24px;
        padding: 0 9px 0 8px;
        border: 0;
        border-radius: 999px;
        font-size: 0.93rem;
        font-weight: 500;
        cursor: pointer;
        white-space: nowrap;
        background: color-mix(in srgb, var(--c) 14%, transparent);
        color: color-mix(in srgb, var(--c) 75%, var(--text));
      }
      .choices .pill {
        background: none;
        box-shadow: inset 0 0 0 1px var(--line-strong);
        color: var(--text-2);
      }
      .choices .pill.on {
        background: color-mix(in srgb, var(--c) 16%, transparent);
        box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--c) 70%, transparent);
        color: color-mix(in srgb, var(--c) 75%, var(--text));
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--c);
        flex: none;
      }

      .filters {
        display: flex;
        flex-wrap: wrap;
        gap: 0.35rem;
        margin-bottom: 0.5rem;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 26px;
        padding: 0 10px;
        border: 0;
        border-radius: 999px;
        background: none;
        box-shadow: inset 0 0 0 1px var(--line-strong);
        color: var(--text-2);
        cursor: pointer;
        font-size: 0.93rem;
      }
      .chip:hover {
        background: var(--hover);
      }
      .chip.on {
        background: var(--text);
        color: var(--bg);
        box-shadow: none;
      }

      .month {
        font-size: 0.8rem;
        font-weight: 600;
        color: var(--text-2);
        margin: 1rem 0 0.35rem;
        letter-spacing: 0.01em;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0;
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
      }
      .event {
        display: flex;
        align-items: center;
        gap: 0.85rem;
        padding: 0.6rem 0.8rem;
      }
      .event + .event {
        box-shadow: 0 -1px 0 var(--line);
      }
      .tile {
        flex: none;
        width: 42px;
        height: 44px;
        border-radius: 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        line-height: 1;
        background: color-mix(in srgb, var(--c) 13%, transparent);
        color: color-mix(in srgb, var(--c) 80%, var(--text));
      }
      .tile b {
        font-size: 1.15rem;
        font-weight: 700;
        font-variant-numeric: tabular-nums;
      }
      .tile small {
        font-size: 0.68rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        margin-top: 3px;
        opacity: 0.85;
      }
      .main {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .title {
        border: 0;
        background: none;
        padding: 0;
        text-align: left;
        font-weight: 600;
        font-size: 0.98rem;
        cursor: pointer;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .title:hover {
        color: var(--accent);
      }
      .meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 0.25rem 0.75rem;
        font-size: 0.82rem;
        color: var(--muted);
      }
      .type {
        color: color-mix(in srgb, var(--c) 75%, var(--text));
        font-weight: 500;
      }
      .place {
        display: inline-flex;
        align-items: center;
        gap: 3px;
      }
      .place .icon {
        width: 13px;
        height: 13px;
      }
      .when {
        color: var(--accent);
        font-weight: 500;
      }
      .missed .title {
        color: var(--muted);
        text-decoration: line-through;
        text-decoration-color: var(--line-strong);
      }
      .past .tile {
        filter: saturate(0.6);
      }
      .icon-link {
        display: grid;
        place-items: center;
        width: 28px;
        height: 28px;
        border-radius: var(--radius);
        color: var(--muted);
        flex: none;
      }
      .icon-link:hover {
        background: var(--hover);
        color: var(--accent);
      }
      .status {
        position: relative;
        flex: none;
      }
      .menu {
        min-width: 180px;
        flex-direction: column;
        gap: 1px;
      }
      .menu:popover-open {
        display: flex;
      }
      .menu button {
        display: flex;
        align-items: center;
        justify-content: space-between;
        min-height: 32px;
        padding: 0 8px;
        border: 0;
        border-radius: var(--radius);
        background: none;
        cursor: pointer;
      }
      .menu button:hover {
        background: var(--hover);
      }
      .menu .pill {
        cursor: inherit;
      }
      .check {
        color: var(--accent);
      }
      .ask {
        display: flex;
        align-items: center;
        gap: 0.35rem;
        flex: none;
        font-size: 0.85rem;
      }

      .empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        text-align: center;
        gap: 0.6rem;
        padding: 2rem 1.5rem;
        color: var(--text-2);
      }
      .empty p {
        margin: 0;
        max-width: 34rem;
        line-height: 1.5;
      }
      .empty-icon {
        display: grid;
        place-items: center;
        width: 44px;
        height: 44px;
        border-radius: 12px;
        background: var(--accent-soft);
        color: var(--accent);
      }
      .empty-icon .icon {
        width: 22px;
        height: 22px;
      }
      .link {
        border: 0;
        background: none;
        color: var(--accent);
        cursor: pointer;
        padding: 0.6rem 0;
        font-size: 0.88rem;
      }

      @container (width < 600px) {
        .event {
          flex-wrap: wrap;
        }
        .main {
          flex-basis: calc(100% - 60px);
        }
        .status,
        .ask {
          margin-left: calc(42px + 0.85rem);
        }
        .add .row {
          grid-template-columns: 1fr;
          gap: 0.25rem;
        }
      }
      /* An item added while the list is on screen slides in. */
      :host([data-live]) .event {
        transition:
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
customElements.define('events-view', EventsView);

declare global {
  interface HTMLElementTagNameMap {
    'events-view': EventsView;
  }
}
