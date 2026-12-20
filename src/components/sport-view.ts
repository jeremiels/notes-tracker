import { LitElement, css, html, svg } from 'lit';
import { base } from '../ui/base';
import { repeat } from 'lit/directives/repeat.js';
import { title } from '../storage/types';
import { isoDay } from '../tasks/parse';
import { daily, type Entry, type Tracker } from '../sport/tracker';
import { describe, parseFit, sportLabel, valueFor, type Activity } from '../sport/fit';
import { preferredSource, readHealthConnect, stepSources, type StepSource } from '../sport/health-connect';

/** A steps tracker: unit `pas` or `steps`. */
export const isSteps = (t: Tracker) => /^\s*(pas|steps?)\s*$/i.test(t.unit);

interface Pending {
  id: string;
  activity: Activity;
  trackerId?: string;
  value?: number;
}

const DAYS = 30;
const fmt = (n: number) => n.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
const short = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });

/**
 * Sport trackers overview. Fires:
 *  - `add-entry` { tracker, entry }
 *  - `new-tracker` { name, unit, goal? }
 *  - `open-note` noteId
 *  - `import-steps` { trackerId?, entries } (no trackerId: create a « Pas » tracker)
 */
export class SportView extends LitElement {
  static properties = {
    trackers: { attribute: false },
    creating: { state: true },
    hover: { state: true },
    pending: { state: true },
    importError: { state: true },
    steps: { state: true },
    reading: { state: true },
  };
  /** A Health Connect export being imported: its step sources and the user's picks. */
  declare steps?: { sources: StepSource[]; pkg: string; trackerId: string };
  declare reading: boolean;
  declare trackers: Tracker[];
  declare creating: boolean;
  declare hover?: { id: string; i: number };
  declare pending: Pending[];
  declare importError: string;

  constructor() {
    super();
    this.trackers = [];
    this.creating = false;
    this.pending = [];
    this.importError = '';
    this.reading = false;
  }

  private async importHealthConnect(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.importError = '';
    this.reading = true;
    try {
      const sources = stepSources(await readHealthConnect(file));
      const first = preferredSource(sources);
      if (!first) throw new Error('Aucun pas dans cet export.');
      this.steps = { sources, pkg: first.pkg, trackerId: this.trackers.find(isSteps)?.noteId ?? '' };
    } catch (err) {
      this.importError = `${file.name} : ${err instanceof Error ? err.message : err}`;
    } finally {
      this.reading = false;
    }
  }

  private confirmSteps() {
    const s = this.steps;
    const source = s?.sources.find((x) => x.pkg === s.pkg);
    if (!s || !source) return;
    const entries: Entry[] = [...source.days].map(([date, value]) => ({ date, value, comment: `Health Connect · ${source.label}` }));
    this.emit('import-steps', { trackerId: s.trackerId || undefined, entries });
    this.steps = undefined;
  }

  /** The Health Connect import: which app's steps to keep (several apps can count the same walk) and where. */
  private stepsCard() {
    const s = this.steps!;
    const source = s.sources.find((x) => x.pkg === s.pkg)!;
    const days = [...source.days.keys()].sort();
    const steppers = this.trackers.filter(isSteps);
    return html` <form
      class="import steps"
      @submit=${(e: SubmitEvent) => {
        e.preventDefault();
        this.confirmSteps();
      }}
    >
      <div class="what"><b>Pas Health Connect</b> · choisis l'app qui compte tes pas</div>
      <div class="sources" role="radiogroup" aria-label="Source des pas">
        ${s.sources.map(
          (x) =>
            html`<label class="source ${x.pkg === s.pkg ? 'on' : ''}">
              <input type="radio" name="source" .checked=${x.pkg === s.pkg} @change=${() => (this.steps = { ...s, pkg: x.pkg })} />
              <b>${x.label}</b><small>${fmt(Math.round(x.total / Math.max(x.days.size, 1)))} pas/j en moyenne · ${x.days.size} j</small>
            </label>`,
        )}
      </div>
      <span class="range">${days.length ? `Du ${short(days[0])} au ${short(days[days.length - 1])}` : ''}</span>
      <select aria-label="Suivi" @change=${(e: Event) => (this.steps = { ...s, trackerId: (e.target as HTMLSelectElement).value })}>
        ${steppers.map((t) => html`<option value=${t.noteId} ?selected=${t.noteId === s.trackerId}>${title(t.noteName)}</option>`)}
        <option value="" ?selected=${!s.trackerId}>Nouveau suivi « Pas »</option>
      </select>
      <button>Importer ${days.length} jours</button>
      <button type="button" class="link" @click=${() => (this.steps = undefined)}>Annuler</button>
    </form>`;
  }

