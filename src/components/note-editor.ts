import { LitElement, html } from 'lit';
import { Editor } from '@tiptap/core';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Placeholder } from '@tiptap/extensions';
import { Markdown } from '@tiptap/markdown';
import { SlashMenu } from './slash-menu';
import { Kit } from '../editor/kit';
import { Raw, keepWordUnderscores } from '../editor/raw';
import { Callout } from '../editor/callout';
import { BlockHandle } from '../editor/block-handle';
import { splitFrontmatter } from '../notes/frontmatter';
import { WikiLink, refreshLinks, type LinkTarget } from '../editor/wiki-link';
import { Tag } from '../editor/tag';
import { RapidLog, refreshRapidLog } from '../editor/rapid-log';
import { replaceDoc } from '../editor/replace-doc';
import { Tables } from '../editor/table';
import { Images } from '../editor/image';

/** Where the note's images (attachments) are read and saved: the app's store (see app-shell.ts). */
export interface AttachmentAccess {
  load: (path: string) => Promise<Blob | undefined>;
  save: (file: File) => Promise<string>;
}

/**
 * Block editor (TipTap) that reads and emits Markdown.
 * Renders in light DOM so ProseMirror and global styles work without shadow-DOM issues.
 * Front matter (`---` … `---`) is kept aside and not shown in the editor.
 * Fires `change` with `detail: string` (the whole Markdown) on each edit,
 * `open-link` with `detail: string` (the target) when a `[[wiki link]]` is clicked,
 * `open-tag` with `detail: string` (the tag, without `#`) when a `#tag` is clicked,
 * and `image-error` with `detail: string` (the message) when an image can't be saved.
 * With `bujo` (a daily note), bullets read as a rapid log: dashes for notes, rings for events.
 */
export class NoteEditor extends LitElement {
  static properties = {
    noteId: { type: String },
    markdown: { type: String },
    links: { attribute: false },
    tags: { attribute: false },
    bujo: { type: Boolean },
    attachments: { attribute: false },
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
  /** Reads and saves images; without it, images of the notes folder don't show and none can be added. */
  declare attachments?: AttachmentAccess;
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
        Kit.configure({ blockquote: false }),
        Raw,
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
        Tables,
        Images.configure({
          load: async (path) => this.attachments?.load(path),
          save: async (file) => {
            if (!this.attachments) throw new Error('Ce stockage ne garde pas les images');
            return this.attachments.save(file);
          },
          onError: (message) => this.dispatchEvent(new CustomEvent('image-error', { detail: message })),
        }),
        BlockHandle,
      ],
      content: body,
      contentType: 'markdown',
      onUpdate: ({ editor }) => {
        this.emitted = this.front + editor.getMarkdown();
        this.dispatchEvent(new CustomEvent('change', { detail: this.emitted }));
      },
    });
    keepWordUnderscores(this.editor);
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

  /** `/` › Image: the system's file picker (photos on a phone), then the images go at the cursor. */
  private pickImage = () => {
    this.querySelector<HTMLInputElement>('input[type=file]')?.click();
  };

  private picked(e: Event) {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (files.length) void this.editor?.storage.image.insert(files);
  }

  render() {
    return html`<div class="nt-editor" @pick-image=${this.pickImage}></div>
      <input type="file" accept="image/*" multiple hidden @change=${this.picked} />`;
  }
}
customElements.define('note-editor', NoteEditor);

declare global {
  interface HTMLElementTagNameMap {
    'note-editor': NoteEditor;
  }
}
