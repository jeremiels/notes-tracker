import type { Editor } from '@tiptap/core';
import { EditorState } from '@tiptap/pm/state';

/**
 * Shows another Markdown text in the editor (another note, or the open one changed elsewhere) as a
 * fresh start: no `update` event, and an empty undo history. Otherwise Ctrl+Z right after switching
 * notes would bring back the previous note's text, and save it into this one.
 */
export function replaceDoc(editor: Editor, markdown: string) {
  editor.commands.setContent(markdown, { contentType: 'markdown', emitUpdate: false });
  const { state, view } = editor;
  view.updateState(EditorState.create({ schema: state.schema, doc: state.doc, plugins: state.plugins }));
}
