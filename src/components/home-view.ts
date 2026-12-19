import { LitElement, css, html, nothing, svg, type TemplateResult } from 'lit';
import { live } from 'lit/directives/live.js';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { title, type NoteMeta } from '../storage/types';
import { isoDay, type Task } from '../tasks/parse';
import type { Tracker } from '../sport/tracker';
import { distanceSummary, distanceTrackers, goalProgress, heatmap, periods, relativeTime, totalsByDay, type GoalProgress } from '../home/stats';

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

const fmt = (n: number, digits = 1) => n.toLocaleString('fr-FR', { maximumFractionDigits: digits });
const longDay = (d: Date) => d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
const shortDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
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
 * note stats, notes to pick up again and today's tasks. Fires:
 *  - `open-note` noteId
 *  - `toggle` { task, done }
 *  - `new-note`
 *  - `show-view` view name ('today', 'sport')
 *  - `set-goals` Goals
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
    editGoals: { state: true },
  };
  declare goals: Goals;
  /** Whether the goals card shows its form. */
  declare editGoals: boolean;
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
    this.notes = [];
    this.tasks = [];
    this.trackers = [];
    this.words = 0;
    this.noteIcon = () => icon('file');
    this.excerpt = () => '';
    this.goals = {};
    this.editGoals = false;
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
    if (km?.week) parts.push(`${fmt(km.week)} km parcourus cette semaine`);
    return html`
      <header class="head">
        <div>
          <p class="eyebrow">${cap(longDay(now))} · semaine ${weekNumber(today)}</p>
          <h1>${this.greeting(now)}.</h1>
          <p class="summary">${parts.join('. ')}.</p>
        </div>
        <div class="head-actions">
          <button class="btn" @click=${() => this.emit('show-view', 'sport')}>${icon('upload')}Importer une activité</button>
          <button class="btn primary" @click=${() => this.emit('new-note')}>${icon('compose')}Nouvelle note</button>
        </div>
      </header>`;
  }

  /** Weekly kilometers, one hue; the current week is solid, a hover shows the week's total. */
  private renderWeeks(weeks: { start: string; total: number }[]) {
    const W = 360, H = 96, gap = 6;
    const max = Math.max(...weeks.map((w) => w.total), 1);
    const bw = (W - gap * (weeks.length - 1)) / weeks.length;
    const avg = weeks.slice(0, -1).reduce((s, w) => s + w.total, 0) / Math.max(weeks.length - 1, 1);
    const shown = this.hoverWeek ?? weeks.length - 1;
    return html`
      <div class="weeks">
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Kilomètres par semaine sur ${weeks.length} semaines"
          @mouseleave=${() => (this.hoverWeek = undefined)}>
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

  private renderDistance(km: ReturnType<typeof distanceSummary> | undefined) {
    if (!km) {
      return html`
        <article class="card distance empty">
          <p class="label">${icon('activity')}Distance</p>
          <p class="big muted">— <small>km</small></p>
          <p class="hint">Branche ta montre : exporte un fichier .fit depuis Suunto (ou une autre app), ou crée un suivi en km. Tes kilomètres apparaîtront ici.</p>
          <div><button class="btn primary" @click=${() => this.emit('show-view', 'sport')}>${icon('upload')}Importer une activité</button></div>
        </article>`;
    }
    const diff = km.week - km.lastWeekSoFar;
    const pct = km.lastWeekSoFar ? Math.round((diff / km.lastWeekSoFar) * 100) : undefined;
    const top = Math.max(...km.bySport.map((s) => s.total), 1);
    return html`
      <article class="card distance">
        <div class="d-main">
          <p class="label">${icon('activity')}Distance · cette semaine</p>
          <p class="big">${fmt(km.week)}<small>km</small></p>
          <p class="delta">
            ${km.week || km.lastWeekSoFar
              ? html`<span class="chip ${diff >= 0 ? 'up' : 'down'}">${icon(diff >= 0 ? 'trend-up' : 'trend-down')}${pct === undefined ? `+${fmt(diff)} km` : `${pct > 0 ? '+' : ''}${pct} %`}</span>
                  <span class="muted">vs ${fmt(km.lastWeekSoFar)} km à ce stade la semaine dernière</span>`
              : html`<span class="muted">Pas encore de sortie cette semaine.</span>`}
          </p>
          ${km.bySport.length
            ? html`<ul class="sports">${km.bySport.map((s, i) => html`
                <li><button @click=${() => this.emit('open-note', s.noteId)}>
                  <span class="s-name"><i style="--o: ${100 - i * 22}%"></i>${title(s.name)}</span>
                  <span class="s-bar"><span style="width: ${(s.total / top) * 100}%; --o: ${100 - i * 22}%"></span></span>
                  <b>${fmt(s.total)} km</b>
                </button></li>`)}</ul>`
            : nothing}
        </div>
        <div class="d-side">
          ${this.renderWeeks(km.weeks)}
          <dl class="totals">
            <div><dt>Ce mois</dt><dd>${fmt(km.month, 0)}<small> km</small></dd></div>
            <div><dt>${new Date().getFullYear()}</dt><dd>${fmt(km.year, 0)}<small> km</small></dd></div>
            <div><dt>Série</dt><dd>${km.streak}<small> j</small></dd></div>
          </dl>
        </div>
      </article>`;
  }

  /** Half-ring gauge: the arc fills to the goal share, a tick marks where a steady pace would be today. */
  private gauge(p: GoalProgress) {
    const fill = Math.min(p.ratio, 1) * 100;
    const a = Math.PI * (1 - p.elapsed);
    const [x1, y1, x2, y2] = [60 + 41 * Math.cos(a), 58 - 41 * Math.sin(a), 60 + 55 * Math.cos(a), 58 - 55 * Math.sin(a)];
    const arc = 'M 12 58 A 48 48 0 0 1 108 58';
    return html`<svg class="gauge" viewBox="0 0 120 66" aria-hidden="true">
      ${svg`<path class="g-track" d=${arc} pathLength="100" />
        <path class="g-fill ${p.ratio >= 1 ? 'reached' : ''}" d=${arc} pathLength="100" stroke-dasharray="${fill} 100" />
        ${p.ratio < 1 ? svg`<line class="g-pace" x1=${x1} y1=${y1} x2=${x2} y2=${y2} />` : nothing}
        <text class="g-pct" x="60" y="54">${fmt(Math.floor(p.ratio * 100), 0)}<tspan dx="1">%</tspan></text>`}
    </svg>`;
  }

  private goalRow(name: string, p: GoalProgress) {
    const status = p.ratio >= 1
      ? html`<span class="chip up">${icon('check')}Atteint</span><span class="muted">+${fmt(p.done - p.goal)} km au-delà</span>`
      : html`<span class="chip ${p.ahead >= 0 ? 'up' : 'down'}">${p.ahead >= 0 ? `${fmt(p.ahead)} km d’avance` : `${fmt(-p.ahead)} km de retard`}</span>
          <span class="muted">${fmt(p.perDay)} km/j pour finir</span>`;
    return html`<div class="goal" title=${`Au rythme actuel : ${fmt(p.projection, 0)} km`}>
      ${this.gauge(p)}
      <div class="g-text">
        <span class="g-name">${name}</span>
        <span class="g-km"><b>${fmt(p.done, p.done >= 100 ? 0 : 1)}</b> / ${fmt(p.goal, 0)} km</span>
        <span class="g-status">${status}</span>
      </div>
    </div>`;
  }

  private saveGoals(e: Event) {
    e.preventDefault();
    const form = new FormData(e.target as HTMLFormElement);
    const read = (k: string) => {
      const n = Number(String(form.get(k) ?? '').replace(',', '.'));
      return n > 0 ? n : undefined;
    };
    this.editGoals = false;
    this.emit('set-goals', { month: read('month'), year: read('year') } satisfies Goals);
  }

  /** Monthly and yearly distance goals as gauges, with pace. */
  private renderGoals(today: string) {
    const { month, year } = this.goals;
    const label = html`<p class="label">${icon('target')}Objectifs
      ${month || year ? html`<button class="more link" @click=${() => (this.editGoals = !this.editGoals)}>${this.editGoals ? 'Annuler' : 'Modifier'}</button>` : nothing}</p>`;
    if (this.editGoals || (!month && !year)) {
      return html`<article class="card goals">
        ${label}
        <form class="g-form" @submit=${this.saveGoals}>
          ${!month && !year ? html`<p class="hint">Fixe-toi des kilomètres à parcourir : une jauge suivra ton avance.</p>` : nothing}
          <label><span>Par mois</span><input name="month" inputmode="decimal" placeholder="ex. 150" .value=${month ? String(month) : ''} /><small>km</small></label>
          <label><span>Par an</span><input name="year" inputmode="decimal" placeholder="ex. 1500" .value=${year ? String(year) : ''} /><small>km</small></label>
          <button class="btn primary" type="submit">Enregistrer</button>
        </form>
      </article>`;
    }
    const totals = totalsByDay(distanceTrackers(this.trackers));
    const p = periods(today);
    const monthName = cap(new Date(`${today}T12:00:00`).toLocaleDateString('fr-FR', { month: 'long' }));
    return html`<article class="card goals">
      ${label}
      <div class="g-list">
        ${month ? this.goalRow(monthName, goalProgress(totals, month, p.month.from, p.month.to, today)) : nothing}
        ${year ? this.goalRow(today.slice(0, 4), goalProgress(totals, year, p.year.from, p.year.to, today)) : nothing}
      </div>
    </article>`;
  }

  private renderNoteStats() {
    const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
    const edited = this.notes.filter((n) => n.modified >= weekAgo).length;
    const open = this.tasks.filter((t) => !t.done).length;
    const done = this.tasks.filter((t) => t.done).length;
    const stat = (value: string, label: string, sub?: string) =>
      html`<div class="stat"><b>${value}</b><span>${label}</span>${sub ? html`<small>${sub}</small>` : nothing}</div>`;
    return html`
      <article class="card stats">
        <p class="label">${icon('file')}Notes</p>
        <div class="stat-grid">
          ${stat(fmt(this.notes.length, 0), this.notes.length > 1 ? 'notes' : 'note')}
          ${stat(fmt(edited, 0), 'modifiées', 'ces 7 jours')}
          ${stat(this.words >= 10000 ? `${fmt(this.words / 1000, 1)} k` : fmt(this.words, 0), 'mots écrits')}
          ${stat(fmt(open, 0), 'tâches ouvertes', done ? `${fmt(done, 0)} faites` : undefined)}
        </div>
      </article>`;
  }

  private renderRecent() {
    const notes = this.notes.slice(0, RECENT);
    return html`
      <article class="card recent">
        <p class="label">${icon('compose')}Reprendre</p>
        ${notes.length
          ? html`<ul>${notes.map((n) => {
              const ex = this.excerpt(n.id);
              return html`<li><button @click=${() => this.emit('open-note', n.id)}>
                <span class="n-icon">${this.noteIcon(n.id)}</span>
                <span class="n-text"><span class="n-title">${title(n.name)}</span>${ex ? html`<span class="n-ex">${ex}</span>` : nothing}</span>
                <span class="n-time">${relativeTime(n.modified)}</span>
                <span class="n-go">${icon('arrow-up-right')}</span>
              </button></li>`;
            })}</ul>`
          : html`<p class="hint">Aucune note pour l’instant. <button class="link" @click=${() => this.emit('new-note')}>Écrire la première</button></p>`}
      </article>`;
  }

  private renderTasks(today: string) {
    const due = this.todayTasks;
    return html`
      <article class="card tasks">
        <p class="label">${icon('sun')}Aujourd’hui
          ${due.length ? html`<button class="link more" @click=${() => this.emit('show-view', 'today')}>Tout voir</button>` : nothing}</p>
        ${due.length
          ? html`<ul>${due.slice(0, TASKS).map((t) => html`<li>
              <button class="check" role="checkbox" aria-checked=${live('false')} aria-label=${t.text}
                @click=${() => this.emit('toggle', { task: t, done: true })}></button>
              <button class="t-text" @click=${() => this.emit('open-note', t.noteId)}>
                <span>${t.text}</span>
                <small>${t.date! < today ? html`<em>En retard · ${shortDay(t.date!)}</em> · ` : t.time ? `${t.time} · ` : ''}${title(t.noteName)}</small>
              </button>
            </li>`)}</ul>
            ${due.length > TASKS ? html`<p class="hint">et ${due.length - TASKS} autres…</p>` : nothing}`
          : html`<div class="calm">${icon('check')}<p>Rien de prévu.<br /><span class="muted">Profite, ou ajoute <code>@${today}</code> à une tâche.</span></p></div>`}
      </article>`;
  }

  /** One square per day over six months, darker with more kilometers. */
  private renderHeatmap(trackers: Tracker[], today: string, km: ReturnType<typeof distanceSummary>) {
    const totals = totalsByDay(trackers);
    return html`
      <article class="card heat">
        <p class="label">${icon('flame')}Régularité
          <span class="h-sum">${plural(km.activeDays30, 'jour actif', 'jours actifs')} sur 30 · ${fmt(totals.size ? [...totals.values()].reduce((a, b) => a + b, 0) : 0, 0)} km au total</span></p>
        ${this.heatGrid(totals, today, HEAT_WEEKS.wide, 'wide')}
        ${this.heatGrid(totals, today, HEAT_WEEKS.narrow, 'narrow')}
        <div class="legend">
          <span class="read">${this.hoverDay ? html`<b>${fmt(this.hoverDay.total)} km</b> · ${cap(longDay(new Date(`${this.hoverDay.date}T12:00:00`)))}` : html`&nbsp;`}</span>
          <span class="scale">Moins ${[0, 1, 2, 3, 4].map((l) => html`<i class="cell l${l}"></i>`)} Plus</span>
        </div>
      </article>`;
  }

  private heatGrid(totals: Map<string, number>, today: string, weeks: number, cls: string) {
    const grid = heatmap(totals, today, weeks);
    const max = Math.max(...grid.flat().map((c) => c?.total ?? 0), 1);
    const level = (v: number) => (v <= 0 ? 0 : Math.min(4, Math.ceil((v / max) * 4)));
    const C = 12, G = 3, L = 18, T = 16;
    const W = L + weeks * (C + G) - G, H = T + 7 * (C + G) - G;
    let lastMonth = '';
    return html`<svg class=${cls} viewBox="0 0 ${W} ${H}" role="img" aria-label="Kilomètres par jour sur ${weeks} semaines" @mouseleave=${() => (this.hoverDay = undefined)}>
          ${['L', '', 'M', '', 'V', '', 'D'].map((d, i) => svg`<text class="dow" x="0" y=${T + i * (C + G) + C - 2}>${d}</text>`)}
          ${grid.map((week, w) => {
            const month = week[0]!.date.slice(0, 7);
            const label = month !== lastMonth && week[0]!.date.slice(8) <= '07'
              ? svg`<text class="month" x=${L + w * (C + G)} y="10">${new Date(`${month}-15`).toLocaleDateString('fr-FR', { month: 'short' })}</text>`
              : '';
            lastMonth = month;
            return svg`${label}${week.map((c, d) => c
              ? svg`<rect class="cell l${level(c.total)} ${c.date === today ? 'today' : ''}" x=${L + w * (C + G)} y=${T + d * (C + G)} width=${C} height=${C} rx="3"
                  @mouseenter=${() => (this.hoverDay = c)} @click=${() => (this.hoverDay = c)}><title>${shortDay(c.date)} : ${fmt(c.total)} km</title></rect>`
              : '')}`;
          })}
        </svg>`;
  }

  render() {
    const today = isoDay();
    const trackers = distanceTrackers(this.trackers);
    const km = trackers.length ? distanceSummary(trackers, today, WEEKS) : undefined;
    return html`
      ${this.renderHead(today, km)}
      <div class="grid">
        ${this.renderDistance(km)}
        ${this.renderGoals(today)}
        ${this.renderRecent()}
        ${this.renderTasks(today)}
        ${this.renderNoteStats()}
        ${km ? this.renderHeatmap(trackers, today, km) : nothing}
      </div>`;
  }

  static styles = [base, css`
    :host { display: block; container-type: inline-size; font-variant-numeric: tabular-nums; }

    /* Header: an editorial masthead. */
    .head { display: flex; align-items: flex-end; justify-content: space-between; gap: 1rem 2rem; flex-wrap: wrap; margin: 2.25rem 0 1.5rem; }
    .eyebrow { margin: 0 0 .5rem; font-size: .72rem; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; color: var(--accent); }
    h1 { margin: 0; font-size: clamp(2.2rem, 6cqi, 3.1rem); font-weight: 750; letter-spacing: -.035em; line-height: 1; }
    .summary { margin: .7rem 0 0; color: var(--text-2); font-size: 1rem; max-width: 64ch; }
    .head-actions { display: flex; gap: .5rem; flex-wrap: wrap; }

    /* Bento grid */
    .grid { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 12px; }
    .card { min-width: 0; padding: 16px 18px 18px; border-radius: var(--radius-lg); background: var(--bg-elev); box-shadow: inset 0 1px 0 var(--highlight), var(--shadow-sm); }
    .distance { grid-column: span 4; }
    .stats { grid-column: span 2; }
    .recent { grid-column: span 4; }
    .tasks { grid-column: span 2; }
    .heat { grid-column: span 4; }
    .goals { grid-column: span 2; display: flex; flex-direction: column; }
    .label { display: flex; align-items: center; gap: .45rem; margin: 0 0 .9rem; font-size: .75rem; font-weight: 600; letter-spacing: .02em; color: var(--muted); }
    .label .icon { width: 14px; height: 14px; }
    .label .more, .label .h-sum { margin-left: auto; font-weight: 500; letter-spacing: 0; }
    .label .h-sum { color: var(--muted); }
    .hint { margin: 0; color: var(--muted); font-size: .88rem; line-height: 1.5; }

    /* Distance */
    .distance { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 1.25rem 2rem; }
    .distance.empty { display: flex; flex-direction: column; gap: .75rem; }
    .distance.empty .label, .distance.empty .big { margin: 0; }
    .big { margin: 0; font-size: 3.4rem; font-weight: 700; letter-spacing: -.045em; line-height: .95; }
    .big small { margin-left: .3rem; font-size: 1.1rem; font-weight: 600; letter-spacing: 0; color: var(--muted); }
    .delta { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; margin: .8rem 0 0; font-size: .82rem; }
    .chip { display: inline-flex; align-items: center; gap: .25rem; padding: .1rem .45rem; border-radius: 999px; font-weight: 600; }
    .chip .icon { width: 13px; height: 13px; }
    .chip.up { color: var(--success); background: color-mix(in srgb, var(--success) 13%, transparent); }
    .chip.down { color: var(--wine); background: color-mix(in srgb, var(--wine) 12%, transparent); }
    .sports { list-style: none; margin: 1.1rem 0 0; padding: 0; display: grid; gap: 2px; }
    .sports button { display: grid; grid-template-columns: minmax(0, max-content) minmax(3rem, 1fr) auto; align-items: center; gap: .75rem; width: 100%; padding: .3rem .4rem; margin: 0 -.4rem; border: 0; border-radius: var(--radius); background: none; cursor: pointer; text-align: left; font-size: .85rem; }
    .sports button:hover { background: var(--hover); }
    .s-name { display: flex; align-items: center; gap: .45rem; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .s-name i { width: 8px; height: 8px; border-radius: 2px; flex: none; background: color-mix(in srgb, var(--accent) var(--o), transparent); }
    .s-bar { height: 4px; border-radius: 2px; background: var(--hover); overflow: hidden; }
    .s-bar span { display: block; height: 100%; border-radius: 2px; background: color-mix(in srgb, var(--accent) var(--o), transparent); }
    .sports b { font-weight: 600; white-space: nowrap; }
    .d-side { display: flex; flex-direction: column; justify-content: space-between; gap: 1rem; min-width: 0; }
    .weeks svg { display: block; width: 100%; height: 96px; overflow: visible; }
    .wbar { fill: color-mix(in srgb, var(--accent) 28%, transparent); transition: fill var(--fast) var(--ease); }
    .wbar.zero { fill: var(--line-strong); }
    .wbar.now { fill: var(--accent); }
    .wbar.on:not(.now) { fill: color-mix(in srgb, var(--accent) 55%, transparent); }
    .avg { stroke: var(--muted); stroke-width: 1; stroke-dasharray: 3 4; vector-effect: non-scaling-stroke; opacity: .7; }
    .hit { fill: transparent; }
    .axis, .legend { display: flex; justify-content: space-between; gap: .5rem; margin-top: .45rem; font-size: .72rem; color: var(--muted); }
    .read b { color: var(--text); font-weight: 600; }
    .totals { display: grid; grid-template-columns: repeat(3, 1fr); margin: 0; border-top: 1px solid var(--line); padding-top: .8rem; }
    .totals div + div { padding-left: .9rem; border-left: 1px solid var(--line); }
    .totals dt { font-size: .72rem; color: var(--muted); }
    .totals dd { white-space: nowrap; margin: .15rem 0 0; font-size: 1.35rem; font-weight: 650; letter-spacing: -.02em; }
    .totals small, .stat small { font-size: .75rem; font-weight: 500; color: var(--muted); letter-spacing: 0; }

    /* Goals */
    .label .link { border: 0; background: none; padding: 0; font: inherit; color: var(--accent); cursor: pointer; }
    .g-list { flex: 1; display: flex; flex-direction: column; justify-content: space-around; gap: 1rem; }
    .goal { display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: center; gap: .9rem; }
    .goal + .goal { padding-top: 1rem; border-top: 1px solid var(--line); }
    .gauge { display: block; width: 100%; overflow: visible; }
    .g-track, .g-fill { fill: none; stroke-width: 10; stroke-linecap: round; }
    .g-track { stroke: var(--hover); }
    .g-fill { stroke: var(--accent); transition: stroke-dasharray 400ms var(--ease); }
    .g-fill.reached { stroke: var(--success); }
    .g-pace { stroke: var(--text); stroke-width: 1.6; stroke-linecap: round; opacity: .55; }
    .g-pct { text-anchor: middle; font: 700 21px var(--font); letter-spacing: -.04em; fill: var(--text); }
    .g-pct tspan { font-size: 11px; font-weight: 600; fill: var(--muted); }
    .g-text { display: flex; flex-direction: column; gap: .15rem; min-width: 0; }
    .g-name { font-size: .72rem; font-weight: 600; color: var(--muted); }
    .g-km { font-size: .85rem; color: var(--text-2); white-space: nowrap; }
    .g-km b { font-size: 1.35rem; font-weight: 650; letter-spacing: -.02em; color: var(--text); }
    .g-status { display: flex; flex-wrap: wrap; align-items: center; gap: .2rem .45rem; margin-top: .25rem; font-size: .75rem; }
    .g-status .muted { color: var(--muted); }
    .g-form { display: flex; flex-direction: column; gap: .6rem; }
    .g-form label { display: grid; grid-template-columns: 5rem minmax(0, 1fr) auto; align-items: center; gap: .5rem; font-size: .85rem; color: var(--text-2); }
    .g-form input { min-width: 0; height: 32px; padding: 0 10px; border: 0; border-radius: var(--radius); background: var(--bg); box-shadow: inset 0 0 0 1px var(--line-strong); }
    .g-form input:focus { outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent); outline-offset: 0; }
    .g-form small { color: var(--muted); }
    .g-form .btn { align-self: flex-start; margin-top: .2rem; }

    /* Note stats */
    .stats { display: flex; flex-direction: column; }
    .stat-grid { flex: 1; display: grid; grid-template-columns: 1fr 1fr; gap: 1px; background: var(--line); border-radius: var(--radius); overflow: hidden; }
    .stat { display: flex; flex-direction: column; gap: .1rem; padding: .8rem .2rem .7rem; background: var(--bg-elev); }
    .stat:nth-child(odd) { padding-right: .8rem; }
    .stat:nth-child(even) { padding-left: .9rem; }
    .stat b { font-size: 1.9rem; font-weight: 700; letter-spacing: -.035em; line-height: 1.05; }
    .stat span { font-size: .8rem; color: var(--text-2); }

    /* Recent notes */
    .recent ul, .tasks ul { list-style: none; margin: 0 -.5rem; padding: 0; }
    .recent button { display: grid; grid-template-columns: 20px minmax(0, 1fr) auto 16px; align-items: center; gap: .7rem; width: 100%; padding: .55rem .5rem; border: 0; border-radius: var(--radius); background: none; text-align: left; cursor: pointer; }
    .recent li + li button { box-shadow: 0 -1px 0 var(--line); }
    .recent button:hover, .recent li:hover + li button { box-shadow: none; }
    .recent button:hover { background: var(--hover); }
    .n-icon { display: grid; place-items: center; color: var(--muted); }
    .n-icon .emoji { font-size: 15px; line-height: 1; }
    .n-icon .glyph { color: hsl(var(--hue) 55% 50%); }
    .n-text { display: flex; flex-direction: column; min-width: 0; }
    .n-title, .n-ex { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .n-title { font-weight: 550; }
    .n-ex { font-size: .8rem; color: var(--muted); margin-top: 1px; }
    .n-time { font-size: .75rem; color: var(--muted); white-space: nowrap; }
    .n-go { color: var(--muted); opacity: 0; transition: opacity var(--fast) var(--ease); }
    .recent button:hover .n-go, .recent button:focus-visible .n-go { opacity: 1; color: var(--accent); }

    /* Today's tasks */
    .tasks li { display: flex; align-items: flex-start; gap: .6rem; padding: .45rem .5rem; border-radius: var(--radius); }
    .tasks li:hover { background: var(--hover); }
    .check { flex: none; width: 16px; height: 16px; margin-top: 2px; padding: 0; border: 1.5px solid color-mix(in srgb, var(--muted) 80%, transparent); border-radius: 50%; background: none; cursor: pointer; transition: border-color var(--fast) var(--ease), background var(--fast) var(--ease); }
    .check:hover { border-color: var(--accent); background: var(--accent-soft); }
    .t-text { display: flex; flex-direction: column; min-width: 0; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; }
    .t-text span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
    .t-text small { font-size: .75rem; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 100%; }
    .t-text em { font-style: normal; color: var(--danger); }
    .calm { display: flex; gap: .75rem; align-items: flex-start; color: var(--text-2); }
    .calm .icon { width: 28px; height: 28px; padding: 6px; border-radius: 50%; background: var(--accent-soft); color: var(--accent); flex: none; }
    .calm p { margin: 0; font-size: .88rem; line-height: 1.5; }

    /* Heatmap */
    .heat svg { display: block; width: 100%; height: auto; }
    .dow, .month { fill: var(--muted); font-size: 9px; font-family: var(--font); }
    .cell { fill: var(--hover); }
    i.cell { display: inline-block; width: 10px; height: 10px; border-radius: 2px; background: var(--hover); vertical-align: -1px; }
    .cell.l1 { fill: color-mix(in srgb, var(--accent) 25%, transparent); background: color-mix(in srgb, var(--accent) 25%, transparent); }
    .cell.l2 { fill: color-mix(in srgb, var(--accent) 50%, transparent); background: color-mix(in srgb, var(--accent) 50%, transparent); }
    .cell.l3 { fill: color-mix(in srgb, var(--accent) 75%, transparent); background: color-mix(in srgb, var(--accent) 75%, transparent); }
    .cell.l4 { fill: var(--accent); background: var(--accent); }
    rect.cell.today { stroke: var(--text); stroke-width: 1.2; }
    .scale { display: inline-flex; align-items: center; gap: 3px; }
    .heat svg.narrow { display: none; }

    @container (max-width: 760px) {
      .grid { grid-template-columns: minmax(0, 1fr); }
      .card { grid-column: auto; }
      .distance { grid-template-columns: minmax(0, 1fr); }
      .heat svg.wide { display: none; }
      .heat svg.narrow { display: block; }
      .label .h-sum { display: none; }
    }
  `];
}
customElements.define('home-view', HomeView);
