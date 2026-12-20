import { Extension, type Editor } from '@tiptap/core';
import { NodeSelection, Plugin } from '@tiptap/pm/state';
import type { EditorView } from '@tiptap/pm/view';
import { Slice } from '@tiptap/pm/model';

/**
 * Notion-style block handle: hovering a block shows « + » (add a block below
 * and open the / menu) and « ⋮⋮ » (drag the block, or click to select it).
 * Plain DOM, positioned inside the editor's wrapper (`.nt-editor`). The handle follows the
 * row under the pointer anywhere from the left gutter to the right margin, so it stays put
 * on the way to it; list items get their own handle.
 */
const PLUS =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
const GRIP =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';

/** Pointer tracking reaches this far left of the text (the handle's gutter) and right of it. */
const GUTTER_LEFT = 80;
const GUTTER_RIGHT = 32;
/** List items get their own handle, like in Notion. */
const ITEMS = new Set(['listItem', 'taskItem']);

interface Block {
  pos: number;
  dom: HTMLElement;
  /** Left edge (viewport x) the handle sits against: the text, or the list holding the item. */
  left: number;
}

class HandleView {
  private el = document.createElement('div');
  private block?: Block;
  private wrap: HTMLElement;
  private frame = 0;
  private lastEvent?: PointerEvent;

  constructor(
    private view: EditorView,
    private editor: Editor,
  ) {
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
    grip.addEventListener('dragend', this.hide);
    this.el.append(plus, grip);
    this.wrap.append(this.el);
    // Track the pointer on the whole page, not just over the text: the handle lives in the
    // left gutter, and the way there (or the margins on either side) must keep it shown.
    document.addEventListener('pointermove', this.onPointer, { passive: true });
    document.documentElement.addEventListener('mouseleave', this.hide);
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

  private onPointer = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    this.lastEvent = e;
    if (!this.frame) this.frame = requestAnimationFrame(this.track);
  };

  private track = () => {
    this.frame = 0;
    const e = this.lastEvent;
    if (!e || this.view.dragging) return;
    // On the handle itself: keep the block it points at, even if the pointer drifts a little.
    if (!this.el.hidden && e.composedPath().includes(this.el)) return;
    const text = this.view.dom.getBoundingClientRect();
    const { clientX: x, clientY: y } = e;
    if (x < text.left - GUTTER_LEFT || x > text.right + GUTTER_RIGHT || y < text.top || y > text.bottom) return this.hide();
    const block = this.blockAt(y);
    if (!block) return this.hide();
    this.block = block;
    this.place(block);
  };

  /** The block on the row at `y`: a top-level block, or the innermost list item there. */
  private blockAt(y: number): Block | undefined {
    const doc = this.view.state.doc;
    let found: Block | undefined;
    let offset = 0;
    // Top-level: the last block that starts above y (so the gaps between blocks count too).
    for (let i = 0; i < doc.childCount; i++) {
      const dom = this.view.nodeDOM(offset);
      if (dom instanceof HTMLElement) {
        if (found && dom.getBoundingClientRect().top > y) break;
        found = { pos: offset, dom, left: dom.getBoundingClientRect().left };
      }
      offset += doc.child(i).nodeSize;
    }
    // Well below the last block (the editor's empty bottom area): no handle.
    if (found && offset === doc.content.size && y > found.dom.getBoundingClientRect().bottom + 16) return undefined;
    // Then down into lists, to the innermost item on that row.
    for (let deeper = found; deeper;) {
      const parent = doc.nodeAt(deeper.pos);
      if (!parent) break;
      deeper = undefined;
      parent.forEach((child, childOffset) => {
        if (deeper) return;
        const pos = found!.pos + 1 + childOffset;
        const list = child.type.name === 'bulletList' || child.type.name === 'orderedList' || child.type.name === 'taskList';
        if (!ITEMS.has(child.type.name) && !list) return;
        const dom = this.view.nodeDOM(pos);
        if (!(dom instanceof HTMLElement)) return;
        const r = dom.getBoundingClientRect();
        if (y < r.top || y > r.bottom) return;
        // Step into a nested list (no handle of its own) or onto an item.
        const listLeft = (dom.parentElement ?? dom).getBoundingClientRect().left;
        deeper = list ? { pos, dom, left: found!.left } : { pos, dom, left: listLeft };
      });
      if (deeper) found = deeper;
    }
    return found;
  }

  /** Puts the handle on the first line of the block, right against its left edge. */
  private place({ pos, dom, left }: Block) {
    // For a list item, center on its first paragraph rather than on the whole item.
    const isItem = ITEMS.has(this.view.state.doc.nodeAt(pos)?.type.name ?? '');
    const first = (isItem && dom.querySelector<HTMLElement>('p')) || dom;
    const style = getComputedStyle(first);
    const line = parseFloat(style.lineHeight) || 26;
    const wrapRect = this.wrap.getBoundingClientRect();
    const top = first.getBoundingClientRect().top - wrapRect.top + (parseFloat(style.paddingTop) || 0);
    this.el.hidden = false; // shown first, so that it has a width
    this.el.style.top = `${top + line / 2 - 14}px`;
    this.el.style.left = `${left - wrapRect.left - this.el.offsetWidth}px`;
  }

  /** Adds an empty block below (a new item in a list), or reuses an empty one, and types « / ». */
  private add = () => {
    const pos = this.block?.pos;
    const node = pos === undefined ? null : this.view.state.doc.nodeAt(pos);
    if (pos === undefined || !node) return;
    const chain = this.editor.chain().focus();
    const after = pos + node.nodeSize;
    if (ITEMS.has(node.type.name)) {
      if (node.childCount === 1 && node.firstChild!.content.size === 0) chain.setTextSelection(pos + 2);
      else chain.insertContentAt(after, { type: node.type.name, content: [{ type: 'paragraph' }] }).setTextSelection(after + 2);
    } else if (node.type.name === 'paragraph' && node.content.size === 0) chain.setTextSelection(pos + 1);
    else chain.insertContentAt(after, { type: 'paragraph' }).setTextSelection(after + 1);
    chain.insertContent('/').run();
  };

  private select = () => {
    if (!this.block) return;
    this.view.dispatch(this.view.state.tr.setSelection(NodeSelection.create(this.view.state.doc, this.block.pos)));
    this.view.focus();
  };

  private dragStart = (e: DragEvent) => {
    if (!this.block || !e.dataTransfer) return;
    const sel = NodeSelection.create(this.view.state.doc, this.block.pos);
    this.view.dispatch(this.view.state.tr.setSelection(sel));
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', sel.node.textContent);
    e.dataTransfer.setDragImage(this.block.dom, 0, 0);
    this.view.dragging = { slice: new Slice(sel.content().content, 0, 0), move: true };
  };

  update(view: EditorView, prev: { doc: unknown }) {
    if (view.state.doc !== prev.doc && !view.dragging) this.hide();
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    document.removeEventListener('pointermove', this.onPointer);
    document.documentElement.removeEventListener('mouseleave', this.hide);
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
