import { css, unsafeCSS } from 'lit';
import { iconUrl } from '../ui/icon';

/**
 * The note editor's styles: its content, ProseMirror's base rules, the block handle and the / and [[ menus.
 * They go in app-shell's shadow root, where note-editor renders (after app-shell's own rules).
 */
export const editorStyles = css`
  /* Editor content (note-editor renders in this shadow root) */
  /* ProseMirror base styles: TipTap injects them in <head>, which doesn't reach this shadow root. */
  .ProseMirror {
    position: relative;
    word-wrap: break-word;
    white-space: pre-wrap;
    white-space: break-spaces;
    font-variant-ligatures: none;
  }
  .ProseMirror [contenteditable='false'] {
    white-space: normal;
  }
  .ProseMirror [contenteditable='false'] [contenteditable='true'],
  .ProseMirror pre {
    white-space: pre-wrap;
  }
  .ProseMirror-hideselection *::selection {
    background: transparent;
  }
  .ProseMirror-gapcursor {
    display: none;
    pointer-events: none;
    position: absolute;
  }
  img.ProseMirror-separator {
    display: inline !important;
    border: none !important;
    margin: 0 !important;
    width: 0 !important;
    height: 0 !important;
  }
  .nt-editor .ProseMirror {
    outline: 2px solid transparent;
    min-height: 50vh;
    font-size: 1.143rem; /* 16px: iOS zooms into a field under 16px */
    line-height: 1.65;
  }
  .nt-editor p {
    margin: 2px 0;
    padding: 3px 0;
  }
  .nt-editor h1,
  .nt-editor h2,
  .nt-editor h3 {
    letter-spacing: -0.015em;
    line-height: 1.3;
    margin: 1.4em 0 0.2em;
  }
  .nt-editor h1 {
    font-size: 1.875em;
  }
  .nt-editor h2 {
    font-size: 1.5em;
  }
  .nt-editor h3 {
    font-size: 1.25em;
  }
  .nt-editor a {
    color: var(--accent);
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--accent) 40%, transparent);
    text-underline-offset: 2px;
  }
  .nt-editor hr {
    border: 0;
    height: 1px;
    background: linear-gradient(90deg, transparent, var(--line-strong) 15%, var(--line-strong) 85%, transparent);
    margin: 1.4em 0;
  }
  .nt-editor p.is-editor-empty:first-child::before {
    content: attr(data-placeholder);
    color: var(--muted);
    float: left;
    height: 0;
    pointer-events: none;
  }
  .nt-editor ul,
  .nt-editor ol {
    padding-left: 1.6em;
    margin: 2px 0;
  }
  .nt-editor li p {
    margin: 0;
  }
  .nt-editor ul[data-type='taskList'] {
    list-style: none;
    padding-left: 0.1em;
  }
  /* Rapid log (daily note): notes are dashes, events wear their ring instead of a bullet. */
  .nt-editor.bujo ul:not([data-type='taskList']) > li::marker {
    content: '–  ';
    color: var(--muted);
  }
  .nt-editor.bujo ul:not([data-type='taskList']) > li.bujo-event {
    list-style: none;
    margin-left: -1.5em;
  }
  .nt-editor.bujo ul:not([data-type='taskList']) > li.bujo-event::marker {
    content: none;
  }
  .nt-editor.bujo .bujo-ring {
    display: inline-block;
    width: 1.25em;
    text-align: center;
    color: var(--accent);
    font-weight: 600;
  }
  .nt-editor ul[data-type='taskList'] li {
    display: flex;
    gap: 0.55em;
    align-items: flex-start;
    padding: 2px 0;
  }
  .nt-editor ul[data-type='taskList'] li > label {
    margin-top: 0.32em;
  }
  .nt-editor ul[data-type='taskList'] input {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--accent);
    cursor: pointer;
  }
  .nt-editor h1::selection,
  .nt-editor h2::selection {
    background: color-mix(in srgb, var(--accent) 28%, transparent);
  }
  .nt-editor ul[data-type='taskList'] li[data-checked='true'] > div {
    text-decoration: line-through;
    color: var(--muted);
  }
  .nt-editor pre {
    background: var(--bg-sunken);
    box-shadow: inset 0 0 0 1px var(--line);
    padding: 14px 16px;
    border-radius: var(--radius-lg);
    overflow: auto;
    font-size: 1rem;
  }
  .nt-editor code {
    font-family: var(--mono);
    font-size: 0.85em;
    background: var(--hover);
    color: var(--danger);
    padding: 0.15em 0.35em;
    border-radius: var(--radius-sm);
  }
  .nt-editor pre code {
    background: none;
    color: inherit;
    padding: 0;
    font-size: inherit;
  }
  /* Markdown kept as written (HTML, footnotes, math…): its source, quieter than code. */
  .nt-editor .nt-raw {
    font-family: var(--mono);
    font-size: 0.85em;
    color: var(--muted);
  }
  .nt-editor pre.nt-raw {
    padding: 6px 10px;
    margin: 0.6em 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  /* Tables (GFM): the first row is the header. Wide tables scroll inside their wrapper. */
  .nt-editor .tableWrapper {
    overflow-x: auto;
    margin: 0.8em 0;
  }
  .nt-editor table {
    border-collapse: collapse;
    table-layout: fixed;
    min-width: 100%;
    font-size: 0.95em;
  }
  .nt-editor th,
  .nt-editor td {
    border: 1px solid var(--line-strong);
    padding: 6px 10px;
    vertical-align: top;
    min-width: 6em;
    position: relative;
  }
  .nt-editor th {
    background: var(--bg-sunken);
    font-weight: 600;
    text-align: start;
  }
  .nt-editor :is(th, td) > p {
    margin: 0;
  }
  .nt-editor .selectedCell::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--accent-soft);
    pointer-events: none;
  }
  /* Images: attachments (attachments/…) and web images, at most the text's width. */
  .nt-editor img:not(.ProseMirror-separator) {
    display: block;
    max-width: 100%;
    height: auto;
    margin: 0.6em 0;
    border-radius: var(--radius-lg);
  }
  .nt-editor img.ProseMirror-selectednode {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .nt-editor img[data-missing] {
    min-height: 3em;
    min-width: 12em;
    background: var(--bg-sunken);
    outline: 1px dashed var(--line-strong);
  }
  .nt-editor blockquote {
    border-left: 3px solid var(--accent);
    margin: 4px 0;
    padding: 0 0 0 14px;
  }
  .nt-editor blockquote.callout {
    position: relative;
    border: 0;
    border-radius: var(--radius-lg);
    background: var(--hover);
    box-shadow: inset 0 0 0 1px var(--line);
    padding: 12px 16px 12px 46px;
    margin: 8px 0;
  }
  /* Callout icons: line icons drawn in the callout's color (a mask over currentColor), never emoji. */
  .nt-editor blockquote.callout::before {
    content: '';
    position: absolute;
    left: 16px;
    top: 15px;
    width: 18px;
    height: 18px;
    background: var(--callout-ic, var(--accent));
    -webkit-mask: var(--callout-icon) center / contain no-repeat;
    mask: var(--callout-icon) center / contain no-repeat;
    --callout-icon: ${unsafeCSS(iconUrl('lightbulb'))};
  }
  .nt-editor blockquote.callout[data-callout='info']::before {
    --callout-icon: ${unsafeCSS(iconUrl('info'))};
  }
  .nt-editor blockquote.callout:is([data-callout='warning'], [data-callout='caution'], [data-callout='attention'])::before {
    --callout-icon: ${unsafeCSS(iconUrl('warning'))};
    --callout-ic: var(--warning);
  }
  .nt-editor blockquote.callout:is([data-callout='danger'], [data-callout='error'], [data-callout='bug'])::before {
    --callout-icon: ${unsafeCSS(iconUrl('ban'))};
    --callout-ic: var(--danger);
  }
  .nt-editor blockquote.callout:is([data-callout='success'], [data-callout='check'], [data-callout='done'])::before {
    --callout-icon: ${unsafeCSS(iconUrl('circle-check'))};
    --callout-ic: var(--success);
  }
  .nt-editor blockquote.callout:is([data-callout='question'], [data-callout='help'], [data-callout='faq'])::before {
    --callout-icon: ${unsafeCSS(iconUrl('help'))};
  }
  .nt-editor blockquote.callout[data-callout='todo']::before {
    --callout-icon: ${unsafeCSS(iconUrl('square-check'))};
  }
  .nt-editor blockquote.callout[data-callout='quote']::before {
    --callout-icon: ${unsafeCSS(iconUrl('quote'))};
  }
  .nt-editor blockquote.callout[data-callout='warning'] {
    background: color-mix(in srgb, var(--warning) 12%, transparent);
  }
  .nt-editor blockquote.callout[data-callout='danger'] {
    background: color-mix(in srgb, var(--danger) 12%, transparent);
  }
  .nt-editor blockquote.callout[data-callout='success'] {
    background: color-mix(in srgb, var(--success) 12%, transparent);
  }
  .nt-editor blockquote.callout[data-callout='info'] {
    background: var(--accent-soft);
  }
  .nt-editor blockquote.callout[data-callout='note'],
  .nt-editor blockquote.callout:not([data-callout='warning'], [data-callout='danger'], [data-callout='success'], [data-callout='info']) {
    background: var(--accent-softer);
  }
  .nt-editor .ProseMirror > * {
    position: relative;
  }
  .nt-editor .ProseMirror-selectednode {
    outline: 2px solid transparent;
    background: var(--accent-soft);
    border-radius: var(--radius-sm);
  }
  .nt-editor {
    position: relative;
  }
  .block-handle {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 1px;
    padding: 0 6px 0 4px;
    height: 28px;
    animation: fade var(--fast) var(--ease);
  }
  .block-handle[hidden] {
    display: none;
  }
  .block-handle button {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: var(--muted);
    cursor: pointer;
    opacity: 0.75;
  }
  .block-handle button:hover {
    background: var(--accent-soft);
    color: var(--accent);
    opacity: 1;
  }
  .block-handle .grip {
    cursor: grab;
    width: 22px;
  }
  .block-handle .grip:active {
    cursor: grabbing;
  }
  @media (hover: none), (max-width: 720px) {
    .block-handle {
      display: none !important;
    }
  }
  .ProseMirror-dropcursor,
  .prosemirror-dropcursor-block {
    background: var(--accent) !important;
  }

  /* Slash menu */
  /* Where the typed text is (see editor/suggest-popup.ts): the slash menu's anchor. */
  .slash-anchor {
    position: fixed;
    width: 0;
    pointer-events: none;
  }
  .slash-menu {
    width: min(280px, calc(100vw - 16px));
    max-height: min(340px, 45dvh);
    box-sizing: border-box;
    font-size: 1rem;
  }
  .slash-menu button {
    display: flex;
    justify-content: space-between;
    align-items: center;
    width: 100%;
    min-height: 32px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-sm);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .slash-menu button.active,
  .slash-menu button:hover {
    background: var(--accent-soft);
    color: var(--accent);
  }
  .slash-menu button.active small {
    color: var(--accent);
  }
  .slash-menu small {
    color: var(--muted);
    font-family: var(--mono);
    font-size: 0.86rem;
  }
  .slash-menu p {
    margin: 6px 8px;
    color: var(--muted);
  }

  /* Links and tags in the text */
  .nt-editor .wikilink {
    color: var(--accent);
    font-weight: 500;
    border-radius: 3px;
    cursor: pointer;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--accent) 35%, transparent);
    text-underline-offset: 3px;
  }
  .nt-editor .wikilink:hover {
    background: var(--accent-softer);
    text-decoration-color: var(--accent);
  }
  .nt-editor .wikilink.missing {
    color: var(--muted);
    text-decoration-style: dashed;
    text-decoration-color: currentColor;
  }
  .nt-editor .nt-tag {
    color: var(--accent);
    background: var(--accent-softer);
    border-radius: 4px;
    padding: 0 2px;
    cursor: pointer;
  }
  .nt-editor .nt-tag:hover {
    background: var(--accent-soft);
  }
  .nt-editor .wikilink.ProseMirror-selectednode {
    outline: 2px solid color-mix(in srgb, var(--accent) 45%, transparent);
  }
`;
