// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { replaceDoc } from './replace-doc';

const editor = (md: string) =>
  new Editor({ element: document.createElement('div'), extensions: [StarterKit, Markdown], content: md, contentType: 'markdown' });
/** Types `text` at the end of the first paragraph, as one undoable step. */
const type = (e: Editor, text: string) => e.commands.command(({ tr }) => !!tr.insertText(text, e.state.doc.content.size - 1));

describe('replaceDoc', () => {
  it('setContent alone keeps the undo history: Ctrl+Z brings the previous note back', () => {
    const e = editor('Note A');
    type(e, ' modifiée');
    e.commands.setContent('Note B', { contentType: 'markdown', emitUpdate: false });
    e.commands.undo();
    expect(e.getMarkdown()).toBe('Note A');
  });

  it('starts the new text with an empty undo history', () => {
    const e = editor('Note A');
    type(e, ' modifiée');
    expect(e.can().undo()).toBe(true);
    replaceDoc(e, 'Note B');
    expect(e.can().undo()).toBe(false);
    e.commands.undo();
    expect(e.getMarkdown()).toBe('Note B');
  });

  it('does not emit an update', () => {
    const e = editor('Note A');
    let updates = 0;
    e.on('update', () => updates++);
    replaceDoc(e, 'Note B');
    expect(updates).toBe(0);
  });

  it('keeps undo working for edits made afterwards', () => {
    const e = editor('Note A');
    replaceDoc(e, 'Note B');
    type(e, ' suite');
    expect(e.getMarkdown()).toBe('Note B suite');
    e.commands.undo();
    expect(e.getMarkdown()).toBe('Note B');
  });
});
