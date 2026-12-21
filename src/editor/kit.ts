import StarterKit from '@tiptap/starter-kit';

/**
 * TipTap's starter kit, with paragraphs that keep an image standing alone on its line.
 * TipTap takes such an image out of its paragraph, as its images are blocks. Ours are inline (see
 * image.ts): left bare in the document, they made it invalid, and the first edit dropped the image.
 */
export const Kit = StarterKit.extend({
  addExtensions() {
    const exts = this.parent?.() ?? [];
    return exts.map((ext) =>
      ext.name === 'paragraph'
        ? ext.extend({
            parseMarkdown(token, helpers) {
              const tokens = token.tokens ?? [];
              if (tokens.length === 1 && tokens[0].type === 'image')
                return helpers.createNode('paragraph', undefined, helpers.parseInline(tokens));
              return this.parent!(token, helpers);
            },
          })
        : ext,
    );
  },
});
