// The app's URLs: one per page, so the browser's back/forward buttons, a reload or a
// shared link land on the right page. Built on the Navigation API (`navigation.navigate`,
// the `navigate` event and `intercept`), with the History API (`pushState`/`popstate`)
// where the browser doesn't have it yet. The Worker (wrangler.jsonc) and the service
// worker (vite.config.ts) answer every such path with index.html.
import type { Space } from './notes/spaces';

/** Pages reached by a fixed path. */
export const PAGES = {
  home: '/',
  capture: '/inbox',
  today: '/taches/aujourdhui',
  upcoming: '/taches/a-venir',
  inbox: '/taches/sans-date',
  review: '/taches/en-retard',
  habits: '/habitudes',
  programs: '/programmes',
  sport: '/sport',
  events: '/evenements',
  veille: '/veille',
  settings: '/reglages',
} as const;
export type Page = keyof typeof PAGES;

export type Route =
  | { kind: 'page'; page: Page; space?: Space }
  /** `/taches`: the tab shown last. */
  | { kind: 'tasks'; space?: Space }
  /** `/journal`: today's note or the month, whichever was shown last. */
  | { kind: 'journal'; space?: Space }
  /** `/journal/20-12-2026`: the daily note of that day (ISO inside). */
  | { kind: 'day'; day: string; space?: Space }
  /** `/journal/mois/12-2026`: the « Mois » page on that month ("2026-12" inside). */
  | { kind: 'month'; month: string; space?: Space }
  /** `/notes/Projets/Client/Mon projet`: a note by its folder and title. */
  | { kind: 'note'; folder: string; name: string };

const NOTES = '/notes/';
const enc = (s: string) => encodeURIComponent(s).replace(/%20/g, '+');
const dec = (s: string) => {
  try {
    return decodeURIComponent(s.replace(/\+/g, ' '));
  } catch {
    return undefined;
  }
};

const isDay = (iso: string) => {
  const d = new Date(`${iso}T12:00:00`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso;
};

/** The path (and `?espace=pro`) of a route. */
export function routePath(route: Route): string {
  if (route.kind === 'note') {
    const parts = [...route.folder.split('/').filter(Boolean), route.name];
    return NOTES + parts.map(enc).join('/');
  }
  let path: string;
  if (route.kind === 'page') path = PAGES[route.page];
  else if (route.kind === 'tasks') path = '/taches';
  else if (route.kind === 'journal') path = '/journal';
  else if (route.kind === 'day') path = `/journal/${route.day.split('-').reverse().join('-')}`;
  else path = `/journal/mois/${route.month.split('-').reverse().join('-')}`;
  return route.space === 'pro' ? `${path}?espace=pro` : path;
}

/** The route of a URL; undefined for a path the app doesn't know. */
export function parseRoute(url: URL): Route | undefined {
  const space: Space | undefined = url.searchParams.get('espace') === 'pro' ? 'pro' : url.searchParams.has('espace') ? 'perso' : undefined;
  const path = url.pathname.replace(/\/+$/, '') || '/';
  if (path.startsWith(NOTES)) {
    const parts = path.slice(NOTES.length).split('/').map(dec);
    if (parts.some((p) => !p)) return undefined;
    const name = parts.pop()!;
    return { kind: 'note', folder: (parts as string[]).join('/'), name };
  }
  const page = (Object.keys(PAGES) as Page[]).find((p) => PAGES[p] === path);
  if (page) return { kind: 'page', page, space };
  if (path === '/taches') return { kind: 'tasks', space };
  if (path === '/journal') return { kind: 'journal', space };
  let m = /^\/journal\/(\d{2})-(\d{2})-(\d{4})$/.exec(path);
  if (m) {
    const day = `${m[3]}-${m[2]}-${m[1]}`;
    return isDay(day) ? { kind: 'day', day, space } : undefined;
  }
  m = /^\/journal\/mois\/(\d{2})-(\d{4})$/.exec(path);
  if (m && Number(m[1]) >= 1 && Number(m[1]) <= 12) return { kind: 'month', month: `${m[2]}-${m[1]}`, space };
  return undefined;
}

/** Paths that are not pages of the app: the Worker's API, the share target, files. */
export const isAppPath = (pathname: string) =>
  !pathname.startsWith('/api/') && pathname !== '/share-target' && (pathname.startsWith(NOTES) || !/\.[a-z0-9]+$/i.test(pathname));

// The parts of the Navigation API used here (not in every TypeScript DOM lib yet).
interface NavEvent extends Event {
  readonly navigationType: 'push' | 'replace' | 'reload' | 'traverse';
  readonly destination: { readonly url: string };
  readonly canIntercept: boolean;
  readonly hashChange: boolean;
  readonly downloadRequest: string | null;
  readonly formData: FormData | null;
  readonly info: unknown;
  readonly signal: AbortSignal;
  intercept(options?: {
    handler?: () => Promise<void>;
    focusReset?: 'manual' | 'after-transition';
    scroll?: 'manual' | 'after-transition';
  }): void;
}
interface Nav extends EventTarget {
  navigate(url: string, options?: { history?: 'push' | 'replace' | 'auto'; info?: unknown }): { finished: Promise<unknown> };
}

/** Marks the navigations the app makes to show in the URL what it already shows on screen. */
const SYNC = Symbol('sync');

export class Router {
  private readonly nav = (globalThis as { navigation?: Nav }).navigation;

  /** `show` brings the screen to a URL reached with back/forward or a link. */
  constructor(private readonly show: (url: URL) => Promise<void>) {}

  /** Whether the Navigation API drives the URLs (false: History API). */
  get modern() {
    return !!this.nav;
  }

  start() {
    if (this.nav) this.nav.addEventListener('navigate', this.onNavigate);
    else addEventListener('popstate', this.onPop);
  }

  stop() {
    this.nav?.removeEventListener('navigate', this.onNavigate);
    removeEventListener('popstate', this.onPop);
  }

  /** Puts `path` in the address bar without showing anything new: a new history entry, or in place of the current one. */
  go(path: string, replace = false) {
    if (path === location.pathname + location.search) return;
    if (this.nav) void this.nav.navigate(path, { history: replace ? 'replace' : 'push', info: SYNC }).finished.catch(() => {});
    else if (replace) history.replaceState(null, '', path);
    else history.pushState(null, '', path);
  }

  private onNavigate = (event: Event) => {
    const e = event as NavEvent;
    // A reload really reloads; downloads, form posts and anchors are left to the browser.
    if (!e.canIntercept || e.navigationType === 'reload' || e.hashChange || e.downloadRequest !== null || e.formData) return;
    const url = new URL(e.destination.url);
    if (url.origin !== location.origin || !isAppPath(url.pathname)) return;
    // The app scrolls its own panes and keeps the focus where it is.
    const options = { focusReset: 'manual', scroll: 'manual' } as const;
    if (e.info === SYNC) return e.intercept(options);
    e.intercept({ ...options, handler: () => this.show(url) });
  };

  private onPop = () => void this.show(new URL(location.href));
}
