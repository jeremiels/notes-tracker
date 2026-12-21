import { Extension, Mark, Node, type Editor } from '@tiptap/core';

/**
 * Markdown the editor has no block or style for, kept as written: HTML (`<details>`, `<kbd>`,
 * comments), footnotes, link definitions, Obsidian embeds (`![[photo.png]]`) and comments (`%%…%%`),
 * and math (`$…$`, `$$…$$`). Without this, TipTap drops the tags it doesn't know and escapes the rest
 * (`$a\_1$`), so typing one letter in a note would damage them.
 *
 * It shows as its source, editable like code: inside a line as a mark, on its own as a block.
 * Both have `code: true`, which is what makes the Markdown writer put their text back unescaped.
 */

/** Tags the editor has a style for: TipTap reads these (and `<a href>`). Everything else stays raw. */
const KNOWN = /^<\/?(?:strong|b|em|i|u|s|del|strike|code|br|a(?=\s[^>]*\bhref=|>))(?=[\s/>])/i;
const TAG = /^<\/?[a-z][\w-]*(?:\s(?:"[^"]*"|'[^']*'|[^<>"'])*)?\/?>/i;

const INLINE = [
  /^<!--[\s\S]*?-->/,
  // An anchor to link to: whole, as its `</a>` alone reads like a link's.
  /^<a\s(?![^>]*\bhref=)[^>]*>\s*<\/a>/i,
  /^!\[\[[^[\]\n]+\]\]/,
  /^\[\^[^\]\s]+\]/,
  /^%%[^%\n]+%%/,
  /^\$\$[^$\n]+\$\$/,
  // As in Obsidian: no space just inside the `$`, no digit after (« 5 $ et 10 $ » stays text).
  /^\$(?![\s$])(?:\\.|[^$\\\n])*?(?<!\s)\$(?!\d)/,
];
const START = /<[!/a-z]|!\[\[|\[\^|%%|\$/gi;

/** The raw Markdown at the start of `src`, if any. */
export function rawInline(src: string): string | undefined {
  for (const re of INLINE) {
    const m = re.exec(src);
    if (m) return m[0];
  }
  return KNOWN.test(src) ? undefined : TAG.exec(src)?.[0];
}

const BLOCK = [
  /^\$\$[\s\S]+?\$\$[ \t]*(?:\n+|$)/,
  /^%%[ \t]*\n[\s\S]*?\n%%[ \t]*(?:\n+|$)/,
  // A footnote: its line, the lines that go on with it, and its indented paragraphs.
  /^\[\^[^\]\s]+\]:[^\n]*(?:\n(?!\[\^)[^\n]*\S[^\n]*|\n[ \t]*\n(?: {2,}|\t)[^\n]*\S[^\n]*)*(?:\n+|$)/,
];

const RawMark = Mark.create({
  name: 'raw',
  code: true,
  inclusive: false,

  parseHTML() {
    return [{ tag: 'span[data-raw]' }];
  },
  renderHTML() {
    return ['span', { 'data-raw': '', class: 'nt-raw', spellcheck: 'false' }, 0];
  },

  markdownTokenizer: {
    name: 'raw',
    level: 'inline',
    start: (src: string) => {
      for (const m of src.matchAll(START)) if (rawInline(src.slice(m.index))) return m.index;
      return -1;
    },
    tokenize: (src: string) => {
      const raw = rawInline(src);
      return raw ? { type: 'raw', raw, text: raw } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.applyMark('raw', [helpers.createTextNode(token.raw ?? '')]),
  renderMarkdown: (node, helpers) => helpers.renderChildren(node),
});

const RawBlock = Node.create({
  name: 'rawBlock',
  group: 'block',
  content: 'text*',
  marks: '',
  code: true,
  defining: true,

  parseHTML() {
    return [{ tag: 'pre[data-raw]', preserveWhitespace: 'full', priority: 100 }];
  },
  renderHTML() {
    return ['pre', { 'data-raw': '', class: 'nt-raw', spellcheck: 'false' }, 0];
  },

  markdownTokenizer: {
    name: 'rawBlock',
    level: 'block',
    start: (src: string) => src.search(/^(?:\$\$|%%[ \t]*$|\[\^[^\]\s]+\]:)/m),
    tokenize: (src: string) => {
      for (const re of BLOCK) {
        const m = re.exec(src);
        if (m) return { type: 'rawBlock', raw: m[0] };
      }
      return undefined;
    },
  },
  parseMarkdown: (token, helpers) => rawBlock(token.raw ?? '', helpers.createNode, helpers.createTextNode),
  renderMarkdown: (node, helpers) => (node.content ? helpers.renderChildren(node.content) : ''),
});

type Make = import('@tiptap/core').MarkdownParseHelpers;
const rawBlock = (raw: string, createNode: Make['createNode'], createTextNode: Make['createTextNode']) => {
  const text = raw.replace(/\s+$/, '');
  return text ? createNode('rawBlock', undefined, [createTextNode(text)]) : [];
};

/** Blocks that marked reads by itself: HTML, and link definitions (`[1]: https://…`). */
const reader = (name: string, token: string) =>
  Extension.create({
    name,
    markdownTokenName: token,
    parseMarkdown: (t, helpers) => rawBlock(t.raw ?? '', helpers.createNode, helpers.createTextNode),
  });

export const Raw = Extension.create({
  name: 'rawMarkdown',
  addExtensions() {
    return [RawMark, RawBlock, reader('rawHtml', 'html'), reader('rawDefinition', 'def')];
  },
});

/**
 * An underscore between two letters or digits means nothing in Markdown, but TipTap escapes it:
 * `#mon_tag` became `#mon\_tag`, no longer that tag. Such underscores are written as they are.
 * (`escapeMarkdownSyntax` is private to TipTap: raw.test.ts fails if an upgrade renames it.)
 */
export function keepWordUnderscores(editor: Editor) {
  const writer = editor.markdown as unknown as { escapeMarkdownSyntax: (text: string) => string } | undefined;
  if (!writer) return;
  writer.escapeMarkdownSyntax = (text) => text.replace(/[\\`*[\]~]|(?<![\p{L}\p{N}]_*)_|_(?!_*[\p{L}\p{N}])/gu, String.raw`\$&`);
}
