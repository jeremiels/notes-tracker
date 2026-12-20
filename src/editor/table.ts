import { TableKit, renderTableToMarkdown } from '@tiptap/extension-table';

/**
 * Markdown tables (GFM, as Obsidian writes them): `| a | b |` rows under a `| --- |` line.
 * The first row is the header. Tab goes to the next cell, and adds a row from the last one.
 * TipTap's writer wraps a table in blank lines on top of the blank line between blocks:
 * trimmed here, so saving a note doesn't add two empty lines around each table.
 */
export const Tables = TableKit.configure({
  table: { resizable: false },
}).extend({
  addExtensions() {
    const exts = this.parent?.() ?? [];
    return exts.map((ext) =>
      ext.name === 'table' ? ext.extend({ renderMarkdown: (node, h) => renderTableToMarkdown(node, h).replace(/^\n+|\n+$/g, '') }) : ext,
    );
  },
});
