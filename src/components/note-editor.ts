import { LitElement, html } from 'lit';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { SlashMenu } from './slash-menu';
import { Callout } from '../editor/callout';
import { BlockHandle } from '../editor/block-handle';
import { splitFrontmatter } from '../notes/frontmatter';
import { WikiLink, refreshLinks, type LinkTarget } from '../editor/wiki-link';
import { Tag } from '../editor/tag';
import { RapidLog, refreshRapidLog } from '../editor/rapid-log';
import { replaceDoc } from '../editor/replace-doc';

/**
 * Block editor (TipTap) that reads and emits Markdown.
 * Renders in light DOM so ProseMirror and global styles work without shadow-DOM issues.
 * Front matter (`---` … `---`) is kept aside and not shown in the editor.
 * Fires `change` with `detail: string` (the whole Markdown) on each edit,
 * `open-link` with `detail: string` (the target) when a `[[wiki link]]` is clicked,
 * and `open-tag` with `detail: string` (the tag, without `#`) when a `#tag` is clicked.
 * With `bujo` (a daily note), bullets read as a rapid log: dashes for notes, rings for events.
 */
export class NoteEditor extends LitElement {
  static properties = {
    noteId: { type: String },
    markdown: { type: String },
    links: { attribute: false },
    tags: { attribute: false },
    bujo: { type: Boolean },
  };
  /** The open note: another one starts with a fresh undo history. */
  declare noteId: string;
  declare markdown: string;
  /** Notes that `[[` suggests and that links resolve to. */
  declare links: LinkTarget[];
  /** Tags that `#` suggests. */
  declare tags: string[];
  /** A daily note: bullets are rapid log entries. */
  declare bujo: boolean;
  private editor?: Editor;
  /** Front matter of the current note, put back in front of the body on each change. */
  private front = '';
  /** The Markdown last sent in a `change` event: when it comes back as `markdown`, the editor already shows it. */
  private emitted?: string;

  constructor() {
    super();
    this.noteId = '';
    this.markdown = '';
    this.links = [];
    this.tags = [];
    this.bujo = false;
  }

  protected createRenderRoot() {
    return this;
  }

  private get full() {
    return this.front + (this.editor?.getMarkdown() ?? '');
  }

  firstUpdated() {
    const { front, body } = splitFrontmatter(this.markdown);
    this.front = front;
    this.editor = new Editor({
      element: this.querySelector<HTMLElement>('.nt-editor')!,
      extensions: [
        StarterKit.configure({ blockquote: false }),
        Callout,
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({ placeholder: 'Écris quelque chose, ou tape / pour les blocs…' }),
        Markdown,
        SlashMenu,
        WikiLink.configure({
          notes: () => this.links,
          onOpen: (target) => this.dispatchEvent(new CustomEvent('open-link', { detail: target })),
        }),
        Tag.configure({
          tags: () => this.tags,
          onOpen: (tag) => this.dispatchEvent(new CustomEvent('open-tag', { detail: tag })),
        }),
        RapidLog.configure({ enabled: () => this.bujo }),
        BlockHandle,
      ],
      content: body,
      contentType: 'markdown',
      onUpdate: ({ editor }) => {
        this.emitted = this.front + editor.getMarkdown();
        this.dispatchEvent(new CustomEvent('change', { detail: this.emitted }));
      },
    });
  }

  updated(changed: Map<string, unknown>) {
    if (this.editor && changed.has('links')) refreshLinks(this.editor);
    if (this.editor && changed.has('bujo')) {
      this.querySelector('.nt-editor')?.classList.toggle('bujo', this.bujo);
      refreshRapidLog(this.editor.view);
    }
    if (!this.editor) return;
    // Another note: its text, with no undo back into the previous one (see replaceDoc).
    if (changed.has('noteId') && changed.get('noteId') !== undefined) {
      const { front, body } = splitFrontmatter(this.markdown);
      this.front = front;
      this.emitted = this.markdown;
      return replaceDoc(this.editor, body);
    }
    // Serializing the document is the costly part of a keystroke: skip it when `markdown` is our own echo.
    if (!changed.has('markdown') || this.markdown === this.emitted || this.markdown === this.full) return;
    const { front, body } = splitFrontmatter(this.markdown);
    this.front = front;
    this.emitted = this.markdown;
    if (body !== this.editor.getMarkdown()) {
      this.editor.commands.setContent(body, { contentType: 'markdown', emitUpdate: false });
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.editor?.destroy();
  }

  render() {
    return html`<div class="nt-editor"></div>`;
  }
}
customElements.define('note-editor', NoteEditor);

declare global {
  interface HTMLElementTagNameMap {
    'note-editor': NoteEditor;
  }
}
