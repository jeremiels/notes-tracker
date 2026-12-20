import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { title } from '../storage/types';
import { isoDay } from '../tasks/parse';
import type { Task } from '../tasks/parse';
import { addDays, count, momentOf, range, shownWeek, weekTitle, whereText, type Program, type ProgramWeek } from '../programs/programs';

/** Next Monday (today when it is one), the usual first day of a programme. */
function nextMonday(today: string): string {
  const day = new Date(`${today}T12:00:00Z`).getUTCDay();
  return addDays(today, (8 - day) % 7);
}

/**
 * Programmes: plans over several weeks, one note each (`modele: programme`). Each programme shows
 * its phases as a strip of weeks, filled as steps get ticked, and the steps of the week picked
 * there (this week by default). Counts only, no judgment on the pace. Fires:
 *  - `toggle` { task, done } (a step)
 *  - `open-note` noteId
 *  - `new-program` { name, start, goal, pasted }
 *  - `set-start` { noteId, start }
 */
export class ProgramsView extends LitElement {
  static properties = { programs: { attribute: false }, creating: { state: true }, picked: { state: true } };
  declare programs: Program[];
  declare creating: boolean;
  /** Week picked in each programme's strip, by note id. */
  declare picked: Map<string, number>;

  constructor() {
    super();
    this.programs = [];
    this.creating = false;
    this.picked = new Map();
  }

