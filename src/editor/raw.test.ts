// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import type { Editor } from '@tiptap/core';
import '../components/note-editor';

afterEach(() => document.body.replaceChildren());

/** The app's own editor, with `md` open. */
async function open(md: string): Promise<Editor> {
  const el = document.createElement('note-editor');
  el.markdown = md;
  document.body.append(el);
  await el.updateComplete;
  const { editor } = el as unknown as { editor: Editor };
  // Throws if the document breaks the schema (an image outside a paragraph…).
  editor.state.doc.check();
  return editor;
}
/** The Markdown saved after typing one letter at the end of the first line. */
async function edited(line: string, rest: string) {
  const editor = await open(`${line}\n\n${rest}`);
  editor.commands.insertContentAt(editor.state.doc.firstChild!.nodeSize - 1, 'Z');
  return editor.getMarkdown().trimEnd();
}

describe('Markdown the editor has no block for', () => {
  it.each([
    ['HTML blocks', '<details><summary>S</summary>\n\ntexte *en italique*\n\n</details>'],
    ['HTML on several lines', '<div align="center">\n  <img src="a.png" width="20">\n</div>\n\nfin'],
    ['HTML tags in a line', 'Tape <kbd>Ctrl</kbd> **<kbd>K</kbd> vite** <span style="color:red">ou *pas*</span>'],
    ['anchors', '<a id="ici"></a>Ancre'],
    ['HTML comments', 'visible <!-- caché --> suite\n\n<!-- tout_caché -->\n\nfin'],
    ['Obsidian comments', 'a %%ca_ché%% b\n\n%%\nsecret *x*\n%%\n\nfin'],
    ['footnotes', 'Texte[^1] et[^n].\n\n[^1]: note *a* http://x_y\n    suite\n\n[^n]: deux\n\nfin'],
    ['link definitions', '[1]: https://e.com\n\n[2]: https://f.com "Titre"\n\nfin'],
    ['math', '$a_1 * b_2 * c$ et\n\n$$\nx_1\n\ny_2\n$$\n\nfin'],
    ['Obsidian embeds', '![[photo.png]] et ![[Note#Titre]] et [[Note]]'],
    ['folded callouts', '> [!note]- Titre\n> texte'],
    ['raw text in lists', '- $x_1$\n- texte[^1]'],
    ['raw text in tasks', '- [ ] $x_1$ <kbd>K</kbd>\n- [x] fait'],
    ['raw text in quotes', '> <div>\n> a\n> </div>\n>\n> fin'],
    ['words with underscores', '#mon_tag et snake_case, https'],
  ])('keeps %s when the note is edited', async (_, md) => {
    expect(await edited('Début', md)).toBe(`DébutZ\n\n${md}`);
  });

  it('leaves code, prices and known tags to the editor', async () => {
    const md = '`<kbd>` `$a_1$` 5 $ et 10 $, $20 <u>souligné</u>\n\n```html\n<div>[^1]: x</div>\n```';
    expect(await edited('Début', md)).toBe(`DébutZ\n\n${md}`);
  });

  it('still escapes underscores that would read as emphasis', async () => {
    const editor = await open('');
    editor.commands.insertContent({ type: 'text', text: '_a_ b_c _' });
    expect(editor.getMarkdown()).toBe('\\_a\\_ b_c \\_');
  });

  it('lets raw text be edited in place', async () => {
    const editor = await open('$$\nx_1\n$$');
    editor.commands.insertContentAt(6, '2');
    expect(editor.getMarkdown().trimEnd()).toBe('$$\nx_21\n$$');
  });
});

describe('a note holding only an image', () => {
  it('opens, and keeps the image when text is added', async () => {
    const md = '![photo](https://ex.com/a.png)';
    const editor = await open(md);
    editor.commands.insertContentAt(editor.state.doc.firstChild!.nodeSize - 1, ' Z');
    expect(editor.getMarkdown().trimEnd()).toBe(`${md} Z`);
  });

  it('keeps images standing alone between paragraphs', async () => {
    expect(await edited('Début', '![](https://ex.com/a.png)\n\n![](https://ex.com/b.png)\n\nfin')).toBe(
      'DébutZ\n\n![](https://ex.com/a.png)\n\n![](https://ex.com/b.png)\n\nfin',
    );
  });
});
