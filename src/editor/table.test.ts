// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { Tables } from './table';
import { filterItems } from '../components/slash-menu';

const editor = (md: string) =>
  new Editor({ element: document.createElement('div'), extensions: [StarterKit, Markdown, Tables], content: md, contentType: 'markdown' });

const md = `Courses

| Nom            | Qté |
| -------------- | --- |
| Pommes         | 3   |
| Poires **bio** | 2   |

Fin`;

describe('Tables', () => {
  it('reads a GFM table and writes it back unchanged, with one blank line around it', () => {
    const e = editor(md);
    expect(e.getJSON().content?.[1].type).toBe('table');
    expect(e.getMarkdown()).toBe(md);
  });

  it('inserts a table with a header row', () => {
    const e = editor('Avant');
    e.commands.focus('end');
    e.commands.insertTable({ rows: 2, cols: 2, withHeaderRow: true });
    expect(e.getMarkdown()).toMatch(/\| --- \| --- \|/);
  });

  it('adds a row and a column from inside the table', () => {
    const e = editor(md);
    let cell = 0;
    e.state.doc.descendants((n, pos) => {
      if (!cell && n.type.name === 'tableCell') cell = pos + 2;
    });
    e.commands.setTextSelection(cell);
    expect(e.isActive('table')).toBe(true);
    const labels = filterItems('', e).map((i) => i.label);
    expect(labels).toContain('Ligne en dessous');
    expect(labels).not.toContain('Tableau');
    expect(filterItems('', editor('Texte')).map((i) => i.label)).not.toContain('Ligne en dessous');
    e.commands.addRowAfter();
    e.commands.addColumnAfter();
    const lines = e
      .getMarkdown()
      .split('\n')
      .filter((l) => l.startsWith('|'));
    expect(lines).toHaveLength(5);
    expect(lines[0].split('|')).toHaveLength(5);
  });
});
