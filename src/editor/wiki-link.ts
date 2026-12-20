import { InputRule, Node, mergeAttributes, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import Suggestion from '@tiptap/suggestion';
import { linkKey } from '../notes/links';
import { SuggestPopup } from './suggest-popup';

/**
 * Obsidian-style `[[Note]]` / `[[Note|alias]]` link, kept as an inline node so the
 * Markdown writer puts it back as is (as text, `[` would be escaped to `\[`).
 * Typing `[[` suggests notes; typing `]]` turns the text into a link; a click opens the note;
 * Backspace right after a link turns it back into text to edit it.
 */
export interface LinkTarget {
  /** Note title (file name without .md). */
  title: string;
  /** Folder, shown as a hint when two notes share a title. */
  folder: string;
}

export interface WikiLinkOptions {
  /** Notes that links can point to, read on each keystroke. */
  notes: () => LinkTarget[];
  /** Called with the link target on click. */
  onOpen: (target: string) => void;
}

interface Item {
  label: string;
  hint: string;
  target: string;
}

const COMPLETE = /\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]$/;
const AT_START = /^\[\[([^[\]|\n]+?)(?:\|([^[\]\n]+?))?\]\]/;
const MAX_ITEMS = 8;
const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const refresh = new PluginKey('wikiLinkRefresh');

/** Notes whose title contains the query, starting matches first; plus "create" when nothing matches exactly. */
export function linkItems(query: string, notes: LinkTarget[]): Item[] {
  const q = norm(query.trim());
  const hits = notes
    .filter((n) => norm(n.title).includes(q))
    .sort((a, b) => Number(!norm(a.title).startsWith(q)) - Number(!norm(b.title).startsWith(q)) || a.title.localeCompare(b.title))
    .slice(0, MAX_ITEMS)
    .map((n) => ({ label: n.title, hint: n.folder, target: n.title }));
  const name = query.trim();
  if (name && !notes.some((n) => linkKey(n.title) === linkKey(name)))
    hits.push({ label: `Créer « ${name} »`, hint: 'nouvelle note', target: name });
  return hits;
}

/** Tells the editor that the list of notes changed, so missing-note links are restyled. */
export const refreshLinks = (editor: Editor) => editor.view.dispatch(editor.state.tr.setMeta(refresh, true));

export const WikiLink = Node.create<WikiLinkOptions>({
  name: 'wikiLink',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return { notes: () => [], onOpen: () => {} };
  },

  addAttributes() {
    return {
      target: { default: '', parseHTML: (el) => el.getAttribute('data-target') ?? '' },
      alias: { default: null, parseHTML: (el) => el.getAttribute('data-alias') },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-target]' }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const { target, alias } = node.attrs as { target: string; alias: string | null };
    return [
      'span',
      mergeAttributes(HTMLAttributes, { class: 'wikilink', 'data-target': target, 'data-alias': alias, role: 'link', title: target }),
      alias || target,
    ];
  },

  renderText({ node }) {
    return node.attrs.alias || node.attrs.target;
  },

  markdownTokenizer: {
    name: 'wikiLink',
    level: 'inline',
    start: (src: string) => src.indexOf('[['),
    tokenize: (src: string) => {
      const m = AT_START.exec(src);
      return m ? { type: 'wikiLink', raw: m[0], target: m[1].trim(), alias: m[2]?.trim() } : undefined;
    },
  },

  parseMarkdown(token, helpers) {
    return helpers.createNode('wikiLink', { target: token.target, alias: token.alias ?? null });
  },

  renderMarkdown(node) {
    const { target, alias } = node.attrs as { target: string; alias: string | null };
    return `[[${target}${alias ? `|${alias}` : ''}]]`;
  },

  addInputRules() {
    return [
      new InputRule({
        find: COMPLETE,
        handler: ({ state, range, match }) => {
          const node = this.type.create({ target: match[1].trim(), alias: match[2]?.trim() ?? null });
          state.tr.replaceWith(range.from, range.to, node);
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { selection, tr } = this.editor.state;
        const before = selection.$from.nodeBefore;
        if (!selection.empty || before?.type !== this.type) return false;
        const { target, alias } = before.attrs as { target: string; alias: string | null };
        const text = `[[${target}${alias ? `|${alias}` : ''}`;
        this.editor.view.dispatch(tr.insertText(text, selection.from - before.nodeSize, selection.from));
        return true;
      },
    };
  },

  addProseMirrorPlugins() {
    const { notes, onOpen } = this.options;
    const type = this.type;
    // The known titles, rebuilt only when the list of notes changes (not on every keystroke).
    let cache: { list: LinkTarget[]; keys: Set<string> } | undefined;
    const knownKeys = () => {
      const list = notes();
      if (cache?.list !== list) cache = { list, keys: new Set(list.map((n) => linkKey(n.title))) };
      return cache.keys;
    };
    const missing = (doc: import('@tiptap/pm/model').Node) => {
      const known = knownKeys();
      const decos: Decoration[] = [];
      doc.descendants((node, pos) => {
        if (node.type === type && !known.has(linkKey(node.attrs.target)))
          decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'missing' }));
      });
      return DecorationSet.create(doc, decos);
    };
    return [
      new Plugin({
        key: refresh,
        state: {
          init: (_, state) => missing(state.doc),
          apply: (tr, old) => (tr.docChanged || tr.getMeta(refresh) ? missing(tr.doc) : old),
        },
        props: {
          decorations(state) {
            return this.getState(state);
          },
          handleClickOn(_view, _pos, node, _nodePos, event) {
            if (node.type !== type || event.button !== 0) return false;
            event.preventDefault();
            onOpen(node.attrs.target);
            return true;
          },
        },
      }),
      Suggestion<Item, Item>({
        editor: this.editor,
        pluginKey: new PluginKey('wikiLinkSuggest'),
        char: '[[',
        allowSpaces: true,
        allowedPrefixes: null,
        items: ({ query }) => linkItems(query, notes()),
        command: ({ editor, range, props }) =>
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .insertContent([
              { type: 'wikiLink', attrs: { target: props.target } },
              { type: 'text', text: ' ' },
            ])
            .run(),
        render: () => {
          let popup: SuggestPopup<Item> | undefined;
          return {
            onStart: (p) => {
              popup = new SuggestPopup<Item>(p.editor.view.dom.parentElement!, 'Tape un titre de note');
              popup.update(p.items, p.clientRect?.(), p.command);
            },
            onUpdate: (p) => popup?.update(p.items, p.clientRect?.(), p.command),
            onKeyDown: ({ event }) => {
              if (event.key === 'Escape') {
                popup?.destroy();
                popup = undefined;
                return true;
              }
              return popup?.key(event) ?? false;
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
