import { describe, expect, it } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TaskItem, TaskList } from '@tiptap/extension-list';
import { Markdown } from '@tiptap/markdown';
import { WikiLink, linkItems } from './wiki-link';

const editor = (md: string) =>
  new Editor({ extensions: [StarterKit, TaskList, TaskItem, Markdown, WikiLink], content: md, contentType: 'markdown' });

describe('wiki link node', () => {
  it('reads and writes [[links]] unescaped', () => {
    const md = 'Voir [[Projet Alpha]] et [[Réunions/Point#Décisions|le point]].';
    const e = editor(md);
    expect(e.getMarkdown()).toBe(md);
    const nodes: string[] = [];
    e.state.doc.descendants((n) => void (n.type.name === 'wikiLink' && nodes.push(n.attrs.target)));
    expect(nodes).toEqual(['Projet Alpha', 'Réunions/Point#Décisions']);
  });

  it('works inside tasks and headings', () => {
    const md = '# Lié à [[Alpha]]\n\n- [ ] Relire [[Alpha]] @2026-12-20';
    expect(editor(md).getMarkdown()).toBe(md);
  });
});

describe('link suggestions', () => {
  const notes = [
    { title: 'Projet Alpha', folder: '' },
    { title: 'Alphabet', folder: 'Lectures' },
    { title: 'Courses', folder: '' },
  ];
  it('puts title starts first and offers to create', () => {
    expect(linkItems('alp', notes).map((i) => i.label)).toEqual(['Alphabet', 'Projet Alpha', 'Créer « alp »']);
  });
  it('does not offer to create an existing note', () => {
    expect(linkItems('courses', notes).map((i) => i.label)).toEqual(['Courses']);
  });
});
