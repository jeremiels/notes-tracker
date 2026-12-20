import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { Callout } from './callout';

const roundTrip = (md: string) =>
  new Editor({
    extensions: [StarterKit.configure({ blockquote: false }), Callout, Markdown],
    content: md,
    contentType: 'markdown',
  }).getMarkdown();

describe('callout', () => {
  it('keeps Obsidian callouts unescaped', () => {
    expect(roundTrip('> [!note] Titre\n> corps')).toBe('> [!note] Titre\n> corps');
    expect(roundTrip('> [!warning]\n> Attention')).toBe('> [!warning] Attention');
  });
  it('leaves plain quotes alone', () => {
    expect(roundTrip('> une citation')).toBe('> une citation');
  });
});
