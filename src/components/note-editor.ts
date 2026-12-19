import { LitElement, html } from 'lit';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { SlashMenu } from './slash-menu';

/**
 * Block editor (TipTap) that reads and emits Markdown.
 * Renders in light DOM so ProseMirror and global styles work without shadow-DOM issues.
 * Fires `change` with `detail: string` (the Markdown) on each edit.
 */
export class NoteEditor extends LitElement {
  static properties = { markdown: { type: String } };
  declare markdown: string;
  private editor?: Editor;

  constructor() {
    super();
    this.markdown = '';
  }

  protected createRenderRoot() {
    return this;
  }

  firstUpdated() {
    this.editor = new Editor({
      element: this.querySelector<HTMLElement>('.nt-editor')!,
      extensions: [
        StarterKit,
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({ placeholder: 'Écris quelque chose, ou tape / pour les blocs…' }),
        Markdown,
        SlashMenu,
      ],
      content: this.markdown,
      contentType: 'markdown',
      onUpdate: ({ editor }) =>
        this.dispatchEvent(new CustomEvent('change', { detail: editor.getMarkdown() })),
    });
  }

  updated(changed: Map<string, unknown>) {
    if (!this.editor || !changed.has('markdown')) return;
    if (this.markdown !== this.editor.getMarkdown()) {
      this.editor.commands.setContent(this.markdown, { contentType: 'markdown', emitUpdate: false });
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
