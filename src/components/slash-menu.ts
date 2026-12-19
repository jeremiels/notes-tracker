import { Extension, type Editor, type Range } from '@tiptap/core';
import Suggestion from '@tiptap/suggestion';
import { isoDay } from '../tasks/parse';

/**
 * Notion-style "/" menu: type / at the start of a word, filter by name,
 * pick with ↑ ↓ Enter or a click. Plain DOM, no framework.
 */
interface Item {
  label: string;
  hint: string;
  keywords: string;
  run: (editor: Editor, range: Range) => void;
}

const chain = (e: Editor, r: Range) => e.chain().focus().deleteRange(r);
/** Makes a task that starts with its date (`- [ ] @2026-12-19 …`), cursor after it. */
const datedTask = (e: Editor, r: Range, date: string) =>
  chain(e, r).toggleTaskList().insertContent({ type: 'text', text: `@${date} ` }).run();
const tomorrow = () => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return isoDay(d);
};

export const ITEMS: Item[] = [
  { label: 'Texte', hint: 'Paragraphe', keywords: 'texte paragraphe text', run: (e, r) => chain(e, r).setParagraph().run() },
  { label: 'Titre 1', hint: '#', keywords: 'titre h1 heading', run: (e, r) => chain(e, r).setHeading({ level: 1 }).run() },
  { label: 'Titre 2', hint: '##', keywords: 'titre h2 heading', run: (e, r) => chain(e, r).setHeading({ level: 2 }).run() },
  { label: 'Titre 3', hint: '###', keywords: 'titre h3 heading', run: (e, r) => chain(e, r).setHeading({ level: 3 }).run() },
  { label: 'Liste à puces', hint: '-', keywords: 'liste puces bullet ul', run: (e, r) => chain(e, r).toggleBulletList().run() },
  { label: 'Liste numérotée', hint: '1.', keywords: 'liste numerotee numérotée ordered ol', run: (e, r) => chain(e, r).toggleOrderedList().run() },
  { label: 'Tâche', hint: '[ ]', keywords: 'tache tâche todo case checkbox', run: (e, r) => chain(e, r).toggleTaskList().run() },
  {
    label: "Tâche pour aujourd'hui",
    hint: `@${isoDay()}`,
    keywords: 'tache tâche aujourdhui today date',
    run: (e, r) => datedTask(e, r, isoDay()),
  },
  {
    label: 'Tâche pour demain',
    hint: '@demain',
    keywords: 'tache tâche demain tomorrow date',
    run: (e, r) => datedTask(e, r, tomorrow()),
  },
  {
    label: 'Tâche récurrente',
    hint: '🔁',
    keywords: 'tache tâche recurrente récurrente repeter répéter chaque tous les routine',
    run: (e, r) => chain(e, r).toggleTaskList().insertContent({ type: 'text', text: `@${isoDay()} 🔁 chaque semaine ` }).run(),
  },
  { label: 'Date du jour', hint: isoDay(), keywords: 'date jour aujourdhui today', run: (e, r) => chain(e, r).insertContent({ type: 'text', text: `@${isoDay()} ` }).run() },
  { label: 'Citation', hint: '>', keywords: 'citation quote blockquote', run: (e, r) => chain(e, r).toggleBlockquote().run() },
  {
    label: 'Encadré',
    hint: '> [!note]',
    keywords: 'encadre encadré callout note info astuce',
    run: (e, r) => chain(e, r).setBlockquote().updateAttributes('blockquote', { callout: 'note' }).run(),
  },
  { label: 'Code', hint: '```', keywords: 'code bloc block', run: (e, r) => chain(e, r).toggleCodeBlock().run() },
  { label: 'Séparateur', hint: '---', keywords: 'separateur séparateur ligne divider hr', run: (e, r) => chain(e, r).setHorizontalRule().run() },
];

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function filterItems(query: string): Item[] {
  const q = norm(query.trim());
  return q ? ITEMS.filter((i) => norm(`${i.label} ${i.keywords}`).includes(q)) : ITEMS;
}

/** Popup rendered next to the editor (inside the same shadow root, so app styles apply). */
class Popup {
  private el = document.createElement('div');
  private items: Item[] = [];
  private active = 0;
  private pick?: (item: Item) => void;

  constructor(host: Element) {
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
        : [Object.assign(document.createElement('p'), { textContent: 'Aucun résultat' })]),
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

export const SlashMenu = Extension.create({
  name: 'slashMenu',
  addProseMirrorPlugins() {
    return [
      Suggestion<Item, Item>({
        editor: this.editor,
        char: '/',
        items: ({ query }) => filterItems(query),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          let popup: Popup | undefined;
          return {
            onStart: (p) => {
              popup = new Popup(p.editor.view.dom.parentElement!);
              popup.update(p.items, p.clientRect?.(), p.command);
            },
            onUpdate: (p) => popup?.update(p.items, p.clientRect?.(), p.command),
            onKeyDown: ({ event }) => {
              if (event.key === 'Escape') {
                popup?.destroy();
                popup = undefined;
                return true;
              }
              return popup?.key(event) ?? false;
            },
            onExit: () => {
              popup?.destroy();
              popup = undefined;
            },
          };
        },
      }),
    ];
  },
});