  /** Best tracker for an activity: same name as the sport, else the first whose unit fits. */
  private guess(a: Activity): Pick<Pending, 'trackerId' | 'value'> {
    const label = sportLabel(a.sport).toLowerCase();
    const fits = this.trackers.filter((t) => valueFor(a, t.unit) !== undefined);
    const t = fits.find((t) => t.noteName.toLowerCase().startsWith(label)) ?? fits[0];
    return t ? { trackerId: t.noteId, value: valueFor(a, t.unit) } : {};
  }

  private async importFiles(e: Event) {
    const input = e.target as HTMLInputElement;
    await this.importFileList([...(input.files ?? [])]);
    input.value = '';
  }

  /** Adds activities from FIT files to the import list (file picker or share target). */
  async importFileList(files: File[]) {
    this.importError = '';
    const added: Pending[] = [];
    for (const file of files) {
      try {
        for (const activity of await parseFit(await file.arrayBuffer())) {
          added.push({ id: crypto.randomUUID(), activity, ...this.guess(activity) });
        }
      } catch (err) {
        this.importError = `${file.name} : ${err instanceof Error ? err.message : err}`;
      }
    }
    this.pending = [...this.pending, ...added];
  }

  private setPendingTracker(p: Pending, trackerId: string) {
    const t = this.trackers.find((t) => t.noteId === trackerId);
    this.pending = this.pending.map((x) => (x.id === p.id ? { ...x, trackerId, value: t && valueFor(p.activity, t.unit) } : x));
  }

  private confirm(p: Pending, form: HTMLFormElement) {
    const tracker = this.trackers.find((t) => t.noteId === p.trackerId);
    const value = Number(String(new FormData(form).get('value')).replace(',', '.'));
    if (!tracker || !Number.isFinite(value)) return;
    const entry: Entry = { date: p.activity.date, value, comment: `Suunto · ${describe(p.activity)}` };
    this.emit('add-entry', { tracker, entry });
    this.pending = this.pending.filter((x) => x.id !== p.id);
  }

