import { LitElement, css, html, nothing } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { base } from '../ui/base';
import { liveAfterFirstPaint } from '../ui/motion';
import { icon } from '../ui/icon';
import { isoDay } from '../tasks/parse';
import { findUrl, hostname, type Bookmark } from '../veille/veille';
import { linkTitle, pasteField, pasteStyles, savedLabel, thumb, thumbStyles } from './link-card';

type Filter = 'unread' | 'read' | 'all';

/**
 * The reading list: paste a link to put it aside, read it later. Fires:
 *  - `add-link` { url }
 *  - `set-read` { url, read: boolean }
 *  - `remove-link` Bookmark
 *  - `restore-link` Bookmark (undo a removal)
 *  - `refresh-preview` url
 *  - `open-note` noteId (the raw document)
 */
export class VeilleView extends LitElement {
  static properties = {
    bookmarks: { attribute: false },
    loading: { attribute: false },
    noteId: { attribute: false },
    filter: { state: true },
    removed: { state: true },
    invalid: { state: true },
  };
  declare bookmarks: Bookmark[];
  /** Links whose preview is being fetched. */
  declare loading: Set<string>;
  /** The reading list's note, once it exists. */
  declare noteId?: string;
  declare filter: Filter;
  /** The last removed link, for « Annuler ». */
  declare removed?: Bookmark;
  declare invalid: boolean;

  constructor() {
    super();
    this.bookmarks = [];
    this.loading = new Set();
    this.filter = 'unread';
    this.invalid = false;
  }

  connectedCallback() {
    super.connectedCallback();
    addEventListener('paste', this.onPagePaste);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    removeEventListener('paste', this.onPagePaste);
  }

