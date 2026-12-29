import Blockquote from '@tiptap/extension-blockquote';

/**
 * Blockquote that also handles Obsidian callouts: `> [!note] Titre`.
 * The `[!type]` marker is kept as the `callout` attribute (not as text, which
 * the Markdown writer would escape to `\[!note\]`) and written back on save, with its fold sign
 * (`[!note]-` closed, `[!note]+` open) as the `fold` attribute.
 */
const MARKER = /^\[!([\w-]+)\]([-+]?)[ \t]*\n?/;

type Json = { type?: string; text?: string; content?: Json[] };

export const Callout = Blockquote.extend({
  addAttributes() {
    return {
      callout: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-callout'),
        renderHTML: (a) => (a.callout ? { 'data-callout': a.callout, class: 'callout' } : {}),
      },
      fold: {
        default: '',
        parseHTML: (el) => el.getAttribute('data-fold') ?? '',
        renderHTML: (a) => (a.fold ? { 'data-fold': a.fold } : {}),
      },
    };
  },

  parseMarkdown(token, helpers) {
    const children = (helpers.parseBlockChildren ?? helpers.parseChildren)(token.tokens || []) as Json[];
    const text = children[0]?.type === 'paragraph' ? children[0].content?.[0] : undefined;
    const m = text?.type === 'text' && text.text ? MARKER.exec(text.text) : null;
    if (m && text) {
      text.text = text.text!.slice(m[0].length);
      if (!text.text) children[0].content!.shift();
    }
    return helpers.createNode('blockquote', m ? { callout: m[1].toLowerCase(), fold: m[2] } : undefined, children as never);
  },

  renderMarkdown(node, h, ctx) {
    const md = this.parent!(node, h, ctx) as string;
    const type = node.attrs?.callout;
    if (!type) return md;
    const mark = `[!${type}]${node.attrs?.fold ?? ''}`;
    return md.startsWith('> ') ? `> ${mark} ${md.slice(2)}` : `> ${mark}\n${md}`;
  },
});
