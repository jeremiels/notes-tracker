import Blockquote from '@tiptap/extension-blockquote';

/**
 * Blockquote that also handles Obsidian callouts: `> [!note] Titre`.
 * The `[!type]` marker is kept as the `callout` attribute (not as text, which
 * the Markdown writer would escape to `\[!note\]`) and written back on save.
 */
const MARKER = /^\[!([\w-]+)\][-+]?[ \t]*\n?/;

type Json = { type?: string; text?: string; content?: Json[] };

export const Callout = Blockquote.extend({
  addAttributes() {
    return {
      callout: {
        default: null,
        parseHTML: (el) => el.getAttribute('data-callout'),
        renderHTML: (a) => (a.callout ? { 'data-callout': a.callout, class: 'callout' } : {}),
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
    return helpers.createNode('blockquote', m ? { callout: m[1].toLowerCase() } : undefined, children as never);
  },

  renderMarkdown(node, h, ctx) {
    const md = this.parent!(node, h, ctx) as string;
    const type = node.attrs?.callout;
    if (!type) return md;
    return md.startsWith('> ') ? `> [!${type}] ${md.slice(2)}` : `> [!${type}]\n${md}`;
  },
});
