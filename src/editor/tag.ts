import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import Suggestion from '@tiptap/suggestion';
import { TAG, tagKey } from '../notes/tags';
import { norm } from '../notes/search';
import { SuggestPopup } from './suggest-popup';

/**
 * `#tags` stay plain text in the Markdown (as in Obsidian); the editor only styles them,
 * opens the tag on click, and suggests known tags after `#`.
 */
export interface TagOptions {
  /** Tags in use, most used first, read on each keystroke. */
  tags: () => string[];
  /** Called with the tag (without `#`) on click. */
  onOpen: (tag: string) => void;
}

interface Item {
  label: string;
  hint: string;
  tag: string;
}

const MAX_ITEMS = 8;

/** Known tags containing the query, those starting with it first. Exported for tests. */
export function tagItems(query: string, tags: string[]): Item[] {
  const q = norm(query);
  const starts = (t: string) => norm(t).startsWith(q) || norm(t).includes(`/${q}`);
  return tags
    .filter((t) => norm(t).includes(q) && tagKey(t) !== tagKey(query))
    .sort((a, b) => Number(!starts(a)) - Number(!starts(b)))
    .slice(0, MAX_ITEMS)
    .map((t) => ({ label: `#${t}`, hint: '', tag: t }));
}

/** Ranges of the tags written in the document, outside code. Exported for tests. */
export function findTags(doc: PMNode): { from: number; to: number; tag: string }[] {
  const out: { from: number; to: number; tag: string }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;
    // One character per inline leaf (links, line breaks) so offsets match document positions.
    const text = node.textBetween(0, node.content.size, undefined, '\ufffc');
    for (const m of text.matchAll(TAG)) {
      const tag = m[2].replace(/\/+$/, '');
      const from = pos + 1 + m.index + m[1].length;
      const to = from + 1 + tag.length;
      if (!doc.rangeHasMark(from, to, doc.type.schema.marks.code)) out.push({ from, to, tag });
    }
    return false;
  });
  return out;
}

const decorate = (doc: PMNode) =>
  DecorationSet.create(
    doc,
    findTags(doc).map((t) => Decoration.inline(t.from, t.to, { class: 'nt-tag', 'data-tag': t.tag })),
  );

export const Tag = Extension.create<TagOptions>({
  name: 'tag',

  addOptions() {
    return { tags: () => [], onOpen: () => {} };
  },

  addProseMirrorPlugins() {
    const { tags, onOpen } = this.options;
    return [
      new Plugin({
        key: new PluginKey('tagDecorations'),
        state: {
          init: (_, state) => decorate(state.doc),
          apply: (tr, old) => (tr.docChanged ? decorate(tr.doc) : old),
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleClick(_view, _pos, event) {
            const el = (event.target as HTMLElement | null)?.closest?.('[data-tag]');
            if (!el || event.button !== 0) return false;
            event.preventDefault();
            onOpen(el.getAttribute('data-tag')!);
            return true;
          },
        },
      }),
      Suggestion<Item, Item>({
        editor: this.editor,
        pluginKey: new PluginKey('tagSuggest'),
        char: '#',
        // Not right after a word (`C#`), and not for `# ` headings: a space ends the suggestion.
        allowedPrefixes: [' ', '('],
        items: ({ query }) => (query ? tagItems(query, tags()) : tagItems('', tags())),
        command: ({ editor, range, props }) => editor.chain().focus().insertContentAt(range, `#${props.tag} `).run(),
        render: () => {
          let popup: SuggestPopup<Item> | undefined;
          const show = (p: {
            editor: import('@tiptap/core').Editor;
            items: Item[];
            clientRect?: (() => DOMRect | null) | null;
            command: (i: Item) => void;
          }) => {
            // Only shown when there is something to suggest, so typing a new tag stays quiet.
            if (!p.items.length) {
              popup?.destroy();
              popup = undefined;
              return;
            }
            popup ??= new SuggestPopup<Item>(p.editor.view.dom.parentElement!);
            popup.update(p.items, p.clientRect?.(), p.command);
          };
          return {
            onStart: show,
            onUpdate: show,
            onKeyDown: ({ event }) => {
              if (!popup) return false;
              if (event.key === 'Escape') {
                popup.destroy();
                popup = undefined;
                return true;
              }
              return popup.key(event);
            },
            onExit: () => {
              popup?.destroy();
              popup = undefined;
            },
          };
        },
      }),
    ];
  },
});
