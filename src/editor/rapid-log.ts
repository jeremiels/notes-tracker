import { Extension, InputRule } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { EVENT_MARK } from '../journal/rapid-log';

/**
 * Rapid logging in the editor of a daily note: a bullet starting with `○ ` is an event
 * (its ring replaces the bullet), other bullets are notes (shown as dashes, by CSS on
 * `.nt-editor.bujo`), and typing `o ` at the start of a bullet writes the ring.
 * The Markdown stays `- ○ texte`, readable in Obsidian.
 */
export interface RapidLogOptions {
  /** True in a daily note, read on each change. */
  enabled: () => boolean;
}

/** Bullet items whose text starts with the event ring. Exported for tests. */
export function findEvents(doc: PMNode): { item: number; size: number; ring: number }[] {
  const out: { item: number; size: number; ring: number }[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== 'listItem') return true;
    const first = node.firstChild;
    if (first?.isTextblock && first.textContent.startsWith(`${EVENT_MARK} `)) out.push({ item: pos, size: node.nodeSize, ring: pos + 2 });
    return true;
  });
  return out;
}

const key = new PluginKey<DecorationSet>('rapidLog');

const decorate = (doc: PMNode, on: boolean) =>
  on
    ? DecorationSet.create(
        doc,
        findEvents(doc).flatMap((e) => [
          Decoration.node(e.item, e.item + e.size, { class: 'bujo-event' }),
          Decoration.inline(e.ring, e.ring + 1, { class: 'bujo-ring' }),
        ]),
      )
    : DecorationSet.empty;

export const RapidLog = Extension.create<RapidLogOptions>({
  name: 'rapidLog',

  addOptions() {
    return { enabled: () => false };
  },

  addInputRules() {
    const { enabled } = this.options;
    return [
      new InputRule({
        find: /^[oO] $/,
        handler: ({ state, range }) => {
          const $from = state.doc.resolve(range.from);
          if (!enabled() || $from.depth < 2 || $from.node(-1).type.name !== 'listItem') return null;
          state.tr.insertText(`${EVENT_MARK} `, range.from, range.to);
        },
      }),
    ];
  },

  addProseMirrorPlugins() {
    const { enabled } = this.options;
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => decorate(state.doc, enabled()),
          // A transaction with the `rapidLog` meta asks for a redraw (the note became, or stopped being, a journal).
          apply: (tr, old) => (tr.docChanged || tr.getMeta(key) ? decorate(tr.doc, enabled()) : old),
        },
        props: {
          decorations(state) {
            return key.getState(state);
          },
        },
      }),
    ];
  },
});

/** Redraws the event marks after `enabled()` changed. */
export const refreshRapidLog = (view: {
  state: import('@tiptap/pm/state').EditorState;
  dispatch: (tr: import('@tiptap/pm/state').Transaction) => void;
}) => view.dispatch(view.state.tr.setMeta(key, true));
