import { css } from 'lit';

/** Styles shared by every component: icons, buttons, page headings, focus rings. */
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
    height: 30px;
    padding: 0 0.75rem;
    border: 0;
    border-radius: var(--radius);
    background: var(--bg-elev);
    box-shadow:
      inset 0 1px 0 var(--highlight),
      var(--shadow-sm);
    cursor: pointer;
    font-weight: 500;
    transition:
      background var(--fast) var(--ease),
      box-shadow var(--fast) var(--ease);
  }
  .btn:hover {
    background: var(--hover);
  }
  .btn.primary {
    background: linear-gradient(180deg, color-mix(in srgb, var(--accent) 88%, white), var(--accent));
    color: var(--on-accent);
    box-shadow:
      inset 0 1px 0 rgb(255 255 255 / 0.18),
      var(--accent-glow);
  }
  .btn.primary:hover {
    background: color-mix(in srgb, var(--accent) 88%, black);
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
    padding: 0;
    border: 0;
    border-radius: var(--radius);
    background: none;
    color: var(--text-2);
    cursor: pointer;
    transition:
      background var(--fast) var(--ease),
      color var(--fast) var(--ease);
  }
  .icon-btn:hover {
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
  .link:hover {
    text-decoration: underline;
  }
  input,
  select {
    font: inherit;
    color: inherit;
  }
  .field {
    height: 32px;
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
    outline: 0;
    border-color: var(--accent);
    box-shadow: 0 0 0 3px var(--accent-soft);
  }
`;