  private emit(name: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private submit(e: SubmitEvent) {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const data = new FormData(form);
    const start = String(data.get('start') ?? '');
    if (!start) return;
    this.emit('new-program', {
      name: String(data.get('name') ?? '').trim(),
      start,
      goal: String(data.get('goal') ?? '').trim(),
      pasted: String(data.get('pasted') ?? ''),
    });
    form.reset();
    this.creating = false;
  }

  /** Reads a Markdown file into the plan field. */
  private pickFile = (e: Event) => {
    e.preventDefault();
    const input = Object.assign(document.createElement('input'), { type: 'file', accept: '.md,.markdown,.txt,text/markdown,text/plain' });
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      const area = this.renderRoot.querySelector<HTMLTextAreaElement>('textarea[name="pasted"]');
      if (!file || !area) return;
      area.value = await file.text();
      const name = this.renderRoot.querySelector<HTMLInputElement>('input[name="name"]');
      if (name && !name.value) name.value = file.name.replace(/\.(md|markdown|txt)$/i, '');
    });
    input.click();
  };

  private renderForm(today: string) {
    return html` <form class="new" @submit=${this.submit}>
      <label class="wide"
        ><span>Nom</span>
        <input class="field" name="name" placeholder="Prise de parole, Semi-marathon…" aria-label="Nom du programme" autofocus
      /></label>
      <label
        ><span>Début</span> <input class="field" name="start" type="date" required .value=${nextMonday(today)} aria-label="Premier jour"
      /></label>
      <label class="wide"
        ><span>Objectif</span> <input class="field" name="goal" placeholder="Ce que le programme doit permettre" aria-label="Objectif"
      /></label>
      <label class="full"
        ><span
          >Plan
          <small>facultatif, <button type="button" class="link" @click=${this.pickFile}>ou importer un fichier .md</button></small></span
        >
        <textarea
          class="field"
          name="pasted"
          rows="6"
          aria-label="Plan à coller"
          placeholder=${'Colle ici un plan déjà écrit, en Markdown : des titres « Phase 1 · … », « Semaine 1 » ou « S1 · … », et des cases à cocher en dessous.\nSans plan, le programme démarre avec quatre semaines vides à remplir.'}
        ></textarea>
      </label>
      <span class="actions">
        <button class="btn primary">Créer le programme</button>
        <button type="button" class="link" @click=${() => (this.creating = false)}>Annuler</button>
      </span>
    </form>`;
  }

  private renderStep(t: Task) {
    return html`<li class=${t.done ? 'done' : ''}>
      <button
        class="box ${t.done ? 'on' : ''}"
        aria-pressed=${t.done}
        aria-label=${t.text}
        @click=${() => this.emit('toggle', { task: t, done: !t.done })}
      >
        ${t.done ? icon('check') : nothing}
      </button>
      <span>${t.text}</span>
    </li>`;
  }

  /** Weeks grouped by phase: one cell per week, filled by the share of its steps ticked. */
  private renderStrip(p: Program, today: string, shown?: ProgramWeek) {
    const groups: { name?: string; weeks: ProgramWeek[] }[] = [];
    for (const w of p.weeks) {
      const name = w.phase !== undefined ? p.phases[w.phase]?.name : undefined;
      const last = groups.at(-1);
      if (last && last.name === name) last.weeks.push(w);
      else groups.push({ name, weeks: [w] });
    }
    const current = momentOf(p, today);
    const now = current.state === 'during' ? current.week?.n : undefined;
    return html`<div class="strip" role="list" aria-label="Semaines du programme">
      ${groups.map(
        (g) =>
          html`<div class="phase" role="listitem" style=${`flex: ${g.weeks.length}`}>
            <div class="cells">
              ${g.weeks.map((w) => {
                const c = count([w]);
                const share = c.total ? Math.round((c.done / c.total) * 100) : 0;
                return html`<button
                  class="cell ${w.n === shown?.n ? 'shown' : ''} ${w.n === now ? 'now' : ''} ${c.total && c.done === c.total ? 'full' : ''}"
                  style=${`--fill: ${share}%`}
                  title=${`${weekTitle(w)} : ${c.done} sur ${c.total}`}
                  aria-label=${`${weekTitle(w)}, ${c.done} sur ${c.total}`}
                  aria-pressed=${w.n === shown?.n}
                  @click=${() => (this.picked = new Map(this.picked).set(p.noteId, w.n))}
                >
                  <span>${w.n}</span>
                </button>`;
              })}
            </div>
            <small>${g.name ?? ''}</small>
          </div>`,
      )}
    </div>`;
  }

  private renderProgram(p: Program, today: string) {
    const all = count(p.weeks);
    const current = shownWeek(p, today);
    const pickedN = this.picked.get(p.noteId);
    const shown = p.weeks.find((w) => w.n === pickedN) ?? current ?? p.weeks[0];
    const phase = shown?.phase !== undefined ? p.phases[shown.phase] : undefined;
    const isCurrent = !!shown && shown.n === current?.n;
    const m = momentOf(p, today);
    const c = shown ? count([shown]) : undefined;
    return html`<article class="program ${m.state === 'after' ? 'over' : ''}">
      <header>
        <div class="head-text">
          <p class="eyebrow">${whereText(p, today)}</p>
          <h2>
            <button class="name" @click=${() => this.emit('open-note', p.noteId)} title="Ouvrir la note">${title(p.noteName)}</button>
          </h2>
          ${p.goal ? html`<p class="goal">${p.goal}</p>` : nothing}
        </div>
        <div class="totals">
          <b>${all.done}</b><span>/${all.total}</span>
          <small>${all.total > 1 ? 'étapes cochées' : 'étape cochée'}</small>
        </div>
      </header>
      ${
        p.start
          ? html`<p class="dates">${icon('calendar')}${range(p.start, p.end)}</p>`
          : html`<p class="dates no-start">
              ${icon('calendar')}Choisis le premier jour pour caler les semaines :
              <input
                class="field"
                type="date"
                aria-label="Premier jour"
                .value=${nextMonday(today)}
                @change=${(e: Event) => this.emit('set-start', { noteId: p.noteId, start: (e.target as HTMLInputElement).value })}
              />
            </p>`
      }
      ${
        p.weeks.length
          ? html`${this.renderStrip(p, today, shown)}
              <section class="week">
                <p class="week-head">
                  <b>${isCurrent ? (m.state === 'before' ? 'Pour commencer' : 'Cette semaine') : 'Semaine choisie'}</b>
                  <span>${weekTitle(shown!)}</span>
                  ${c?.total ? html`<span class="w-count">${c.done} sur ${c.total}</span>` : nothing}
                  ${
                    !isCurrent && current
                      ? html`<button
                          class="link back"
                          @click=${() => {
                            const next = new Map(this.picked);
                            next.delete(p.noteId);
                            this.picked = next;
                          }}
                        >
                          Revenir à cette semaine
                        </button>`
                      : nothing
                  }
                </p>
                ${phase?.goal ? html`<p class="phase-goal"><span>${phase.name}</span> ${phase.goal}</p>` : nothing}
                ${
                  shown!.items.length
                    ? html`<ul class="steps">
                        ${repeat(
                          shown!.items,
                          (t) => t.key,
                          (t) => this.renderStep(t),
                        )}
                      </ul>`
                    : html`<p class="hint">
                        Aucune case à cocher cette semaine-là.
                        <button class="link" @click=${() => this.emit('open-note', p.noteId)}>Ouvre la note</button> pour en ajouter sous «
                        Semaine ${shown!.n} ».
                      </p>`
                }
              </section>`
          : html`<p class="hint">
              Ce programme n’a pas encore de semaines. Dans la note, écris des titres « Semaine 1 », « Semaine 2 »… (ou « S1 · … ») avec des
              cases à cocher en dessous, et des titres « Phase 1 · … » pour les regrouper.
              <button class="link" @click=${() => this.emit('open-note', p.noteId)}>Ouvrir la note</button>
            </p>`
      }
    </article>`;
  }

  render() {
    const today = isoDay();
    const running = this.programs.filter((p) => momentOf(p, today).state !== 'after');
    const over = this.programs.filter((p) => momentOf(p, today).state === 'after');
    return html`
      <div class="bar">
        <h1 class="page-title">Programmes</h1>
        ${this.creating || !this.programs.length ? nothing : html`<button class="btn" @click=${() => (this.creating = true)}>${icon('plus')}Nouveau programme</button>`}
      </div>
      ${
        this.creating || !this.programs.length
          ? html`${this.programs.length ? nothing : html`<p class="intro">Un programme, c’est un plan sur plusieurs semaines, découpé en phases : préparer un talk, un semi-marathon, une certification. Chaque semaine a ses étapes à cocher, et l’accueil montre celles de la semaine en cours.</p>`}
            ${this.renderForm(today)}`
          : nothing
      }
      ${repeat(
        running,
        (p) => p.noteId,
        (p) => this.renderProgram(p, today),
      )}
      ${
        over.length
          ? html`<p class="section-label">Terminés</p>
              ${repeat(
                over,
                (p) => p.noteId,
                (p) => this.renderProgram(p, today),
              )}`
          : nothing
      }
    `;
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
        container-type: inline-size;
        font-variant-numeric: tabular-nums;
      }
      .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        flex-wrap: wrap;
      }
      .intro {
        margin: -0.5rem 0 1rem;
        color: var(--text-2);
        max-width: 62ch;
        line-height: 1.55;
      }

      .new {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
        gap: 0.75rem 1rem;
        margin: 0 0 1.5rem;
        padding: 1rem;
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
      }
      .new label {
        display: flex;
        flex-direction: column;
        gap: 0.3rem;
        min-width: 0;
      }
      .new label > span {
        font-size: 0.72rem;
        font-weight: 600;
        color: var(--muted);
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      .new label small {
        font-weight: 500;
        text-transform: none;
        letter-spacing: 0;
      }
      .new .full {
        grid-column: 1 / -1;
      }
      .new textarea {
        height: auto;
        padding: 0.5rem 0.6rem;
        resize: vertical;
        font: inherit;
        font-size: 0.88rem;
        line-height: 1.45;
        color: inherit;
      }
      .new .actions {
        grid-column: 1 / -1;
        display: flex;
        align-items: center;
        gap: 1rem;
      }

      .program {
        margin: 0 0 1.25rem;
        padding: 18px 20px 20px;
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
      }
      .program.over {
        opacity: 0.8;
      }
      header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 1.5rem;
      }
      .head-text {
        min-width: 0;
      }
      .eyebrow {
        margin: 0 0 0.35rem;
        font-size: 0.72rem;
        font-weight: 600;
        letter-spacing: 0.08em;
        text-transform: uppercase;
        color: var(--accent);
      }
      h2 {
        margin: 0;
        font-size: 1.5rem;
        font-weight: 720;
        letter-spacing: -0.025em;
        line-height: 1.15;
      }
      .name {
        padding: 0;
        border: 0;
        background: none;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .name:hover {
        color: var(--accent);
      }
      .goal {
        margin: 0.45rem 0 0;
        color: var(--text-2);
        max-width: 64ch;
        line-height: 1.5;
      }
      .totals {
        flex: none;
        text-align: right;
        color: var(--muted);
      }
      .totals b {
        font-size: 2rem;
        font-weight: 700;
        letter-spacing: -0.04em;
        color: var(--text);
      }
      .totals small {
        display: block;
        font-size: 0.72rem;
      }
      .dates {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.45rem;
        margin: 0.8rem 0 0;
        font-size: 0.82rem;
        color: var(--muted);
      }
      .dates .icon {
        width: 14px;
        height: 14px;
      }
      .no-start .field {
        min-height: 28px;
      }

      /* Strip of weeks, grouped by phase. */
      .strip {
        display: flex;
        gap: 10px;
        margin: 1.1rem 0 0;
      }
      .phase {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 0.35rem;
      }
      .phase small {
        font-size: 0.7rem;
        font-weight: 550;
        color: var(--muted);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
        border-top: 1px solid var(--line-strong);
        padding-top: 0.3rem;
      }
      .cells {
        display: flex;
        gap: 3px;
      }
      .cell {
        flex: 1;
        min-width: 0;
        min-height: 30px;
        padding: 0;
        border: 0;
        border-radius: 5px;
        cursor: pointer;
        position: relative;
        overflow: hidden;
        background: linear-gradient(to top, color-mix(in srgb, var(--accent) 55%, transparent) var(--fill), var(--hover) var(--fill));
        transition: box-shadow var(--fast) var(--ease);
      }
      .cell.full {
        background: var(--accent);
        color: var(--on-accent);
      }
      .cell span {
        position: relative;
        font-size: 0.68rem;
        font-weight: 600;
        color: var(--text-2);
      }
      .cell.full span {
        color: var(--on-accent);
      }
      .cell:hover {
        box-shadow: inset 0 0 0 1.5px var(--line-strong);
      }
      .cell.now {
        box-shadow: inset 0 0 0 1.5px var(--accent);
      }
      .cell.shown {
        box-shadow:
          0 0 0 2px var(--bg-elev),
          0 0 0 3.5px var(--accent);
      }

      .week {
        margin: 1.1rem 0 0;
        padding-top: 1rem;
        border-top: 1px solid var(--line);
      }
      .week-head {
        display: flex;
        align-items: baseline;
        flex-wrap: wrap;
        gap: 0.3rem 0.7rem;
        margin: 0 0 0.5rem;
        font-size: 0.85rem;
        color: var(--text-2);
      }
      .week-head b {
        font-size: 0.95rem;
        color: var(--text);
      }
      .w-count {
        color: var(--muted);
      }
      .back {
        margin-left: auto;
        font-size: 0.8rem;
      }
      .phase-goal {
        margin: 0 0 0.6rem;
        font-size: 0.82rem;
        color: var(--muted);
      }
      .phase-goal span {
        font-weight: 600;
        color: var(--text-2);
        margin-right: 0.25rem;
      }
      .steps {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        gap: 2px;
      }
      .steps li {
        display: flex;
        align-items: flex-start;
        gap: 0.65rem;
        padding: 0.35rem 0;
        line-height: 1.4;
      }
      .steps li.done span {
        color: var(--muted);
        text-decoration: line-through;
        text-decoration-color: var(--line-strong);
      }
      .box {
        flex: none;
        display: grid;
        place-items: center;
        width: 20px;
        height: 20px;
        margin-top: 1px;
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
      .box:hover {
        border-color: var(--accent);
      }
      .box.on {
        background: var(--accent);
        border-color: var(--accent);
      }
      .box .icon {
        width: 13px;
        height: 13px;
        stroke-width: 3;
      }
      .hint {
        margin: 1rem 0 0;
        font-size: 0.85rem;
        color: var(--muted);
        line-height: 1.5;
      }
      .week .hint {
        margin: 0;
      }

      @container (max-width: 640px) {
        .new {
          grid-template-columns: minmax(0, 1fr);
        }
        .program {
          padding: 16px;
        }
        h2 {
          font-size: 1.25rem;
        }
        .strip {
          gap: 6px;
        }
        .cells {
          gap: 2px;
        }
        .cell {
          min-height: 26px;
        }
        .cell span {
          display: none;
        }
        .back {
          margin-left: 0;
        }
      }
    `,
  ];
}
customElements.define('programs-view', ProgramsView);

declare global {
  interface HTMLElementTagNameMap {
    'programs-view': ProgramsView;
  }
}
