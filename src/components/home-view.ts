import { LitElement, css, html, nothing, svg, unsafeCSS, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { frDate } from '../dates';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { title, type NoteMeta } from '../storage/types';
import { frDay, isoDay, type Task } from '../tasks/parse';
import type { Tracker } from '../sport/tracker';
import { weekAgenda, type WeekItem } from '../home/week';
import type { CulturalEvent } from '../events/events';
import { SPACE_LABELS, type Space } from '../notes/spaces';
import type { Bookmark } from '../veille/veille';
import { findUrl, hostname } from '../veille/veille';
import { linkTitle, pasteField, pasteStyles, savedLabel, thumb, thumbStyles } from './link-card';
import { goalText, progress, type Habit } from '../habits/habits';
import { count, shownWeek, weekTitle, whereText, type Program } from '../programs/programs';
import {
  addDays,
  weekStart,
  bikeTrackers,
  distanceSummary,
  heatmap,
  homeDistance,
  relativeTime,
  stepsSummary,
  totalsByDay,
} from '../home/stats';

/** Distance goals in km; stored in the notes folder's settings file, so every device shares them. */
export interface Goals {
  month?: number;
  year?: number;
}

const WEEKS = 12;
/** A year on wide screens, five months on phones. */
const HEAT_WEEKS = { wide: 52, narrow: 22 };
const RECENT = 6;
const TASKS = 6;
const LINKS = 4;
/** Notes that arrive within this time show at once: no placeholder flashes on a quick load. */
const SKELETON_DELAY = 200;

const fmt = (n: number, digits = 1) => n.toLocaleString('fr-FR', { maximumFractionDigits: digits });
const longDay = (d: Date) => frDate({ weekday: 'long', day: 'numeric', month: 'long' }).format(d);
const shortDay = (d: string) => frDate({ day: 'numeric', month: 'short' }).format(new Date(`${d}T12:00:00`));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${fmt(n, 0)} ${n > 1 ? many : one}`;

/** ISO 8601 week number. */
function weekNumber(day: string): number {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7)); // Thursday of the week
  const jan1 = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return 1 + Math.floor((d.getTime() - jan1.getTime()) / 6048e5);
}

/**
 * The home dashboard: distance from sport trackers in km (FIT imports included),
 * note stats, notes to pick up again and today's tasks, for the active space;
 * on top, the week's calendar with both spaces (the other one drawn in outline). Fires:
 *  - `open-note` noteId
 *  - `toggle` { task, done }
 *  - `new-note`
 *  - `open-daily` ISO day (the daily note of that day, made on first open)
 *  - `show-view` view name ('today', 'sport', 'veille', 'review')
 *  - `set-goals` Goals
 *  - `add-link` { url } (reading list)
 *  - `toggle-day` { habit, day, done } (habit tracker)
 *  - `toggle` { task, done } also for a programme's step
 */
export class HomeView extends LitElement {
  static properties = {
    notes: { attribute: false },
    tasks: { attribute: false },
    trackers: { attribute: false },
    words: { attribute: false },
    noteIcon: { attribute: false },
    excerpt: { attribute: false },
    hoverWeek: { state: true },
    hoverDay: { state: true },
    goals: { attribute: false },
    editGoal: { state: true },
    period: { state: true },
    allTasks: { attribute: false },
    space: { attribute: false },
    spaceOf: { attribute: false },
    weekShift: { state: true },
    events: { attribute: false },
    dailyNotes: { attribute: false },
    dailyKey: { attribute: false },
    bookmarks: { attribute: false },
    loadingLinks: { attribute: false },
    habits: { attribute: false },
    programs: { attribute: false },
    loading: { attribute: false },
  };
  /** Tasks of both spaces, for the week calendar (`tasks` holds the active space's). */
  declare allTasks: Task[];
  declare space: Space;
  declare spaceOf: (noteId: string) => Space;
  /** Weeks before (negative) or after the current one shown by the calendar. */
  declare weekShift: number;
  /** Cultural events, shown on their days in the week calendar. */
  declare events: CulturalEvent[];
  /** The active space's daily notes by ISO day, marked in the week calendar. */
  declare dailyNotes: Map<string, string>;
  /** Keyboard shortcut of the daily note, shown in its button's tooltip. */
  declare dailyKey: string;
  /** The reading list of the active space, newest first. */
  declare bookmarks: Bookmark[];
  /** Habits of the active space. */
  declare habits: Habit[];
  /** Programmes of the active space. */
  declare programs: Program[];
  /** The notes aren't known yet (first visit, or a new version of the app): the cards show placeholders, not zeros. */
  declare loading: boolean;
  private statusTimer?: number;
  /** Links whose preview is being fetched. */
  declare loadingLinks: Set<string>;
  declare goals: Goals;
  /** Whether the goal bar shows its input. */
  declare editGoal: boolean;
  /** Which goal the distance block shows. */
  declare period: 'month' | 'year';
  declare notes: NoteMeta[];
  declare tasks: Task[];
  declare trackers: Tracker[];
  declare words: number;
  /** Renders a note's small icon; given by the shell so every list shows the same icons. */
  declare noteIcon: (noteId: string) => TemplateResult | typeof nothing;
  declare excerpt: (noteId: string) => string;
  declare hoverWeek?: number;
  declare hoverDay?: { date: string; total: number };

  constructor() {
    super();
    this.loading = false;
    this.notes = [];
    this.tasks = [];
    this.trackers = [];
    this.words = 0;
    this.noteIcon = () => icon('file');
    this.excerpt = () => '';
    this.goals = {};
    this.allTasks = [];
    this.space = 'perso';
    this.spaceOf = () => 'perso';
    this.weekShift = 0;
    this.events = [];
    this.dailyNotes = new Map();
    this.dailyKey = '';
    this.bookmarks = [];
    this.loadingLinks = new Set();
    this.habits = [];
    this.programs = [];
    this.editGoal = false;
    this.period = localStorage.getItem('nt.goalPeriod') === 'year' ? 'year' : 'month';
  }

  private emit(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private get todayTasks() {
    const today = isoDay();
    const order = (t: Task) => `${t.date}${t.time ?? '99'}`;
    return this.tasks.filter((t) => !t.done && t.date && t.date <= today).sort((a, b) => order(a).localeCompare(order(b)));
  }

  private greeting(now: Date) {
    const h = now.getHours();
    return h < 5 ? 'Bonne nuit' : h < 12 ? 'Bonjour' : h < 18 ? 'Bon après-midi' : 'Bonsoir';
  }

  private renderHead(today: string, km: ReturnType<typeof distanceSummary> | undefined) {
    const now = new Date();
    const due = this.todayTasks;
    const late = due.filter((t) => t.date! < today).length;
    const parts: string[] = [];
    if (due.length) parts.push(`${plural(due.length, 'tâche')} pour aujourd’hui${late ? `, dont ${late} en retard` : ''}`);
    else parts.push('Aucune tâche pour aujourd’hui');
    if (km?.week && this.space === 'perso') parts.push(`${fmt(km.week)} km parcourus cette semaine`);
    const other: Space = this.space === 'pro' ? 'perso' : 'pro';
    const otherDue = this.allTasks.filter((t) => !t.done && t.date && t.date <= today && this.spaceOf(t.noteId) === other).length;
    if (otherDue) parts.push(`Côté ${SPACE_LABELS[other].toLowerCase()}\u00a0: ${plural(otherDue, 'tâche')} aujourd’hui`);
    return html` <header class="head">
      <div>
        <p class="eyebrow">${cap(longDay(now))} · semaine ${weekNumber(today)} · espace ${SPACE_LABELS[this.space].toLowerCase()}</p>
        <h1>${this.greeting(now)}.</h1>
        <p
          class="summary ${this.loading ? 'skeleton' : ''}"
          aria-busy=${this.loading ? 'true' : nothing}
          aria-hidden=${this.loading ? 'true' : nothing}
          ?inert=${this.loading}
        >
          ${parts.join('. ')}.${
            late ? html` <button class="link review" @click=${() => this.emit('show-view', 'review')}>Faire le point</button>` : nothing
          }
        </p>
      </div>
      <div class="head-actions">
        ${this.space === 'perso' ? html`<button class="btn" @click=${() => this.emit('show-view', 'sport')}>${icon('upload')}Importer une activité</button>` : nothing}
        <button
          class="btn"
          @click=${() => this.emit('open-daily', today)}
          title=${this.dailyKey ? `Note du jour (${this.dailyKey})` : 'Note du jour'}
        >
          ${icon('notebook')}Note du jour
        </button>
        <button class="btn primary" @click=${() => this.emit('new-note')}>${icon('compose')}Nouvelle note</button>
      </div>
    </header>`;
  }

  /** Weekly kilometers, one hue; the current week is solid, a hover shows the week's total. */
  private renderWeeks(weeks: { start: string; total: number }[]) {
    const W = 360,
      H = 96,
      gap = 6;
    const max = Math.max(...weeks.map((w) => w.total), 1);
    const bw = (W - gap * (weeks.length - 1)) / weeks.length;
    const avg = weeks.slice(0, -1).reduce((s, w) => s + w.total, 0) / Math.max(weeks.length - 1, 1);
    const shown = this.hoverWeek ?? weeks.length - 1;
    return html` <div class="weeks">
      <svg
        viewBox="0 0 ${W} ${H}"
        preserveAspectRatio="none"
        role="img"
        aria-label="Kilomètres par semaine sur ${weeks.length} semaines"
        @mouseleave=${() => (this.hoverWeek = undefined)}
      >
        ${avg > 0 ? svg`<line class="avg" x1="0" x2=${W} y1=${H - (avg / max) * H} y2=${H - (avg / max) * H} />` : ''}
        ${weeks.map((w, i) => {
          const h = Math.max((w.total / max) * H, w.total ? 3 : 1.5);
          const x = i * (bw + gap);
          return svg`
              <rect class="wbar ${i === weeks.length - 1 ? 'now' : ''} ${i === shown ? 'on' : ''} ${w.total ? '' : 'zero'}"
                x=${x} y=${H - h} width=${bw} height=${h} rx="3" />
              <rect class="hit" x=${x - gap / 2} y="0" width=${bw + gap} height=${H}
                @mouseenter=${() => (this.hoverWeek = i)} @click=${() => (this.hoverWeek = i)} />`;
        })}
      </svg>
      <div class="axis">
        <span>S${weekNumber(weeks[0].start)}</span>
        <span class="read"><b>${fmt(weeks[shown].total)} km</b> · semaine du ${shortDay(weeks[shown].start)}</span>
        <span>S${weekNumber(weeks[weeks.length - 1].start)}</span>
      </div>
    </div>`;
  }

  private setPeriod(period: 'month' | 'year') {
    this.period = period;
    this.editGoal = false;
    localStorage.setItem('nt.goalPeriod', period);
  }

  private saveGoal(e: Event) {
    e.preventDefault();
    const raw = String(new FormData(e.target as HTMLFormElement).get('goal') ?? '').replace(',', '.');
    const n = Number(raw);
    this.editGoal = false;
    this.emit('set-goals', { ...this.goals, [this.period]: n > 0 ? n : undefined } satisfies Goals);
  }

  /** A thin bar toward the month's or the year's goal, switchable; click the figures to change the goal. */
  private renderGoal(km: ReturnType<typeof distanceSummary>) {
    const goal = this.goals[this.period];
    const done = this.period === 'month' ? km.month : km.year;
    const tab = (p: 'month' | 'year', label: string) =>
      html`<button class=${this.period === p ? 'on' : ''} aria-pressed=${this.period === p} @click=${() => this.setPeriod(p)}>
        ${label}
      </button>`;
    return html`<div class="goal">
      <div class="g-head">
        <span class="seg" role="group" aria-label="Période de l'objectif">${tab('month', 'Mois')}${tab('year', 'Année')}</span>
        ${
          this.editGoal
            ? html`<form class="g-edit" @submit=${this.saveGoal}>
                <input
                  name="goal"
                  inputmode="decimal"
                  aria-label="Objectif en km"
                  placeholder="km"
                  .value=${goal ? String(goal) : ''}
                  autofocus
                />
                <button class="link">OK</button>
              </form>`
            : html`<button class="g-km" @click=${() => (this.editGoal = true)} title="Changer l'objectif">
                <b>${fmt(done, 0)}</b>${goal ? ` / ${fmt(goal, 0)} km` : ' km · fixer un objectif'}
              </button>`
        }
      </div>
      ${
        goal
          ? html`<div
              class="g-bar"
              role="progressbar"
              aria-valuenow=${Math.round((done / goal) * 100)}
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <span style="width: ${Math.min(100, (done / goal) * 100)}%"></span>
            </div>`
          : nothing
      }
    </div>`;
  }

  /** Today's steps against the tracker's daily goal, with the last 7 days. */
  private renderSteps(today: string) {
    const st = stepsSummary(this.trackers, today);
    if (!st) {
      return html`<div class="steps none">
        <p class="label">${icon('footprints')}Pas</p>
        <p class="hint">
          Crée un suivi des pas dans <button class="link" @click=${() => this.emit('show-view', 'sport')}>Sport</button>, ou importe-les
          depuis Health Connect.
        </p>
      </div>`;
    }
    const top = Math.max(st.goal ?? 0, ...st.days.map((d) => d.total), 1);
    return html`<div class="steps">
      <button class="st-main" @click=${() => this.emit('open-note', st.noteId)}>
        <span class="label">${icon('footprints')}Pas · aujourd’hui</span>
        <span class="st-big">${fmt(st.today, 0)}${st.goal ? html`<small> / ${fmt(st.goal, 0)}</small>` : nothing}</span>
      </button>
      ${st.goal ? html`<div class="g-bar st-bar"><span style="width: ${Math.min(100, (st.today / st.goal) * 100)}%"></span></div>` : nothing}
      <div class="st-week" aria-label="7 derniers jours">
        ${st.days.map(
          (d) =>
            html`<span
              class="st-day ${d.date === today ? 'now' : ''} ${st.goal && d.total >= st.goal ? 'hit' : ''}"
              title=${`${shortDay(d.date)} : ${fmt(d.total, 0)} pas`}
            >
              <i style="height: ${Math.max(4, (d.total / top) * 100)}%"></i
              ><small>${frDate({ weekday: 'narrow' }).format(new Date(`${d.date}T12:00:00`))}</small></span
            >`,
        )}
      </div>
      <span class="st-avg">${fmt(st.average, 0)} pas/j en moyenne sur 7 jours</span>
    </div>`;
  }

  private renderDistance(km: ReturnType<typeof distanceSummary> | undefined, today: string) {
    const bike = bikeTrackers(this.trackers).length > 0;
    if (!km) {
      return html` <article class="card distance empty">
        <p class="label">${icon('activity')}Vélo</p>
        <p class="big muted">— <small>km</small></p>
        <p class="hint">Exporte une sortie en .fit depuis Suunto, ou crée un suivi en km. Tes kilomètres apparaîtront ici.</p>
        <div>
          <button class="btn primary" @click=${() => this.emit('show-view', 'sport')}>${icon('upload')}Importer une activité</button>
        </div>
        ${this.renderSteps(today)}
      </article>`;
    }
    const diff = km.week - km.lastWeekSoFar;
    const pct = km.lastWeekSoFar ? Math.round((diff / km.lastWeekSoFar) * 100) : undefined;
    const top = Math.max(...km.bySport.map((s) => s.total), 1);
    return html` <article class="card distance">
      <div class="d-main">
        <p class="label">${icon('activity')}${bike ? 'Vélo' : 'Distance'} · cette semaine</p>
        <p class="big">${fmt(km.week)}<small>km</small></p>
        <p class="delta">
          ${
            km.week || km.lastWeekSoFar
              ? html`<span class="chip ${diff >= 0 ? 'up' : 'down'}"
                    >${icon(diff >= 0 ? 'trend-up' : 'trend-down')}${pct === undefined ? `+${fmt(diff)} km` : `${pct > 0 ? '+' : ''}${pct} %`}</span
                  >
                  <span class="muted">vs ${fmt(km.lastWeekSoFar)} km la semaine dernière à ce stade</span>`
              : html`<span class="muted">Pas encore de sortie cette semaine.</span>`
          }
        </p>
        ${
          km.bySport.length > 1
            ? html`<ul class="sports">
                ${km.bySport.map(
                  (s, i) =>
                    html` <li>
                      <button @click=${() => this.emit('open-note', s.noteId)}>
                        <span class="s-name"><i style="--o: ${100 - i * 22}%"></i>${title(s.name)}</span>
                        <span class="s-bar"><span style="width: ${(s.total / top) * 100}%; --o: ${100 - i * 22}%"></span></span>
                        <b>${fmt(s.total)} km</b>
                      </button>
                    </li>`,
                )}
              </ul>`
            : nothing
        }
        ${this.renderGoal(km)}
      </div>
      <div class="d-side">${this.renderWeeks(km.weeks)}</div>
      ${this.renderSteps(today)}
    </article>`;
  }

  private renderNoteStats() {
    const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
    const edited = this.notes.filter((n) => n.modified >= weekAgo).length;
    const open = this.tasks.filter((t) => !t.done).length;
    const done = this.tasks.filter((t) => t.done).length;
    const stat = (value: string, label: string, sub?: string) =>
      html`<div class="stat"><b>${value}</b><span>${label}</span>${sub ? html`<small>${sub}</small>` : nothing}</div>`;
    return html` <article class="card stats ${this.space === 'pro' ? 'wide' : ''}">
      <p class="label">${icon('file')}Notes</p>
      <div class="stat-grid">
        ${stat(fmt(this.notes.length, 0), this.notes.length > 1 ? 'notes' : 'note')} ${stat(fmt(edited, 0), 'modifiées', 'ces 7 jours')}
        ${stat(this.words >= 10000 ? `${fmt(this.words / 1000, 1)} k` : fmt(this.words, 0), 'mots écrits')}
        ${stat(fmt(open, 0), 'tâches ouvertes', done ? `${fmt(done, 0)} faites` : undefined)}
      </div>
    </article>`;
  }

  private renderRecent() {
    const notes = this.notes.slice(0, RECENT);
    return html` <article class="card recent">
      <p class="label">${icon('compose')}Reprendre</p>
      ${
        notes.length
          ? html`<ul>
              ${notes.map((n) => {
                const ex = this.excerpt(n.id);
                return html`<li>
                  <button @click=${() => this.emit('open-note', n.id)}>
                    <span class="n-icon">${this.noteIcon(n.id)}</span>
                    <span class="n-text"
                      ><span class="n-title">${title(n.name)}</span>${ex ? html`<span class="n-ex">${ex}</span>` : nothing}</span
                    >
                    <span class="n-time">${relativeTime(n.modified)}</span>
                    <span class="n-go">${icon('arrow-up-right')}</span>
                  </button>
                </li>`;
              })}
            </ul>`
          : html`<p class="hint">
              Aucune note pour l’instant. <button class="link" @click=${() => this.emit('new-note')}>Écrire la première</button>
            </p>`
      }
    </article>`;
  }

  private renderTasks(today: string) {
    const due = this.todayTasks;
    return html` <article class="card tasks">
      <p class="label">
        ${icon('sun')}Aujourd’hui
        ${due.length ? html`<button class="link more" @click=${() => this.emit('show-view', 'today')}>Tout voir</button>` : nothing}
      </p>
      ${
        due.length
          ? html`<ul>
                ${due.slice(0, TASKS).map(
                  (t) =>
                    html`<li>
                      <button
                        class="check"
                        role="checkbox"
                        aria-checked=${live('false')}
                        aria-label=${t.text}
                        @click=${() => this.emit('toggle', { task: t, done: true })}
                      ></button>
                      <button class="t-text" @click=${() => this.emit('open-note', t.noteId)}>
                        <span>${t.text}</span>
                        <small
                          >${t.date! < today ? html`<em>En retard · ${shortDay(t.date!)}</em> · ` : t.time ? `${t.time} · ` : ''}${title(t.noteName)}</small
                        >
                      </button>
                    </li>`,
                )}
              </ul>
              ${due.length > TASKS ? html`<p class="hint">et ${due.length - TASKS} autres…</p>` : nothing}`
          : html`<div class="calm">
              ${icon('check')}
              <p>
                Rien de prévu.<br /><span class="muted">Profite, ou ajoute <code>@${frDay(today)}</code> à une tâche.</span>
              </p>
            </div>`
      }
    </article>`;
  }

  /** The week, Monday to Sunday, with both spaces: the active one filled, the other in outline. */
  private renderWeek(today: string) {
    const days = weekAgenda(
      addDays(today, this.weekShift * 7),
      this.allTasks,
      this.trackers.filter((t) => !/^\s*pas/i.test(t.unit)),
      this.spaceOf,
      this.events,
    );
    const first = days[0].date,
      last = days[6].date;
    const range = `${new Date(`${first}T12:00:00`).getDate()} au ${shortDay(last)}`;
    const MAX = 4;
    const item = (i: WeekItem) =>
      html`<li>
        <button
          class="ev ${i.space} ${i.space === this.space ? '' : 'other'} ${i.done && i.task ? 'done' : ''}"
          title=${`${SPACE_LABELS[i.space]} · ${i.text}`}
          @click=${() => this.emit('open-note', i.noteId)}
        >
          ${i.time ? html`<span class="ev-time">${i.time}</span>` : nothing}<span class="ev-text">${i.text}</span>
        </button>
      </li>`;
    return html` <article class="card week">
      <p class="label">
        ${icon('calendar-range')}Semaine du ${range}
        <span class="w-tools">
          <span class="legend-dots"><span class="perso">${SPACE_LABELS.perso}</span><span class="pro">${SPACE_LABELS.pro}</span></span>
          <button class="icon-btn small" @click=${() => this.weekShift--} aria-label="Semaine précédente">${icon('chevron-left')}</button>
          ${this.weekShift ? html`<button class="link" @click=${() => (this.weekShift = 0)}>Cette semaine</button>` : nothing}
          <button class="icon-btn small" @click=${() => this.weekShift++} aria-label="Semaine suivante">${icon('chevron')}</button>
        </span>
      </p>
      <div class="days">
        ${days.map((d) => {
          const date = new Date(`${d.date}T12:00:00`);
          const name = `${cap(frDate({ weekday: 'short' }).format(date).replace('.', ''))} ${date.getDate()}`;
          const daily = this.dailyNotes.has(d.date);
          const long = frDate({ weekday: 'long', day: 'numeric', month: 'long' }).format(date);
          return html`<div class="day ${d.date === today ? 'today' : ''} ${d.date < today ? 'past' : ''}">
            <button
              class="d-name ${daily ? 'has-daily' : ''}"
              @click=${() => this.emit('open-daily', d.date)}
              title=${daily ? `Ouvrir la note du ${long}` : `Écrire la note du ${long}`}
            >
              <span class="d-label">${name}${d.date === today ? html` <span>· auj.</span>` : nothing}</span>${icon('notebook')}
            </button>
            <ul>
              ${d.items.slice(0, MAX).map(item)}
            </ul>
            ${d.items.length > MAX ? html`<p class="d-more">+ ${d.items.length - MAX}</p>` : nothing}
          </div>`;
        })}
      </div>
    </article>`;
  }

  /** Habits: this week's boxes (today and the days before can be ticked) and the count against the goal. */
  private renderHabits(today: string) {
    const start = weekStart(today);
    const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const dayLabel = (d: string) => frDate({ weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(`${d}T12:00:00`));
    const left = this.habits.filter((h) => !h.done.has(today)).length;
    return html` <article class="card habits">
      <p class="label">
        ${icon('calendar-check')}Habitudes
        ${this.habits.length ? html`<span class="h-left">${left ? `${plural(left, 'reste', 'restent')} à cocher aujourd’hui` : 'Tout est coché aujourd’hui'}</span>` : nothing}
        <button class="link more" @click=${() => this.emit('show-view', 'habits')}>Tout voir</button>
      </p>
      ${
        this.habits.length
          ? html`<ul class="hb-list">
              ${this.habits.map((h) => {
                const per = h.goal?.per ?? 'semaine';
                const n = progress(h, today, per);
                const reached = !!h.goal && n >= h.goal.count;
                return html`<li>
                  <span class="hb-name"><b>${title(h.noteName)}</b>${h.goal ? html`<small>${goalText(h.goal)}</small>` : nothing}</span>
                  <span class="hb-days"
                    >${days.map((d) => {
                      const on = h.done.has(d);
                      return html`<button
                        class="hb-box ${on ? 'on' : ''} ${d === today ? 'today' : ''}"
                        ?disabled=${d > today}
                        aria-pressed=${on}
                        aria-label=${`${title(h.noteName)}, ${dayLabel(d)}`}
                        title=${cap(dayLabel(d))}
                        @click=${() => this.emit('toggle-day', { habit: h, day: d, done: !on })}
                      >
                        ${on ? icon('check') : nothing}
                      </button>`;
                    })}</span
                  >
                  <span class="hb-count ${reached ? 'reached' : ''}" title=${per === 'semaine' ? 'cette semaine' : 'ce mois'}
                    ><b>${n}</b>${h.goal ? html`<span>/${h.goal.count}</span>` : nothing}<small
                      >${per === 'semaine' ? 'sem.' : 'mois'}</small
                    ></span
                  >
                </li>`;
              })}
            </ul>`
          : html`<p class="hint">
              Une routine à cocher chaque jour (prise de parole, lecture…) ?
              <button class="link" @click=${() => this.emit('show-view', 'habits')}>Crée une habitude</button>, elle apparaîtra ici.
            </p>`
      }
    </article>`;
  }

  /** « Cette semaine » : the steps of this week in each running programme (week 1 before the start). */
  private renderPrograms(today: string) {
    const shown = this.programs.flatMap((p) => {
      const week = shownWeek(p, today);
      return week ? [{ p, week }] : [];
    });
    if (!shown.length) return nothing;
    return html` <article class="card programs">
      <p class="label">
        ${icon('milestone')}Cette semaine <button class="link more" @click=${() => this.emit('show-view', 'programs')}>Tout voir</button>
      </p>
      <div class="pg-list">
        ${shown.map(({ p, week }) => {
          const c = count([week]);
          return html`<section>
            <p class="pg-head">
              <b>${title(p.noteName)}</b><span>${whereText(p, today)}</span>
              ${c.total ? html`<span class="pg-count ${c.done === c.total ? 'reached' : ''}">${c.done} sur ${c.total}</span>` : nothing}
            </p>
            <p class="pg-week">${weekTitle(week)}</p>
            ${
              week.items.length
                ? html`<ul class="pg-steps">
                    ${week.items.map(
                      (t) =>
                        html`<li class=${t.done ? 'done' : ''}>
                          <button
                            class="hb-box ${t.done ? 'on' : ''}"
                            aria-pressed=${t.done}
                            aria-label=${t.text}
                            @click=${() => this.emit('toggle', { task: t, done: !t.done })}
                          >
                            ${t.done ? icon('check') : nothing}
                          </button>
                          <span>${t.text}</span>
                        </li>`,
                    )}
                  </ul>`
                : html`<p class="hint">Rien à cocher cette semaine.</p>`
            }
          </section>`;
        })}
      </div>
    </article>`;
  }

  private addLink = (text: string): boolean => {
    const url = findUrl(text);
    if (url) this.emit('add-link', { url });
    return !!url;
  };

  /** The reading list: the latest unread links, and a field to paste a new one. */
  private renderVeille(today: string) {
    const unread = this.bookmarks.filter((b) => !b.read);
    return html` <article class="card veille">
      <p class="label">
        ${icon('bookmark')}Veille ${unread.length ? html`<span class="v-count">${plural(unread.length, 'lien')} à lire</span>` : nothing}
        <button class="link more" @click=${() => this.emit('show-view', 'veille')}>Tout voir</button>
      </p>
      ${pasteField(this.addLink, 'Colle un lien pour le mettre de côté')}
      ${
        unread.length
          ? html`<ul class="v-links">
              ${unread.slice(0, LINKS).map(
                (b) =>
                  html`<li>
                    <a href=${b.url} target="_blank" rel="noopener noreferrer">
                      ${thumb(b, this.loadingLinks.has(b.url))}
                      <span class="v-title">${linkTitle(b)}</span>
                      <span class="v-meta">${hostname(b.url)} · ${savedLabel(b.added, today)}</span>
                    </a>
                  </li>`,
              )}
            </ul>`
          : html`<p class="hint v-empty">
              ${this.bookmarks.length ? 'Tout est lu.' : 'Articles, vidéos, podcasts : colle un lien, il t’attendra ici avec son aperçu.'}
            </p>`
      }
    </article>`;
  }

  /** One square per day over six months, darker with more kilometers. */
  private renderHeatmap(trackers: Tracker[], today: string, km: ReturnType<typeof distanceSummary>) {
    const totals = this.distance(today).totals;
    return html` <article class="card heat">
      <p class="label">
        ${icon('flame')}Régularité
        <span class="h-sum"
          >${plural(km.activeDays30, 'jour actif', 'jours actifs')} sur 30 ·
          ${fmt(totals.size ? [...totals.values()].reduce((a, b) => a + b, 0) : 0, 0)} km au total</span
        >
      </p>
      ${this.heatGrids(trackers, totals, today)}
      <div class="legend">
        <span class="read"
          >${this.hoverDay ? html`<b>${fmt(this.hoverDay.total)} km</b> · ${cap(longDay(new Date(`${this.hoverDay.date}T12:00:00`)))}` : html`&nbsp;`}</span
        >
        <span class="scale">Moins ${[0, 1, 2, 3, 4].map((l) => html`<i class="cell l${l}"></i>`)} Plus</span>
      </div>
    </article>`;
  }

  private heatCache?: { trackers: Tracker[]; today: string; grids: TemplateResult };

  /** Both grids (wide and narrow screens), built again only when the trackers or the day change, not on hover. */
  private heatGrids(trackers: Tracker[], totals: Map<string, number>, today: string) {
    const c = this.heatCache;
    if (c?.trackers === trackers && c.today === today) return c.grids;
    const grids = html`${this.heatGrid(totals, today, HEAT_WEEKS.wide, 'wide')} ${this.heatGrid(totals, today, HEAT_WEEKS.narrow, 'narrow')}`;
    this.heatCache = { trackers, today, grids };
    return grids;
  }

  private heatGrid(totals: Map<string, number>, today: string, weeks: number, cls: string) {
    const grid = heatmap(totals, today, weeks);
    const max = Math.max(...grid.flat().map((c) => c?.total ?? 0), 1);
    const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
    const C = 12,
      G = 3,
      L = 18,
      T = 16;
    const W = L + weeks * (C + G) - G,
      H = T + 7 * (C + G) - G;
    let lastMonth = '';
    return html`<svg
      class=${cls}
      viewBox="0 0 ${W} ${H}"
      role="img"
      aria-label="Kilomètres par jour sur ${weeks} semaines"
      @mouseleave=${() => (this.hoverDay = undefined)}
    >
      ${['L', '', 'M', '', 'V', '', 'D'].map((d, i) => svg`<text class="dow" x="0" y=${T + i * (C + G) + C - 2}>${d}</text>`)}
      ${grid.map((week, w) => {
        const month = week[0]!.date.slice(0, 7);
        const label =
          month !== lastMonth && week[0]!.date.slice(8) <= '07'
            ? svg`<text class="month" x=${L + w * (C + G)} y="10">${frDate({ month: 'short' }).format(new Date(`${month}-15`))}</text>`
            : '';
        lastMonth = month;
        return svg`${label}${week.map((c, d) =>
          c
            ? svg`<rect class="cell l${level(c.total)} ${c.date === today ? 'today' : ''}" x=${L + w * (C + G)} y=${T + d * (C + G)} width=${C} height=${C} rx="3"
                  @mouseenter=${() => (this.hoverDay = c)} @click=${() => (this.hoverDay = c)}><title>${shortDay(c.date)} : ${fmt(c.total)} km</title></rect>`
            : '',
        )}`;
      })}
    </svg>`;
  }

  private distanceCache?: {
    source: Tracker[];
    today: string;
    trackers: Tracker[];
    km?: ReturnType<typeof distanceSummary>;
    totals: Map<string, number>;
  };

  /** The sport figures of the page, computed again only when the trackers or the day change (not on hover). */
  private distance(today: string) {
    const c = this.distanceCache;
    if (c?.source === this.trackers && c.today === today) return c;
    const trackers = homeDistance(this.trackers);
    const km = trackers.length ? distanceSummary(trackers, today, WEEKS) : undefined;
    this.distanceCache = { source: this.trackers, today, trackers, km, totals: totalsByDay(trackers) };
    return this.distanceCache;
  }

  protected updated(changed: Map<string, unknown>) {
    if (!changed.has('loading')) return;
    const status = this.renderRoot.querySelector('.status');
    clearTimeout(this.statusTimer);
    if (!status) return;
    // Set after the region exists, and not at all when the notes arrive at once.
    if (this.loading) this.statusTimer = window.setTimeout(() => (status.textContent = 'Chargement des notes…'), SKELETON_DELAY);
    else status.textContent = '';
  }

  render() {
    const today = isoDay();
    const { trackers, km } = this.distance(today);
    return html` ${this.renderHead(today, km)}
      <!-- Stays in the page, empty: a live region only announces a change. -->
      <p class="status" role="status"></p>
      <div
        class="grid ${this.loading ? 'skeleton' : ''}"
        aria-busy=${this.loading ? 'true' : nothing}
        aria-hidden=${this.loading ? 'true' : nothing}
        ?inert=${this.loading}
      >
        ${this.renderWeek(today)}
        ${
          this.space === 'perso'
            ? html`${this.renderDistance(km, today)}${this.renderNoteStats()}${this.renderRecent()}${this.renderTasks(today)}${this.renderPrograms(today)}${this.renderHabits(today)}${this.renderVeille(today)}
              ${km ? this.renderHeatmap(trackers, today, km) : nothing}`
            : html`${this.renderRecent()}${this.renderTasks(today)}${this.renderPrograms(today)}${this.renderHabits(today)}${this.renderVeille(today)}${this.renderNoteStats()}`
        }
      </div>`;
  }

  static styles = [
    base,
    thumbStyles,
    pasteStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
        font-variant-numeric: tabular-nums;
      }

      /* Header: an editorial masthead. */
      .head {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 1rem 2rem;
        flex-wrap: wrap;
        /* The same top as every page title (.page-title). */
        margin: 2rem 0 1.5rem;
      }
      .eyebrow {
        margin: 0 0 0.5rem;
        font-size: 0.72rem;
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--accent);
      }
      h1 {
        margin: 0;
        font-size: clamp(2.2rem, 6cqi, 3.1rem);
        font-weight: 750;
        letter-spacing: -0.035em;
        line-height: 1;
      }
      .summary {
        margin: 0.7rem 0 0;
        color: var(--text-2);
        font-size: 1rem;
        max-width: 64ch;
      }
      .summary .review {
        font: inherit;
        font-weight: 550;
      }
      .head-actions {
        display: flex;
        gap: 0.5rem;
        flex-wrap: wrap;
      }

      /* Bento grid */
      .grid {
        display: grid;
        grid-template-columns: repeat(6, minmax(0, 1fr));
        gap: 12px;
      }
      .card {
        min-width: 0;
        padding: 16px 18px 18px;
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
      }
      .distance {
        grid-column: span 4;
      }
      .stats {
        grid-column: span 2;
      }
      .recent {
        grid-column: span 4;
      }
      .tasks {
        grid-column: span 2;
      }
      .heat,
      .week,
      .stats.wide {
        grid-column: span 6;
      }
      .stats.wide .stat-grid {
        grid-template-columns: repeat(4, minmax(0, 1fr));
      }
      .stats.wide .stat {
        padding: 0.8rem 0.9rem 0.7rem;
      }

      /* Week calendar: both spaces, the active one filled, the other in outline. */
      .w-tools {
        margin-left: auto;
        display: flex;
        align-items: center;
        gap: 0.35rem;
        font-weight: 500;
        letter-spacing: 0;
      }
      .w-tools .icon-btn {
        width: 24px;
        height: 24px;
      }
      .legend-dots {
        display: flex;
        gap: 0.75rem;
        margin-right: 0.5rem;
        color: var(--muted);
      }
      .legend-dots span::before {
        content: '';
        display: inline-block;
        width: 7px;
        height: 7px;
        margin-right: 0.35rem;
        border-radius: 50%;
        background: var(--c);
      }
      .perso {
        --c: var(--perso);
      }
      .pro {
        --c: var(--pro);
      }
      .days {
        display: grid;
        grid-template-columns: repeat(7, minmax(0, 1fr));
        gap: 8px;
      }
      .day {
        min-width: 0;
        padding: 6px;
        margin: -6px 0;
        border-radius: var(--radius);
      }
      .day.today {
        background: var(--accent-softer);
      }
      /* Day name: opens the day's note; its notebook shows when the note exists, on hover otherwise. */
      .d-name {
        display: flex;
        align-items: center;
        gap: 0.3rem;
        width: calc(100% + 0.5rem);
        margin: -0.2rem -0.25rem 0.15rem;
        padding: 0.2rem 0.25rem;
        border: 0;
        border-radius: var(--radius);
        background: none;
        font: inherit;
        font-size: 0.75rem;
        color: var(--muted);
        text-align: left;
        cursor: pointer;
      }
      .d-name:hover {
        background: var(--hover);
        color: var(--text);
      }
      .day.today .d-name {
        color: var(--accent);
        font-weight: 650;
      }
      .d-label span {
        font-weight: 500;
      }
      .d-name .icon {
        width: 13px;
        height: 13px;
        margin-left: auto;
        flex: none;
        opacity: 0;
      }
      .d-name:hover .icon,
      .d-name:focus-visible .icon {
        opacity: 0.55;
      }
      .d-name.has-daily .icon {
        opacity: 1;
        color: var(--accent);
      }
      .day ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 4px;
      }
      .ev {
        display: flex;
        gap: 0.35rem;
        width: 100%;
        padding: 0.3rem 0.45rem;
        border: 1px solid transparent;
        border-radius: var(--radius);
        background: color-mix(in srgb, var(--c) 13%, transparent);
        color: color-mix(in srgb, var(--c) 82%, var(--text));
        font: inherit;
        font-size: 0.76rem;
        line-height: 1.3;
        text-align: left;
        cursor: pointer;
      }
      .ev:hover {
        background: color-mix(in srgb, var(--c) 20%, transparent);
      }
      .ev.other {
        background: none;
        border: 1px dashed color-mix(in srgb, var(--c) 45%, transparent);
        color: var(--text-2);
      }
      .ev.other:hover {
        background: color-mix(in srgb, var(--c) 7%, transparent);
      }
      .ev.done .ev-text {
        text-decoration: line-through;
        opacity: 0.7;
      }
      .ev-time {
        flex: none;
        font-weight: 600;
      }
      .ev-text {
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
      }
      .d-more {
        margin: 0.3rem 0 0;
        font-size: 0.72rem;
        color: var(--muted);
      }
      .label {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        margin: 0 0 0.9rem;
        font-size: 0.75rem;
        font-weight: 600;
        letter-spacing: 0.02em;
        color: var(--muted);
      }
      .label .icon {
        width: 14px;
        height: 14px;
      }
      .label .more,
      .label .h-sum {
        margin-left: auto;
        font-weight: 500;
        letter-spacing: 0;
      }
      .label .h-sum {
        color: var(--muted);
      }
      .hint {
        margin: 0;
        color: var(--muted);
        font-size: 0.88rem;
        line-height: 1.5;
      }

      /* Distance */
      .distance {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
        gap: 1.25rem 2rem;
      }
      .distance.empty {
        display: flex;
        flex-direction: column;
        gap: 0.75rem;
      }
      .distance.empty .label,
      .distance.empty .big {
        margin: 0;
      }
      .big {
        margin: 0;
        font-size: 3.4rem;
        font-weight: 700;
        letter-spacing: -0.045em;
        line-height: 0.95;
      }
      .big small {
        margin-left: 0.3rem;
        font-size: 1.1rem;
        font-weight: 600;
        letter-spacing: 0;
        color: var(--muted);
      }
      .delta {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.5rem;
        margin: 0.8rem 0 0;
        font-size: 0.82rem;
      }
      .chip {
        display: inline-flex;
        align-items: center;
        gap: 0.25rem;
        padding: 0.1rem 0.45rem;
        border-radius: 999px;
        font-weight: 600;
      }
      .chip .icon {
        width: 13px;
        height: 13px;
      }
      .chip.up {
        color: var(--success);
        background: color-mix(in srgb, var(--success) 13%, transparent);
      }
      .chip.down {
        color: var(--wine);
        background: color-mix(in srgb, var(--wine) 12%, transparent);
      }
      .sports {
        list-style: none;
        margin: 1.1rem 0 0;
        padding: 0;
        display: grid;
        gap: 2px;
      }
      .sports button {
        display: grid;
        grid-template-columns: minmax(0, max-content) minmax(3rem, 1fr) auto;
        align-items: center;
        gap: 0.75rem;
        width: 100%;
        padding: 0.3rem 0.4rem;
        margin: 0 -0.4rem;
        border: 0;
        border-radius: var(--radius);
        background: none;
        cursor: pointer;
        text-align: left;
        font-size: 0.85rem;
      }
      .sports button:hover {
        background: var(--hover);
      }
      .s-name {
        display: flex;
        align-items: center;
        gap: 0.45rem;
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .s-name i {
        width: 8px;
        height: 8px;
        border-radius: 2px;
        flex: none;
        background: color-mix(in srgb, var(--accent) var(--o), transparent);
      }
      .s-bar {
        height: 4px;
        border-radius: 2px;
        background: var(--hover);
        overflow: hidden;
      }
      .s-bar span {
        display: block;
        height: 100%;
        border-radius: 2px;
        background: color-mix(in srgb, var(--accent) var(--o), transparent);
      }
      .sports b {
        font-weight: 600;
        white-space: nowrap;
      }
      .d-side {
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 1rem;
        min-width: 0;
      }
      .weeks svg {
        display: block;
        width: 100%;
        height: 96px;
        overflow: visible;
      }
      .wbar {
        fill: color-mix(in srgb, var(--accent) 28%, transparent);
        transition: fill var(--fast) var(--ease);
      }
      .wbar.zero {
        fill: var(--line-strong);
      }
      .wbar.now {
        fill: var(--accent);
      }
      .wbar.on:not(.now) {
        fill: color-mix(in srgb, var(--accent) 55%, transparent);
      }
      .avg {
        stroke: var(--muted);
        stroke-width: 1;
        stroke-dasharray: 3 4;
        vector-effect: non-scaling-stroke;
        opacity: 0.7;
      }
      .hit {
        fill: transparent;
      }
      .axis,
      .legend {
        display: flex;
        justify-content: space-between;
        gap: 0.5rem;
        margin-top: 0.45rem;
        font-size: 0.72rem;
        color: var(--muted);
      }
      .read b {
        color: var(--text);
        font-weight: 600;
      }
      /* Goal bar (month / year) */
      .goal {
        margin-top: 1.1rem;
      }
      .g-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        margin-bottom: 0.45rem;
      }
      .seg {
        display: inline-flex;
        padding: 2px;
        border-radius: 7px;
        background: var(--hover);
        --seg-pill-radius: 5px;
      }
      .seg button {
        min-height: 22px;
        padding: 0 0.6rem;
        border: 0;
        border-radius: 5px;
        background: none;
        color: var(--muted);
        font: inherit;
        font-size: 0.75rem;
        font-weight: 550;
        cursor: pointer;
        transition: color var(--fast) var(--ease);
      }
      .seg button.on {
        color: var(--text);
      }
      .g-km {
        border: 0;
        padding: 0;
        background: none;
        font: inherit;
        font-size: 0.8rem;
        color: var(--muted);
        cursor: pointer;
        white-space: nowrap;
      }
      .g-km b {
        color: var(--text);
        font-weight: 650;
      }
      .g-km:hover {
        color: var(--accent);
      }
      .g-edit {
        display: flex;
        align-items: center;
        gap: 0.4rem;
      }
      .g-edit input {
        width: 5.5rem;
        min-height: 24px;
        padding: 0 8px;
        border: 0;
        border-radius: var(--radius-sm);
        background: var(--bg);
        box-shadow: inset 0 0 0 1px var(--line-strong);
        font-size: 0.8rem;
      }
      .link {
        border: 0;
        padding: 0;
        background: none;
        font: inherit;
        color: var(--accent);
        cursor: pointer;
      }
      .g-bar {
        height: 6px;
        border-radius: 3px;
        background: var(--hover);
        overflow: hidden;
      }
      .g-bar span {
        display: block;
        height: 100%;
        border-radius: 3px;
        background: var(--accent);
        transition: width var(--slow) var(--ease);
      }

      /* Steps, at the bottom of the same block */
      .steps {
        grid-column: 1 / -1;
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr);
        grid-template-areas: 'main week' 'bar week' 'avg week';
        align-items: center;
        gap: 0.35rem 2rem;
        padding-top: 1rem;
        border-top: 1px solid var(--line);
      }
      .steps.none {
        display: block;
      }
      .steps.none .label {
        margin-bottom: 0.4rem;
      }
      .st-main {
        grid-area: main;
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 0.1rem;
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        color: inherit;
        text-align: left;
        cursor: pointer;
      }
      .st-main .label {
        margin: 0 0 0.2rem;
      }
      .st-big {
        font-size: 1.9rem;
        font-weight: 700;
        letter-spacing: -0.035em;
        line-height: 1;
      }
      .st-big small {
        font-size: 0.9rem;
        font-weight: 550;
        letter-spacing: 0;
        color: var(--muted);
      }
      .st-bar {
        grid-area: bar;
        margin-top: 0.3rem;
      }
      .st-avg {
        grid-area: avg;
        font-size: 0.75rem;
        color: var(--muted);
      }
      .st-week {
        grid-area: week;
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 6px;
        height: 72px;
      }
      .st-day {
        display: flex;
        flex-direction: column;
        justify-content: flex-end;
        align-items: center;
        gap: 4px;
        min-width: 0;
      }
      .st-day i {
        display: block;
        width: 100%;
        max-width: 22px;
        border-radius: 3px;
        background: color-mix(in srgb, var(--accent) 28%, transparent);
      }
      .st-day.hit i {
        background: color-mix(in srgb, var(--accent) 55%, transparent);
      }
      .st-day.now i {
        background: var(--accent);
      }
      .st-day small {
        font-size: 0.65rem;
        color: var(--muted);
        text-transform: uppercase;
      }
      .distance.empty .steps {
        margin-top: 0.5rem;
      }

      .stat small {
        font-size: 0.75rem;
        font-weight: 500;
        color: var(--muted);
        letter-spacing: 0;
      }

      /* Note stats */
      .stats {
        display: flex;
        flex-direction: column;
      }
      .stat-grid {
        flex: 1;
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 1px;
        background: var(--line);
        border-radius: var(--radius);
        overflow: hidden;
      }
      .stat {
        display: flex;
        flex-direction: column;
        gap: 0.1rem;
        padding: 0.8rem 0.2rem 0.7rem;
        background: var(--bg-elev);
      }
      .stat:nth-child(odd) {
        padding-right: 0.8rem;
      }
      .stat:nth-child(even) {
        padding-left: 0.9rem;
      }
      .stat b {
        font-size: 1.9rem;
        font-weight: 700;
        letter-spacing: -0.035em;
        line-height: 1.05;
      }
      .stat span {
        font-size: 0.8rem;
        color: var(--text-2);
      }

      /* Recent notes */
      .recent ul,
      .tasks ul {
        list-style: none;
        margin: 0 -0.5rem;
        padding: 0;
      }
      .recent li button {
        display: grid;
        grid-template-columns: 20px minmax(0, 1fr) auto 16px;
        align-items: center;
        gap: 0.7rem;
        width: 100%;
        padding: 0.55rem 0.5rem;
        border: 0;
        border-radius: var(--radius);
        background: none;
        text-align: left;
        cursor: pointer;
      }
      .recent li + li button {
        box-shadow: 0 -1px 0 var(--line);
      }
      .recent li button:hover,
      .recent li:hover + li button {
        box-shadow: none;
      }
      .recent li button:hover {
        background: var(--hover);
      }
      .n-icon {
        display: grid;
        place-items: center;
        color: var(--muted);
      }
      .n-icon .emoji {
        font-size: 1.07rem;
        line-height: 1;
      }
      .n-icon .glyph {
        color: hsl(var(--hue) 55% 50%);
      }
      .n-text {
        display: flex;
        flex-direction: column;
        min-width: 0;
      }
      .n-title,
      .n-ex {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .n-title {
        font-weight: 550;
      }
      .n-ex {
        font-size: 0.8rem;
        color: var(--muted);
        margin-top: 1px;
      }
      .n-time {
        font-size: 0.75rem;
        color: var(--muted);
        white-space: nowrap;
      }
      .n-go {
        color: var(--muted);
        opacity: 0;
        translate: -3px 3px;
        transition:
          opacity var(--fast) var(--ease),
          translate var(--medium) var(--ease);
      }
      .recent button:hover .n-go,
      .recent button:focus-visible .n-go {
        opacity: 1;
        translate: 0 0;
        color: var(--accent);
      }

      /* Today's tasks */
      .tasks li {
        display: flex;
        align-items: flex-start;
        gap: 0.6rem;
        padding: 0.45rem 0.5rem;
        border-radius: var(--radius);
      }
      .tasks li:hover {
        background: var(--hover);
      }
      .check {
        flex: none;
        width: 16px;
        height: 16px;
        margin-top: 2px;
        padding: 0;
        border: 1.5px solid color-mix(in srgb, var(--muted) 80%, transparent);
        border-radius: 50%;
        background: none;
        cursor: pointer;
        transition:
          border-color var(--fast) var(--ease),
          background var(--fast) var(--ease);
      }
      .check:hover {
        border-color: var(--accent);
        background: var(--accent-soft);
      }
      .t-text {
        display: flex;
        flex-direction: column;
        min-width: 0;
        padding: 0;
        border: 0;
        background: none;
        text-align: left;
        cursor: pointer;
      }
      .t-text span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 100%;
      }
      .t-text small {
        font-size: 0.75rem;
        color: var(--muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        max-width: 100%;
      }
      .t-text em {
        font-style: normal;
        color: var(--danger);
      }
      .calm {
        display: flex;
        gap: 0.75rem;
        align-items: flex-start;
        color: var(--text-2);
      }
      .calm .icon {
        width: 28px;
        height: 28px;
        padding: 6px;
        border-radius: 50%;
        background: var(--accent-soft);
        color: var(--accent);
        flex: none;
      }
      .calm p {
        margin: 0;
        font-size: 0.88rem;
        line-height: 1.5;
      }

      /* Reading list */
      .veille {
        grid-column: span 6;
      }

      /* Programmes: this week's steps, counted, with no judgment on the pace. */
      .programs {
        grid-column: span 6;
      }
      .pg-list {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
        gap: 1rem 2rem;
      }
      .pg-head {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 0.2rem 0.6rem;
        margin: 0;
      }
      .pg-head b {
        font-size: 1rem;
        font-weight: 650;
      }
      .pg-head span {
        font-size: 0.8rem;
        color: var(--text-2);
      }
      .pg-head .pg-count {
        margin-left: auto;
        color: var(--muted);
      }
      .pg-count.reached {
        color: var(--accent);
        font-weight: 600;
      }
      .pg-week {
        margin: 0.15rem 0 0.5rem;
        font-size: 0.75rem;
        color: var(--muted);
      }
      .pg-steps {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 1px;
      }
      .pg-steps li {
        display: flex;
        align-items: flex-start;
        gap: 0.6rem;
        padding: 0.3rem 0;
        font-size: 0.9rem;
        line-height: 1.35;
      }
      .pg-steps .hb-box {
        width: 20px;
        height: 20px;
        flex: none;
      }
      .pg-steps li.done span {
        color: var(--muted);
        text-decoration: line-through;
        text-decoration-color: var(--line-strong);
      }

      /* Habits: this week's boxes, a count against the goal, no judgment on the pace. */
      .habits {
        grid-column: span 6;
      }
      .label .h-left {
        font-weight: 500;
        letter-spacing: 0;
        color: var(--text-2);
      }
      .hb-list {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(330px, 1fr));
        gap: 0.35rem 2rem;
      }
      .hb-list li {
        display: flex;
        align-items: center;
        gap: 0.9rem;
        min-width: 0;
        padding: 0.3rem 0;
      }
      .hb-name {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
      }
      .hb-name b {
        font-weight: 550;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .hb-name small {
        color: var(--muted);
        font-size: 0.72rem;
      }
      .hb-days {
        display: flex;
        gap: 4px;
        flex: none;
      }
      .hb-box {
        display: grid;
        place-items: center;
        width: 22px;
        height: 22px;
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
      .hb-box:hover:not(:disabled) {
        border-color: var(--accent);
      }
      .hb-box.today {
        border-color: var(--accent);
        box-shadow: 0 0 0 3px var(--accent-soft);
      }
      .hb-box.on {
        background: var(--accent);
        border-color: var(--accent);
      }
      .hb-box .icon {
        width: 14px;
        height: 14px;
        stroke-width: 3;
      }
      .hb-box:disabled {
        opacity: 0.35;
        cursor: default;
        border-style: dashed;
      }
      .hb-count {
        flex: none;
        min-width: 3.2rem;
        text-align: right;
        font-size: 0.85rem;
        color: var(--muted);
      }
      .hb-count b {
        font-size: 1rem;
        font-weight: 650;
        color: var(--text);
      }
      .hb-count small {
        display: block;
        font-size: 0.66rem;
      }
      .hb-count.reached b,
      .hb-count.reached span {
        color: var(--accent);
      }
      @container (max-width: 520px) {
        .hb-list li {
          gap: 0.6rem;
        }
        .hb-name b {
          white-space: normal;
          display: -webkit-box;
          -webkit-line-clamp: 2;
          -webkit-box-orient: vertical;
          line-height: 1.25;
        }
        .hb-days {
          gap: 3px;
        }
        .hb-box {
          width: 20px;
          height: 20px;
        }
        .hb-count {
          min-width: 2.4rem;
        }
      }
      .v-count {
        font-weight: 500;
        letter-spacing: 0;
        color: var(--accent);
      }
      .v-links {
        list-style: none;
        margin: 14px 0 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 12px;
      }
      .v-links a {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        color: inherit;
        text-decoration: none;
        border-radius: var(--radius);
      }
      .v-links .thumb {
        margin-bottom: 0.25rem;
      }
      .v-title {
        font-size: 0.88rem;
        font-weight: 550;
        line-height: 1.3;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        overflow-wrap: anywhere;
      }
      .v-links a:hover .v-title {
        color: var(--accent);
      }
      .v-meta {
        font-size: 0.72rem;
        color: var(--muted);
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .v-empty {
        margin-top: 0.75rem;
      }

      /* Heatmap */
      .heat svg {
        display: block;
        width: 100%;
        height: auto;
      }
      .dow,
      .month {
        fill: var(--muted);
        font-size: 0.64rem;
        font-family: var(--font);
      }
      .cell {
        fill: var(--hover);
      }
      i.cell {
        display: inline-block;
        width: 10px;
        height: 10px;
        border-radius: 2px;
        background: var(--hover);
        vertical-align: -1px;
      }
      .cell.l1 {
        fill: color-mix(in srgb, var(--accent) 25%, transparent);
        background: color-mix(in srgb, var(--accent) 25%, transparent);
      }
      .cell.l2 {
        fill: color-mix(in srgb, var(--accent) 50%, transparent);
        background: color-mix(in srgb, var(--accent) 50%, transparent);
      }
      .cell.l3 {
        fill: color-mix(in srgb, var(--accent) 75%, transparent);
        background: color-mix(in srgb, var(--accent) 75%, transparent);
      }
      .cell.l4 {
        fill: var(--accent);
        background: var(--accent);
      }
      rect.cell.today {
        stroke: var(--text);
        stroke-width: 1.2;
      }
      .scale {
        display: inline-flex;
        align-items: center;
        gap: 3px;
      }
      .heat svg.narrow {
        display: none;
      }

      @container (max-width: 760px) {
        .grid {
          grid-template-columns: minmax(0, 1fr);
        }
        .card {
          grid-column: auto;
        }
        .distance {
          grid-template-columns: minmax(0, 1fr);
        }
        .steps {
          grid-template-columns: minmax(0, 1fr);
          grid-template-areas: 'main' 'bar' 'week' 'avg';
        }
        .st-week {
          margin-top: 0.5rem;
        }
        .heat svg.wide {
          display: none;
        }
        .heat svg.narrow {
          display: block;
        }
        .label .h-sum {
          display: none;
        }
        .stats.wide {
          grid-column: auto;
        }
        .stats.wide .stat-grid {
          grid-template-columns: 1fr 1fr;
        }
        .days {
          grid-template-columns: minmax(0, 1fr);
          gap: 2px;
        }
        .day {
          display: grid;
          grid-template-columns: 6.5rem minmax(0, 1fr);
          align-items: start;
          margin: 0;
        }
        .day .d-name {
          margin: 0.3rem 0 0;
        }
        .day.past:not(:has(li)) {
          display: none;
        }
        .legend-dots {
          display: none;
        }
        .v-links {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      /* Loading (see \`loading\`): announced once by the status line, hidden from assistive tech meanwhile. */
      .status {
        position: absolute;
        width: 1px;
        height: 1px;
        overflow: hidden;
        clip-path: inset(50%);
        white-space: nowrap;
      }
      /*
       * Placeholders while the notes aren't known: cards keep their frame and title, what they hold
       * becomes a block of the surface's tone. Nothing shows for the first moments, so a quick load
       * goes straight to the real numbers, never through zeros.
       */
      .skeleton[aria-busy='true'] {
        --skeleton-tone: color-mix(in oklab, var(--bg-elev), var(--text) 9%);
        --skeleton-highlight: color-mix(in oklab, var(--bg-elev), var(--text) 3%);
        animation: fade var(--fast) ${unsafeCSS(SKELETON_DELAY)}ms backwards;
      }
      .summary.skeleton[aria-busy='true'] {
        --skeleton-tone: color-mix(in oklab, var(--bg), var(--text) 9%);
        --skeleton-highlight: color-mix(in oklab, var(--bg), var(--text) 3%);
        width: fit-content;
      }
      .summary.skeleton[aria-busy='true'],
      .skeleton[aria-busy='true'] .card > :not(.label) {
        color: transparent;
        user-select: none;
        background-color: var(--skeleton-tone);
        border-radius: var(--radius);
      }
      .skeleton[aria-busy='true'] .card > :not(.label) * {
        visibility: hidden;
      }
      @media (prefers-reduced-motion: no-preference) {
        .summary.skeleton[aria-busy='true'],
        .skeleton[aria-busy='true'] .card > :not(.label) {
          background-image: linear-gradient(110deg, transparent 40%, var(--skeleton-highlight) 50%, transparent 60%);
          background-size: 200% 100%;
          background-attachment: fixed;
          animation: shimmer 1.8s linear infinite;
        }
        /* Both the loading container and a placeholder. */
        .summary.skeleton[aria-busy='true'] {
          animation:
            fade var(--fast) ${unsafeCSS(SKELETON_DELAY)}ms backwards,
            shimmer 1.8s linear infinite;
        }
      }
      @keyframes shimmer {
        from {
          background-position: 100% 0;
        }
        to {
          background-position: -100% 0;
        }
      }
      @media (forced-colors: active) {
        .skeleton[aria-busy='true'] {
          --skeleton-tone: GrayText;
          --skeleton-highlight: GrayText;
        }
        .summary.skeleton[aria-busy='true'],
        .skeleton[aria-busy='true'] .card > :not(.label) {
          forced-color-adjust: none;
        }
      }
    `,
  ];
}
customElements.define('home-view', HomeView);
