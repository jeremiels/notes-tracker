import { css } from 'lit';

/** Styles shared by every component: icons, buttons, page headings, focus rings, popups. */
export const base = css`
  :host {
    color: var(--text);
  }
  .icon {
    width: 16px;
    height: 16px;
    flex: none;
    display: block;
  }
  button {
    font: inherit;
    color: inherit;
  }
  /* Every control stays big enough to hit (inline text links excepted). Zero specificity: components size them. */
  :where(button:not(.link, .crumb-link), select, textarea, input:not([type='checkbox'], [type='radio'], [type='range'])) {
    min-block-size: var(--target-min);
  }
  :where(button:not(.link, .crumb-link)) {
    min-inline-size: var(--target-min);
  }
  :focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
    border-radius: var(--radius-sm);
  }
  .muted {
    color: var(--muted);
  }
  code {
    font-family: var(--mono);
    font-size: 0.9em;
    background: var(--hover);
    padding: 0.1em 0.3em;
    border-radius: var(--radius-sm);
  }
  .page-title {
    font-size: 1.75rem;
    font-weight: 700;
    letter-spacing: -0.02em;
    margin: 2rem 0 1.25rem;
    line-height: 1.2;
    text-wrap: balance;
  }
  .section-label {
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--muted);
    margin: 1.5rem 0 0.4rem;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    min-height: max(30px, var(--target-size));
    padding: 0 0.75rem;
    border: 0;
    border-radius: var(--radius);
    /* Its surface (a component may set another one): hover tints it and keeps it opaque, so the button never flashes. */
    --btn-bg: var(--bg-elev);
    background-color: var(--btn-bg);
    box-shadow:
      inset 0 1px 0 var(--highlight),
      var(--shadow-sm);
    cursor: pointer;
    font-weight: 500;
    transition:
      background-color var(--fast) var(--ease),
      box-shadow var(--fast) var(--ease),
      scale var(--fast) var(--ease);
  }
  .btn:hover:not(:disabled) {
    background-color: color-mix(in oklab, var(--btn-bg), var(--text) 5%);
  }
  .btn.primary {
    --btn-bg: var(--accent);
    /* The sheen stays put, only the color under it changes: a gradient can't be transitioned. */
    background-image: linear-gradient(180deg, rgb(255 255 255 / 0.16), transparent);
    color: var(--on-accent);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.18),
      var(--accent-glow);
  }
  .btn.primary:hover:not(:disabled) {
    background-color: color-mix(in oklab, var(--btn-bg), black 10%);
  }
  /* Pressed: the button gives a little under the finger. */
  @media (prefers-reduced-motion: no-preference) {
    :is(.btn, .icon-btn):active:not(:disabled) {
      scale: 0.96;
    }
  }
  .btn:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .icon-btn {
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    min-width: var(--target-size);
    min-height: var(--target-size);
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    background: none;
    color: var(--text-2);
    cursor: pointer;
    transition:
      background-color var(--fast) var(--ease),
      color var(--fast) var(--ease),
      scale var(--fast) var(--ease);
  }
  .icon-btn:hover:not(:disabled) {
    background: var(--accent-softer);
    color: var(--accent);
  }
  .icon-btn:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .link {
    border: 0;
    background: none;
    color: var(--accent);
    cursor: pointer;
    padding: 0;
  }
  .link:hover:not(:disabled) {
    text-decoration: underline;
  }
  input,
  select {
    font: inherit;
    color: inherit;
  }
  .field {
    min-height: max(32px, var(--target-size));
    padding: 0 0.6rem;
    border: 1px solid var(--line-strong);
    border-radius: var(--radius);
    background: var(--bg-sunken);
    box-shadow: inset 0 1px 2px light-dark(rgb(0 0 0 / 0.03), rgb(0 0 0 / 0.2));
    min-width: 0;
    transition:
      border-color var(--fast) var(--ease),
      box-shadow var(--fast) var(--ease);
  }
  .field:focus {
    /* Transparent, so it only shows in forced colors, which drop the box-shadow ring. */
    outline: 2px solid transparent;
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }

  /*
   * Popups opened from a button (menus, pickers: see ui/popup.ts). A native popover, so in the top
   * layer; CSS anchor positioning puts it under its trigger, left edges aligned (.end: right edges),
   * and flips it when it would leave the viewport.
   */
  /* Zero specificity: components size and pad their own. */
  :where([popover].popup) {
    position-area: block-end span-inline-end;
    position-try-fallbacks:
      flip-block,
      flip-inline,
      flip-block flip-inline;
    inset: auto;
    margin: 4px 0;
    max-block-size: calc(100dvh - 16px);
    border: 0;
    padding: 4px;
    background: var(--bg-elev);
    border-radius: 8px;
    box-shadow: var(--shadow-pop);
    color: var(--text);
    /* Closing state; :popover-open below is the open one. */
    opacity: 0;
    translate: 0 -4px;
    transition-property: opacity, translate, display, overlay;
    transition-duration: var(--fast);
    transition-timing-function: var(--ease);
    transition-behavior: allow-discrete;
  }
  :where([popover].popup.end) {
    position-area: block-end span-inline-start;
  }
  :where([popover].popup):popover-open {
    opacity: 1;
    translate: 0 0;
    @starting-style {
      opacity: 0;
      translate: 0 -4px;
    }
  }
  /*
   * Segmented controls (.seg, .space-switch, .theme-switch: buttons, the chosen one .on). One pill slides under the
   * chosen option, anchored to it; the options keep the same weight, so nothing shifts when it moves.
   */
  :is(.seg, .space-switch, .theme-switch) {
    position: relative;
    isolation: isolate;
    anchor-scope: --seg-on;
  }
  :is(.seg, .space-switch, .theme-switch) > .on {
    anchor-name: --seg-on;
  }
  :is(.seg, .space-switch, .theme-switch)::before {
    content: '';
    position: absolute;
    z-index: -1;
    position-anchor: --seg-on;
    inset: anchor(top) anchor(right) anchor(bottom) anchor(left);
    border-radius: var(--seg-pill-radius, 6px);
    background: var(--bg-elev);
    box-shadow:
      inset 0 1px 0 var(--highlight),
      var(--shadow-sm);
  }
  :is(.seg, .space-switch, .theme-switch):not(:has(> .on))::before {
    display: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    :is(.seg, .space-switch, .theme-switch)::before {
      transition: inset var(--medium) var(--ease);
    }
  }

  @keyframes fade {
    from {
      opacity: 0;
    }
  }

  /* Forced colors drop box-shadows, which draw these frames: give them a real border. */
  @media (forced-colors: active) {
    .btn,
    [popover],
    dialog .panel {
      border: 1px solid CanvasText;
    }
    /* The pill keeps a system color; the chosen option's text goes on it. */
    :is(.seg, .space-switch, .theme-switch)::before {
      background: Highlight;
    }
    :is(.seg, .space-switch, .theme-switch) > .on {
      color: HighlightText;
    }
  }
`;
