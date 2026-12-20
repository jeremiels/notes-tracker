import { LitElement, css, html, nothing } from 'lit';
import { base } from '../ui/base';
import { icon } from '../ui/icon';
import { SPACE_LABELS, type Space } from '../notes/spaces';
import { cleanIdea } from '../inbox/inbox';

const DRAFT = 'nt.captureDraft';

/** The capture shortcut, as shown to the user. */
export const CAPTURE_KEY = navigator.platform.startsWith('Mac') ? '⌥ N' : 'Alt N';

/** Alt+N (⌥N on a Mac, read from the key's position so the dead key « ˜ » doesn't matter). */
export const isCaptureKey = (e: KeyboardEvent) => e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyN';

/**
 * Quick capture: a small box for an idea, opened with Alt+N, the app icon's
 * « Capturer » shortcut or `/?capture`. Entrée saves, Maj+Entrée goes to the
 * line, Échap closes. What is typed survives a closed app until it is saved.
 * Fires `capture` with the text.
 */
export class QuickCapture extends LitElement {
  static properties = { open: { state: true }, space: { attribute: false } };
  declare open: boolean;
  declare space: Space;

  constructor() {
    super();
    this.open = false;
    this.space = 'perso';
  }

  get isOpen() {
    return this.open;
  }

  /** Opens the box, with `text` in it if given (else the unsaved draft). */
  async show(text?: string) {
    if (text !== undefined) localStorage.setItem(DRAFT, text);
    this.open = true;
    await this.updateComplete;
    // A native modal: the page behind is inert, Escape closes it, the focus goes back where it was.
    const d = this.renderRoot.querySelector('dialog');
    if (d && !d.open) d.showModal();
    const area = this.textarea;
    if (!area) return;
    area.value = localStorage.getItem(DRAFT) ?? '';
    this.fit();
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }

  hide() {
    if (!this.open) return;
    this.renderRoot.querySelector('dialog')?.close();
    this.open = false;
  }

  private get textarea() {
    return this.renderRoot.querySelector('textarea');
  }

  /** Grows with the text, up to a few lines. */
  private fit() {
    const area = this.textarea;
    if (!area) return;
    area.style.height = 'auto';
    area.style.height = `${Math.min(area.scrollHeight, 220)}px`;
  }

  private onInput = () => {
    localStorage.setItem(DRAFT, this.textarea?.value ?? '');
    this.fit();
  };

  private submit = () => {
    const text = cleanIdea(this.textarea?.value ?? '');
    if (!text) return void this.textarea?.focus();
    localStorage.removeItem(DRAFT);
    this.hide();
    this.dispatchEvent(new CustomEvent('capture', { detail: text, bubbles: true, composed: true }));
  };

  private onKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      this.submit();
    }
  };

  render() {
    if (!this.open) return nothing;
    return html`
      <dialog
        aria-label="Capture rapide"
        @close=${() => (this.open = false)}
        @pointerdown=${(e: Event) => e.target === e.currentTarget && this.hide()}
      >
        <form
          class="panel"
          @submit=${(e: Event) => {
            e.preventDefault();
            this.submit();
          }}
        >
          <div class="head">
            ${icon('zap')}<span>Capture rapide</span
            ><span class="space ${this.space}"><span class="dot"></span>Inbox ${SPACE_LABELS[this.space]}</span>
          </div>
          <textarea
            rows="2"
            placeholder="Une idée, une chose à ne pas oublier…"
            aria-label="Idée"
            enterkeyhint="done"
            @input=${this.onInput}
            @keydown=${this.onKey}
          ></textarea>
          <div class="foot">
            <span class="keys"><kbd>Entrée</kbd> enregistrer · <kbd>Maj Entrée</kbd> à la ligne · <kbd>Échap</kbd> fermer</span>
            <button type="button" class="btn" @click=${() => this.hide()}>Annuler</button>
            <button class="btn primary">Ajouter</button>
          </div>
        </form>
      </dialog>
    `;
  }

  static styles = [
    base,
    css`
      /* The dialog covers the viewport; a click on it outside the panel closes it. */
      dialog {
        position: fixed;
        inset: 0;
        width: 100%;
        height: 100%;
        max-width: none;
        max-height: none;
        margin: 0;
        border: 0;
        padding: 18vh 0 0;
        background: none;
        color: inherit;
        overscroll-behavior: contain;
      }
      dialog[open] {
        display: flex;
        justify-content: center;
        align-items: flex-start;
      }
      dialog::backdrop {
        background: light-dark(rgb(0 0 0 / 0.18), rgb(0 0 0 / 0.45));
        backdrop-filter: blur(2px);
        overflow: hidden;
        overscroll-behavior: contain;
        animation: fade var(--fast) var(--ease);
      }
      .panel {
        width: min(560px, calc(100vw - 24px));
        display: flex;
        flex-direction: column;
        background: var(--bg-elev);
        border-radius: 12px;
        box-shadow:
          inset 0 1px 0 var(--highlight),
          0 0 0 1px color-mix(in srgb, var(--accent) 30%, var(--line-strong)),
          0 4px 8px rgb(0 0 0 / 0.08),
          0 24px 64px -8px color-mix(in srgb, var(--accent) 25%, rgb(0 0 0 / 0.45));
        overflow: hidden;
        animation: pop var(--fast) var(--ease);
      }
      .head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 12px 16px 0;
        font-size: 12px;
        font-weight: 550;
        color: var(--accent);
      }
      .head .icon {
        width: 15px;
        height: 15px;
      }
      .space {
        margin-left: auto;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-weight: 500;
        color: var(--muted);
      }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--perso);
      }
      .space.pro .dot {
        background: var(--pro);
      }
      textarea {
        display: block;
        width: 100%;
        min-height: 64px;
        padding: 10px 16px 14px;
        border: 0;
        outline: 0;
        resize: none;
        background: none;
        color: var(--text);
        font: inherit;
        font-size: 16px;
        line-height: 1.5;
      }
      textarea:focus,
      textarea:focus-visible {
        outline: none;
        box-shadow: none;
      }
      textarea::placeholder {
        color: var(--muted);
      }
      .foot {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 10px 12px 10px 16px;
        border-top: 1px solid var(--line);
      }
      .keys {
        flex: 1;
        font-size: 11.5px;
        color: var(--muted);
      }
      kbd {
        font: 11px var(--font);
        padding: 1px 5px;
        box-shadow:
          0 0 0 1px var(--line-strong),
          0 1px 0 var(--line-strong);
        border-radius: var(--radius-sm);
      }
      @keyframes fade {
        from {
          opacity: 0;
        }
      }
      @keyframes pop {
        from {
          opacity: 0;
          transform: translateY(-6px) scale(0.98);
        }
      }
      @media (max-width: 720px) {
        dialog {
          padding-top: 8px;
        }
        .keys {
          visibility: hidden;
        }
      }
    `,
  ];
}
customElements.define('quick-capture', QuickCapture);
