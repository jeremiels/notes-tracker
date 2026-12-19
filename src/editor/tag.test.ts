import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { WikiLink } from './wiki-link';
import { Tag, findTags, tagItems } from './tag';

const editor = (md: string) =>
  new Editor({ extensions: [StarterKit, Markdown, WikiLink, Tag], content: md, contentType: 'markdown' });

describe('editor tags', () => {
  it('finds tags at their document positions, after links too, not in code', () => {
    const e = editor('#projet et [[Note]] puis #sport/vélo\n\n`#code` et #fin\n\n```\n#bloc\n```');
    const found = findTags(e.state.doc);
    expect(found.map((t) => t.tag)).toEqual(['projet', 'sport/vélo', 'fin']);
    for (const t of found) expect(e.state.doc.textBetween(t.from, t.to)).toBe(`#${t.tag}`);
  });
  it('keeps tags as plain text in the Markdown', () => {
    expect(editor('#projet au début, et #autre').getMarkdown()).toBe('#projet au début, et #autre');
  });
  it('suggests known tags, starting matches first', () => {
    expect(tagItems('ve', ['travail', 'sport/velo', 'velo', 'reve']).map((i) => i.tag)).toEqual(['sport/velo', 'velo', 'reve']);
    expect(tagItems('velo', ['velo'])).toEqual([]);
  });
});