  /** Ctrl+V anywhere on the page (outside a text field) saves the link too. */
  private onPagePaste = (e: ClipboardEvent) => {
    const typing = e
      .composedPath()
      .some((el) => el instanceof HTMLElement && (el.isContentEditable || el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'));
    if (typing) return;
    if (this.add(e.clipboardData?.getData('text') ?? '')) e.preventDefault();
  };

  private emit(name: string, detail?: unknown) {
    this.dispatchEvent(new CustomEvent(name, { detail, bubbles: true, composed: true }));
  }

  private add = (text: string): boolean => {
    const url = findUrl(text);
    this.invalid = !url && !!text.trim();
    if (!url) return false;
    this.emit('add-link', { url });
    if (this.filter === 'read') this.filter = 'unread';
    return true;
  };

  private removeLink(b: Bookmark) {
    this.removed = b;
    this.emit('remove-link', b);
  }

  private restore() {
    if (this.removed) this.emit('restore-link', this.removed);
    this.removed = undefined;
  }

  private get shown() {
    if (this.filter === 'all') return this.bookmarks;
    return this.bookmarks.filter((b) => (this.filter === 'read' ? b.read : !b.read));
  }

  private renderCard(b: Bookmark, today: string) {
    const loading = this.loading.has(b.url);
    return html`<li class="bm ${b.read ? 'read' : ''}">
      <a class="open" href=${b.url} target="_blank" rel="noopener noreferrer">
        ${thumb(b, loading)}
        <span class="l-text">
          <span class="l-title">${linkTitle(b)}</span>
          ${b.description ? html`<span class="l-desc">${b.description}</span>` : nothing}
        </span>
      </a>
      <div class="l-foot">
        <span class="l-meta">${hostname(b.url)} · ${savedLabel(b.added, today)}</span>
        <span class="l-actions">
          ${
            !b.image && !loading
              ? html`<button
                  class="icon-btn small"
                  title="Chercher l’aperçu"
                  aria-label="Chercher l’aperçu"
                  @click=${() => this.emit('refresh-preview', b.url)}
                >
                  ${icon('retry')}
                </button>`
              : nothing
          }
          <button
            class="icon-btn small ${b.read ? 'on' : ''}"
            title=${b.read ? 'Remettre à lire' : 'Marquer comme lu'}
            aria-pressed=${!!b.read}
            aria-label=${b.read ? 'Remettre à lire' : 'Marquer comme lu'}
            @click=${() => this.emit('set-read', { url: b.url, read: !b.read })}
          >
            ${icon(b.read ? 'bookmark-check' : 'bookmark')}
          </button>
          <button class="icon-btn small danger" title="Retirer" aria-label="Retirer le lien" @click=${() => this.removeLink(b)}>
            ${icon('trash')}
          </button>
        </span>
      </div>
    </li>`;
  }

  render() {
    const today = isoDay();
    const unread = this.bookmarks.filter((b) => !b.read).length;
    const tab = (f: Filter, label: string, n?: number) =>
      html`<button class=${this.filter === f ? 'on' : ''} aria-pressed=${this.filter === f} @click=${() => (this.filter = f)}>
        ${label}${n ? html` <small>${n}</small>` : nothing}
      </button>`;
    const shown = this.shown;
    return html`
      <h1 class="page-title">Veille</h1>
      ${pasteField(this.add)}
      <p class="hint ${this.invalid ? 'bad' : ''}">
        ${
          this.invalid
            ? 'Ce n’est pas un lien web : colle une adresse qui commence par https://'
            : 'Colle un lien ici ou n’importe où sur la page (Ctrl V). Sur Android, partage-le vers « Notes ».'
        }
      </p>
      <div class="bar">
        <span class="seg" role="group" aria-label="Filtrer"
          >${tab('unread', 'À lire', unread)}${tab('read', 'Lus')}${tab('all', 'Tout')}</span
        >
        ${this.noteId ? html`<button class="link raw" @click=${() => this.emit('open-note', this.noteId)}>Modifier le document brut</button>` : nothing}
      </div>
      ${
        this.removed
          ? html`<div class="undo" role="status">
              Lien retiré.<button class="link" @click=${this.restore}>${icon('undo')}Annuler</button>
            </div>`
          : nothing
      }
      ${
        shown.length
          ? html`<ul class="links">
              ${repeat(
                shown,
                (b) => b.url,
                (b) => this.renderCard(b, today),
              )}
            </ul>`
          : html`<div class="empty">
              ${icon('bookmark')}
              <p>
                ${
                  this.filter === 'read'
                    ? 'Aucun lien lu pour l’instant.'
                    : this.bookmarks.length
                      ? 'Tout est lu. Bravo.'
                      : 'Rien de côté pour l’instant. Colle un lien d’article ou de vidéo pour le garder ici.'
                }
              </p>
            </div>`
      }
    `;
  }

  firstUpdated() {
    liveAfterFirstPaint(this);
  }

  static styles = [
    base,
    thumbStyles,
    pasteStyles,
    css`
      :host {
        display: block;
        container-type: inline-size;
      }
      .hint {
        margin: 0.5rem 0 0;
        font-size: 0.8rem;
        color: var(--muted);
      }
      .hint.bad {
        color: var(--danger);
      }
      .bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 1rem;
        margin: 1.5rem 0 1rem;
      }
      .seg {
        display: inline-flex;
        padding: 2px;
        border-radius: 7px;
        background: var(--hover);
        --seg-pill-radius: 5px;
      }
      .seg button {
        min-height: 26px;
        padding: 0 0.7rem;
        border: 0;
        border-radius: 5px;
        background: none;
        color: var(--muted);
        font-size: 0.8rem;
        font-weight: 550;
        cursor: pointer;
        transition: color var(--fast) var(--ease);
      }
      .seg button.on {
        color: var(--text);
      }
      .seg small {
        font-size: 0.72rem;
        color: var(--accent);
      }
      .raw {
        font-size: 0.8rem;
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
        display: inline-flex;
        align-items: center;
        gap: 0.3rem;
        font-weight: 550;
      }
      .undo .icon {
        width: 14px;
        height: 14px;
      }

      .links {
        list-style: none;
        margin: 0;
        padding: 0;
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(230px, 1fr));
        gap: 14px;
      }
      .bm {
        display: flex;
        flex-direction: column;
        min-width: 0;
        padding: 8px 8px 6px;
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
        transition: box-shadow var(--fast) var(--ease);
      }
      .bm:hover {
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-panel);
      }
      .bm.read .thumb {
        filter: grayscale(0.7);
        opacity: 0.7;
      }
      .bm.read .l-title {
        color: var(--text-2);
      }
      .open {
        display: flex;
        flex-direction: column;
        gap: 0.6rem;
        flex: 1;
        color: inherit;
        text-decoration: none;
        border-radius: var(--radius);
      }
      .l-text {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        padding: 0 4px;
      }
      .l-title {
        font-weight: 600;
        line-height: 1.3;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
        overflow-wrap: anywhere;
      }
      .open:hover .l-title {
        color: var(--accent);
      }
      .l-desc {
        font-size: 0.8rem;
        line-height: 1.4;
        color: var(--muted);
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .l-foot {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        margin-top: 0.4rem;
        padding: 0 0 0 4px;
      }
      .l-meta {
        font-size: 0.75rem;
        color: var(--muted);
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
      }
      .l-actions {
        display: flex;
        flex: none;
      }
      .icon-btn.small {
        width: 26px;
        height: 26px;
      }
      .icon-btn.small .icon {
        width: 15px;
        height: 15px;
      }
      .icon-btn.on {
        color: var(--accent);
      }
      .icon-btn.danger:hover {
        color: var(--danger);
        background: color-mix(in srgb, var(--danger) 10%, transparent);
      }
      .empty {
        display: flex;
        align-items: center;
        gap: 0.8rem;
        padding: 2rem 1rem;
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
      @container (max-width: 520px) {
        .links {
          grid-template-columns: minmax(0, 1fr);
        }
      }
      /* An item added while the list is on screen slides in. */
      :host([data-live]) .bm {
        transition:
          box-shadow var(--fast) var(--ease),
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
customElements.define('veille-view', VeilleView);
