import { Extension, type Editor, type Range } from '@tiptap/core';
import Suggestion from '@tiptap/suggestion';
import { frDay, isoDay } from '../tasks/parse';
import { SuggestPopup } from '../editor/suggest-popup';

/**
 * Notion-style "/" menu: type / at the start of a word, filter by name,
 * pick with ↑ ↓ Enter or a click. Plain DOM, no framework.
 */
interface Item {
  label: string;
  hint: string;
  keywords: string;
  run: (editor: Editor, range: Range) => void;
  /** Only offered where this holds (the table commands, inside a table). */
  when?: (editor: Editor) => boolean;
}

const chain = (e: Editor, r: Range) => e.chain().focus().deleteRange(r);
/** Makes a task that starts with its date (`- [ ] @19-12-2026 …`), cursor after it. */
const datedTask = (e: Editor, r: Range, date: string) =>
  chain(e, r)
    .toggleTaskList()
    .insertContent({ type: 'text', text: `@${frDay(date)} ` })
    .run();
/**
 * A table command (add a row…) where the `/` was typed. Table commands don't chain:
 * the `/query` is removed first, then the command runs on its own.
 */
const inTable = (e: Editor, r: Range, command: (e: Editor) => boolean) => {
  e.chain().focus().deleteRange(r).run();
  command(e);
};
const insideTable = (e: Editor) => e.isActive('table');
/** Opens the file picker; the editor saves the image as an attachment (see note-editor.ts). */
const pickImage = (e: Editor, r: Range) => {
  e.chain().focus().deleteRange(r).run();
  e.view.dom.dispatchEvent(new CustomEvent('pick-image', { bubbles: true, composed: true }));
};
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
  {
    label: 'Liste numérotée',
    hint: '1.',
    keywords: 'liste numerotee numérotée ordered ol',
    run: (e, r) => chain(e, r).toggleOrderedList().run(),
  },
  { label: 'Tâche', hint: '[ ]', keywords: 'tache tâche todo case checkbox', run: (e, r) => chain(e, r).toggleTaskList().run() },
  {
    label: "Tâche pour aujourd'hui",
    hint: `@${frDay(isoDay())}`,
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
    hint: '@chaque semaine',
    keywords: 'tache tâche recurrente récurrente repeter répéter chaque tous les routine',
    run: (e, r) =>
      chain(e, r)
        .toggleTaskList()
        .insertContent({ type: 'text', text: `@${frDay(isoDay())} @chaque semaine ` })
        .run(),
  },
  {
    label: 'Date du jour',
    hint: frDay(isoDay()),
    keywords: 'date jour aujourdhui today',
    run: (e, r) =>
      chain(e, r)
        .insertContent({ type: 'text', text: `@${frDay(isoDay())} ` })
        .run(),
  },
  { label: 'Citation', hint: '>', keywords: 'citation quote blockquote', run: (e, r) => chain(e, r).toggleBlockquote().run() },
  {
    label: 'Encadré',
    hint: '> [!note]',
    keywords: 'encadre encadré callout note info astuce',
    run: (e, r) => chain(e, r).setBlockquote().updateAttributes('blockquote', { callout: 'note' }).run(),
  },
  { label: 'Code', hint: '```', keywords: 'code bloc block', run: (e, r) => chain(e, r).toggleCodeBlock().run() },
  {
    label: 'Séparateur',
    hint: '---',
    keywords: 'separateur séparateur ligne divider hr',
    run: (e, r) => chain(e, r).setHorizontalRule().run(),
  },
  {
    label: 'Tableau',
    hint: '| |',
    keywords: 'tableau table grille colonnes',
    run: (e, r) => chain(e, r).insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
    when: (e) => !insideTable(e),
  },
  { label: 'Image', hint: '![]', keywords: 'image photo illustration capture fichier', run: pickImage },
  {
    label: 'Ligne en dessous',
    hint: 'Tableau',
    keywords: 'tableau ligne ajouter row',
    run: (e, r) => inTable(e, r, (x) => x.commands.addRowAfter()),
    when: insideTable,
  },
  {
    label: 'Colonne à droite',
    hint: 'Tableau',
    keywords: 'tableau colonne ajouter column',
    run: (e, r) => inTable(e, r, (x) => x.commands.addColumnAfter()),
    when: insideTable,
  },
  {
    label: 'Supprimer la ligne',
    hint: 'Tableau',
    keywords: 'tableau ligne supprimer effacer row delete',
    run: (e, r) => inTable(e, r, (x) => x.commands.deleteRow()),
    when: insideTable,
  },
  {
    label: 'Supprimer la colonne',
    hint: 'Tableau',
    keywords: 'tableau colonne supprimer effacer column delete',
    run: (e, r) => inTable(e, r, (x) => x.commands.deleteColumn()),
    when: insideTable,
  },
  {
    label: 'Supprimer le tableau',
    hint: 'Tableau',
    keywords: 'tableau supprimer effacer table delete',
    run: (e, r) => inTable(e, r, (x) => x.commands.deleteTable()),
    when: insideTable,
  },
];

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** The items matching `query`, accents ignored. With an editor, only those that apply where the cursor is. */
export function filterItems(query: string, editor?: Editor): Item[] {
  const q = norm(query.trim());
  const here = editor ? ITEMS.filter((i) => !i.when || i.when(editor)) : ITEMS;
  return q ? here.filter((i) => norm(`${i.label} ${i.keywords}`).includes(q)) : here;
}

export const SlashMenu = Extension.create({
  name: 'slashMenu',
  addProseMirrorPlugins() {
    return [
      Suggestion<Item, Item>({
        editor: this.editor,
        char: '/',
        items: ({ query, editor }) => filterItems(query, editor),
        command: ({ editor, range, props }) => props.run(editor, range),
        render: () => {
          let popup: SuggestPopup<Item> | undefined;
          return {
            onStart: (p) => {
              popup = new SuggestPopup<Item>(p.editor.view.dom.parentElement!);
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
