import Image, { type ImageOptions as BaseOptions } from '@tiptap/extension-image';
import { Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { attachmentKey, isAttachment } from '../storage/attachments';

/**
 * Markdown images: `![légende](attachments/…)` for files of the notes folder, or a web address.
 * An attachment's path means nothing to the browser: its file is read from the store and shown
 * through a blob: URL. Pasting, dropping or picking (`/` › Image) an image saves it as an
 * attachment (see storage/attachments.ts) and puts it where the cursor or the drop is.
 * Inline, so `![](…)` inside a line of text stays where it is; shown as a block by the styles.
 */
export interface ImageOptions extends BaseOptions {
  /** Reads an attachment by its path from the notes root. */
  load: (path: string) => Promise<Blob | undefined>;
  /** Saves an image as an attachment; returns its path (written in the Markdown). */
  save: (file: File) => Promise<string>;
  /** A save that failed (too large, no storage): the message to show. */
  onError: (message: string) => void;
}

/** Blob URLs of the attachments shown in this page, by path: opening a note again reads nothing. */
const urls = new Map<string, string>();

const images = (files: Iterable<File> | null | undefined) => [...(files ?? [])].filter((f) => f.type.startsWith('image/'));

export const Images = Image.extend<ImageOptions, { insert: (files: File[]) => Promise<void> }>({
  addOptions() {
    return {
      ...this.parent!(),
      inline: true,
      allowBase64: false,
      load: async () => undefined,
      save: async () => {
        throw new Error('Pas de stockage pour les images');
      },
      onError: () => {},
    };
  },

  addNodeView() {
    const load = this.options.load;
    return ({ node }) => {
      const img = document.createElement('img');
      let shown = '';
      const show = (attrs: Record<string, string | null>) => {
        img.alt = attrs.alt ?? '';
        if (attrs.title) img.title = attrs.title;
        else img.removeAttribute('title');
        const src = attrs.src ?? '';
        if (src === shown) return;
        shown = src;
        if (!isAttachment(src)) return void (img.src = src);
        const key = attachmentKey(src);
        const known = urls.get(key);
        if (known) return void (img.src = known);
        img.removeAttribute('src');
        img.dataset.missing = '';
        img.title = 'Image en cours de chargement';
        void fetchInto(key, src, attrs.title);
      };
      const fetchInto = async (key: string, src: string, title: string | null) => {
        let blob: Blob | undefined;
        try {
          blob = await load(key);
        } catch {
          img.title = `Image illisible hors ligne : ${key}`;
          return;
        }
        if (shown !== src) return;
        if (!blob) return void (img.title = `Image introuvable : ${key}`);
        const url = URL.createObjectURL(blob);
        urls.set(key, url);
        img.src = url;
        delete img.dataset.missing;
        if (!title) img.removeAttribute('title');
      };
      show(node.attrs);
      return {
        dom: img,
        update: (next) => {
          if (next.type !== node.type) return false;
          show(next.attrs);
          return true;
        },
      };
    };
  },

  addStorage() {
    /** Saves the images and puts them at the cursor: the `/` › Image item (see note-editor.ts). */
    return { insert: async (_files: File[]) => {} };
  },

  addProseMirrorPlugins() {
    const { save, onError } = this.options;
    const type = this.type;
    /** Saves each image, then puts them one after the other at `pos` (default: the cursor). */
    const insert = async (view: EditorView, files: File[], pos = view.state.selection.from) => {
      for (const file of images(files)) {
        try {
          const path = await save(file);
          urls.set(path, URL.createObjectURL(file));
          const at = Math.min(pos, view.state.doc.content.size);
          view.dispatch(view.state.tr.insert(at, type.create({ src: path, alt: '' })));
          pos = at + 1;
        } catch (e) {
          onError(e instanceof Error ? e.message : String(e));
        }
      }
    };
    this.storage.insert = (files) => insert(this.editor.view, files);
    return [
      new Plugin({
        props: {
          handlePaste: (view, event) => {
            const files = images(event.clipboardData?.files);
            if (!files.length) return false;
            void insert(view, files);
            return true;
          },
          handleDrop: (view, event, _slice, moved) => {
            const files = images(event.dataTransfer?.files);
            if (moved || !files.length) return false;
            void insert(view, files, view.posAtCoords({ left: event.clientX, top: event.clientY })?.pos);
            return true;
          },
        },
      }),
    ];
  },
});

declare module '@tiptap/core' {
  interface Storage {
    image: { insert: (files: File[]) => Promise<void> };
  }
}
