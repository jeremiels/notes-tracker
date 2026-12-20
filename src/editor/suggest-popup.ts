/**
 * Suggestion popup rendered next to the editor (inside the same shadow root, so app styles apply):
 * used by the / menu and by [[ links. Pick with ↑ ↓ Enter or a click.
 *
 * A manual popover (the editor keeps focus, nothing closes it but the editor), anchored to a
 * zero-width box laid over the typed text: CSS anchor positioning puts it under that line, or above
 * when there is no room below, and keeps it on screen.
 */
export class SuggestPopup<Item extends { label: string; hint: string }> {
  private el = document.createElement('div');
  private anchor = document.createElement('div');
  private items: Item[] = [];
  private active = 0;
  private pick?: (item: Item) => void;

  constructor(
    host: Element,
    private empty = 'Aucun résultat',
  ) {
    this.anchor.className = 'slash-anchor';
    this.el.className = 'slash-menu popup';
    this.el.popover = 'manual';
    this.el.setAttribute('role', 'listbox');
    host.append(this.anchor, this.el);
  }

  update(items: Item[], rect: DOMRect | null | undefined, pick: (item: Item) => void) {
    this.items = items;
    this.pick = pick;
    this.active = Math.min(this.active, Math.max(items.length - 1, 0));
    if (rect) {
      this.anchor.style.left = `${rect.left}px`;
      this.anchor.style.top = `${rect.top}px`;
      this.anchor.style.height = `${rect.height}px`;
    }
    if (!this.el.matches(':popover-open')) this.el.showPopover({ source: this.anchor });
    this.render();
  }

  private render() {
    this.el.replaceChildren(
      ...(this.items.length
        ? this.items.map((item, i) => {
            const b = document.createElement('button');
            b.type = 'button';
            b.setAttribute('role', 'option');
            b.className = i === this.active ? 'active' : '';
            const label = document.createElement('span');
            label.textContent = item.label;
            const hint = document.createElement('small');
            hint.textContent = item.hint;
            b.append(label, hint);
            b.addEventListener('mousedown', (ev) => {
              ev.preventDefault();
              this.pick?.(item);
            });
            return b;
          })
        : [Object.assign(document.createElement('p'), { textContent: this.empty })]),
    );
    this.el.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }

  key(event: KeyboardEvent): boolean {
    if (!this.items.length) return event.key === 'Enter';
    if (event.key === 'ArrowDown') this.active = (this.active + 1) % this.items.length;
    else if (event.key === 'ArrowUp') this.active = (this.active - 1 + this.items.length) % this.items.length;
    else if (event.key === 'Enter' || event.key === 'Tab') {
      this.pick?.(this.items[this.active]);
      return true;
    } else return false;
    this.render();
    return true;
  }

  destroy() {
    this.el.remove();
    this.anchor.remove();
  }
}
