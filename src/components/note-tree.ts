import { LitElement, css, html, nothing, type TemplateResult } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import { icon } from '../ui/icon';
import { base } from '../ui/base';
import { title, folderOf, type NoteMeta } from '../storage/types';
import type { FolderNode } from '../notes/folders';

type Editing = { parent: string; path?: undefined } | { path: string; parent?: undefined };

/**
 * The sidebar's notes as a tree of folders, like Obsidian's file explorer.
 * Notes are dragged onto a folder (or the empty space below, for the root) to move them.
 * Fires `open-note` (id), `toggle-folder` (path), `move-note` ({ id, folder }), `new-note` (folder),
 * `create-folder` (path), `rename-folder` ({ path, name }) and `remove-folder` (path).
 */
export class NoteTree extends LitElement {
  static properties = {
    tree: { attribute: false },
    currentId: { attribute: false },
    open: { attribute: false },
    used: { attribute: false },
    glyph: { attribute: false },
    emptyText: { attribute: false },
    editing: { state: true },
    menu: { state: true },
    drop: { state: true },
  };

  declare tree: FolderNode;
  declare currentId?: string;
  /** Expanded folders. */
  declare open: Set<string>;
  /** Folders that hold a note, hidden ones included: those can't be deleted. */
  declare used: Set<string>;
  declare glyph: (id: string) => TemplateResult;
  declare emptyText: string;
  /** A folder being named: a new one in `parent`, or `path` being renamed. */
  declare editing?: Editing;
  /** Folder whose ⋯ menu is open. */
  declare menu?: string;
  /** Folder a dragged note would land in ("" = the root). */
  declare drop?: string;
  private dragged?: NoteMeta;

  constructor() {
    super();
    this.open = new Set();
    this.used = new Set();
    this.emptyText = 'Aucune note';
  }

  /** Shows a name field for a new folder in `parent` (from the sidebar's + button too). */
  newFolder(parent = '') {
    this.menu = undefined;
    if (parent && !this.open.has(parent)) this.emit('toggle-folder', parent);
    this.editing = { parent };
  }

