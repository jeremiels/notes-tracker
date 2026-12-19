import { folderOf, type NoteMeta } from '../storage/types';

/**
 * Folders as Obsidian has them: real sub-folders of the notes folder, a note's
 * folder is the path of its file ("Projets/Client"), "" is the root.
 */

export const parentPath = (path: string) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
export const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const joinPath = (folder: string, name: string) => (folder ? `${folder}/${name}` : name);
/** Whether `path` is `folder` or one of its sub-folders. */
export const within = (path: string, folder: string) => path === folder || path.startsWith(`${folder}/`);

/** The path and every parent, shortest first: "A/B/C" → A, A/B, A/B/C. */
export function ancestors(path: string): string[] {
  const parts = path.split('/').filter(Boolean);
  return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
}

/** The path with its `from` prefix swapped for `to` (after a folder is renamed). */
export const rebase = (path: string, from: string, to: string) => (within(path, from) ? to + path.slice(from.length) : path);

export interface FolderNode {
  path: string;
  name: string;
  folders: FolderNode[];
  notes: NoteMeta[];
  /** Notes in this folder and its sub-folders. */
  count: number;
}

/**
 * The sidebar tree: folders by name, then notes in the given order.
 * `all` decides which folders are empty (no note at all, even hidden ones such as sport trackers):
 * a folder is shown when it holds one of `notes`, or when it is empty and `showEmpty` is set.
 */
export function buildTree(notes: NoteMeta[], folders: string[], all: NoteMeta[] = notes, showEmpty = true): FolderNode {
  const used = new Set(all.flatMap((n) => ancestors(folderOf(n))));
  const paths = new Set(notes.flatMap((n) => ancestors(folderOf(n))));
  if (showEmpty) for (const f of folders) if (!used.has(f)) for (const a of ancestors(f)) paths.add(a);
  const root: FolderNode = { path: '', name: '', folders: [], notes: [], count: 0 };
  const nodes = new Map<string, FolderNode>([['', root]]);
  for (const path of [...paths].sort((a, b) => a.split('/').length - b.split('/').length)) {
    const node: FolderNode = { path, name: baseName(path), folders: [], notes: [], count: 0 };
    nodes.set(path, node);
    nodes.get(parentPath(path))!.folders.push(node);
  }
  for (const n of notes) nodes.get(folderOf(n))!.notes.push(n);
  const finish = (node: FolderNode): number => {
    node.folders.sort((a, b) => a.name.localeCompare(b.name, 'fr', { sensitivity: 'base' }));
    node.count = node.notes.length + node.folders.reduce((sum, f) => sum + finish(f), 0);
    return node.count;
  };
  finish(root);
  return root;
}
