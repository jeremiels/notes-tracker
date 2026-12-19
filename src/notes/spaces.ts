import { getProps, setProp, splitFrontmatter } from './frontmatter';

/**
 * Two spaces, perso and pro, as switchable views of the same notes.
 * A note is pro when its front matter says `espace: pro`, perso otherwise,
 * so notes written elsewhere (Obsidian…) land in perso until moved.
 * Its tasks follow it; sport trackers are perso.
 */
export type Space = 'perso' | 'pro';

export const SPACES: Space[] = ['perso', 'pro'];
export const SPACE_LABELS: Record<Space, string> = { perso: 'Perso', pro: 'Pro' };

const PRO = new Set(['pro', 'travail', 'work', 'boulot']);
const KEY = 'nt.space';

export function getSpace(md: string): Space {
  const v = getProps(md).get('espace');
  return typeof v === 'string' && PRO.has(v.trim().toLowerCase()) ? 'pro' : 'perso';
}

/** Moves a note to a space: `espace: pro`, or no key at all for perso. Other keys keep their order. */
export function setSpace(md: string, space: Space): string {
  if (getSpace(md) === space) return md;
  if (space === 'pro') return setProp(md, 'espace', 'pro');
  const { front, body } = splitFrontmatter(md);
  const rest = front.replace(/^espace:.*(?:\r?\n|$)/m, '');
  return /^---\r?\n---/.test(rest) ? body : rest + body;
}

/** The space this device shows, kept per device like the theme. */
export function getActiveSpace(): Space {
  return localStorage.getItem(KEY) === 'pro' ? 'pro' : 'perso';
}

export function setActiveSpace(space: Space) {
  localStorage.setItem(KEY, space);
  document.documentElement.dataset.space = space;
}