  private emit(type: string, detail: unknown) {
    this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true }));
  }

  private closeMenu = (e: PointerEvent) => {
    if (this.menu === undefined) return;
    if (!e.composedPath().some((el) => el instanceof HTMLElement && el.classList.contains('folder-menu'))) this.menu = undefined;
  };

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('pointerdown', this.closeMenu);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('pointerdown', this.closeMenu);
  }

  protected updated(changed: Map<string, unknown>) {
    if (changed.has('editing') && this.editing) {
      const input = this.renderRoot.querySelector<HTMLInputElement>('input.name');
      input?.focus();
      input?.select();
    }
  }

  private commit(e: Event) {
    const editing = this.editing;
    if (!editing) return;
    this.editing = undefined;
    const name = (e.target as HTMLInputElement).value.trim();
    if (!name) return;
    if (editing.path !== undefined) this.emit('rename-folder', { path: editing.path, name });
    else this.emit('create-folder', editing.parent ? `${editing.parent}/${name}` : name);
  }

  private onKey(e: KeyboardEvent) {
    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
    if (e.key === 'Escape') {
      (e.target as HTMLInputElement).value = '';
      (e.target as HTMLInputElement).blur();
    }
  }

  private nameField(value: string, depth: number) {
    return html`<li>
      <span class="item editing" style="--depth: ${depth}">
        <span class="chev"></span>${icon('folder')}
        <input
          class="name"
          .value=${value}
          placeholder="Nom du dossier"
          aria-label="Nom du dossier"
          @keydown=${this.onKey}
          @blur=${this.commit}
        />
      </span>
    </li>`;
  }

  // Drag and drop: a note is dragged, a folder row (or a note's row, meaning its folder) is the target.
  private dragStart(e: DragEvent, note: NoteMeta) {
    this.dragged = note;
    e.dataTransfer!.effectAllowed = 'move';
    e.dataTransfer!.setData('text/plain', title(note.name));
  }

  private dragOver(e: DragEvent, folder: string) {
    if (!this.dragged) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer!.dropEffect = 'move';
    this.drop = folder;
  }

  private dropOn(e: DragEvent) {
    e.preventDefault();
    e.stopPropagation();
    const note = this.dragged;
    const folder = this.drop;
    this.dragEnd();
    if (note && folder !== undefined && folder !== folderOf(note)) this.emit('move-note', { id: note.id, folder });
  }

  private dragEnd() {
    this.dragged = undefined;
    this.drop = undefined;
  }

  private renderNote(n: NoteMeta, depth: number) {
    return html`<li>
      <button
        class="item ${n.id === this.currentId ? 'active' : ''}"
        style="--depth: ${depth}"
        draggable="true"
        @click=${() => this.emit('open-note', n.id)}
        @dragstart=${(e: DragEvent) => this.dragStart(e, n)}
        @dragend=${this.dragEnd}
        @dragover=${(e: DragEvent) => this.dragOver(e, folderOf(n))}
        @drop=${this.dropOn}
      >
        <span class="chev"></span>${this.glyph(n.id)}<span class="label">${title(n.name)}</span>
      </button>
    </li>`;
  }

  private renderMenu(f: FolderNode) {
    const used = this.used.has(f.path);
    const pick = (fn: () => void) => () => {
      this.menu = undefined;
      fn();
    };
    return html`<div class="folder-menu" role="menu" @keydown=${(e: KeyboardEvent) => e.key === 'Escape' && (this.menu = undefined)}>
      <button role="menuitem" @click=${pick(() => this.emit('new-note', f.path))}>${icon('plus')}Nouvelle note</button>
      <button role="menuitem" @click=${() => this.newFolder(f.path)}>${icon('folder-plus')}Nouveau sous-dossier</button>
      <button role="menuitem" @click=${pick(() => (this.editing = { path: f.path }))}>${icon('pencil')}Renommer</button>
      <button
        role="menuitem"
        class="danger"
        ?disabled=${used}
        title=${used ? 'Déplace d’abord les notes qu’il contient' : ''}
        @click=${pick(() => this.emit('remove-folder', f.path))}
      >
        ${icon('trash')}Supprimer le dossier
      </button>
    </div>`;
  }

  private renderFolder(f: FolderNode, depth: number): TemplateResult {
    const open = this.open.has(f.path);
    const row =
      this.editing?.path === f.path
        ? this.nameField(f.name, depth)
        : html`<li class="folder-row">
            <button
              class="item folder ${this.drop === f.path ? 'drop' : ''}"
              style="--depth: ${depth}"
              aria-expanded=${open}
              @click=${() => this.emit('toggle-folder', f.path)}
              @dragover=${(e: DragEvent) => this.dragOver(e, f.path)}
              @drop=${this.dropOn}
            >
              <span class="chev ${open ? 'open' : ''}">${icon('chevron')}</span>${icon(open ? 'folder-open' : 'folder')}
              <span class="label">${f.name}</span>
              ${f.count ? html`<span class="count">${f.count}</span>` : nothing}
            </button>
            <span class="actions ${this.menu === f.path ? 'shown' : ''}">
              <button
                class="icon-btn small"
                title="Nouvelle note dans ce dossier"
                aria-label=${`Nouvelle note dans ${f.name}`}
                @click=${() => this.emit('new-note', f.path)}
              >
                ${icon('plus')}
              </button>
              <button
                class="icon-btn small"
                title="Actions du dossier"
                aria-label=${`Actions du dossier ${f.name}`}
                aria-expanded=${this.menu === f.path}
                @click=${() => (this.menu = this.menu === f.path ? undefined : f.path)}
              >
                ${icon('more')}
              </button>
            </span>
            ${this.menu === f.path ? this.renderMenu(f) : nothing}
          </li>`;
    return html`${row}${open ? this.renderChildren(f, depth + 1) : nothing}`;
  }

  private renderChildren(f: FolderNode, depth: number): TemplateResult {
    return html` ${this.editing?.parent === f.path ? this.nameField('', depth) : nothing}
    ${repeat(
      f.folders,
      (c) => c.path,
      (c) => this.renderFolder(c, depth),
    )}
    ${repeat(
      f.notes,
      (n) => n.id,
      (n) => this.renderNote(n, depth),
    )}
    ${depth > 0 && !f.count && this.editing?.parent !== f.path ? html`<li class="none" style="--depth: ${depth}">Dossier vide</li>` : nothing}`;
  }

  render() {
    if (!this.tree) return nothing;
    const empty = !this.tree.folders.length && !this.tree.notes.length && !this.editing;
    return html`<ul
      class=${this.drop === '' ? 'drop' : ''}
      @dragover=${(e: DragEvent) => this.dragOver(e, '')}
      @drop=${this.dropOn}
      @dragleave=${(e: DragEvent) => !this.renderRoot.contains(e.relatedTarget as Node | null) && (this.drop = undefined)}
    >
      ${this.renderChildren(this.tree, 0)} ${empty ? html`<li class="none">${this.emptyText}</li>` : nothing}
    </ul>`;
  }

  static styles = [
    base,
    css`
      :host {
        display: block;
      }
      ul {
        list-style: none;
        margin: 0;
        padding: 0 0 24px;
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-height: 100%;
        border-radius: var(--radius);
      }
      ul.drop {
        box-shadow: inset 0 0 0 1px var(--accent-soft);
      }
      li {
        position: relative;
      }
      .item {
        display: flex;
        align-items: center;
        gap: 6px;
        width: 100%;
        height: 30px;
        padding: 0 8px 0 calc(4px + var(--depth, 0) * 14px);
        border: 0;
        border-radius: var(--radius);
        background: none;
        color: inherit;
        text-align: left;
        cursor: pointer;
        transition: background var(--fast) var(--ease);
      }
      .item .icon {
        color: var(--muted);
      }
      .item:hover {
        background: var(--hover);
      }
      .item.active {
        background: var(--accent-soft);
        color: var(--accent);
        font-weight: 500;
      }
      .item.active .icon {
        color: var(--accent);
      }
      .item:not(.active) .label {
        color: var(--text-2);
        opacity: 0.85;
      }
      .item.drop {
        background: var(--accent-soft);
        box-shadow: inset 0 0 0 1px var(--accent);
      }
      .label {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .count {
        font-size: 12px;
        color: var(--muted);
        font-variant-numeric: tabular-nums;
      }
      .chev {
        display: inline-grid;
        place-items: center;
        width: 12px;
        flex: none;
        transition: transform var(--fast) var(--ease);
      }
      .chev .icon {
        width: 12px;
        height: 12px;
      }
      .chev.open {
        transform: rotate(90deg);
      }
      .glyph {
        display: inline-flex;
        color: var(--hue, currentColor);
        flex: none;
      }
      .glyph .icon {
        color: inherit;
      }
      /* Folder actions show on hover, over the count. */
      .actions {
        position: absolute;
        right: 2px;
        top: 4px;
        display: none;
        gap: 1px;
        background: var(--hover);
        border-radius: var(--radius);
      }
      .folder-row:hover .actions,
      .actions.shown,
      .actions:focus-within {
        display: flex;
      }
      .folder-row:hover .count,
      .folder-row:focus-within .count {
        visibility: hidden;
      }
      .icon-btn.small {
        width: 22px;
        height: 22px;
      }
      .icon-btn.small .icon {
        width: 14px;
        height: 14px;
      }
      .editing {
        cursor: default;
        background: var(--hover);
      }
      input.name {
        flex: 1;
        min-width: 0;
        height: 24px;
        padding: 0 6px;
        border: 0;
        border-radius: var(--radius-sm);
        background: var(--bg-elev);
        box-shadow: 0 0 0 1px var(--accent);
        outline: 0;
        font-size: 14px;
      }
      .none {
        padding: 4px 8px 4px calc(22px + var(--depth, 0) * 14px);
        color: var(--muted);
        font-size: 13px;
      }
      .folder-menu {
        position: absolute;
        right: 0;
        top: calc(100% + 2px);
        z-index: 20;
        min-width: 210px;
        padding: 4px;
        background: var(--bg-elev);
        border-radius: 8px;
        box-shadow: var(--shadow-pop);
        color: var(--text);
      }
      .folder-menu button {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        height: 30px;
        padding: 0 8px;
        border: 0;
        border-radius: var(--radius-sm);
        background: none;
        cursor: pointer;
        text-align: left;
      }
      .folder-menu button:hover:not(:disabled) {
        background: var(--accent-softer);
      }
      .folder-menu button:disabled {
        opacity: 0.45;
        cursor: default;
      }
      .folder-menu .danger {
        color: var(--danger, #c0392b);
      }
      @media (hover: none) {
        .actions {
          display: flex;
          background: none;
        }
        .count {
          display: none;
        }
      }
    `,
  ];
}
customElements.define('note-tree', NoteTree);
