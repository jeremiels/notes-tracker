/**
 * Suggestion popup rendered next to the editor (inside the same shadow root, so app styles apply):
 * used by the / menu and by [[ links. Pick with ↑ ↓ Enter or a click.
 */
export class SuggestPopup<Item extends { label: string; hint: string }> {
  private el = document.createElement('div');
  private items: Item[] = [];
  private active = 0;
  private pick?: (item: Item) => void;

  constructor(
    host: Element,
    private empty = 'Aucun résultat',
  ) {
    this.el.className = 'slash-menu';
    this.el.setAttribute('role', 'listbox');
    host.append(this.el);
  }

  update(items: Item[], rect: DOMRect | null | undefined, pick: (item: Item) => void) {
    this.items = items;
    this.pick = pick;
    this.active = Math.min(this.active, Math.max(items.length - 1, 0));
    this.render();
    if (rect) {
      const below = rect.bottom + 6;
      const tooLow = below + 320 > innerHeight;
      this.el.style.left = `${Math.min(rect.left, innerWidth - 270)}px`;
      this.el.style.top = tooLow ? '' : `${below}px`;
      this.el.style.bottom = tooLow ? `${innerHeight - rect.top + 6}px` : '';
    }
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
  }
}