  private importCard(p: Pending) {
    const tracker = this.trackers.find((t) => t.noteId === p.trackerId);
    return html`
      <form
        class="import"
        @submit=${(e: SubmitEvent) => {
          e.preventDefault();
          this.confirm(p, e.target as HTMLFormElement);
        }}
      >
        <div class="what"><b>${p.activity.date}</b> ${describe(p.activity)}</div>
        <select aria-label="Suivi" @change=${(e: Event) => this.setPendingTracker(p, (e.target as HTMLSelectElement).value)}>
          <option value="" ?selected=${!p.trackerId}>Choisir un suivi…</option>
          ${this.trackers.map((t) => html`<option value=${t.noteId} ?selected=${t.noteId === p.trackerId}>${title(t.noteName)} (${t.unit})</option>`)}
        </select>
        <input
          name="value"
          inputmode="decimal"
          .value=${p.value === undefined ? '' : String(p.value).replace('.', ',')}
          placeholder=${tracker?.unit ?? 'valeur'}
          aria-label="Valeur"
          required
        />
        <button ?disabled=${!tracker}>Ajouter</button>
        <button type="button" class="link" @click=${() => (this.pending = this.pending.filter((x) => x.id !== p.id))}>Ignorer</button>
      </form>
    `;
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private submitEntry(e: SubmitEvent, tracker: Tracker) {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const data = new FormData(form);
    const value = Number(String(data.get('value')).replace(',', '.'));
    if (!Number.isFinite(value) || String(data.get('value')).trim() === '') return;
    const entry: Entry = { date: String(data.get('date')) || isoDay(), value, comment: String(data.get('comment')).trim() };
    this.emit('add-entry', { tracker, entry });
    form.reset();
    (form.elements.namedItem('date') as HTMLInputElement).value = isoDay();
  }

  private submitTracker(e: SubmitEvent) {
    e.preventDefault();
    const data = new FormData(e.target as HTMLFormElement);
    const name = String(data.get('name')).trim();
    const unit = String(data.get('unit')).trim();
    const goal = Number(String(data.get('goal')).replace(',', '.')) || undefined;
    if (!name || !unit) return;
    this.emit('new-tracker', { name, unit, goal });
    this.creating = false;
  }

  /** 30-day bars, one hue, dashed goal line, hover tooltip per day. */
  private chart(t: Tracker, days: { date: string; total: number }[]) {
    const W = 300,
      H = 80,
      gap = 2;
    const max = Math.max(t.goal ?? 0, ...days.map((d) => d.total), 1);
    const bw = W / days.length;
    const y = (v: number) => H - (v / max) * H;
    const hovered = this.hover?.id === t.noteId ? days[this.hover.i] : undefined;
    return html`
      <div class="chart">
        <svg
          viewBox="0 0 ${W} ${H}"
          preserveAspectRatio="none"
          role="img"
          aria-label="Total par jour sur ${DAYS} jours"
          @mouseleave=${() => (this.hover = undefined)}
        >
          ${days.map((d, i) => {
            const h = H - y(d.total);
            const x = i * bw + gap / 2;
            return svg`
              ${
                h > 0
                  ? svg`<path class=${this.hover?.id === t.noteId && this.hover.i === i ? 'bar on' : 'bar'}
                    d="M${x},${H} v${-Math.max(h - 4, 0)} q0,-${Math.min(4, h)} ${Math.min(4, (bw - gap) / 2)},-${Math.min(4, h)}
                       h${bw - gap - 2 * Math.min(4, (bw - gap) / 2)} q${Math.min(4, (bw - gap) / 2)},0 ${Math.min(4, (bw - gap) / 2)},${Math.min(4, h)}
                       v${Math.max(h - 4, 0)} z" />`
                  : ''
              }
              <rect class="hit" x=${i * bw} y="0" width=${bw} height=${H}
                @mouseenter=${() => (this.hover = { id: t.noteId, i })}
                @click=${() => (this.hover = { id: t.noteId, i })} />`;
          })}
          ${t.goal ? svg`<line class="goal" x1="0" x2=${W} y1=${y(t.goal)} y2=${y(t.goal)} />` : ''}
        </svg>
        <div class="axis">
          <span>${short(days[0].date)}</span
          ><span>${hovered ? html`<b>${short(hovered.date)} : ${fmt(hovered.total)} ${t.unit}</b>` : ''}</span><span>Aujourd'hui</span>
        </div>
      </div>
    `;
  }

  private card(t: Tracker) {
    const today = isoDay();
    const days = daily(t, today, DAYS);
    const todayTotal = days[days.length - 1].total;
    const week = days.slice(-7).reduce((s, d) => s + d.total, 0);
    const month = days.reduce((s, d) => s + d.total, 0);
    const pct = t.goal ? Math.min(100, (todayTotal / t.goal) * 100) : 0;
    return html`
      <article>
        <header>
          <button class="name" @click=${() => this.emit('open-note', t.noteId)}>${title(t.noteName)}</button>
          <span class="today"><b>${fmt(todayTotal)}</b>${t.goal ? ` / ${fmt(t.goal)}` : ''} ${t.unit} aujourd'hui</span>
        </header>
        ${t.goal ? html`<div class="progress" role="progressbar" aria-valuenow=${Math.round(pct)} aria-valuemin="0" aria-valuemax="100"><div style="width:${pct}%"></div></div>` : ''}
        ${this.chart(t, days)}
        <p class="stats">7 jours : <b>${fmt(week)}</b> ${t.unit} · 30 jours : <b>${fmt(month)}</b> ${t.unit}</p>
        <form @submit=${(e: SubmitEvent) => this.submitEntry(e, t)}>
          <input name="value" inputmode="decimal" placeholder=${t.unit} aria-label="Valeur" required />
          <input name="comment" placeholder="Commentaire" aria-label="Commentaire" />
          <input name="date" type="date" .value=${today} aria-label="Date" />
          <button>Ajouter</button>
        </form>
        <button class="link doc" @click=${() => this.emit('open-note', t.noteId)}>Modifier le document brut</button>
      </article>
    `;
  }

  render() {
    return html`
      <div class="head">
        <h1>Sport</h1>
        <span class="actions">
          <label class="link">Importer .fit<input type="file" accept=".fit" multiple hidden @change=${this.importFiles} /></label>
          <label
            class="link"
            title="Export de Health Connect (Paramètres › Health Connect › Gérer les données › Sauvegarde et restauration)"
            >${this.reading ? 'Lecture…' : 'Pas Health Connect'}<input
              type="file"
              accept=".zip,.db"
              hidden
              ?disabled=${this.reading}
              @change=${this.importHealthConnect}
          /></label>
          <button class="link" @click=${() => (this.creating = !this.creating)}>${this.creating ? 'Annuler' : '＋ Nouveau suivi'}</button>
        </span>
      </div>
      ${this.importError ? html`<p class="error" role="alert">${this.importError}</p>` : ''}
      ${
        this.pending.length || this.steps
          ? html`<section class="imports">
              <h2>À importer</h2>
              ${this.steps ? this.stepsCard() : ''}
              ${repeat(
                this.pending,
                (p) => p.id,
                (p) => this.importCard(p),
              )}
            </section>`
          : ''
      }
      ${
        this.creating
          ? html`<form class="new" @submit=${this.submitTracker}>
              <input name="name" placeholder="Nom (ex. Pompes)" required aria-label="Nom" />
              <input name="unit" placeholder="Unité (ex. reps, km, min)" required aria-label="Unité" />
              <input name="goal" inputmode="decimal" placeholder="Objectif par jour (optionnel)" aria-label="Objectif" />
              <button>Créer</button>
              ${
                this.trackers.some(isSteps)
                  ? ''
                  : html`<button
                      type="button"
                      class="link"
                      @click=${() => {
                        this.emit('new-tracker', { name: 'Pas', unit: 'pas', goal: 10000 });
                        this.creating = false;
                      }}
                    >
                      Suivi des pas (10 000/j)
                    </button>`
              }
            </form>`
          : ''
      }
      ${
        this.trackers.length
          ? repeat(
              this.trackers,
              (t) => t.noteId,
              (t) => this.card(t),
            )
          : html`<p class="muted">Aucun suivi. Crée‑en un, ou ajoute une ligne <code>suivi:: km</code> dans une note.</p>`
      }
    `;
  }

  static styles = [
    base,
    css`
      .head {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
      }
      h1 {
        font-size: 1.75rem;
        font-weight: 700;
        letter-spacing: -0.02em;
        margin: 2rem 0 1.25rem;
      }
      article {
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
        padding: 0.9rem 1rem;
        margin-bottom: 1rem;
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
      }
      header {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 0.5rem;
        flex-wrap: wrap;
      }
      .name {
        border: 0;
        background: none;
        padding: 0;
        font: inherit;
        font-weight: 600;
        font-size: 1.1rem;
        color: inherit;
        cursor: pointer;
      }
      .today {
        color: var(--muted);
        font-size: 0.9rem;
      }
      .today b {
        color: var(--text);
        font-size: 1.1rem;
      }
      .progress {
        height: 6px;
        background: var(--hover);
        border-radius: 3px;
        overflow: hidden;
      }
      .progress div {
        height: 100%;
        background: linear-gradient(90deg, var(--accent), color-mix(in srgb, var(--accent) 60%, white));
        border-radius: 3px;
        box-shadow: 0 0 8px color-mix(in srgb, var(--accent) 50%, transparent);
      }
      .chart svg {
        width: 100%;
        height: 80px;
        display: block;
      }
      .bar {
        fill: var(--accent);
        opacity: 0.85;
      }
      .bar.on {
        opacity: 1;
      }
      .hit {
        fill: transparent;
        cursor: default;
      }
      .goal {
        stroke: var(--muted);
        stroke-dasharray: 4 4;
        stroke-width: 1;
        vector-effect: non-scaling-stroke;
      }
      .axis {
        display: flex;
        justify-content: space-between;
        font-size: 0.75rem;
        color: var(--muted);
        margin-top: 0.2rem;
      }
      .axis b {
        color: var(--text);
        font-weight: 500;
      }
      .stats {
        margin: 0;
        font-size: 0.85rem;
        color: var(--muted);
      }
      .stats b {
        color: var(--text);
        font-weight: 500;
      }
      form {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
      }
      input {
        padding: 0.4rem 0.5rem;
        border: 1px solid var(--line-strong);
        border-radius: var(--radius);
        background: var(--bg-sunken);
        color: inherit;
        font: inherit;
        min-width: 0;
      }
      input[name='value'],
      input[name='goal'] {
        width: 6rem;
      }
      input[name='comment'],
      input[name='name'],
      input[name='unit'] {
        flex: 1;
      }
      form button {
        padding: 0.4rem 0.8rem;
        border: 0;
        border-radius: var(--radius);
        background: var(--accent);
        color: white;
        box-shadow:
          inset 0 1px 0 rgb(255 255 255 / 0.18),
          var(--accent-glow);
        font-weight: 500;
        font: inherit;
        cursor: pointer;
      }
      form.new {
        margin-bottom: 1rem;
      }
      .actions {
        display: flex;
        gap: 1rem;
      }
      .imports {
        border: 1px dashed var(--line);
        border-radius: 10px;
        padding: 0.75rem 1rem;
        margin-bottom: 1rem;
      }
      .imports h2 {
        font-size: 0.8rem;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--muted);
        margin: 0 0 0.5rem;
      }
      form.import {
        align-items: center;
        padding: 0.4rem 0;
      }
      form.import + form.import {
        box-shadow: 0 -1px 0 var(--line);
      }
      .what {
        flex: 1 1 100%;
        font-size: 0.9rem;
      }
      select {
        padding: 0.4rem 0.5rem;
        border: 1px solid var(--line-strong);
        border-radius: var(--radius);
        background: var(--bg-sunken);
        color: inherit;
        font: inherit;
      }
      form button:disabled {
        opacity: 0.5;
        cursor: default;
      }
      .error {
        color: var(--danger);
      }
      .link.doc {
        align-self: flex-start;
        padding: 0;
        font-size: 0.82rem;
        color: var(--muted);
      }
      .link.doc:hover {
        color: var(--accent);
      }
      .link {
        border: 0;
        background: none;
        color: var(--accent);
        cursor: pointer;
        font: inherit;
      }
      form.new .link {
        background: none;
        box-shadow: none;
        color: var(--accent);
      }
      .sources {
        flex: 1 1 100%;
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
      }
      .source {
        display: flex;
        align-items: baseline;
        gap: 0.45rem;
        padding: 0.4rem 0.7rem;
        border-radius: var(--radius);
        box-shadow: inset 0 0 0 1px var(--line-strong);
        cursor: pointer;
        font-size: 0.88rem;
      }
      .source.on {
        box-shadow: inset 0 0 0 1.5px var(--accent);
        background: var(--accent-softer);
      }
      .source input {
        margin: 0;
        accent-color: var(--accent);
        align-self: center;
      }
      .source small {
        color: var(--muted);
      }
      .range {
        flex: 1;
        font-size: 0.85rem;
        color: var(--muted);
      }
      form.import .link {
        background: none;
        box-shadow: none;
        color: var(--accent);
      }
    `,
  ];
}
customElements.define('sport-view', SportView);
