import { Extension, type Editor } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { Slice } from '@tiptap/pm/model';

/**
 * Notion-style block handle: hovering a block shows « + » (add a block below
 * and open the / menu) and « ⋮⋮ » (drag the block, or click to select it).
 * Plain DOM, positioned inside the editor's wrapper (`.nt-editor`).
 */
const PLUS = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const GRIP = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';

class HandleView {
  private el = document.createElement('div');
  private pos?: number;
  private wrap: HTMLElement;

  constructor(private view: EditorView, private editor: Editor) {
    this.wrap = view.dom.parentElement!;
    this.el.className = 'block-handle';
    this.el.hidden = true;
    const plus = this.button(PLUS, 'Ajouter un bloc en dessous');
    const grip = this.button(GRIP, 'Glisser pour déplacer, cliquer pour sélectionner');
    grip.classList.add('grip');
    grip.draggable = true;
    plus.addEventListener('click', this.add);
    grip.addEventListener('click', this.select);
    grip.addEventListener('dragstart', this.dragStart);
    grip.addEventListener('dragend', () => (this.el.hidden = true));
    this.el.append(plus, grip);
    this.wrap.append(this.el);
    view.dom.addEventListener('mousemove', this.onMove);
    this.wrap.addEventListener('mouseleave', this.hide);
  }

  private button(svg: string, title: string) {
    const b = document.createElement('button');
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.tabIndex = -1;
    b.innerHTML = svg;
    // Keep the editor's focus and selection, except on the grip (dragging needs the default).
    b.addEventListener('mousedown', (e) => !b.draggable && e.preventDefault());
    return b;
  }

  private hide = () => {
    this.el.hidden = true;
  };

  private onMove = (e: MouseEvent) => {
    const hit = this.view.posAtCoords({ left: e.clientX, top: e.clientY });
    if (!hit) return;
    const $pos = this.view.state.doc.resolve(hit.pos);
    const pos = $pos.depth > 0 ? $pos.before(1) : hit.inside >= 0 ? hit.inside : undefined;
    const dom = pos === undefined ? null : (this.view.nodeDOM(pos) as HTMLElement | null);
    if (pos === undefined || !(dom instanceof HTMLElement)) return;
    this.pos = pos;
    const style = getComputedStyle(dom);
    const line = parseFloat(style.lineHeight) || 24;
    const top = dom.getBoundingClientRect().top - this.wrap.getBoundingClientRect().top + (parseFloat(style.paddingTop) || 0);
    this.el.style.top = `${top + line / 2 - 12}px`;
    this.el.hidden = false;
  };

  /** Adds an empty paragraph below the block (or reuses an empty one) and types « / ». */
  private add = () => {
    const pos = this.pos;
    const node = pos === undefined ? null : this.view.state.doc.nodeAt(pos);
    if (pos === undefined || !node) return;
    const chain = this.editor.chain().focus();
    if (node.type.name === 'paragraph' && node.content.size === 0) chain.setTextSelection(pos + 1);
    else chain.insertContentAt(pos + node.nodeSize, { type: 'paragraph' }).setTextSelection(pos + node.nodeSize + 1);
    chain.insertContent('/').run();
  };

  private select = () => {
    if (this.pos === undefined) return;
    this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, this.pos)));
    this.view.focus();
  };

  private dragStart = (e: DragEvent) => {
    if (this.pos === undefined || !e.dataTransfer) return;
    const sel = NodeSelection.create(this.view.state.doc, this.pos);
    this.view.dispatch(this.view.state.tr.setSelection(sel));
    const dom = this.view.nodeDOM(this.pos);
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', sel.node.textContent);
    if (dom instanceof HTMLElement) e.dataTransfer.setDragImage(dom, 0, 0);
    this.view.dragging = { slice: new Slice(sel.content().content, 0, 0), move: true };
  };

  update(view: EditorView, prev: { doc: unknown }) {
    if (view.state.doc !== prev.doc && !view.dragging) this.hide();
  }

  destroy() {
    this.view.dom.removeEventListener('mousemove', this.onMove);
    this.wrap.removeEventListener('mouseleave', this.hide);
    this.el.remove();
  }
}

export const BlockHandle = Extension.create({
  name: 'blockHandle',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [new Plugin({ view: (view) => new HandleView(view, editor) })];
  },
});
