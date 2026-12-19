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

/**
 * Block editor (TipTap) that reads and emits Markdown.
 * Renders in light DOM so ProseMirror and global styles work without shadow-DOM issues.
 * Front matter (`---` … `---`) is kept aside and not shown in the editor.
 * Fires `change` with `detail: string` (the whole Markdown) on each edit.
 */
export class NoteEditor extends LitElement {
  static properties = { markdown: { type: String } };
  declare markdown: string;
  private editor?: Editor;
  /** Front matter of the current note, put back in front of the body on each change. */
  private front = '';

  constructor() {
    super();
    this.markdown = '';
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
        BlockHandle,
      ],
      content: body,
      contentType: 'markdown',
      onUpdate: ({ editor }) =>
        this.dispatchEvent(new CustomEvent('change', { detail: this.front + editor.getMarkdown() })),
    });
  }

  updated(changed: Map<string, unknown>) {
    if (!this.editor || !changed.has('markdown')) return;
    if (this.markdown === this.full) return;
    const { front, body } = splitFrontmatter(this.markdown);
    this.front = front;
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
