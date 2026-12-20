// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { Markdown } from '@tiptap/markdown';
import { Images } from './image';

const md = `Sortie du dimanche

![](attachments/20261220-velo.png)

![logo](https://ex.com/logo.png) et du texte`;

const open: Editor[] = [];
afterEach(async () => {
  // Images still loading finish before the editors (and the test's document) go.
  await new Promise((r) => setTimeout(r, 0));
  for (const e of open.splice(0)) e.destroy();
});

const editor = (content = md) => {
  const load = vi.fn(async (_path: string) => new Blob(['x'], { type: 'image/png' }));
  const save = vi.fn(async (_file: File) => 'attachments/new.png');
  const element = document.createElement('div');
  const e = new Editor({ element, extensions: [StarterKit, Markdown, Images.configure({ load, save })], content, contentType: 'markdown' });
  open.push(e);
  return { e, element, load, save };
};

describe('Images', () => {
  it('writes images back as Markdown, unchanged', () => {
    expect(editor().e.getMarkdown()).toBe(md);
  });

  it('reads attachments from the store once, and leaves web images to the browser', async () => {
    const content = md.replace('velo', 'rando%202');
    const { element, load } = editor(content);
    await vi.waitFor(() => expect(element.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/));
    expect(load).toHaveBeenCalledWith('attachments/20261220-rando 2.png');
    // Opened again: shown from the page's copy.
    const again = editor(content);
    expect(again.element.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/);
    expect(again.load).not.toHaveBeenCalled();
    expect(element.querySelectorAll('img:not(.ProseMirror-separator)')[1].getAttribute('src')).toBe('https://ex.com/logo.png');
  });

  it('saves a picked image and puts it at the cursor', async () => {
    const { e, save } = editor();
    e.commands.focus('end');
    await e.storage.image.insert([
      new File(['x'], 'photo.png', { type: 'image/png' }),
      new File(['y'], 'notes.txt', { type: 'text/plain' }),
    ]);
    expect(save).toHaveBeenCalledTimes(1);
    expect(e.getMarkdown()).toContain('![](attachments/new.png)');
  });
});
