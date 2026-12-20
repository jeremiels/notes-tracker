import { LitElement, css, html, nothing } from 'lit';
import { base } from '../ui/base';
import { motionEnd } from '../ui/motion';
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
  static properties = { open: { state: true }, closing: { state: true }, space: { attribute: false } };
  declare open: boolean;
  /** Closed, still rendered while its exit transition runs. */
  declare closing: boolean;
  declare space: Space;

  constructor() {
    super();
    this.open = false;
    this.closing = false;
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
    this.open = false;
    this.closing = true;
    this.renderRoot.querySelector('dialog')?.close();
  }

  /** Esc, a click outside or hide(): stays rendered until the exit transition ends. */
  private onClose = async (e: Event) => {
    this.open = false;
    this.closing = true;
    await motionEnd(e.currentTarget as Element);
    if (!this.open) this.closing = false;
  };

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
    if (!this.open && !this.closing) return nothing;
    return html`
      <dialog aria-label="Capture rapide" @close=${this.onClose} @pointerdown=${(e: Event) => e.target === e.currentTarget && this.hide()}>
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
        padding: 18dvh 0 0;
        background: none;
        color: inherit;
        overscroll-behavior: contain;
        /* Stays shown, in the top layer, while the panel's exit runs. */
        transition-property: display, overlay;
        transition-duration: var(--fast);
        transition-behavior: allow-discrete;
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
        opacity: 0;
        transition-property: opacity, display, overlay;
        transition-duration: var(--fast);
        transition-timing-function: var(--ease);
        transition-behavior: allow-discrete;
      }
      dialog[open]::backdrop {
        opacity: 1;
        @starting-style {
          opacity: 0;
        }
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
        /* Closed state: the exit runs to it, @starting-style below starts the entry from it. */
        opacity: 0;
        translate: 0 -6px;
        scale: 0.98;
        transition-property: opacity, translate, scale;
        transition-duration: var(--fast);
        transition-timing-function: var(--ease);
      }
      dialog[open] .panel {
        opacity: 1;
        translate: 0 0;
        scale: 1;
        @starting-style {
          opacity: 0;
          translate: 0 -6px;
          scale: 0.98;
        }
      }
      .head {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 12px 16px 0;
        font-size: 0.86rem;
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
        outline: 2px solid transparent;
        resize: none;
        background: none;
        color: var(--text);
        font: inherit;
        font-size: 1.143rem; /* 16px: iOS zooms into a field under 16px */
        line-height: 1.5;
      }
      textarea:focus,
      textarea:focus-visible {
        outline: 2px solid transparent;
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
        font-size: 0.82rem;
        color: var(--muted);
      }
      kbd {
        font: 0.79rem var(--font);
        padding: 1px 5px;
        box-shadow:
          0 0 0 1px var(--line-strong),
          0 1px 0 var(--line-strong);
        border-radius: var(--radius-sm);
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
