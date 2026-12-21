import { persistStorage } from '../storage/persist';
import { LitElement, css, html, nothing } from 'lit';
import { CALENDAR_SCOPE, DRIVE_SCOPE, GoogleAuth } from '../auth/google';
import { FolderStore } from '../storage/folder-store';
import { settings, type StorageMode } from '../settings';
import { getTheme, setTheme, type Theme } from '../theme';
import { DriveStore } from '../storage/drive-store';
import { LocalStore } from '../storage/local-store';
import { OfflineStore, type SyncStatus, type SyncedDetail } from '../storage/offline-store';
import { Snapshots } from '../storage/snapshot';
import { cleanName, folderOf, title, type NoteMeta, type NoteStore } from '../storage/types';
import type { Backup, RestorePlan } from '../storage/backup';
import { MAX_ATTACHMENT, attachmentPath } from '../storage/attachments';
import type { AttachmentAccess } from './note-editor';
import {
  autoBackupSettings,
  BackupFolder,
  isDue,
  KEEP,
  reminderText,
  snoozed,
  snoozeEnd,
  type BackupFrequency,
} from '../storage/auto-backup';
import { ancestors, baseName, buildTree, joinPath, parentPath, rebase, within, type FolderNode } from '../notes/folders';
import './note-tree';
import type { NoteTree } from './note-tree';
import { CalendarSync, calendarSignature, type CalendarMove } from '../calendar/calendar-sync';
import {
  abandonTask,
  cleanTaskMarkers,
  completeTask,
  isoDay,
  parseTasks,
  recurAfterEdit,
  rescheduleTask,
  skipOccurrence,
  type Task,
} from '../tasks/parse';
import type { Migration } from './migration-review';
import { overdueTasks } from '../tasks/overdue';
import { frDay, frListDates } from '../dates';
import { Reminders } from '../tasks/reminders';
import { TaskIndex } from '../tasks/task-index';
import './task-list';
import './task-add';
import './home-view';
import './command-palette';
import type { CommandPalette, Command } from './command-palette';
import type { SportView } from './sport-view';
import { takeSharedFiles, takeSharedLinks, takeSharedTexts } from '../share/shared';
import './quick-capture';
import { CAPTURE_KEY, isCaptureKey, type QuickCapture } from './quick-capture';
import { DAILY_FOLDER, dailyBody, dailyName, journalDay } from '../journal/daily';
import { appendEntry, entryLine, type EntryKind } from '../journal/rapid-log';
import type { MonthEntry } from './month-view';
import { MONTH_FOLDER, MONTH_TEMPLATE, addItem, itemTexts, monthBody, monthName, removeLines, setDayText } from '../journal/monthly';

const DAILY_KEY = navigator.platform.startsWith('Mac') ? '⌥ J' : 'Alt J';
/** Alt+J (⌥J), read from the key's position like Alt+N. */
/** The key goes to a text field (or the editor), not to the page. */
const isTyping = (e: KeyboardEvent) => {
  const el = e.composedPath()[0];
  return el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};
const isDailyKey = (e: KeyboardEvent) => e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyJ';
import { addIdea, appendLine, ideaToNote, newInbox, taskLine, TASK_DOC, removeIdea, stamp, type Idea } from '../inbox/inbox';
import { PROGRAM_FOLDER, pastedTitle, programBody, type NewProgram } from '../programs/programs';
import { newHabit, setDone, type Goal, type Habit } from '../habits/habits';
import { addBookmark, cleanUrl, newVeille, removeBookmark, setRead, urlKey, withPreview, type Bookmark } from '../veille/veille';
import { fetchPreview, type PreviewMode } from '../veille/preview';
import type { TaskView } from './task-list';
import type { Goals } from './home-view';
import { addEntry, mergeDaily, newTracker, type Entry, type Tracker } from '../sport/tracker';
import { icon, isIconName, PAGE_ICONS, type IconName } from '../ui/icon';
import { base } from '../ui/base';
import { Popup } from '../ui/popup';
import { editorStyles } from '../editor/styles';
import { getIcon, getProps, getTemplateId, setIcon, setProp, splitFrontmatter, visibleProps, type PropValue } from '../notes/frontmatter';
import { TEMPLATES, previewBlocks, templateById, uniqueName, type Field, type Template } from '../notes/templates';
import './note-properties';
import './rapid-log';
import { renameLinks, resolveLink } from '../notes/links';
import type { LinkTarget } from '../editor/wiki-link';
import { hasTag, tagKey } from '../notes/tags';
import { SPACES, SPACE_LABELS, getActiveSpace, getSpace, setActiveSpace, setSpace, type Space } from '../notes/spaces';
import { EVENT_TEMPLATE, eventNote, type CulturalEvent, type EventFields } from '../events/events';
import { PAGES, Router, parseRoute, routePath, type Page, type Route } from '../router';

type View = 'home' | 'capture' | TaskView | 'review' | 'month' | 'habits' | 'programs' | 'sport' | 'events' | 'veille' | 'settings';

/** Shown instead of the app when storage needs a click (folder permission, Google sign-in). */
interface Blocker {
  text: string;
  action: string;
  run: () => Promise<void>;
}

/** A note's text typed but not saved yet. */
interface Draft {
  id: string;
  content: string;
  /** The text it was edited from (see NoteStore.write). */
  base: string;
  /** The storage it belongs to (its label): never written to another one. */
  store: string;
  saving?: Promise<void>;
}

type SaveState = 'saved' | 'pending' | 'saving' | 'error';
const SAVE_DELAY = 800;
const SYNC_DELAY = 5000;
/** Drive notes are read again when the app comes back to the front, at most this often. */
const REFRESH_EVERY = 30_000;
const TOAST_DELAY = 8000;
const NOTICE_DELAY = 4000;
/** Quiet time before the notes and index are saved for the next visit: typing doesn't write them on every keystroke. */
const SNAPSHOT_DELAY = 3000;
const ACTION_NOTICE_DELAY = 10_000;

/** "20-12-2026 à 14h05" */
const lastBackupLabel = (iso: string) => {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${frDay(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`)} à ${d.getHours()}h${pad(d.getMinutes())}`;
};

/** While changes wait for Drive, how often they are sent again. */
const RETRY_DELAY = 60e3;
/** Icons of the pages whose data notes are edited as raw text. */
const DATA_ICONS = { habits: 'calendar-check', sport: 'activity', veille: 'bookmark', capture: 'inbox' } satisfies Record<string, IconName>;
const VIEW_LABELS: Record<View, string> = {
  home: 'Accueil',
  capture: 'Inbox',
  today: "Aujourd'hui",
  upcoming: 'À venir',
  inbox: 'Sans date',
  review: 'Faire le point',
  month: 'Mois',
  habits: 'Habitudes',
  programs: 'Programmes',
  sport: 'Sport',
  events: 'Événements',
  veille: 'Veille',
  settings: 'Réglages',
};
/** The « Tâches » page's tabs, in order (keys 1 to 4). « En retard » is the « Faire le point » review. */
const TASK_TABS = ['today', 'upcoming', 'inbox', 'review'] as const;
type TaskTab = (typeof TASK_TABS)[number];
const TAB_LABELS: Record<TaskTab, string> = { today: "Aujourd'hui", upcoming: 'À venir', inbox: 'Sans date', review: 'En retard' };
/** The date a task typed on each tab gets, unless another is picked: À venir starts at tomorrow. */
const TAB_DATES: Record<TaskTab, () => string> = {
  today: () => isoDay(),
  upcoming: () => {
    const d = new Date();
    return isoDay(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
  },
  inbox: () => '',
  review: () => isoDay(),
};
const isTaskTab = (v: string): v is TaskTab => (TASK_TABS as readonly string[]).includes(v);
/** The note editor (TipTap, about a third of the app) loads when a note opens, or once the app is idle. */
let editorLoad: Promise<unknown> | undefined;
const loadEditor = () =>
  (editorLoad ??= import('./note-editor').catch((e: unknown) => {
    // A failed download (offline before the app was cached): the next note tries again.
    editorLoad = undefined;
    throw e;
  }));

/** Backup and restore (with the zip library) load when used. */
const loadBackup = () => import('../storage/backup');

/** Pages whose code loads the first time they show (the custom element upgrades once defined). */
const VIEW_MODULES: Record<string, () => Promise<unknown>> = {
  month: () => import('./month-view'),
  habits: () => import('./habits-view'),
  programs: () => import('./programs-view'),
  sport: () => import('./sport-view'),
  review: () => import('./migration-review'),
  capture: () => import('./inbox-view'),
  veille: () => import('./veille-view'),
  events: () => import('./events-view'),
};
const viewLoads = new Map<string, Promise<unknown>>();
/** The focused element, inside shadow roots too. */
const deepActiveElement = (): Element | null => {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
};

const loadView = (view: string | undefined): Promise<unknown> => {
  const load = view ? VIEW_MODULES[view] : undefined;
  if (!load) return Promise.resolve();
  let p = viewLoads.get(view!);
  if (!p) {
    p = load().catch((e: unknown) => {
      viewLoads.delete(view!);
      throw e;
    });
    viewLoads.set(view!, p);
  }
  return p;
};

/** Runs `fn` when the browser is idle (within 5 s), or soon where requestIdleCallback is missing (Safari). */
const whenIdle = (fn: () => void) =>
  'requestIdleCallback' in globalThis ? requestIdleCallback(fn, { timeout: 5000 }) : setTimeout(fn, 1000);

/** Pages listed under « Collections » in the sidebar. Each can be hidden in Réglages; Sport and Événements are perso only. */
const COLLECTIONS: { view: 'habits' | 'programs' | 'sport' | 'events' | 'veille'; icon: IconName; persoOnly?: boolean }[] = [
  { view: 'habits', icon: 'calendar-check' },
  { view: 'programs', icon: 'milestone' },
  { view: 'sport', icon: 'activity', persoOnly: true },
  { view: 'events', icon: 'ticket', persoOnly: true },
  { view: 'veille', icon: 'bookmark' },
];

export class AppShell extends LitElement {
  static properties = {
    notes: { state: true },
    current: { state: true },
    content: { state: true },
    save: { state: true },
    error: { state: true },
    signedIn: { state: true },
    loaded: { state: true },
    view: { state: true },
    tasks: { state: true },
    migrationUndo: { state: true },
    trackers: { state: true },
    events: { state: true },
    syncState: { state: true },
    menu: { state: true },
    theme: { state: true },
    hiddenCollections: { state: true },
    blocker: { state: true },
    notesOpen: { state: true },
    goals: { state: true },
    tagFilter: { state: true },
    space: { state: true },
    tagsOpen: { state: true },
    allTags: { state: true },
    bookmarks: { state: true },
    habits: { state: true },
    ideas: { state: true },
    notice: { state: true },
    previewing: { state: true },
    folders: { state: true },
    openFolders: { state: true },
    backupBusy: { state: true },
    pendingRestore: { state: true },
    backupFolder: { state: true },
    backupDue: { state: true },
    syncStatus: { state: true },
  };
  /** Every folder path of the notes folder, empty ones included. */
  declare folders: string[];
  /** Folders expanded in the sidebar (kept per device). */
  declare openFolders: Set<string>;
  /** The reading list, newest first. */
  declare bookmarks: Bookmark[];
  declare habits: Habit[];
  /** Links whose preview is being fetched. */
  declare previewing: Set<string>;
  /** Ideas waiting in the space's Inbox, newest first. */
  declare ideas: Idea[];
  /** A short confirmation (« Ajouté à l’Inbox »), with an optional action. */
  declare notice?: { text: string; action?: string; run?: () => void };
  /** Reading-list and Inbox writes, one after the other, so two quick pastes or captures can't overwrite each other. */
  private dataQueue: Promise<unknown> = Promise.resolve();
  /** Habit ticks not written yet: the grid keeps showing them until the last one is saved. */
  private habitWrites = 0;
  /** Settles once the storage chosen in settings is open (or blocked): a capture made at launch waits for it. */
  private ready: Promise<unknown> = Promise.resolve();
  /** Distance goals, from the notes folder's settings file. */
  declare goals: Goals;
  /** Tag the sidebar's note list is filtered on (a tag key, without `#`). */
  declare tagFilter?: string;
  /** Perso or pro: which notes, tasks and home the app shows. */
  declare space: Space;
  /** Whether the sidebar's Tags section is expanded, and whether it shows every tag. */
  declare tagsOpen: boolean;
  declare allTags: boolean;
  /** The page icon picker. */
  private picker = new Popup(this, '.picker');
  /** Whether the sidebar's Notes section is expanded. */
  declare notesOpen: boolean;
  /** The note's ⋯ menu. */
  private more = new Popup(this, '.more-menu');
  private toastTimer?: number;
  private noticeTimer?: number;
  /** What the backup section is doing ("Export…", "Restauration 3/40"), empty when idle. */
  declare backupBusy: string;
  /** A backup file read and compared with the store, waiting for « Restaurer ». */
  declare pendingRestore?: { file: string; backup: Backup; plan: RestorePlan };
  /** Result of the last export or restore, shown under the buttons. */
  private backupDone = '';
  /** Where automatic backups go on this computer; `ready` is false until a click allows writing again. */
  declare backupFolder?: { folder: BackupFolder; ready: boolean };
  /** A backup is due and can't be written on its own: the reminder shows. */
  declare backupDue: boolean;
  declare blocker?: Blocker;
  /** Drive only: changes kept on the device until Drive gets them (see storage/offline-store.ts). */
  declare syncStatus?: SyncStatus;
  private retryTimer?: number;
  /** Mobile only: whether the sidebar is shown instead of the main pane. */
  declare menu: boolean;
  /** Light / dark / follow the system. */
  declare theme: Theme;
  /** Collections left out of the sidebar on this device. */
  declare hiddenCollections: Set<string>;
  declare view: View | 'note';
  declare tasks: Task[];
  /** Notes as they were before the last migration, and as it left them, for « Annuler ». */
  declare migrationUndo?: { noteId: string; before: string; after: string }[];
  declare trackers: Tracker[];
  /** Concerts, festivals…: notes from the « Événement » template. */
  declare events: CulturalEvent[];
  declare syncState: string;
  declare notes: NoteMeta[];
  declare current?: NoteMeta;
  declare content: string;
  declare save: SaveState;
  declare error: string;
  declare signedIn: boolean;
  /** Whether the notes and their index are known (kept from the last visit, or read): until then views show a placeholder, not zeros. */
  declare loaded: boolean;

  private auth = new GoogleAuth(import.meta.env.VITE_GOOGLE_CLIENT_ID ?? '');
  private store: NoteStore = new LocalStore();
  private timer?: number;
  /**
   * Typing not saved yet, by note. Several at once when a save failed and another note was opened:
   * each stays here, shown when its note is opened again, until it is saved.
   */
  private drafts = new Map<string, Draft>();
  /** The open note's text as the store has it: what the next edit is made from. */
  private base = '';
  /** Changes when another note is opened, not when the open one gets another id (sent to Drive, renamed): the editor then keeps its cursor and undo. */
  private docKey = 0;
  private index = new TaskIndex();
  private calendar = new CalendarSync(this.auth.getToken);
  private syncTimer?: number;
  private indexReady = false;
  private snapshots = new Snapshots();
  private snapshotTimer?: number;
  /** What the last saved snapshot held: a render with the same list and index saves nothing. */
  private snapshotOf?: { notes: NoteMeta[]; version: number };
  private reminders = new Reminders();
  private reminderTimer?: number;
  /** The open note's images, read from and saved in the notes folder's `attachments/` (see storage/attachments.ts). */
  private attachments: AttachmentAccess = {
    load: async (path) => this.store.readAttachment?.(path),
    save: async (file) => {
      if (!this.store.writeAttachment) throw new Error('Ce stockage ne garde pas les images');
      if (file.size > MAX_ATTACHMENT) throw new Error(`Image trop lourde : ${Math.round(file.size / 1e6)} Mo, 20 Mo au plus`);
      const path = attachmentPath(file.name, file.type);
      await this.store.writeAttachment(path, file);
      return path;
    },
  };
  /** One URL per page (see router.ts): the screen follows back/forward, and the URL follows the screen. */
  private router = new Router((url) => this.applyUrl(url));
  /** The URL the app was opened at, read before the launch parameters (`?capture`, `?note=`…) are cleared. */
  private startUrl = new URL(location.href);
  /** False until the start URL is shown: the URL isn't written over before. */
  private routed = false;
  /** While a URL is being brought on screen, the steps in between don't go into the history. */
  private applying = 0;
  /** What the current history entry shows (`note:<id>`, `month:perso`, a path): a change of it is a new entry, otherwise the entry is updated. */
  private routeKey = '';
  /** A deep link opened while the storage waits for a click (Google sign-in, folder permission): shown once it opens. */
  private pendingUrl?: URL;

  constructor() {
    super();
    this.notes = [];
    this.loaded = false;
    this.theme = getTheme();
    this.hiddenCollections = settings.hiddenCollections;
    this.content = '';
    this.save = 'saved';
    this.error = '';
    this.signedIn = false;
    this.view = 'home';
    this.space = getActiveSpace();
    document.documentElement.dataset.space = this.space;
    this.tasks = [];
    this.trackers = [];
    this.bookmarks = [];
    this.habits = [];
    this.previewing = new Set();
    this.events = [];
    this.syncState = '';
    this.menu = false;
    this.notesOpen = true;
    this.goals = {};
    this.tagsOpen = true;
    this.allTags = false;
    this.folders = [];
    this.ideas = [];
    this.backupBusy = '';
    this.backupDue = false;
    this.openFolders = new Set(JSON.parse(localStorage.getItem('nt.openFolders') ?? '[]'));
  }

  connectedCallback() {
    super.connectedCallback();
    addEventListener('beforeunload', this.onUnload);
    addEventListener('pagehide', this.onHide);
    document.addEventListener('visibilitychange', this.onHide);
    addEventListener('keydown', this.onKey);
    navigator.serviceWorker?.addEventListener('message', this.onWorkerMessage);
    addEventListener('online', this.onOnline);
    this.auth.onBlocked = () => (this.signedIn = false);
    document.addEventListener('visibilitychange', this.onOnline);
    this.retryTimer = window.setInterval(() => {
      if (this.drafts.size) void this.flush();
      if (this.syncStatus?.pending) void this.sendQueued();
    }, RETRY_DELAY);
    // Reminders are planned 24 h ahead: re-plan every hour.
    this.reminderTimer = window.setInterval(() => {
      this.scheduleReminders();
      void this.checkBackup();
    }, 3600e3);
    document.addEventListener('visibilitychange', this.onVisible);
    if (settings.reminders && Reminders.granted) void this.startPush();
    this.router.start();
    this.ready = this.openStore();
    void this.ready
      .then(() => this.importShared())
      .then(() => this.openFromUrl())
      .then(() => this.startRouting())
      // The launch backup reads every note and zips them: once the page is idle, not while it opens.
      .then(() => whenIdle(() => void this.checkBackup()))
      .then(() => whenIdle(() => void loadEditor().catch(() => undefined)));
  }

  /** Started from the app icon's « Capturer » shortcut (`/?capture`, `&text=` to fill it in): the box opens at once, before the notes load. */
  async firstUpdated() {
    const params = new URLSearchParams(location.search);
    if (!params.has('capture')) return;
    this.router.go(location.pathname, true);
    await this.openCapture(params.get('text') ?? undefined);
  }

  private get capture() {
    return this.shadowRoot?.querySelector<QuickCapture>('quick-capture');
  }

  private async openCapture(text?: string) {
    await this.updateComplete;
    await this.capture?.show(text);
  }

  /** Saves a captured idea at the top of the space's Inbox. If it can't be saved, the box opens again with it. */
  private async captureIdea(text: string, show = true) {
    await this.ready;
    const space = this.space;
    const ok = !this.blocker && (await this.editInbox((md) => addIdea(md, { added: stamp(), text }), space));
    if (!ok) {
      this.error ||= 'Stockage non ouvert : l’idée n’est pas enregistrée.';
      await this.openCapture(text);
      return;
    }
    if (show)
      this.notice = {
        text: `Ajouté à l’Inbox${space === 'pro' ? ' Pro' : ''}`,
        action: this.view === 'capture' && !this.current ? undefined : 'Voir',
        run: () => void this.showView('capture'),
      };
  }

  /** An idea becomes a note (first line = title), opened right away; it leaves the Inbox. */
  private async ideaToNote(idea: Idea) {
    const { name, body } = ideaToNote(idea);
    const space = this.space;
    await this.flush();
    const note = await this.run(() => this.store.create(uniqueName(name, this.takenNames()), setSpace(body, space)));
    if (!note) return;
    this.index.set(note, setSpace(body, space));
    this.notes = [note, ...this.notes];
    await this.editInbox((md) => removeIdea(md, idea), space);
    await this.open(note);
  }

  /**
   * Adds an open task (dated if a day was picked) at the end of the space's « Tâches » note
   * (« Tâches pro »), created at the root on the first one. Returns the note, or nothing if writing failed.
   */
  private async appendTask(text: string, date?: string) {
    const space = this.space;
    const name = space === 'pro' ? 'Tâches pro' : 'Tâches';
    const id = this.index.taskDocId(space);
    // A « Tâches » note made before it was kept out of the notes (no `role:` yet) is taken over.
    const found =
      (id && this.notes.find((n) => n.id === id)) ||
      this.notes.find((n) => title(n.name) === name && !folderOf(n) && !this.index.isData(n.id) && this.index.space(n.id) === space);
    if (found && this.current?.id === found.id) await this.flush();
    const meta = await this.run(async () => {
      const md = appendLine(
        setProp(found ? await this.store.read(found.id) : setSpace(TASK_DOC, space), 'role', 'taches'),
        taskLine({ text }, date),
      );
      const meta = found ? await this.store.write(found.id, md) : await this.store.create(uniqueName(name, this.takenNames()), md);
      this.index.set(meta, md);
      if (this.current?.id === meta.id) this.content = this.base = md;
      return meta;
    });
    if (!meta) return undefined;
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    this.syncIndex();
    return meta;
  }

  /** The task view a new task shows in, and « pour demain »-style words for the notice. */
  private taskLanding(date?: string): { view: View; when: string } {
    const today = isoDay();
    const view: View = !date ? 'inbox' : date <= today ? 'today' : 'upcoming';
    const when = !date
      ? 'sans date'
      : date === today
        ? 'pour aujourd’hui'
        : `pour le ${new Date(`${date}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}`;
    return { view, when };
  }

  /** An idea becomes a task in the « Tâches » note. The task is written before the idea leaves the Inbox. */
  private async ideaToTask(idea: Idea, date?: string) {
    const space = this.space;
    const meta = await this.appendTask(idea.text, date);
    if (!meta) return;
    await this.editInbox((md) => removeIdea(md, idea), space);
    const { view, when } = this.taskLanding(date);
    this.notice = { text: `Tâche ajoutée à « ${title(meta.name)} », ${when}`, action: 'Voir', run: () => void this.showView(view) };
  }

  /**
   * A task typed on top of the « Tâches » page. It shows in the list right away, so the notice
   * only speaks up when it lands in another tab (« Sans date » from « Aujourd'hui », say).
   */
  private addTask = async (e: CustomEvent<{ text: string; date?: string }>) => {
    const { text, date } = e.detail;
    const meta = await this.appendTask(text, date);
    if (!meta) return;
    const { view, when } = this.taskLanding(parseTasks('', '', taskLine({ text }, date))[0]?.date);
    const shown = this.view === 'review' ? 'today' : this.view;
    if (view !== shown) this.notice = { text: `Tâche ajoutée ${when}`, action: 'Voir', run: () => void this.showView(view) };
  };

  /** A click on a reminder notification opens its note (see share-target-sw.js). */
  /**
   * Back online, or back to the app: queued Drive changes go out, then the calendar catches up.
   * With Drive, notes are read again first (at most every 30 s), so changes made on another
   * device show up, and the calendar is never synced from an old list (it would delete their events).
   */
  private onOnline = async () => {
    if (document.visibilityState === 'hidden' || !navigator.onLine) return;
    if (this.syncStatus?.pending) await this.sendQueued();
    if (settings.storage !== 'drive' || this.blocker) return this.scheduleSync(0);
    if (Date.now() - this.lastRefresh < REFRESH_EVERY) return;
    await this.flush();
    await this.refresh();
  };
  private lastRefresh = 0;

  /** « Se reconnecter à Google » (a click, so Google's window can open): then queued changes go out and notes are read again. */
  private async reconnect() {
    if ((await this.run(() => this.auth.signIn())) === undefined) return;
    this.signedIn = true;
    if (this.blocker) return this.openStore();
    await this.sendQueued();
    await this.refresh();
  }

  private async sendQueued() {
    if (this.store instanceof OfflineStore) await this.store.sync();
  }

  private onSyncStatus = (e: Event) => {
    this.syncStatus = (e as CustomEvent<SyncStatus>).detail;
  };

  /**
   * Notes created offline now have their Drive id; changes made elsewhere meanwhile became copies.
   * If the open note is one of those, the editor goes on in the copy, which holds the text it shows.
   */
  private onSynced = async (e: Event) => {
    const { remapped, conflicts } = (e as CustomEvent<SyncedDetail>).detail;
    for (const [from, to] of Object.entries(remapped)) this.follow(from, { id: to });
    let openOther: string | undefined;
    for (const c of conflicts) {
      if (this.current?.id === c.id) openOther = c.id;
      this.follow(c.id, { id: c.copyId, name: c.copy });
    }
    if (Object.keys(remapped).length || conflicts.length) await this.refresh();
    const current = this.current?.id;
    if (current) this.current = this.notes.find((n) => n.id === current) ?? this.current;
    if (conflicts.length) {
      const copy = conflicts[0].copy;
      this.notice = {
        text:
          conflicts.length === 1
            ? `Note modifiée ailleurs entre-temps : ta version est dans « ${title(copy)} »`
            : `${conflicts.length} notes modifiées ailleurs entre-temps : tes versions sont dans des copies « (conflit …) »`,
        action: openOther ? 'Voir l’autre' : 'Ouvrir',
        run: () => void this.openById(openOther ?? conflicts[0].copyId),
      };
    }
  };

  /** The open note and its typing go on under another id. */
  private follow(from: string, to: Partial<NoteMeta> & { id: string }) {
    if (this.current?.id === from) this.current = { ...this.current, ...to };
    const draft = this.drafts.get(from);
    if (!draft || from === to.id) return;
    this.drafts.delete(from);
    draft.id = to.id;
    this.drafts.set(to.id, draft);
  }

  private watchStore(store: OfflineStore) {
    this.unwatchStore();
    store.addEventListener('status', this.onSyncStatus);
    store.addEventListener('synced', this.onSynced);
    this.syncStatus = store.status;
    return store;
  }

  private unwatchStore() {
    if (!(this.store instanceof OfflineStore)) return;
    this.store.removeEventListener('status', this.onSyncStatus);
    this.store.removeEventListener('synced', this.onSynced);
    this.syncStatus = undefined;
  }

  private onWorkerMessage = (e: MessageEvent) => {
    if (e.data?.type === 'open-note') void this.openById(e.data.noteId);
  };

  /** Opened from a reminder while the app was closed: `/?note=<id>`. */
  private async openFromUrl() {
    const id = new URLSearchParams(location.search).get('note');
    if (!id) return;
    this.router.go(location.pathname, true);
    await this.openById(id);
  }

  /** Reminders with the app closed: the push subscription is checked at launch (renewed if the server key changed). */
  private async startPush() {
    await this.reminders.startPush();
    this.scheduleReminders();
    this.requestUpdate();
  }

  private scheduleReminders() {
    if (settings.reminders) this.reminders.schedule(this.index.all, settings.reminderLead);
    else this.reminders.clear();
  }

  private async setReminders(on: boolean) {
    if (on && !(await Reminders.ask())) {
      this.error = 'Les notifications sont bloquées pour cette app : autorise-les dans les réglages du navigateur.';
      on = false;
    }
    settings.reminders = on;
    if (on) await this.reminders.startPush();
    else await this.reminders.stopPush();
    this.scheduleReminders();
    this.requestUpdate();
  }

  private setLead(minutes: number) {
    settings.reminderLead = minutes;
    this.scheduleReminders();
    this.requestUpdate();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    removeEventListener('beforeunload', this.onUnload);
    removeEventListener('pagehide', this.onHide);
    document.removeEventListener('visibilitychange', this.onHide);
    removeEventListener('keydown', this.onKey);
    navigator.serviceWorker?.removeEventListener('message', this.onWorkerMessage);
    document.removeEventListener('visibilitychange', this.onVisible);
    removeEventListener('online', this.onOnline);
    document.removeEventListener('visibilitychange', this.onOnline);
    clearInterval(this.retryTimer);
    this.router.stop();
    this.unwatchStore();
    clearInterval(this.reminderTimer);
    this.reminders.clear();
  }

  private onUnload = (e: BeforeUnloadEvent) => {
    if (this.drafts.size) e.preventDefault();
  };

  /**
   * The app goes out of sight (another tab or app, the screen locks, the tab closes): the typing
   * is saved now rather than after SAVE_DELAY, since a mobile OS may kill a background PWA
   * without warning. A waiting update reloads now, where nobody sees it.
   */
  private onHide = (e: Event) => {
    if (e.type !== 'pagehide' && document.visibilityState !== 'hidden') return;
    this.saveSnapshot();
    void (this.updateWaiting ? this.reloadSafely() : this.flush());
  };

  private updateWaiting = false;

  /**
   * A new version of the app is installed (see main.ts). Reloading straight away would drop the
   * last keystrokes, so it waits for the app to go out of sight, or for « Recharger ».
   */
  updateReady() {
    this.updateWaiting = true;
    if (document.visibilityState === 'hidden') return void this.reloadSafely();
    this.notice = { text: 'Nouvelle version de l’app', action: 'Recharger', run: () => void this.reloadSafely() };
  }

  /** Reloads once the open note is saved; if the save fails, the page (and the text) stays. */
  private async reloadSafely() {
    await this.flush();
    if (!this.drafts.size) location.reload();
  }

  private async run<T>(fn: () => Promise<T>): Promise<T | undefined> {
    try {
      this.error = '';
      return await fn();
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
      return undefined;
    }
  }

  /**
   * Opens the storage chosen in settings. Google is only contacted when Drive
   * storage or Calendar sync is turned on. `interactive` is true from a click.
   */
  private async openStore(interactive = false, picked?: FolderStore) {
    await this.flush();
    this.current = undefined;
    this.blocker = undefined;
    this.saveSnapshot();
    this.index.clear();
    this.notes = [];
    this.folders = [];
    this.goals = {};
    this.loaded = false;
    this.syncIndex();
    this.syncState = '';
    // Without a Google Client ID, Drive can't work: fall back to the browser.
    const mode = settings.storage === 'drive' && !this.auth.configured ? 'browser' : settings.storage;
    this.auth.setScopes([...(mode === 'drive' ? [DRIVE_SCOPE] : []), ...(settings.calendar ? [CALENDAR_SCOPE] : [])]);
    this.signedIn = false;
    if (this.auth.configured && this.auth.needed && (interactive || this.auth.remembered)) {
      this.signedIn = (await this.run(() => (interactive ? this.auth.signIn() : this.auth.getToken()))) !== undefined;
    }
    const signIn = { text: 'Connecte-toi à Google pour ouvrir tes notes Drive.', action: 'Se connecter', run: () => this.openStore(true) };
    this.unwatchStore();
    if (mode === 'drive') {
      const drive = new DriveStore(this.auth.getToken, import.meta.env.VITE_NOTES_FOLDER || 'Notes');
      // Offline (or Google unreachable): the notes kept on this device open anyway, changes wait for Drive.
      const offline = !this.signedIn && this.auth.remembered && (await OfflineStore.hasCache(drive.label));
      if (!this.signedIn && !offline) return void (this.blocker = signIn);
      if (offline) this.error = '';
      this.store = this.watchStore(new OfflineStore(drive));
      void persistStorage();
    } else if (mode === 'folder') {
      const store = picked ?? (await this.run(() => FolderStore.restore().then((r) => r.store ?? r)));
      if (store instanceof FolderStore) this.store = store;
      else if (store?.grant) {
        const grant = store.grant;
        return void (this.blocker = {
          text: `Autorise l'accès au dossier « ${store.name} ».`,
          action: 'Autoriser',
          run: async () => {
            const s = await this.run(grant);
            if (s) await this.openStore(false, s);
          },
        });
      } else {
        return void (this.blocker = {
          text: 'Choisis le dossier de tes notes.',
          action: 'Choisir un dossier',
          run: () => this.pickFolder(),
        });
      }
    } else {
      this.store = new LocalStore();
      void persistStorage();
    }
    await this.showSnapshot();
    await this.refresh();
    const pending = this.pendingUrl;
    this.pendingUrl = undefined;
    if (pending) await this.applyUrl(pending, true);
  }

  /**
   * Shows the page of the URL the app was opened at (a deep link, a reload). A share or a reminder
   * already chose what to show: the URL then just follows.
   */
  private async startRouting() {
    if (['shared', 'note'].some((k) => this.startUrl.searchParams.has(k))) {
      this.routed = true;
      return this.syncUrl(true);
    }
    if (this.blocker) return void (this.pendingUrl = this.startUrl);
    await this.applyUrl(this.startUrl, true);
  }

  /** Brings a URL on screen (back/forward, a link, the start URL), then writes the page's own URL in its place (« /journal » becomes today's date). */
  private async applyUrl(url: URL, start = false) {
    this.applying++;
    try {
      await this.applyRoute(parseRoute(url), start);
    } finally {
      this.applying--;
    }
    this.routed = true;
    this.syncUrl(true);
  }

  private async applyRoute(route: Route | undefined, start: boolean) {
    if (!route) return this.showView('home');
    if (route.kind === 'note') {
      const note = this.notes.find((n) => folderOf(n) === route.folder && title(n.name) === route.name);
      if (note) return this.open(note);
      this.notice = { text: `Note introuvable : « ${route.name} »` };
      return this.showView('home');
    }
    // No `espace` in the URL: perso, except when the app is opened (the space kept on this device).
    this.switchSpace(route.space ?? (start ? this.space : 'perso'));
    if (route.kind === 'tasks') return this.showTasks();
    if (route.kind === 'journal') return this.showJournal();
    if (route.kind === 'day') return this.openDaily(route.day);
    if (route.kind === 'month') return this.showMonth(route.month);
    const persoOnly = COLLECTIONS.some((c) => c.view === route.page && c.persoOnly);
    return this.showView(persoOnly && this.space === 'pro' ? 'home' : route.page);
  }

  /** The URL of what the screen shows, and what makes it a page of its own (see routeKey). */
  private get route(): { path: string; key: string } {
    const space = this.space;
    if (this.current) {
      const id = this.current.id;
      const day = [...this.index.dailyNotes(space)].find(([, d]) => d === id)?.[0];
      if (day) return { path: routePath({ kind: 'day', day, space }), key: `day:${space}:${day}` };
      return { path: routePath({ kind: 'note', folder: folderOf(this.current), name: title(this.current.name) }), key: `note:${id}` };
    }
    // The month arrows update the entry instead of adding one per month.
    if (this.view === 'month') return { path: routePath({ kind: 'month', month: this.shownMonth, space }), key: `month:${space}` };
    const page: Page = this.view in PAGES ? (this.view as Page) : 'home';
    const path = routePath({ kind: 'page', page, space });
    return { path, key: path };
  }

  /** Writes the screen's URL: a new history entry when the page changed, the same entry otherwise (a renamed note). */
  private syncUrl(replace?: boolean) {
    if (!this.routed || this.applying || this.blocker) return;
    const { path, key } = this.route;
    // The tab, the history menu and screen readers say which page this is.
    const page = this.current ? title(this.current.name) : this.view === 'home' || this.view === 'note' ? '' : VIEW_LABELS[this.view];
    document.title = page ? `${page} · Notes` : 'Notes';
    const push = replace === undefined ? key !== this.routeKey : !replace;
    this.routeKey = key;
    this.router.go(path, !push);
  }

  /** Opened from the Android share sheet: .fit files go to the Sport view, a link to the reading list. */
  private async importShared() {
    const shared = new URLSearchParams(location.search).get('shared');
    if (!shared) return;
    this.router.go(location.pathname, true);
    if (shared === 'error') return void (this.error = 'Le partage n’a pas pu être reçu. Réessaie depuis l’autre app.');
    if (shared === 'text') {
      const texts = (await this.run(takeSharedTexts)) ?? [];
      await this.showView('capture');
      for (const t of texts) await this.captureIdea(t, false);
      return;
    }
    if (shared === 'link') {
      const links = (await this.run(takeSharedLinks)) ?? [];
      await this.showView('veille');
      for (const l of links) void this.addLink(l.url, l.title);
      return;
    }
    const files = await this.run(takeSharedFiles);
    if (!files?.length) return;
    await this.showView('sport');
    await loadView('sport');
    await this.updateComplete;
    await this.shadowRoot!.querySelector<SportView>('sport-view')?.importFileList(files);
  }

  private async pickFolder() {
    const store = await this.run(() => FolderStore.pick());
    if (!store) return;
    settings.storage = 'folder';
    await this.openStore(false, store);
  }

  private async setStorage(mode: StorageMode) {
    if (mode === settings.storage && !this.blocker) return;
    if (mode === 'folder') return this.pickFolder();
    settings.storage = mode;
    await this.openStore(mode === 'drive');
  }

  private async setCalendar(on: boolean) {
    settings.calendar = on;
    if (!on && settings.storage !== 'drive') this.auth.signOut();
    await this.openStore(on);
  }

  private async signOut() {
    this.auth.signOut();
    await this.openStore();
  }

  private async refresh() {
    const ok = await this.reloadNotes();
    // Read, or failed with an error shown: either way, what is known is what there is.
    if (!this.blocker) this.loaded = true;
    if (ok) this.scheduleSync(0);
  }

  /** The notes and index kept from the last visit, shown while the storage is read again (see storage/snapshot.ts). */
  private async showSnapshot() {
    const store = this.store;
    const snap = await this.snapshots.load(store.label);
    if (!snap || store !== this.store || this.notes.length) return;
    this.notes = snap.notes;
    this.folders = snap.folders;
    if (!snap.index) return;
    this.index.restore(snap.index);
    this.syncIndex();
    this.loaded = true;
    this.snapshotOf = { notes: this.notes, version: this.index.version };
  }

  /** Saves the notes and index a few seconds after they last changed, once the index is complete. */
  private scheduleSnapshot() {
    if (!this.indexReady || this.blocker) return;
    const of = this.snapshotOf;
    if (of && of.notes === this.notes && of.version === this.index.version) return;
    clearTimeout(this.snapshotTimer);
    this.snapshotTimer = window.setTimeout(() => this.saveSnapshot(), SNAPSHOT_DELAY);
  }

  /** Saves a pending snapshot now (the page is going away, or another storage opens). */
  private saveSnapshot() {
    if (this.snapshotTimer === undefined) return;
    clearTimeout(this.snapshotTimer);
    this.snapshotTimer = undefined;
    if (!this.indexReady || this.blocker) return;
    this.snapshotOf = { notes: this.notes, version: this.index.version };
    void this.snapshots
      .save(this.store.label, { notes: this.notes, folders: this.folders, index: this.index.entries() })
      .catch(() => undefined);
  }

  /** Reads the note list again and re-indexes the notes that changed. False if it failed. */
  private async reloadNotes() {
    if (this.blocker) return false;
    const notes = await this.run(() => this.store.list());
    if (!notes) return false;
    this.lastRefresh = Date.now();
    this.notes = notes.sort((a, b) => b.modified.localeCompare(a.modified));
    this.folders = (await this.run(() => this.store.folders())) ?? [];
    void this.loadGoals();
    this.indexReady = false;
    if ((await this.run(() => this.index.refresh(this.store, this.notes))) === undefined && this.error) return false;
    this.indexReady = true;
    this.syncIndex();
    await this.showLatest();
    return true;
  }

  /** The open note was changed on another device: its new text shows, unless something typed here waits to be saved. */
  private async showLatest() {
    const open = this.current;
    const note = open && this.notes.find((n) => n.id === open.id);
    if (!note || note.modified === open.modified || this.drafts.has(note.id)) return;
    const text = await this.run(() => this.store.read(note.id));
    if (text === undefined || this.current?.id !== note.id || this.drafts.has(note.id)) return;
    this.current = note;
    if (text !== this.base) this.content = this.base = text;
  }

  private async loadGoals() {
    const c = (await this.run(() => this.store.getConfig())) ?? {};
    const n = (v?: string) => (Number(v) > 0 ? Number(v) : undefined);
    this.goals = { month: n(c.goalKmMonth), year: n(c.goalKmYear) };
  }

  private async setGoals(e: CustomEvent<Goals>) {
    this.goals = e.detail;
    await this.run(async () => {
      const { goalKmMonth: _m, goalKmYear: _y, ...rest } = await this.store.getConfig();
      await this.store.setConfig({
        ...rest,
        ...(e.detail.month ? { goalKmMonth: String(e.detail.month) } : {}),
        ...(e.detail.year ? { goalKmYear: String(e.detail.year) } : {}),
      });
    });
  }

  private syncIndex() {
    this.tasks = this.index.all;
    this.trackers = this.index.trackers;
    this.bookmarks = this.index.bookmarks(this.space);
    this.habits = this.index.habits(this.space);
    this.ideas = this.index.ideas(this.space);
    this.events = this.index.events;
    this.scheduleReminders();
  }

  private async addEntry(e: CustomEvent<{ tracker: Tracker; entry: Entry }>) {
    const { tracker, entry } = e.detail;
    const note = this.notes.find((n) => n.id === tracker.noteId);
    if (!note) return;
    const meta = await this.run(async () => {
      const md = frListDates(addEntry(await this.store.read(note.id), entry));
      const meta = await this.store.write(note.id, md);
      this.index.set(meta, md);
      return meta;
    });
    if (!meta) return;
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    this.syncIndex();
  }

  private async newTracker(e: CustomEvent<{ name: string; unit: string; goal?: number }>) {
    const { name, unit, goal } = e.detail;
    const md = newTracker(unit, goal);
    const meta = await this.run(() => this.store.create(name, md));
    if (!meta) return;
    this.index.set(meta, md);
    this.notes = [meta, ...this.notes];
    this.syncIndex();
  }

  /** Health Connect steps: one entry per day into a steps tracker, created if needed. */
  private async importSteps(e: CustomEvent<{ trackerId?: string; entries: Entry[] }>) {
    const { trackerId, entries } = e.detail;
    const meta = await this.run(async () => {
      if (trackerId) {
        const md = frListDates(mergeDaily(await this.store.read(trackerId), entries));
        const meta = await this.store.write(trackerId, md);
        this.index.set(meta, md);
        return meta;
      }
      const md = mergeDaily(newTracker('pas', 10000), entries);
      const meta = await this.store.create(uniqueName('Pas', this.takenNames()), md);
      this.index.set(meta, md);
      return meta;
    });
    if (!meta) return;
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    this.syncIndex();
  }

  /** Ticks a habit's day (or unticks it): shown at once, written in the queue of data writes. */
  private toggleHabit(e: CustomEvent<{ habit: Habit; day: string; done: boolean }>) {
    const { habit, day, done } = e.detail;
    const days = new Set(habit.done);
    if (done) days.add(day);
    else days.delete(day);
    this.habits = this.habits.map((h) => (h.noteId === habit.noteId ? { ...h, done: days } : h));
    this.habitWrites++;
    this.dataQueue = this.dataQueue.then(async () => {
      const id = habit.noteId;
      if (this.current?.id === id) await this.flush();
      const meta = await this.run(async () => {
        const md = setDone(await this.store.read(id), day, done);
        const meta = await this.store.write(id, md);
        this.index.set(meta, md);
        return meta;
      });
      if (meta) this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
      if (--this.habitWrites === 0 || !meta) this.syncIndex();
      return !!meta;
    });
  }

  private async newHabit(e: CustomEvent<{ name: string; goal?: Goal }>) {
    const { name, goal } = e.detail;
    const md = setSpace(newHabit(goal), this.space);
    const meta = await this.run(() => this.store.create(uniqueName(cleanName(name) || 'Habitude', this.takenNames()), md));
    if (!meta) return;
    this.index.set(meta, md);
    this.notes = [meta, ...this.notes];
    this.syncIndex();
  }

  /** Creates a programme note in `Programmes`, from a pasted plan or an empty skeleton; stays on the page. */
  private async newProgram(e: CustomEvent<NewProgram & { name: string }>) {
    const { name, ...rest } = e.detail;
    const md = setSpace(programBody(rest), this.space);
    const base = cleanName(name || (rest.pasted && pastedTitle(rest.pasted)) || '') || 'Programme';
    const meta = await this.run(() => this.store.create(uniqueName(base, this.takenNames()), md, PROGRAM_FOLDER));
    if (!meta) return;
    if (!this.folders.includes(PROGRAM_FOLDER)) this.folders = [...this.folders, PROGRAM_FOLDER];
    this.index.set(meta, md);
    this.notes = [meta, ...this.notes];
    this.syncIndex();
  }

  /** Changes the space's reading list note, creating « Veille » (« Veille pro ») on the first saved link. */
  private editVeille(change: (md: string) => string, space = this.space): Promise<boolean> {
    return this.editData(() => this.index.veilleId(space), newVeille, space === 'pro' ? 'Veille pro' : 'Veille', change, space);
  }

  /** Changes the space's Inbox note, creating « Inbox » (« Inbox pro ») on the first idea. */
  private editInbox(change: (md: string) => string, space = this.space): Promise<boolean> {
    return this.editData(() => this.index.inboxId(space), newInbox, space === 'pro' ? 'Inbox pro' : 'Inbox', change, space);
  }

  /**
   * Changes a data note (reading list, Inbox), creating it when it doesn't exist yet.
   * Writes are queued; the open raw document, if it is this one, is saved first.
   */
  private editData(
    find: () => string | undefined,
    fresh: () => string,
    name: string,
    change: (md: string) => string,
    space: Space,
  ): Promise<boolean> {
    const next = this.dataQueue.then(async () => {
      const id = find();
      if (id && this.current?.id === id) await this.flush();
      const meta = await this.run(async () => {
        const md = frListDates(change(id ? await this.store.read(id) : setSpace(fresh(), space)));
        const meta = id ? await this.store.write(id, md) : await this.store.create(uniqueName(name, this.takenNames()), md);
        this.index.set(meta, md);
        if (this.current?.id === meta.id) {
          this.current = meta;
          this.content = this.base = md;
        }
        return meta;
      });
      if (!meta) return false;
      this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
      this.syncIndex();
      return true;
    });
    this.dataQueue = next;
    return next;
  }

  /** Saves a link right away, then adds its preview when (and if) it comes. */
  private async addLink(raw: string, sharedTitle?: string) {
    const url = cleanUrl(raw);
    if (!url) return;
    const space = this.space;
    if (!(await this.editVeille((md) => addBookmark(md, { url, added: isoDay() }), space))) return;
    const saved = this.index.bookmarks(space).find((b) => urlKey(b.url) === urlKey(url));
    if (saved?.title && saved.image) return;
    await this.loadPreview(saved?.url ?? url, sharedTitle, space);
  }

  private async loadPreview(url: string, fallbackTitle?: string, space = this.space) {
    this.previewing = new Set([...this.previewing, url]);
    const p = await fetchPreview(url);
    this.previewing = new Set([...this.previewing].filter((u) => u !== url));
    const title = p.title ?? fallbackTitle;
    if (title || p.image || p.description) await this.editVeille((md) => withPreview(md, url, { ...p, title }), space);
    else if (settings.previews !== 'off') this.error = 'Aperçu introuvable pour ce lien : il est enregistré sans image.';
  }

  private setPreviews(mode: PreviewMode) {
    settings.previews = mode;
    this.requestUpdate();
  }

  /** Adds an event from the Événements page; the note is created but not opened. */
  private async newEvent(e: CustomEvent<{ name: string; fields: EventFields }>) {
    const md = eventNote(e.detail.fields);
    const meta = await this.run(() => this.store.create(uniqueName(e.detail.name, this.takenNames()), md));
    if (!meta) return;
    this.index.set(meta, md);
    this.notes = [meta, ...this.notes];
    this.syncIndex();
  }

  /** Changes a property of an event note (its status) from the Événements page. */
  private async setEventProp(e: CustomEvent<{ noteId: string; key: string; value: string }>) {
    const { noteId, key, value } = e.detail;
    const meta = await this.run(async () => {
      const md = setProp(await this.store.read(noteId), key, value);
      const meta = await this.store.write(noteId, md);
      this.index.set(meta, md);
      return meta;
    });
    if (!meta) return;
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    this.syncIndex();
  }

  /** Pushes dated tasks to Google Calendar, debounced. Only once every note is indexed. */
  /** The tasks as last sent to the calendar (see calendarSignature). */
  private syncedTasks = '';

  private scheduleSync(delay = SYNC_DELAY) {
    if (!this.signedIn || !settings.calendar) return;
    // After a local edit (a delay): no dated task changed, nothing to send. A sync re-reads every Drive note first.
    if (delay && this.syncedTasks === calendarSignature(this.index.all)) return;
    clearTimeout(this.syncTimer);
    this.syncTimer = window.setTimeout(() => void this.syncCalendar(), delay);
  }

  private async syncCalendar() {
    if (!this.indexReady || !this.signedIn || !settings.calendar) return;
    if (!navigator.onLine) return void (this.syncState = 'Agenda : pas de réseau');
    this.syncState = 'Synchronisation de l’agenda…';
    // Drive: another device may have changed notes. Syncing from an old list would delete their events.
    if (settings.storage === 'drive' && Date.now() - this.lastRefresh > 2000) {
      await this.flush();
      if (!(await this.reloadNotes())) return void (this.syncState = 'Agenda non synchronisé');
    }
    const tasks = this.index.all;
    const r = await this.run(() => this.calendar.sync(this.store, tasks));
    if (r) this.syncedTasks = calendarSignature(tasks);
    if (r?.moved.length) await this.followCalendar(r.moved, tasks);
    this.syncState = r
      ? `Agenda à jour ${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`
      : 'Agenda non synchronisé';
  }

  /** Tasks moved in Google Calendar: their date and time are written in their notes, note by note. */
  private async followCalendar(moves: CalendarMove[], tasks: Task[]) {
    const byKey = new Map(tasks.map((t) => [t.key, t]));
    const byNote = new Map<string, { task: Task; move: CalendarMove }[]>();
    for (const move of moves) {
      const task = byKey.get(move.key);
      if (task) byNote.set(task.noteId, [...(byNote.get(task.noteId) ?? []), { task, move }]);
    }
    for (const [noteId, ms] of byNote) {
      await this.rewriteNote(noteId, (md) => ms.reduce((acc, { task, move }) => rescheduleTask(acc, task.line, move.date, move.time), md));
    }
    const n = moves.length;
    this.ariaNotify?.(`${n} tâche${n > 1 ? 's' : ''} déplacée${n > 1 ? 's' : ''} depuis Google Agenda`);
  }

  private async toggleTask(e: CustomEvent<{ task: Task; done: boolean }>) {
    const { task, done } = e.detail;
    const note = this.notes.find((n) => n.id === task.noteId);
    if (!note) return;
    if (this.current?.id === note.id) {
      this.content = completeTask(this.content, task.line, done);
      this.setDraft();
      await this.flush();
      return;
    }
    const meta = await this.run(async () => {
      const md = completeTask(await this.store.read(note.id), task.line, done);
      const meta = await this.store.write(note.id, md);
      this.index.set(meta, md);
      return meta;
    });
    if (!meta) return;
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    this.syncIndex();
    this.scheduleSync();
  }

  /** Applies a migration to each task's line, note by note, and keeps what is needed to undo it. */
  private async migrate(moves: { task: Task; to: Migration }[]) {
    const apply = (md: string, task: Task, to: Migration) =>
      to.kind === 'date'
        ? rescheduleTask(md, task.line, to.date)
        : to.kind === 'undated'
          ? rescheduleTask(md, task.line)
          : to.kind === 'skip'
            ? skipOccurrence(md, task.line)
            : abandonTask(md, task.line);
    const byNote = new Map<string, { task: Task; to: Migration }[]>();
    for (const m of moves) byNote.set(m.task.noteId, [...(byNote.get(m.task.noteId) ?? []), m]);
    const undo: { noteId: string; before: string; after: string }[] = [];
    for (const [noteId, ms] of byNote) {
      const r = await this.rewriteNote(noteId, (md) => ms.reduce((acc, m) => apply(acc, m.task, m.to), md));
      if (r) undo.push(r);
    }
    this.migrationUndo = undo.length ? undo : undefined;
  }

  /** Puts back the notes the last migration changed, unless they were edited since. */
  private async undoMigration() {
    const undo = this.migrationUndo ?? [];
    this.migrationUndo = undefined;
    for (const u of undo) await this.rewriteNote(u.noteId, (md) => (md === u.after ? u.before : md));
  }

  /** Rewrites a note's Markdown (the open one through the editor's draft). Returns it before and after, if it changed. */
  private async rewriteNote(
    noteId: string,
    edit: (md: string) => string,
  ): Promise<{ noteId: string; before: string; after: string } | undefined> {
    const note = this.notes.find((n) => n.id === noteId);
    if (!note) return undefined;
    if (this.current?.id === noteId) {
      const before = this.content;
      const after = edit(before);
      if (after === before) return undefined;
      this.content = after;
      this.setDraft();
      await this.flush();
      return { noteId, before, after };
    }
    let change: { noteId: string; before: string; after: string } | undefined;
    const meta = await this.run(async () => {
      const before = await this.store.read(noteId);
      const after = edit(before);
      if (after === before) return undefined;
      const meta = await this.store.write(noteId, after);
      this.index.set(meta, after);
      change = { noteId, before, after };
      return meta;
    });
    if (!meta) return undefined;
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    this.syncIndex();
    this.scheduleSync();
    return change;
  }

  private async openById(id: string) {
    const note = this.notes.find((n) => n.id === id);
    if (note) await this.open(note);
  }

  private async showView(view: View, keepMonth = false) {
    if (view === 'month' && !keepMonth) this.shownMonth = isoDay().slice(0, 7);
    await this.flush();
    this.current = undefined;
    this.view = view;
    this.menu = false;
    if (view !== 'review') this.migrationUndo = undefined;
    if (isTaskTab(view)) settings.taskTab = view;
    if (view === 'month') settings.journalTab = 'month';
  }

  /** « Tâches » in the sidebar: the tab shown last. */
  private showTasks() {
    const tab = settings.taskTab;
    return this.showView(isTaskTab(tab) ? tab : 'today');
  }

  /** « Journal » in the sidebar: today's note, or the month, whichever was shown last. */
  private showJournal() {
    return settings.journalTab === 'month' ? this.showMonth() : this.openDaily();
  }

  /** The open note is a daily note of the active space. */
  private get onDailyNote() {
    const id = this.current?.id;
    return !!id && [...this.index.dailyNotes(this.space).values()].includes(id);
  }

  /** Which « Journal » tab the main pane shows, if any. */
  private get journalTab(): 'day' | 'month' | undefined {
    if (!this.current) return this.view === 'month' ? 'month' : undefined;
    if (this.onDailyNote) return 'day';
    return getTemplateId(this.content) === MONTH_TEMPLATE ? 'month' : undefined;
  }

  private toggleCollection(view: string, shown: boolean) {
    const hidden = new Set(this.hiddenCollections);
    if (shown) hidden.delete(view);
    else hidden.add(view);
    settings.hiddenCollections = hidden;
    this.hiddenCollections = hidden;
  }

  private async open(note: NoteMeta) {
    await this.flush();
    // Its last save failed: what was typed, not what the storage still has.
    const unsaved = () => {
      const draft = this.drafts.get(note.id);
      return draft?.store === this.store.label ? draft : undefined;
    };
    const [read] = await Promise.all([unsaved() ? undefined : this.run(() => this.store.read(note.id)), this.run(loadEditor)]);
    const draft = unsaved();
    const text = draft?.content ?? read;
    if (text === undefined) return;
    // Opening a note of the other space (search, link, calendar) moves there, so the sidebar shows its neighbours.
    if (!this.index.isTracker(note.id) && getSpace(text) !== this.space) this.switchSpace(getSpace(text));
    this.picker.close();
    if (this.current?.id !== note.id) this.docKey++;
    this.current = note;
    this.content = text;
    this.base = draft?.base ?? text;
    this.save = draft ? 'error' : 'saved';
    this.view = 'note';
    this.menu = false;
    this.expand(folderOf(note));
    // Old emoji task markers (📅 🔁 ⏰ ✅) and ISO dates are rewritten (plain text, French dates), and saved, when the note is opened.
    const clean = this.index.isData(note.id) ? frListDates(cleanTaskMarkers(text)) : cleanTaskMarkers(text);
    if (clean !== text) this.onChange(new CustomEvent('change', { detail: clean }));
    // Another note's text still isn't saved: opening this one must not hide it.
    const lost = [...this.drafts.values()].find((d) => d.id !== note.id && !d.saving);
    if (lost) {
      const name = title(this.notes.find((n) => n.id === lost.id)?.name ?? '');
      this.error = `« ${name} » n’est pas enregistrée : ton texte est gardé tant que l’app reste ouverte, et l’enregistrement est réessayé.`;
    }
  }

  /** A click on `[[Note]]`: opens the note, or creates it when it doesn't exist yet (as Obsidian does). */
  private async openLink(e: CustomEvent<string>) {
    const target = e.detail;
    const note = resolveLink(target, this.notes);
    if (note) return this.open(note);
    const name = target.split('#')[0].split('/').pop()!.replace(/\.md$/i, '').trim();
    if (name) await this.create(TEMPLATES[0], name);
  }

  /** Tags suggested after `#` in the editor, most used first. */
  private get tagNames(): string[] {
    return this.index.tagCounts().map((t) => t.tag);
  }

  private linkCache?: { notes: NoteMeta[]; targets: LinkTarget[] };

  /** What `[[` suggests: every note's title, with its folder when the storage has folders. */
  private get linkTargets(): LinkTarget[] {
    if (this.linkCache?.notes !== this.proseNotes) {
      const targets = this.proseNotes.map((n) => ({
        title: title(n.name),
        folder: n.id.includes('/') ? n.id.slice(0, n.id.lastIndexOf('/')) : '',
      }));
      this.linkCache = { notes: this.proseNotes, targets };
    }
    return this.linkCache.targets;
  }

  private takenNames(exceptId?: string) {
    return new Set(this.notes.filter((n) => n.id !== exceptId).map((n) => title(n.name)));
  }

  /** Creates a note from a template (blank by default), in a folder (the root by default), and opens it. */
  private async create(template: Template = TEMPLATES[0], named?: string, folder = '') {
    await this.flush();
    const now = new Date();
    const name = named ?? uniqueName(template.name(now), this.takenNames());
    await this.createAndOpen(name, setSpace(template.body(now), this.space), folder);
  }

  /**
   * Opens the active space's daily note for `day` (today by default), creating it in the
   * `Journal` folder the first time. Any journal note with that `date:` counts, wherever it is.
   */
  private async openDaily(day = isoDay()) {
    settings.journalTab = 'day';
    const id = this.index.dailyNotes(this.space).get(day);
    const found = id && this.notes.find((n) => n.id === id);
    if (found) return this.open(found);
    await this.flush();
    await this.createAndOpen(uniqueName(dailyName(day, this.space), this.takenNames()), dailyBody(day, this.space), DAILY_FOLDER);
  }

  /** The month the « Mois » page opens on: this month, or the one of the monthly log it was reached from. */
  private shownMonth = isoDay().slice(0, 7);

  private async showMonth(ym?: string) {
    this.shownMonth = ym && /^\d{4}-\d{2}$/.test(ym) ? ym : isoDay().slice(0, 7);
    await this.showView('month', true);
  }

  /** The active space's monthly log for `ym`, if its note exists. */
  private monthEntry(ym: string): MonthEntry | undefined {
    const noteId = this.index.monthlyNotes(this.space).get(ym);
    const log = noteId && this.index.monthLog(noteId);
    return noteId && log ? { noteId, log } : undefined;
  }

  /** Opens the month's note in the editor, creating it in `Journal` the first time. */
  private async openMonth(ym: string) {
    const id = this.index.monthlyNotes(this.space).get(ym);
    const found = id && this.notes.find((n) => n.id === id);
    if (found) return this.open(found);
    await this.flush();
    await this.createAndOpen(uniqueName(monthName(ym, this.space), this.takenNames()), monthBody(ym, this.space), MONTH_FOLDER);
  }

  /**
   * Changes the active space's monthly log for `ym`, creating « Décembre 2026 » in `Journal` on the
   * first write. Writes are queued, like the other data writes; an open copy of the note is saved first.
   */
  private editMonth(ym: string, change: (md: string) => string, space = this.space): Promise<boolean> {
    const next = this.dataQueue.then(async () => {
      const id = this.index.monthlyNotes(space).get(ym);
      if (id && this.current?.id === id) await this.flush();
      const meta = await this.run(async () => {
        const md = change(id ? await this.store.read(id) : monthBody(ym, space));
        if (id) {
          const meta = await this.store.write(id, md);
          this.index.set(meta, md);
          return meta;
        }
        const meta = await this.store.create(uniqueName(monthName(ym, space), this.takenNames()), md, MONTH_FOLDER);
        if (!this.folders.includes(MONTH_FOLDER)) this.folders = [...this.folders, MONTH_FOLDER];
        this.index.set(meta, md);
        return meta;
      });
      if (!meta) return false;
      this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
      this.syncIndex();
      this.scheduleSync();
      return true;
    });
    this.dataQueue = next;
    return next;
  }

  /** Bullet journal migration from month to month: the open tasks of `from` move to the tasks of `to`, as written. */
  private async carryOver(from: string, to: string) {
    const source = this.monthEntry(from);
    if (!source) return;
    const open = source.log.tasks.filter((t) => !t.done).map((t) => t.line);
    if (!open.length) return;
    let texts: string[] = [];
    const taken = await this.editMonth(from, (md) => {
      texts = itemTexts(md, open);
      return removeLines(md, open);
    });
    if (!taken || !texts.length) return;
    await this.editMonth(to, (md) => texts.reduce((acc, t) => addItem(acc, 'tasks', t), md));
    this.notice = { text: `${texts.length > 1 ? `${texts.length} tâches reprises` : '1 tâche reprise'} ce mois-ci.` };
  }

  private async createAndOpen(name: string, md: string, folder: string) {
    const note = await this.run(() => this.store.create(name, md, folder));
    if (!note) return;
    if (folder && !this.folders.includes(folder)) this.folders = [...this.folders, ...ancestors(folder)];
    this.expand(folder);
    this.notes = [note, ...this.notes];
    this.docKey++;
    this.current = note;
    this.content = this.base = md;
    this.save = 'saved';
    this.view = 'note';
    this.menu = false;
    if (md) {
      this.index.set(note, md);
      this.syncIndex();
      this.scheduleSync();
    }
  }

  /** Fills the open, still empty note with a template; gives it the template's title if untitled. */
  private async applyTemplate(template: Template) {
    if (!this.current) return;
    this.onChange(new CustomEvent('change', { detail: setSpace(template.body(new Date()), getSpace(this.content)) }));
    if (title(this.current.name).startsWith('Sans titre')) {
      await this.renameTo(uniqueName(template.name(new Date()), this.takenNames(this.current.id)));
    }
  }

  /** Adds a rapid log line (tâche, événement, note) to the Journal section of the daily note of `day`. */
  private logEntry(day: string, entry: { kind: EntryKind; text: string }) {
    this.onChange(new CustomEvent('change', { detail: appendEntry(this.content, entryLine(entry.kind, entry.text, day)) }));
  }

  private onChange(e: CustomEvent<string>) {
    // Native `change` events (a task checkbox in the editor) bubble here too: only the editor's carry Markdown.
    if (!this.current || typeof e.detail !== 'string') return;
    this.content = recurAfterEdit(this.content, e.detail) ?? e.detail;
    this.setDraft();
    this.save = 'pending';
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), SAVE_DELAY);
  }

  /** The open note's text waits to be saved. */
  private setDraft() {
    const { id } = this.current!;
    this.drafts.set(id, { id, content: this.content, base: this.base, store: this.store.label });
  }

  /** Writes what was typed, including what couldn't be saved before; done once it is written, or failed. */
  private async flush() {
    clearTimeout(this.timer);
    const mine = [...this.drafts.values()].filter((d) => d.store === this.store.label);
    await Promise.all(mine.map((d) => (d.saving ??= this.saveDraft(d))));
  }

  private async saveDraft(draft: Draft) {
    const shown = () => this.current?.id === draft.id;
    if (shown()) {
      this.save = 'saving';
      // What is typed from here on is made from this text.
      this.base = draft.content;
    }
    const meta = await this.run(() => this.store.write(draft.id, draft.content, draft.base));
    const latest = this.drafts.get(draft.id);
    if (!meta) {
      // It stays in `drafts`, for the next save. What was typed since is still made from the older text.
      draft.saving = undefined;
      if (latest && latest !== draft) latest.base = draft.base;
      if (shown()) {
        this.base = draft.base;
        this.save = 'error';
      }
      return;
    }
    if (latest === draft) this.drafts.delete(draft.id);
    this.notes = [meta, ...this.notes.filter((n) => n.id !== meta.id)];
    if (this.current?.id === meta.id) this.current = meta;
    this.index.set(meta, draft.content);
    this.syncIndex();
    this.scheduleSync();
    if (shown()) this.save = this.drafts.has(draft.id) ? 'pending' : 'saved';
  }

  private async rename(e: Event) {
    await this.renameTo((e.target as HTMLInputElement).value.trim());
  }

  private async renameTo(name: string) {
    if (!this.current || !name || name === title(this.current.name)) return;
    // A local folder's ids are paths: typing saved after the rename would bring the old file back.
    await this.flush();
    if (!this.current) return;
    const old = title(this.current.name);
    const linking = this.index.backlinks(this.current.id, this.current.name);
    const oldId = this.current.id;
    const meta = await this.run(() => this.store.rename(oldId, name));
    if (!meta) return;
    this.replaceNote(oldId, meta, this.content);
    await this.relink(
      linking.map((b) => b.noteId),
      old,
      title(meta.name),
    );
    this.syncIndex();
    this.scheduleSync();
  }

  /**
   * Puts the note's new metadata in place of the old one. A local folder's ids are paths,
   * so a rename or a move changes the id: the index and the open note follow.
   */
  private replaceNote(oldId: string, meta: NoteMeta, content?: string) {
    this.notes = this.notes.map((n) => (n.id === oldId ? meta : n));
    if (oldId !== meta.id) this.index.delete(oldId);
    if (content !== undefined) this.index.set(meta, content);
    this.follow(oldId, meta);
  }

  /** Opens the folder and its parents in the sidebar. */
  private expand(folder: string) {
    const missing = ancestors(folder).filter((f) => !this.openFolders.has(f));
    if (missing.length) this.setOpenFolders(new Set([...this.openFolders, ...missing]));
  }

  private setOpenFolders(open: Set<string>) {
    this.openFolders = open;
    localStorage.setItem('nt.openFolders', JSON.stringify([...open]));
  }

  private toggleFolder(path: string) {
    const open = new Set(this.openFolders);
    if (!open.delete(path)) open.add(path);
    this.setOpenFolders(open);
  }

  private async createFolder(path: string) {
    if (this.folders.includes(path)) return this.expand(path);
    if ((await this.run(() => this.store.createFolder(path))) === undefined && this.error) return;
    this.folders = [...new Set([...this.folders, ...ancestors(path)])].sort();
    this.expand(path);
  }

  /** Renames a folder; a local folder's notes inside get new ids, so the list is read again. */
  private async renameFolder(path: string, name: string) {
    if (name === baseName(path)) return;
    await this.flush();
    const to = joinPath(parentPath(path), name);
    const current = this.current;
    if ((await this.run(() => this.store.renameFolder(path, name))) === undefined && this.error) return;
    this.setOpenFolders(new Set([...this.openFolders].map((f) => rebase(f, path, to))));
    await this.refresh();
    if (current && within(folderOf(current), path)) {
      const folder = rebase(folderOf(current), path, to);
      this.current = this.notes.find((n) => n.name === current.name && folderOf(n) === folder) ?? this.current;
    }
  }

  private async removeFolder(path: string) {
    if ((await this.run(() => this.store.removeFolder(path))) === undefined && this.error) return;
    this.folders = this.folders.filter((f) => !within(f, path));
    this.setOpenFolders(new Set([...this.openFolders].filter((f) => !within(f, path))));
  }

  /** Moves a note into a folder ("" = the root). */
  private async moveToFolder(id: string, folder: string) {
    const note = this.notes.find((n) => n.id === id);
    if (!note || folderOf(note) === folder) return;
    if (this.current?.id === id) await this.flush();
    const meta = await this.run(() => this.store.move(id, folder));
    if (!meta) return;
    const content = meta.id === id ? undefined : this.current?.id === id ? this.content : await this.run(() => this.store.read(meta.id));
    this.replaceNote(id, meta, content);
    if (meta.id !== id) {
      this.syncIndex();
      this.scheduleSync();
    }
    this.expand(folder);
  }

  /** Points `[[old]]` links of the given notes to the renamed note. */
  private async relink(ids: string[], from: string, to: string) {
    for (const id of ids) {
      const updated = await this.run(async () => {
        const md = await this.store.read(id);
        const next = renameLinks(md, from, to);
        if (next === md) return undefined;
        const meta = await this.store.write(id, next);
        this.index.set(meta, next);
        // A note that links to itself.
        if (this.current?.id === id && !this.drafts.has(id)) this.content = this.base = next;
        return meta;
      });
      if (updated) this.notes = [updated, ...this.notes.filter((n) => n.id !== updated.id)];
    }
  }

  /** Notes that link to the open one, under the editor (like Obsidian's backlinks pane). */
  private renderBacklinks() {
    const links = this.index.backlinks(this.current!.id, this.current!.name);
    if (!links.length) return nothing;
    return html` <section class="backlinks" aria-label="Rétroliens">
      <h2 class="section-label">${icon('link')}Mentionné dans ${links.length} note${links.length > 1 ? 's' : ''}</h2>
      <ul>
        ${links.map(
          (b) =>
            html`<li>
              <button @click=${() => this.openById(b.noteId)}>
                <span class="b-title">${this.noteIcon(this.index.template(b.noteId))}${title(b.noteName)}</span>
                ${b.contexts.slice(0, 3).map((c) => html`<span class="b-context">${c}</span>`)}
              </button>
            </li>`,
        )}
      </ul>
    </section>`;
  }

  private async removeNote() {
    const note = this.current;
    if (!note) return;
    this.drafts.delete(note.id);
    clearTimeout(this.timer);
    await this.run(() => this.store.remove(note.id));
    this.notes = this.notes.filter((n) => n.id !== note.id);
    this.current = undefined;
    this.view = 'home';
    this.save = 'saved';
    this.index.delete(note.id);
    this.syncIndex();
    this.scheduleSync();
  }

  private count(view: View) {
    const today = isoDay();
    if (view === 'capture') return this.ideas.length;
    if (view === 'inbox') return this.spaceTasks.filter((t) => !t.done && !t.date).length;
    if (view === 'today') return this.spaceTasks.filter((t) => !t.done && t.date && t.date <= today).length;
    if (view === 'review') return overdueTasks(this.spaceTasks, today).length;
    return 0;
  }

  /** Segmented control: light, dark, or follow the system. */
  private renderThemeSwitch() {
    const opt = (value: Theme, name: 'sun' | 'moon' | 'monitor', label: string) =>
      html` <button
        role="radio"
        aria-checked=${this.theme === value}
        class=${this.theme === value ? 'on' : ''}
        title=${label}
        aria-label=${label}
        @click=${() => {
          setTheme(value);
          this.theme = value;
        }}
      >
        ${icon(name)}
      </button>`;
    return html`<div class="theme-switch" role="radiogroup" aria-label="Thème">
      ${opt('light', 'sun', 'Thème clair')}${opt('dark', 'moon', 'Thème sombre')}${opt('system', 'monitor', 'Thème du système')}
    </div>`;
  }

  /** Downloads every note as a .zip of Markdown files, folders kept. */
  private exportBackup() {
    return this.makeBackup('download');
  }

  /**
   * Makes a .zip of every note: downloaded, or written to the backup folder.
   * `quiet` (an automatic backup) only reports a failure.
   */
  private async makeBackup(to: 'download' | 'folder', quiet = false) {
    if (this.backupBusy) return false;
    this.backupBusy = 'Préparation…';
    if (!quiet) this.backupDone = '';
    await this.flush();
    const saved = await this.run(async () => {
      const { backupName, collect, toZip } = await loadBackup();
      const backup = await collect(this.store);
      const name = backupName();
      const zip = toZip(backup, name);
      let file = `${name}.zip`;
      if (to === 'folder' && this.backupFolder) {
        file = await this.backupFolder.folder.write(name, zip);
      } else {
        const blob = new Blob([zip as Uint8Array<ArrayBuffer>], { type: 'application/zip' });
        const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: file });
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      }
      return { n: backup.notes.length, file };
    });
    if (saved) {
      settings.lastBackup = new Date().toISOString();
      autoBackupSettings.snoozedUntil = undefined;
      this.backupDue = false;
      const where = to === 'folder' && this.backupFolder ? ` dans le dossier « ${this.backupFolder.folder.name} »` : '';
      this.backupDone = `${saved.n} note${saved.n > 1 ? 's' : ''} dans ${saved.file}${where}`;
    }
    this.backupBusy = '';
    return !!saved;
  }

  private onVisible = () => {
    if (document.visibilityState === 'visible') void this.checkBackup();
  };

  /**
   * Called at launch, every hour and when the app comes back to the front.
   * A due backup is written to the backup folder on its own when the browser
   * allows it; otherwise a reminder offers to make it.
   */
  private async checkBackup() {
    if (this.blocker || this.backupBusy) return;
    this.backupFolder = await BackupFolder.load().catch(() => undefined);
    // Nothing to save yet on a fresh device: no reminder.
    if (!this.notes.length || !isDue(autoBackupSettings.frequency, settings.lastBackup)) return void (this.backupDue = false);
    if (this.backupFolder?.ready && (await this.makeBackup('folder', true))) return;
    this.backupDue = !snoozed();
  }

  /** « Sauvegarder » on the reminder (a click: the folder can be allowed again here). */
  private async backupNow() {
    const f = this.backupFolder;
    if (f && !f.ready) f.ready = (await this.run(() => f.folder.allow())) ?? false;
    await this.makeBackup(f?.ready ? 'folder' : 'download');
    if (!this.error) this.notice = { text: this.backupDone };
  }

  private backupLater() {
    autoBackupSettings.snoozedUntil = snoozeEnd();
    this.backupDue = false;
  }

  private setBackupFrequency(v: BackupFrequency) {
    autoBackupSettings.frequency = v;
    autoBackupSettings.snoozedUntil = undefined;
    this.requestUpdate();
    void this.checkBackup();
  }

  private async pickBackupFolder() {
    const folder = await this.run(() => BackupFolder.pick());
    if (!folder) return;
    this.backupFolder = { folder, ready: true };
    await this.makeBackup('folder');
  }

  private async forgetBackupFolder() {
    await this.run(() => BackupFolder.forget());
    this.backupFolder = undefined;
  }

  /** Reads the chosen .zip and shows what restoring it would change. */
  private async pickBackup(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.backupBusy) return;
    this.backupBusy = 'Lecture…';
    this.backupDone = '';
    await this.flush();
    const read = await this.run(async () => {
      const { fromZip, plan } = await loadBackup();
      const backup = fromZip(new Uint8Array(await file.arrayBuffer()));
      return { file: file.name, backup, plan: await plan(this.store, backup) };
    });
    this.pendingRestore = read;
    this.backupBusy = '';
  }

  private async applyRestore() {
    const p = this.pendingRestore;
    if (!p || this.backupBusy) return;
    this.backupBusy = 'Restauration…';
    await this.flush();
    const ok = await this.run(async () => {
      const { restore } = await loadBackup();
      await restore(this.store, p.backup, p.plan, (done, total) => (this.backupBusy = `Restauration ${done}/${total}…`));
      return true;
    });
    this.pendingRestore = undefined;
    this.backupBusy = '';
    if (!ok) return;
    const n = p.plan.added.length + p.plan.replaced.length;
    this.backupDone = n
      ? `${n} note${n > 1 ? 's' : ''} restaurée${n > 1 ? 's' : ''} depuis ${p.file}`
      : `Rien à restaurer : tout est déjà à jour`;
    const mine = this.current && p.plan.replaced.find((r) => r.id === this.current!.id);
    if (mine) this.content = this.base = mine.content;
    await this.refresh();
  }

  private renderAutoBackup() {
    const f = this.backupFolder;
    const freq = autoBackupSettings.frequency;
    return html`<div class="auto-backup">
      <p class="sub-row">
        Sauvegarde automatique
        <select @change=${(e: Event) => this.setBackupFrequency((e.target as HTMLSelectElement).value as BackupFrequency)}>
          ${(
            [
              ['daily', 'chaque jour'],
              ['weekly', 'chaque semaine'],
              ['off', 'jamais'],
            ] as const
          ).map(([v, label]) => html`<option value=${v} ?selected=${freq === v}>${label}</option>`)}
        </select>
      </p>
      ${
        freq === 'off'
          ? nothing
          : BackupFolder.supported
            ? f
              ? html`<p class="hint">
                  Écrite toute seule dans le dossier <b>« ${f.folder.name} »</b> quand l’app est ouverte, les ${KEEP} dernières gardées.
                  ${f.ready ? nothing : html`Le navigateur demandera de l’autoriser à nouveau au prochain rappel.`}
                  <button class="link" @click=${this.pickBackupFolder}>Changer</button> ·
                  <button class="link" @click=${this.forgetBackupFolder}>Retirer</button>
                </p>`
              : html`<p class="hint">
                    Sans dossier choisi, l’app te le rappelle et le .zip se télécharge. Avec un dossier, elle l’écrit toute seule (un
                    dossier synchronisé, OneDrive ou Google Drive pour ordinateur, en garde aussi une copie ailleurs).
                  </p>
                  <div class="backup-actions">
                    <button class="btn" @click=${this.pickBackupFolder}>${icon('folder-open')}Choisir un dossier de sauvegarde</button>
                  </div>`
            : html`<p class="hint">
                Sur cet appareil, l’app te le rappelle quand la sauvegarde est due, et le .zip se télécharge d’un geste.
              </p>`
      }
    </div>`;
  }

  private renderBackup() {
    const p = this.pendingRestore;
    const last = settings.lastBackup;
    const count = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
    return html` <h2 class="section-label">Sauvegarde</h2>
      <div class="card backup">
        <p class="backup-text">
          Toutes les notes en fichiers Markdown dans un .zip, dossiers compris. Le fichier s’ouvre tel quel dans Obsidian ou n’importe quel
          éditeur.
          ${settings.storage === 'browser' ? html`<b>Conseillé ici :</b> vider les données du navigateur efface les notes.` : nothing}
        </p>
        <div class="backup-actions">
          <button class="btn primary" ?disabled=${!!this.backupBusy || !!this.blocker} @click=${this.exportBackup}>
            ${icon('download')}Exporter (.zip)
          </button>
          <label class="btn ${this.backupBusy || this.blocker ? 'disabled' : ''}"
            >${icon('archive-restore')}Restaurer…
            <input
              type="file"
              accept=".zip,application/zip"
              hidden
              ?disabled=${!!this.backupBusy || !!this.blocker}
              @change=${this.pickBackup}
            />
          </label>
          <small class="backup-status" role="status"
            >${this.backupBusy || this.backupDone || (last ? `Dernière sauvegarde le ${lastBackupLabel(last)}` : 'Aucune sauvegarde sur cet appareil')}</small
          >
        </div>
        ${this.renderAutoBackup()}
        ${
          p
            ? html`<div class="restore-plan">
                <p>
                  <b>${p.file}</b> ·
                  ${count(p.backup.notes.length, 'note')}${p.backup.folders.length ? `, ${count(p.backup.folders.length, 'dossier')}` : ''}
                </p>
                <ul>
                  <li>${count(p.plan.added.length, 'note nouvelle', 'notes nouvelles')}</li>
                  <li>
                    ${count(p.plan.replaced.length, 'note remplacée', 'notes remplacées')} par la version du .zip (même nom, même dossier)
                  </li>
                  <li>${count(p.plan.same, 'note déjà identique', 'notes déjà identiques')}</li>
                </ul>
                <p class="hint">Aucune note n’est supprimée : celles absentes du .zip restent telles quelles.</p>
                <div class="backup-actions">
                  <button class="btn primary" ?disabled=${!!this.backupBusy} @click=${this.applyRestore}>
                    Restaurer dans « ${this.store.label} »
                  </button>
                  <button class="btn" ?disabled=${!!this.backupBusy} @click=${() => (this.pendingRestore = undefined)}>Annuler</button>
                </div>
              </div>`
            : nothing
        }
      </div>`;
  }

  private renderSettings() {
    const mode = settings.storage;
    const google = this.auth.configured;
    const option = (value: StorageMode, label: string, hint: string, disabled = false) =>
      html` <label class="option ${disabled ? 'disabled' : ''}">
        <input type="radio" name="storage" .checked=${mode === value} ?disabled=${disabled} @change=${() => this.setStorage(value)} />
        <span><b>${label}</b><small>${hint}</small></span>
      </label>`;
    return html`
      <section class="settings">
        <h1 class="page-title">Réglages</h1>
        <h2 class="section-label">Apparence</h2>
        <div class="card">
          <div class="option row">
            <span><b>Thème</b><small>Clair, sombre, ou celui du système.</small></span
            >${this.renderThemeSwitch()}
          </div>
        </div>
        <h2 class="section-label">Barre latérale</h2>
        <div class="card">
          ${COLLECTIONS.map(
            (c) =>
              html` <label class="option">
                <input
                  type="checkbox"
                  .checked=${!this.hiddenCollections.has(c.view)}
                  @change=${(e: Event) => this.toggleCollection(c.view, (e.target as HTMLInputElement).checked)}
                />
                <span
                  ><b>${VIEW_LABELS[c.view]}</b
                  ><small>${c.persoOnly ? 'Dans les Collections de l’espace Perso.' : 'Dans les Collections.'}</small></span
                >
              </label>`,
          )}
        </div>
        <p class="hint">Une collection masquée reste accessible avec ${navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'} K.</p>
        <h2 class="section-label">Stockage des notes</h2>
        <div class="card">
          ${option('browser', 'Ce navigateur', 'Aucun compte, hors ligne. Les notes restent sur cet appareil.')}
          ${option(
            'folder',
            'Un dossier sur cet ordinateur',
            FolderStore.supported
              ? 'De vrais fichiers .md (un coffre Obsidian par exemple). Aucun cloud.'
              : 'Disponible dans Chrome ou Edge sur ordinateur.',
            !FolderStore.supported,
          )}
          ${
            mode === 'folder' && this.store instanceof FolderStore
              ? html`<p class="sub">${this.store.label} · <button class="link" @click=${this.pickFolder}>Changer de dossier</button></p>`
              : nothing
          }
          ${option(
            'drive',
            'Google Drive',
            google
              ? 'Fichiers .md dans un dossier Drive, accessibles depuis le PC et le mobile. Sans réseau, tes notes restent lisibles et tes modifications attendent sur l’appareil.'
              : 'Nécessite un Client ID Google (voir README).',
            !google,
          )}
        </div>
        <p class="hint">
          Changer de stockage ne déplace pas les notes existantes : exporte un .zip ici, puis restaure-le dans le nouveau stockage.
        </p>
        ${this.renderBackup()}
        <h2 class="section-label">Rappels</h2>
        <div class="card">
          <label class="option ${Reminders.supported ? '' : 'disabled'}">
            <input
              type="checkbox"
              .checked=${settings.reminders && Reminders.granted}
              ?disabled=${!Reminders.supported}
              @change=${(e: Event) => this.setReminders((e.target as HTMLInputElement).checked)}
            />
            <span
              ><b>Notifications pour les tâches à heure fixe</b
              ><small
                >${
                  settings.reminders && this.reminders.closedApp
                    ? "Sur cet appareil, même app fermée. Le serveur de l'app ne reçoit que l'heure des rappels, jamais leur texte."
                    : "Sur cet appareil, sans compte. L'app doit être ouverte, même en arrière-plan."
                }</small
              ></span
            >
          </label>
          ${
            settings.reminders && Reminders.granted
              ? html`<p class="sub">
                  Rappel
                  <select @change=${(e: Event) => this.setLead(Number((e.target as HTMLSelectElement).value))}>
                    ${[0, 5, 10, 15, 30, 60].map((m) => html`<option value=${m} ?selected=${settings.reminderLead === m}>${m ? `${m} min avant` : "à l'heure"}</option>`)}
                  </select>
                  · ou <code>@rappel 08:30</code> sur une tâche
                </p>`
              : nothing
          }
        </div>
        <h2 class="section-label">Veille : aperçus des liens</h2>
        <div class="card">
          ${(
            [
              [
                'app',
                'Par le serveur de l’app',
                'Titre et image lus par l’app elle-même (/api/preview), sans service tiers. Sans ce serveur, le lien est gardé sans aperçu.',
              ],
              [
                'microlink',
                'Par Microlink',
                'Service externe (microlink.io) : il reçoit l’adresse des liens. Gratuit, environ 50 liens par jour.',
              ],
              [
                'off',
                'Désactivés',
                'Rien n’est demandé à personne : les liens sont gardés avec leur adresse (et la miniature des vidéos YouTube).',
              ],
            ] as const
          ).map(
            ([value, label, hint]) =>
              html` <label class="option">
                <input type="radio" name="previews" .checked=${settings.previews === value} @change=${() => this.setPreviews(value)} />
                <span><b>${label}</b><small>${hint}</small></span>
              </label>`,
          )}
        </div>
        <h2 class="section-label">Google Agenda</h2>
        <div class="card">
          <label class="option ${google ? '' : 'disabled'}">
            <input
              type="checkbox"
              .checked=${settings.calendar}
              ?disabled=${!google}
              @change=${(e: Event) => this.setCalendar((e.target as HTMLInputElement).checked)}
            />
            <span
              ><b>Copier les tâches datées dans Google Agenda</b
              ><small>Dans un agenda dédié « Tâches (Notes) ». Désactivé par défaut.</small></span
            >
          </label>
          ${
            this.auth.needed && google
              ? html`<p class="sub">
                  ${
                    this.signedIn
                      ? html`Compte Google connecté · <button class="link" @click=${this.signOut}>Se déconnecter</button>`
                      : html`Non connecté · <button class="link" @click=${() => this.openStore(true)}>Se connecter</button>`
                  }
                </p>`
              : nothing
          }
        </div>
      </section>
    `;
  }

  private onKey = (e: KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      void this.palette?.show();
    } else if (isCaptureKey(e) && !this.palette?.open) {
      e.preventDefault();
      void this.openCapture();
    } else if (isDailyKey(e) && !this.palette?.open) {
      e.preventDefault();
      void this.openDaily();
    } else if (
      /^[1-4]$/.test(e.key) &&
      !e.altKey &&
      !e.ctrlKey &&
      !e.metaKey &&
      !this.current &&
      isTaskTab(this.view) &&
      !this.palette?.open &&
      !isTyping(e)
    ) {
      // 1 to 4 switch the « Tâches » tabs, unless a field has the focus.
      e.preventDefault();
      void this.showView(TASK_TABS[Number(e.key) - 1]);
    }
  };

  private get palette() {
    return this.shadowRoot?.querySelector<CommandPalette>('command-palette');
  }

  private memos = new Map<string, { deps: unknown[]; value: unknown }>();

  /**
   * `make()`, run again only when one of `deps` changed (compared by identity). The shell
   * renders on every keystroke: lists derived from every note are rebuilt only when they change,
   * and the same array back means the child view doesn't re-render either.
   */
  private memo<T>(key: string, deps: unknown[], make: () => T): T {
    const m = this.memos.get(key);
    if (m && m.deps.length === deps.length && m.deps.every((d, i) => Object.is(d, deps[i]))) return m.value as T;
    const value = make();
    this.memos.set(key, { deps, value });
    return value;
  }

  /** The open note's front matter: what its properties, icon, template and space are read from. */
  private get front(): string {
    return this.memo('front', [this.content], () => splitFrontmatter(this.content).front);
  }

  /** What the Ctrl+K palette offers: actions, notes, then open tasks. */
  private get commands(): Command[] {
    return this.memo(
      'commands',
      [this.space, this.current, this.view, this.front, this.signedIn, settings.calendar, this.proseNotes, this.index.version, this.tasks],
      () => this.buildCommands(),
    );
  }

  private buildCommands(): Command[] {
    const nav = (v: View, i: IconName): Command => ({
      id: `view:${v}`,
      label: VIEW_LABELS[v],
      section: 'Aller à',
      icon: i,
      keywords: 'vue aller',
      run: () => void this.showView(v),
    });
    const actions: Command[] = [
      {
        id: 'capture',
        label: 'Capture rapide vers l’Inbox',
        section: 'Actions',
        icon: 'zap',
        hint: CAPTURE_KEY,
        keywords: 'idee noter vite inbox capturer',
        run: () => void this.openCapture(),
      },
      {
        id: 'daily',
        label: 'Note du jour',
        section: 'Actions',
        icon: 'notebook',
        hint: DAILY_KEY,
        keywords: 'journal aujourd hui quotidien daily jour',
        run: () => void this.openDaily(),
      },
      {
        id: 'month',
        label: 'Page du mois',
        section: 'Actions',
        icon: 'calendar-range',
        keywords: 'mois monthly log bullet journal calendrier objectifs mensuel',
        run: () => void this.showMonth(),
      },
      {
        id: 'new',
        label: 'Nouvelle note',
        section: 'Actions',
        icon: 'compose',
        keywords: 'creer ajouter page vierge',
        run: () => void this.create(),
      },
      ...TEMPLATES.slice(1).map((t): Command => ({
        id: `new:${t.id}`,
        label: `Nouvelle note : ${t.label}`,
        section: 'Actions',
        icon: t.glyph,
        color: t.hue,
        keywords: `creer ajouter modele template ${t.hint}`,
        run: () => void this.create(t),
      })),
      nav('home', 'home'),
      nav('capture', 'inbox'),
      nav('today', 'sun'),
      nav('upcoming', 'calendar'),
      nav('inbox', 'calendar-off'),
      nav('month', 'calendar-range'),
      nav('habits', 'calendar-check'),
      nav('programs', 'milestone'),
      ...(this.space === 'perso' ? [nav('sport', 'activity'), nav('events', 'ticket')] : []),
      nav('veille', 'bookmark'),
      nav('settings', 'settings'),
    ];
    const late = overdueTasks(this.spaceTasks).length;
    if (late)
      actions.push({
        id: 'review',
        label: 'Faire le point sur les tâches en retard',
        section: 'Actions',
        icon: 'calendar-clock',
        hint: `${late}`,
        keywords: 'migrer migration reporter replanifier abandonner retard bullet journal revue',
        run: () => void this.showView('review'),
      });
    const other: Space = this.space === 'perso' ? 'pro' : 'perso';
    actions.push({
      id: 'space',
      label: `Passer à l’espace ${SPACE_LABELS[other]}`,
      section: 'Actions',
      icon: other === 'pro' ? 'briefcase' : 'home',
      keywords: 'espace perso pro basculer travail',
      run: () => this.switchSpace(other),
    });
    if (this.current && !this.editingData && !this.index.isEvent(this.current.id)) {
      const to: Space = getSpace(this.content) === 'pro' ? 'perso' : 'pro';
      actions.push({
        id: 'move',
        label: `Déplacer la note vers ${SPACE_LABELS[to]}`,
        section: 'Actions',
        icon: 'briefcase',
        keywords: 'espace perso pro deplacer',
        run: () => this.moveNote(to),
      });
    }
    actions.push({
      id: 'backup',
      label: 'Exporter une sauvegarde (.zip)',
      section: 'Actions',
      icon: 'download',
      keywords: 'sauvegarde backup export zip telecharger markdown',
      run: () => void this.exportBackup(),
    });
    if (this.signedIn && settings.calendar) {
      actions.push({
        id: 'sync',
        label: 'Synchroniser l’agenda',
        section: 'Actions',
        icon: 'sync',
        keywords: 'google calendar',
        run: () => void this.syncCalendar(),
      });
    }
    if (this.current) {
      actions.push({
        id: 'delete',
        label: 'Supprimer la note',
        section: 'Actions',
        icon: 'trash',
        keywords: 'effacer',
        run: () => void this.removeNote(),
      });
    }
    const notes = this.proseNotes.map((n): Command => ({
      id: `note:${n.id}`,
      label: title(n.name),
      section: 'Notes',
      target: n.id,
      ...this.noteGlyph(this.index.template(n.id)),
      run: () => void this.open(n),
    }));
    const tags = this.index.tagCounts().map((t): Command => ({
      id: `tag:${t.key}`,
      label: `#${t.tag}`,
      section: 'Tags',
      icon: 'hash',
      hint: `${t.count} note${t.count > 1 ? 's' : ''}`,
      keywords: 'tag etiquette filtrer',
      run: () => this.filterTag(t.key),
    }));
    const tasks = this.tasks
      .filter((t) => !t.done)
      .map((t): Command => ({
        id: `task:${t.key}`,
        label: t.text,
        section: 'Tâches',
        icon: 'check',
        hint: title(t.noteName),
        keywords: `${t.tags.join(' ')} ${t.date ?? ''}`,
        run: () => void this.openById(t.noteId),
      }));
    return [...actions, ...notes, ...tags, ...tasks];
  }

  /** Full-text matches for the palette: notes whose text holds every word of the query. */
  private searchCommands = (query: string): Command[] =>
    this.index.search(query).flatMap((h) => {
      const note = this.notes.find((n) => n.id === h.id);
      if (!note) return [];
      return [
        {
          id: `text:${h.id}`,
          label: h.title,
          section: 'Dans le contenu',
          target: h.id,
          ...this.noteGlyph(this.index.template(h.id)),
          detail: h.snippet ? { text: h.snippet, marks: h.marks } : undefined,
          run: () => void this.open(note),
        },
      ];
    });

  /** Shows only the notes with this tag in the sidebar (again: shows every note). */
  private filterTag(key: string | undefined, toggle = false) {
    this.tagFilter = toggle && this.tagFilter === key ? undefined : key;
    this.notesOpen = true;
    if (this.tagFilter) this.menu = true;
  }

  private renderTags() {
    const counts = this.index.tagCounts(this.space);
    if (!counts.length) return nothing;
    const MAX = 8;
    const shown = this.allTags ? counts : counts.slice(0, MAX);
    return html` <div class="section">
        <button class="section-head" @click=${() => (this.tagsOpen = !this.tagsOpen)} aria-expanded=${this.tagsOpen}>
          <span class="chev ${this.tagsOpen ? 'open' : ''}">${icon('chevron')}</span>Tags
        </button>
      </div>
      <ul class="tags" ?hidden=${!this.tagsOpen}>
        ${shown.map(
          (t) =>
            html`<li>
              <button
                class="item ${this.tagFilter === t.key ? 'active' : ''}"
                @click=${() => this.filterTag(t.key, true)}
                aria-pressed=${this.tagFilter === t.key}
              >
                ${icon('hash')}<span class="label">${t.tag}</span><span class="count">${t.count}</span>
              </button>
            </li>`,
        )}
        ${
          counts.length > MAX
            ? html`<li>
                <button class="item more-tags" @click=${() => (this.allTags = !this.allTags)}>
                  <span class="label">${this.allTags ? 'Moins de tags' : `Tous les tags (${counts.length})`}</span>
                </button>
              </li>`
            : nothing
        }
      </ul>`;
  }

  private renderTabbar() {
    const tab = (label: string, name: IconName, active: boolean, run: () => void) =>
      html`<button class=${active ? 'active' : ''} aria-current=${active ? 'page' : nothing} @click=${run} aria-label=${label}>
        ${icon(name)}<span>${label}</span>
      </button>`;
    const onView = (v: View) => !this.menu && !this.current && this.view === v;
    return html`<nav class="tabbar" aria-label="Navigation">
      ${tab('Accueil', 'home', onView('home'), () => void this.showView('home'))}
      ${tab('Tâches', 'list-todo', !this.menu && !this.current && isTaskTab(this.view), () => void this.showTasks())}
      ${tab('Journal', 'notebook', !this.menu && !!this.journalTab, () => void this.showJournal())}
      ${tab('Notes', 'file', this.menu || (!!this.current && !this.journalTab), async () => {
        await this.flush();
        this.menu = true;
      })}
      ${tab('Chercher', 'search', false, () => void this.palette?.show())}
    </nav>`;
  }

  /** The page on screen: a change of it is a navigation, shown with a view transition. */
  private get pageKey() {
    return `${this.view}|${this.current?.id ?? ''}|${this.menu}`;
  }

  private shownPage = '';

  /**
   * A navigation renders inside document.startViewTransition(): the content cross-fades and rises a
   * little (see styles.css), the sidebar stays. Skipped on the first render, for other updates, and
   * with reduced motion.
   */
  protected scheduleUpdate(): void | Promise<unknown> {
    const page = this.pageKey;
    if (
      !this.hasUpdated ||
      page === this.shownPage ||
      !document.startViewTransition ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return super.scheduleUpdate();
    }
    const focused = deepActiveElement();
    const transition = document.startViewTransition(async () => {
      // The new page's code, when it isn't loaded yet: a short wait rather than an empty page fading in.
      await Promise.race([loadView(this.view), new Promise((r) => setTimeout(r, 300))]).catch(() => undefined);
      this.performUpdate();
      // Child views render in microtasks after this one: let them finish before the new page is captured.
      // (Not updateComplete: it waits for this very transition.)
      await new Promise((r) => setTimeout(r, 0));
    });
    // Focus left on something the page change removed goes to the new page, not to nowhere.
    void transition.finished.finally(() => {
      if (focused && !focused.isConnected) this.renderRoot.querySelector<HTMLElement>('.scroll')?.focus({ preventScroll: true });
    });
    return transition.updateCallbackDone;
  }

  willUpdate() {
    // A note shows (whatever opened it): the editor element must be defined. It upgrades when its code arrives.
    if (this.current) loadEditor().catch(() => undefined);
    loadView(this.view).catch(() => undefined);
    loadView(this.editingData).catch(() => undefined);
  }

  updated(changed: Map<string, unknown>) {
    this.shownPage = this.pageKey;
    this.syncUrl();
    this.scheduleSnapshot();
    if (changed.has('error') && this.error) {
      clearTimeout(this.toastTimer);
      this.toastTimer = this.dismissLater(() => (this.error = ''), TOAST_DELAY);
      this.ariaNotify?.(this.error, { priority: 'high' });
    }
    if (changed.has('notice') && this.notice) {
      clearTimeout(this.noticeTimer);
      // A notice with an action (« Annuler », « Recharger ») stays long enough to be used.
      this.noticeTimer = this.dismissLater(() => (this.notice = undefined), this.notice.action ? ACTION_NOTICE_DELAY : NOTICE_DELAY);
      this.ariaNotify?.(this.notice.action ? `${this.notice.text}. Action disponible.` : this.notice.text);
    }
    if (changed.has('backupDue') && this.backupDue && !this.error && !this.notice) {
      this.ariaNotify?.(`${reminderText(settings.lastBackup)}. Actions disponibles.`);
    }
    // Toasts are manual popovers: in the top layer, closed only by their buttons or their timer.
    for (const toast of this.renderRoot.querySelectorAll<HTMLElement>('.toast:not(:popover-open)')) toast.showPopover();
  }

  /** Runs `dismiss` after `delay`, later while the toast holds focus (its buttons are being used). */
  private dismissLater(dismiss: () => void, delay: number): number {
    return window.setTimeout(() => {
      if (this.renderRoot.querySelector('.toast:focus-within')) this.dismissLater(dismiss, delay);
      else dismiss();
    }, delay);
  }

  private setPageIcon(name: IconName | undefined) {
    this.picker.close();
    this.onChange(new CustomEvent('change', { detail: setIcon(this.content, name) }));
  }

  private renderPageHeader() {
    // An icon name (`icon: rocket`); an old emoji value counts as no icon.
    const value = getIcon(this.content);
    const current = isIconName(value) ? value : undefined;
    const picker = this.picker.open
      ? html`<div class="picker popup" popover role="dialog" aria-label="Choisir une icône" @toggle=${this.picker.toggled}>
          <div class="picker-head">
            <span>Icône</span>${current ? html`<button class="link" @click=${() => this.setPageIcon(undefined)}>Retirer</button>` : nothing}
          </div>
          <div class="page-icons">
            ${PAGE_ICONS.map((n) => html`<button class=${n === current ? 'on' : ''} @click=${() => this.setPageIcon(n)} aria-label=${n} title=${n}>${icon(n)}</button>`)}
          </div>
        </div>`
      : nothing;
    const space = getSpace(this.content);
    const to: Space = space === 'pro' ? 'perso' : 'pro';
    const move = html`<button class="space-chip ${space}" @click=${() => this.moveNote(to)} title=${`Déplacer vers ${SPACE_LABELS[to]}`}>
      <span class="dot"></span>${SPACE_LABELS[space]}<span class="to">→ ${SPACE_LABELS[to]}</span>
    </button>`;
    return html` <div class="page-head">
      ${this.current && this.index.isEvent(this.current.id) ? nothing : move}
      ${
        current
          ? html`<button
              class="page-icon"
              aria-expanded=${this.picker.open}
              @pointerdown=${this.picker.press}
              @click=${(e: Event) => this.picker.toggle(true, e)}
              title="Changer l'icône"
            >
              ${icon(current)}
            </button>`
          : html`<div class="page-actions">
              <button
                class="ghost"
                aria-expanded=${this.picker.open}
                @pointerdown=${this.picker.press}
                @click=${(e: Event) => this.picker.toggle(true, e)}
              >
                ${icon('smile')}Ajouter une icône
              </button>
            </div>`
      }
      ${picker}
    </div>`;
  }

  /**
   * A note's icon in lists (sidebar, search, breadcrumb): always a line icon, so they all match.
   * Its template's icon in the template's color, else a page. The emoji page icon stays on the page itself.
   */
  private noteGlyph(templateId: string | undefined): { icon: IconName; color?: string } {
    if (templateId === MONTH_TEMPLATE) return { icon: 'calendar-range', color: 'var(--warning)' };
    const t = templateById(templateId ?? '');
    return t && t.id !== 'blank' ? { icon: t.glyph, color: t.hue } : { icon: 'file' };
  }

  private noteIcon(templateId: string | undefined) {
    const g = this.noteGlyph(templateId);
    return html`<span class="glyph" style=${g.color ? `--hue: ${g.color}` : ''}>${icon(g.icon)}</span>`;
  }

  /** The open note's properties: its template's fields, then any other front matter key as text. */
  private get fields(): Field[] {
    return this.memo('fields', [this.front], () => this.buildFields());
  }

  private buildFields(): Field[] {
    const props = visibleProps(this.content);
    const own = this.template?.fields ?? [];
    const extra = [...props.keys()]
      .filter((k) => !own.some((f) => f.key === k))
      .map((k): Field => ({ key: k, label: k, type: Array.isArray(props.get(k)) ? 'list' : 'text', icon: 'tag' }));
    return [...own, ...extra];
  }

  private get template() {
    return this.memo('template', [this.front], () => templateById(getTemplateId(this.content) ?? ''));
  }

  private onProp(e: CustomEvent<{ key: string; value: PropValue }>) {
    this.onChange(new CustomEvent('change', { detail: setProp(this.content, e.detail.key, e.detail.value) }));
  }

  /** A miniature of the page a template makes: title, property chips, then its first blocks. */
  private renderMiniature(t: Template) {
    return html`<span class="mini" aria-hidden="true"
      ><span class="sheet">
        <span class="m-title"></span>
        <span class="m-props"
          >${t.fields.slice(0, 3).map((f, i) => html`<span class="m-prop ${i ? '' : 'first'}" style="--w: ${18 + f.label.length * 2}px"></span>`)}</span
        >
        ${previewBlocks(t.body(new Date())).map((b) => html`<span class="m-block ${b.kind}" style="--w: ${b.width}%"><i></i><b></b></span>`)}
      </span></span
    >`;
  }

  /** Offered on an empty note, like Notion: one click fills it. */
  private renderTemplates() {
    return html` <div class="templates">
      <p>Commencer avec un modèle</p>
      <div class="template-list">
        ${TEMPLATES.slice(1).map(
          (t) =>
            html` <button class="template" style="--hue: ${t.hue}" @click=${() => this.applyTemplate(t)}>
              ${this.renderMiniature(t)}
              <span class="t-foot">
                <span class="glyph">${icon(t.glyph)}</span>
                <span class="t-text"><span class="t-label">${t.label}</span><span class="t-hint">${t.hint}</span></span>
              </span>
            </button>`,
        )}
      </div>
    </div>`;
  }

  /** The open note holds nothing yet (its space aside): templates are offered. */
  private get blank(): boolean {
    return !setSpace(this.content, 'perso').trim();
  }

  /** « Déplacer vers » in the note's ⋯ menu: the way to file a note on a phone, where notes can't be dragged. */
  private renderMoveMenu() {
    if (!this.current || !this.folders.length) return nothing;
    const here = folderOf(this.current);
    const targets = ['', ...this.folders].filter((f) => f !== here);
    const move = async (f: string) => {
      this.more.close();
      await this.moveToFolder(this.current!.id, f);
    };
    return html`<div class="menu-label">${icon('folder-move')}Déplacer vers</div>
      <div class="menu-folders">
        ${targets.map(
          (f) =>
            html`<button role="menuitem" style="--depth: ${f ? f.split('/').length - 1 : 0}" @click=${() => move(f)}>
              ${icon(f ? 'folder' : 'file')}<span class="label">${f ? baseName(f) : 'Racine des notes'}</span>
            </button>`,
        )}
      </div>
      <hr aria-hidden="true" />`;
  }

  /** A folder in the breadcrumb: shows it in the sidebar. */
  private revealFolder(folder: string) {
    this.notesOpen = true;
    this.expand(folder);
    this.menu = true;
  }

  private async deleteFromMenu() {
    this.more.close();
    await this.removeNote();
  }

  private proseCache?: { notes: NoteMeta[]; trackers: Tracker[]; prose: NoteMeta[] };

  /** Notes as lists show them: sport trackers and the reading list live on their own pages, not among the notes. */
  private get proseNotes(): NoteMeta[] {
    const c = this.proseCache;
    if (c?.notes === this.notes && c.trackers === this.trackers) return c.prose;
    const prose = this.notes.filter((n) => !this.index.isData(n.id));
    this.proseCache = { notes: this.notes, trackers: this.trackers, prose };
    return prose;
  }

  /** The sidebar's notes: all of them, or those with the filtered tag. */
  private get visibleNotes(): NoteMeta[] {
    const f = this.tagFilter;
    const notes = this.spaceNotes;
    return this.memo('visibleNotes', [notes, f, this.index.version], () =>
      f ? notes.filter((n) => hasTag(this.index.tags(n.id), f)) : notes,
    );
  }

  /** The sidebar's folders and notes. Empty folders show in both spaces, but not while a tag filters the list. */
  private get tree(): FolderNode {
    const visible = this.visibleNotes;
    return this.memo('tree', [visible, this.folders, this.notes, this.tagFilter], () =>
      buildTree(visible, this.folders, this.notes, !this.tagFilter),
    );
  }

  /** A note's icon in the sidebar tree; a new function only when templates may have changed, so the tree re-renders then. */
  private get treeGlyph() {
    return this.memo('treeGlyph', [this.index.version], () => (id: string) => this.noteIcon(this.index.template(id)));
  }

  /** Lookups handed to views; new functions only when the index changed, so the views re-render then and only then. */
  private get indexFns() {
    return this.memo('indexFns', [this.index.version], () => ({
      spaceOf: (id: string) => this.index.space(id),
      excerpt: (id: string) => this.index.excerpt(id),
    }));
  }

  /** Folders holding at least one note, hidden ones (sport trackers…) included: they can't be deleted. */
  private get usedFolders(): Set<string> {
    return this.memo('usedFolders', [this.notes], () => new Set(this.notes.flatMap((n) => ancestors(folderOf(n)))));
  }

  private async newRootFolder() {
    this.notesOpen = true;
    await this.updateComplete;
    this.shadowRoot!.querySelector<NoteTree>('note-tree')?.newFolder('');
  }

  /** Notes of the active space. */
  private get spaceNotes(): NoteMeta[] {
    const prose = this.proseNotes;
    return this.memo('spaceNotes', [prose, this.space, this.index.version], () =>
      prose.filter((n) => this.index.space(n.id) === this.space),
    );
  }

  /** Tasks of the active space (the home calendar shows both). */
  private get spaceTasks(): Task[] {
    return this.memo('spaceTasks', [this.tasks, this.space, this.index.version], () =>
      this.tasks.filter((t) => this.index.space(t.noteId) === this.space),
    );
  }

  /** Shows the other space: its notes, tasks, tags and home, in its color. */
  private switchSpace(space: Space) {
    if (space === this.space) return;
    setActiveSpace(space);
    this.space = space;
    this.tagFilter = undefined;
    this.bookmarks = this.index.bookmarks(space);
    this.habits = this.index.habits(space);
    this.ideas = this.index.ideas(space);
    if (space === 'pro' && (this.view === 'sport' || this.view === 'events')) this.view = 'home';
  }

  /** Moves the open note to the other space (front matter `espace:`), and follows it. */
  private moveNote(space: Space) {
    this.onChange(new CustomEvent('change', { detail: setSpace(this.content, space) }));
    this.switchSpace(space);
  }

  private renderSpaceSwitch() {
    return html`<div class="space-switch" role="radiogroup" aria-label="Espace">
      ${SPACES.map(
        (s) =>
          html`<button
            role="radio"
            aria-checked=${this.space === s}
            class="${s} ${this.space === s ? 'on' : ''}"
            @click=${() => this.switchSpace(s)}
          >
            <span class="dot"></span>${SPACE_LABELS[s]}
          </button>`,
      )}
    </div>`;
  }

  /** The open note is a sport tracker, the reading list or the Inbox: edited as raw text, reached from its page. */
  private get editingData(): 'habits' | 'sport' | 'veille' | 'capture' | undefined {
    if (!this.current) return undefined;
    if (this.index.isHabit(this.current.id)) return 'habits';
    if (this.index.isTracker(this.current.id)) return 'sport';
    if (this.index.isInbox(this.current.id)) return 'capture';
    return this.index.isVeille(this.current.id) ? 'veille' : undefined;
  }

  /** Collections the sidebar lists: the active space's, minus those hidden in Réglages. */
  private get visibleCollections() {
    return COLLECTIONS.filter((c) => !(c.persoOnly && this.space === 'pro') && !this.hiddenCollections.has(c.view));
  }

  /** « Tâches » page head: its title and one tab per view, with their counts. */
  private renderTaskTabs(active: TaskTab) {
    return html` <h1 class="page-title">Tâches</h1>
      <div class="tabs" role="tablist" aria-label="Vues des tâches">
        ${TASK_TABS.map((t, i) => {
          const n = t === 'upcoming' ? 0 : this.count(t);
          return html`<button
            role="tab"
            aria-selected=${t === active}
            class="${t} ${t === active ? 'on' : ''}"
            title=${`${TAB_LABELS[t]} (${i + 1})`}
            @click=${() => this.showView(t)}
          >
            ${TAB_LABELS[t]}${n ? html`<span class="n">${n}</span>` : nothing}
          </button>`;
        })}
      </div>
      <task-add .date=${TAB_DATES[active]()} @add-task=${this.addTask}></task-add>`;
  }

  /** « Journal » tabs, above today's note and the month page. */
  private renderJournalTabs(active: 'day' | 'month') {
    return html`<div class="seg" role="tablist" aria-label="Journal">
      <button role="tab" aria-selected=${active === 'day'} class=${active === 'day' ? 'on' : ''} @click=${() => this.openDaily()}>
        ${icon('notebook')}Jour
      </button>
      <button
        role="tab"
        aria-selected=${active === 'month'}
        class=${active === 'month' ? 'on' : ''}
        @click=${() => this.showMonth(active === 'month' && this.current ? (getProps(this.content).get('mois') as string) : undefined)}
      >
        ${icon('calendar-range')}Mois
      </button>
    </div>`;
  }

  private renderSidebar() {
    const navItem = (v: View, name: IconName) =>
      html` <button
        class="item ${this.view === v && !this.current ? 'active' : ''}"
        aria-current=${this.view === v && !this.current ? 'page' : nothing}
        @click=${() => this.showView(v)}
      >
        ${icon(name)}<span class="label">${VIEW_LABELS[v]}</span>
        ${this.count(v) ? html`<span class="count">${this.count(v)}</span>` : nothing}
      </button>`;
    const collections = this.visibleCollections;
    return html`
      <aside class=${this.menu ? '' : 'hidden-mobile'}>
        <header>
          <span class="brand"><span class="logo">N</span>Notes</span>
          <button
            class="icon-btn capture-btn"
            @click=${() => this.openCapture()}
            title=${`Capture rapide (${CAPTURE_KEY})`}
            aria-label="Capture rapide"
          >
            ${icon('zap')}
          </button>
          <button
            class="icon-btn"
            @click=${() => this.create()}
            title="Nouvelle note"
            aria-label="Nouvelle note"
            ?disabled=${!!this.blocker}
          >
            ${icon('compose')}
          </button>
        </header>
        ${this.renderSpaceSwitch()}
        <button class="item search" @click=${() => this.palette?.show()}>
          ${icon('search')}<span class="label">Rechercher</span><kbd>${navigator.platform.startsWith('Mac') ? '⌘' : 'Ctrl'} K</kbd>
        </button>
        <nav>
          ${navItem('home', 'home')} ${navItem('capture', 'inbox')}
          <button
            class="item ${isTaskTab(this.view) && !this.current ? 'active' : ''}"
            aria-current=${isTaskTab(this.view) && !this.current ? 'page' : nothing}
            @click=${() => this.showTasks()}
          >
            ${icon('list-todo')}<span class="label">Tâches</span>
            ${this.count('today') ? html`<span class="count hot">${this.count('today')}</span>` : nothing}
          </button>
          <button
            class="item ${this.journalTab ? 'active' : ''}"
            aria-current=${this.journalTab ? 'page' : nothing}
            @click=${() => this.showJournal()}
            title=${`Note du jour (${DAILY_KEY})`}
          >
            ${icon('notebook')}<span class="label">Journal</span>
          </button>
        </nav>
        ${
          collections.length
            ? html`<div class="section"><span class="section-head static">Collections</span></div>
                <nav>${collections.map((c) => navItem(c.view, c.icon))}</nav>`
            : nothing
        }
        ${this.renderTags()}
        <div class="section">
          <button class="section-head" @click=${() => (this.notesOpen = !this.notesOpen)} aria-expanded=${this.notesOpen}>
            <span class="chev ${this.notesOpen ? 'open' : ''}">${icon('chevron')}</span>Notes
          </button>
          ${
            this.tagFilter
              ? html`<button
                  class="filter-chip"
                  @click=${() => this.filterTag(undefined)}
                  title="Retirer le filtre"
                  aria-label=${`Retirer le filtre #${this.tagFilter}`}
                >
                  #${this.tagFilter}${icon('x')}
                </button>`
              : nothing
          }
          <span class="section-actions">
            <button
              class="icon-btn small"
              @click=${this.newRootFolder}
              title="Nouveau dossier"
              aria-label="Nouveau dossier"
              ?disabled=${!!this.blocker}
            >
              ${icon('folder-plus')}
            </button>
            <button
              class="icon-btn small"
              @click=${() => this.create()}
              title="Nouvelle note"
              aria-label="Nouvelle note"
              ?disabled=${!!this.blocker}
            >
              ${icon('plus')}
            </button>
          </span>
        </div>
        <div class="tree" ?hidden=${!this.notesOpen}>
          ${
            this.blocker
              ? nothing
              : html`<note-tree
                  .tree=${this.tree}
                  .currentId=${this.current?.id}
                  .open=${this.openFolders}
                  .used=${this.usedFolders}
                  .glyph=${this.treeGlyph}
                  .emptyText=${!this.loaded ? 'Chargement…' : this.tagFilter ? 'Aucune note avec ce tag' : 'Aucune note'}
                  @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
                  @toggle-folder=${(e: CustomEvent<string>) => this.toggleFolder(e.detail)}
                  @move-note=${(e: CustomEvent<{ id: string; folder: string }>) => this.moveToFolder(e.detail.id, e.detail.folder)}
                  @new-note=${(e: CustomEvent<string>) => this.create(TEMPLATES[0], undefined, e.detail)}
                  @create-folder=${(e: CustomEvent<string>) => this.createFolder(e.detail)}
                  @rename-folder=${(e: CustomEvent<{ path: string; name: string }>) => this.renameFolder(e.detail.path, e.detail.name)}
                  @remove-folder=${(e: CustomEvent<string>) => this.removeFolder(e.detail)}
                ></note-tree>`
          }
        </div>
        <footer>
          ${this.renderQueue()}
          ${
            this.auth.configured && this.auth.needed && this.auth.remembered && !this.signedIn && !this.blocker
              ? html`<button
                  class="item queue error"
                  @click=${() => this.reconnect()}
                  title="Google demande de confirmer ton compte. En attendant, tes notes gardées sur cet appareil restent lisibles."
                >
                  ${icon('cloud-off')}<span class="label">Se reconnecter à Google</span>
                </button>`
              : nothing
          }
          ${
            this.signedIn && settings.calendar
              ? html`<button class="item" @click=${() => this.syncCalendar()} title="Synchroniser maintenant">
                  ${icon('sync')}<span class="label">${this.syncState || 'Synchroniser l’agenda'}</span>
                </button>`
              : nothing
          }
          <button
            class="item ${this.view === 'settings' && !this.current ? 'active' : ''}"
            aria-current=${this.view === 'settings' && !this.current ? 'page' : nothing}
            @click=${() => this.showView('settings')}
          >
            ${icon('settings')}<span class="label">Réglages</span>
          </button>
          <small class="store">${this.blocker ? 'Stockage non ouvert' : this.store.label}</small>
        </footer>
      </aside>
    `;
  }

  /** What waits for Drive, with a button to send it now. Hidden when everything is on Drive. */
  private renderQueue() {
    const s = this.syncStatus;
    if (!s || (s.state === 'ok' && !s.pending)) return nothing;
    const n = s.pending;
    const changes = `${n} modification${n > 1 ? 's' : ''}`;
    const label = {
      ok: 'À jour',
      syncing: `Envoi de ${changes} à Drive…`,
      offline: n ? `Hors ligne · ${n} en attente` : 'Hors ligne',
      error: `${n} en attente · Réessayer`,
    }[s.state];
    const hint =
      s.state === 'error'
        ? `Drive a refusé : ${s.error ?? 'erreur inconnue'}. Tes modifications sont gardées sur cet appareil.`
        : 'Tes modifications sont gardées sur cet appareil et envoyées à Drive dès que le réseau revient.';
    return html`<button class="item queue ${s.state}" @click=${() => this.sendQueued()} title=${hint}>
      ${icon(s.state === 'syncing' ? 'loader' : 'cloud-off')}<span class="label">${label}</span>
    </button>`;
  }

  private renderTopbar() {
    const menuBtn = html`<button
      class="icon-btn back"
      @click=${async () => {
        await this.flush();
        this.menu = true;
      }}
      aria-label="Menu"
    >
      ${icon('panel')}
    </button>`;
    if (this.current && !this.blocker) {
      const save = {
        saved: { name: 'cloud', label: 'Enregistré' },
        pending: { name: 'cloud', label: 'Modifié' },
        saving: { name: 'loader', label: 'Enregistrement…' },
        error: { name: 'cloud-off', label: 'Non enregistré' },
      }[this.save] as { name: IconName; label: string };
      // Saved, but only on this device until Drive gets it.
      const local = this.save === 'saved' && !!this.syncStatus?.pending;
      if (local) Object.assign(save, { name: 'cloud-off', label: 'Sur l’appareil' });
      return html` <div class="topbar">
        ${menuBtn}
        <nav class="crumbs" aria-label="Fil d'Ariane">
          ${
            this.editingData
              ? html`<button class="crumb-link" @click=${() => this.showView(this.editingData!)}>${VIEW_LABELS[this.editingData]}</button
                  ><span class="sep">/</span
                  ><span class="crumb"><span class="glyph">${icon(DATA_ICONS[this.editingData])}</span>${title(this.current.name)}</span>`
              : this.index.isTaskDoc(this.current.id)
                ? html`<span class="crumb"><span class="glyph">${icon('list-todo')}</span>${title(this.current.name)}</span>`
                : getTemplateId(this.content) === MONTH_TEMPLATE
                  ? html`<button class="crumb-link" @click=${() => this.showMonth(getProps(this.content).get('mois') as string)}>
                        Mois</button
                      ><span class="sep">/</span><span class="crumb">${this.noteIcon(MONTH_TEMPLATE)}${title(this.current.name)}</span>`
                  : getTemplateId(this.content) === EVENT_TEMPLATE
                    ? html`<button class="crumb-link" @click=${() => this.showView('events')}>Événements</button><span class="sep">/</span
                        ><span class="crumb">${this.noteIcon(EVENT_TEMPLATE)}${title(this.current.name)}</span>`
                    : html`<span class="muted">Notes</span
                        >${ancestors(folderOf(this.current)).map((f) => html`<span class="sep">/</span><button class="crumb-link" @click=${() => this.revealFolder(f)}>${baseName(f)}</button>`)}<span
                          class="sep"
                          >/</span
                        ><span class="crumb">${this.noteIcon(getTemplateId(this.content))}${title(this.current.name)}</span>`
          }
        </nav>
        <span
          class="status ${local ? 'local' : this.save}"
          title=${local ? 'Enregistré sur cet appareil, envoyé à Drive dès que le réseau revient' : save.label}
          >${icon(save.name)}<span>${save.label}</span></span
        >
        <div class="more">
          <button
            class="icon-btn"
            aria-label="Plus d'actions"
            aria-haspopup="menu"
            aria-expanded=${this.more.open}
            @pointerdown=${this.more.press}
            @click=${(e: Event) => this.more.toggle(true, e)}
          >
            ${icon('more')}
          </button>
          ${
            this.more.open
              ? html`<div class="menu more-menu popup end" popover role="menu" aria-label="Plus d'actions" @toggle=${this.more.toggled}>
                  ${this.editingData ? nothing : this.renderMoveMenu()}
                  <button role="menuitem" class="danger" @click=${this.deleteFromMenu}>${icon('trash')}Supprimer la note</button>
                </div>`
              : nothing
          }
        </div>
      </div>`;
    }
    const v = this.view === 'note' ? 'home' : this.view;
    return html` <div class="topbar">
      ${menuBtn}
      <nav class="crumbs">
        ${
          isTaskTab(v)
            ? html`<span class="muted">Tâches</span><span class="sep">/</span><span class="crumb">${TAB_LABELS[v]}</span>`
            : v === 'month'
              ? html`<span class="muted">Journal</span><span class="sep">/</span><span class="crumb">Mois</span>`
              : html`<span class="crumb">${VIEW_LABELS[v]}</span>`
        }
      </nav>
    </div>`;
  }

  private renderMain() {
    if (this.blocker) {
      return html` <div class="page">
        <div class="blocker">
          <p>${this.blocker.text}</p>
          <button class="btn primary" @click=${this.blocker.run}>${this.blocker.action}</button>
        </div>
        ${this.view === 'settings' ? this.renderSettings() : nothing}
      </div>`;
    }
    if (this.current && this.editingData) {
      const kind = this.editingData;
      const raw = {
        habits: {
          hint: html`Document de l’habitude, en texte brut : <code>habitude::</code> suivi de l’objectif (<code>5 par semaine</code>,
            <code>12 par mois</code>, <code>tous les jours</code> ou rien), puis une ligne <code>- JJ-MM-AAAA</code> par jour fait, un
            commentaire après la date si tu veux.`,
          label: 'Contenu de l’habitude',
          back: 'Retour aux habitudes',
        },
        sport: {
          hint: html`Document du suivi, en texte brut : <code>suivi::</code> (unité), <code>objectif::</code> (par jour), puis une ligne
            <code>- JJ-MM-AAAA valeur commentaire</code> par entrée.`,
          label: 'Contenu du suivi',
          back: 'Retour au sport',
        },
        veille: {
          hint: html`Document de la veille, en texte brut : <code>veille::</code>, puis une ligne
            <code>- JJ-MM-AAAA [titre](lien)</code> par lien (<code>@lu JJ-MM-AAAA</code> s’il est lu), suivie si besoin de
            <code>![](image)</code> et <code>&gt; description</code>.`,
          label: 'Contenu de la veille',
          back: 'Retour à la veille',
        },
        capture: {
          hint: html`Document de l’Inbox, en texte brut : <code>inbox::</code>, puis une ligne <code>- JJ-MM-AAAA HH:MM idée</code> par idée
            (lignes suivantes indentées de deux espaces). Une ligne <code>- [ ] …</code> est une tâche.`,
          label: 'Contenu de l’Inbox',
          back: 'Retour à l’Inbox',
        },
      }[kind];
      return html` <div class="page doc raw">
        <input class="title" .value=${title(this.current.name)} @change=${this.rename} aria-label="Titre" placeholder="Sans titre" />
        <p class="raw-hint">${raw.hint}</p>
        <textarea
          class="raw-text"
          spellcheck="false"
          aria-label=${raw.label}
          .value=${this.content}
          @input=${(e: InputEvent) => this.onChange(new CustomEvent('change', { detail: (e.target as HTMLTextAreaElement).value }))}
        ></textarea>
        <button class="btn" @click=${() => this.showView(kind)}>${icon(DATA_ICONS[kind])}${raw.back}</button>
      </div>`;
    }
    if (this.current) {
      const day = journalDay(this.content);
      return html` <div class="page doc ${this.blank ? 'empty' : ''}">
        ${this.journalTab ? this.renderJournalTabs(this.journalTab) : nothing} ${this.renderPageHeader()}
        <input class="title" .value=${title(this.current.name)} @change=${this.rename} aria-label="Titre" placeholder="Sans titre" />
        <note-properties .fields=${this.fields} .values=${visibleProps(this.content)} @prop-change=${this.onProp}></note-properties>
        ${day ? html`<rapid-log @log-entry=${(e: CustomEvent<{ kind: EntryKind; text: string }>) => this.logEntry(day, e.detail)}></rapid-log>` : nothing}
        <note-editor
          .noteId=${String(this.docKey)}
          .markdown=${this.content}
          ?bujo=${!!day}
          .links=${this.linkTargets}
          .tags=${this.tagNames}
          .attachments=${this.attachments}
          @image-error=${(e: CustomEvent<string>) => (this.error = e.detail)}
          @change=${this.onChange}
          @open-link=${this.openLink}
          @open-tag=${(e: CustomEvent<string>) => this.filterTag(tagKey(e.detail))}
        ></note-editor>
        ${this.blank ? this.renderTemplates() : nothing} ${this.renderBacklinks()}
      </div>`;
    }
    if (this.view === 'settings') return html`<div class="page narrow">${this.renderSettings()}</div>`;
    if (this.view === 'month') {
      return html`<div class="page month">
        ${this.renderJournalTabs('month')}<month-view
          .month=${this.shownMonth}
          .entry=${(ym: string) => this.monthEntry(ym)}
          .tasks=${this.spaceTasks}
          .events=${this.space === 'perso' ? this.events : []}
          .dailyNotes=${this.index.dailyNotes(this.space)}
          @set-day=${(e: CustomEvent<{ month: string; day: string; text: string }>) => this.editMonth(e.detail.month, (md) => setDayText(md, e.detail.day, e.detail.text))}
          @add-item=${(e: CustomEvent<{ month: string; section: 'goals' | 'tasks'; text: string }>) => this.editMonth(e.detail.month, (md) => addItem(md, e.detail.section, e.detail.text))}
          @toggle=${this.toggleTask}
          @carry-over=${(e: CustomEvent<{ from: string; to: string }>) => this.carryOver(e.detail.from, e.detail.to)}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
          @open-daily=${(e: CustomEvent<string>) => this.openDaily(e.detail)}
          @open-month=${(e: CustomEvent<string>) => this.openMonth(e.detail)}
          @month-change=${(e: CustomEvent<string>) => {
            this.shownMonth = e.detail;
            this.syncUrl();
          }}
        ></month-view>
      </div>`;
    }
    if (this.view === 'habits') {
      return html`<div class="page habits">
        <habits-view
          .habits=${this.habits}
          @toggle-day=${this.toggleHabit}
          @new-habit=${this.newHabit}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
        ></habits-view>
      </div>`;
    }
    if (this.view === 'programs') {
      return html`<div class="page programs">
        <programs-view
          .programs=${this.index.programs(this.space)}
          @toggle=${this.toggleTask}
          @new-program=${this.newProgram}
          @set-start=${(e: CustomEvent<{ noteId: string; start: string }>) => this.setEventProp(new CustomEvent('set-event', { detail: { noteId: e.detail.noteId, key: 'debut', value: e.detail.start } }))}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
        ></programs-view>
      </div>`;
    }
    if (this.view === 'sport') {
      return html`<div class="page">
        <sport-view
          .trackers=${this.trackers}
          @add-entry=${this.addEntry}
          @new-tracker=${this.newTracker}
          @import-steps=${this.importSteps}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
        ></sport-view>
      </div>`;
    }
    if (this.view === 'review') {
      return html`<div class="page">
        ${this.renderTaskTabs('review')}<migration-review
          bare
          .tasks=${this.spaceTasks}
          .canUndo=${!!this.migrationUndo}
          @migrate=${(e: CustomEvent<{ task: Task; to: Migration }>) => this.migrate([e.detail])}
          @migrate-all=${(e: CustomEvent<Task[]>) => this.migrate(e.detail.map((task) => ({ task, to: { kind: 'date', date: isoDay() } })))}
          @undo-migration=${() => this.undoMigration()}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
          @show-view=${(e: CustomEvent<View>) => this.showView(e.detail)}
        ></migration-review>
      </div>`;
    }
    if (this.view === 'capture') {
      return html`<div class="page narrow">
        <inbox-view
          .ideas=${this.ideas}
          .noteId=${this.index.inboxId(this.space)}
          @add-idea=${(e: CustomEvent<string>) => this.captureIdea(e.detail, false)}
          @idea-to-note=${(e: CustomEvent<Idea>) => this.ideaToNote(e.detail)}
          @idea-to-task=${(e: CustomEvent<{ idea: Idea; date?: string }>) => this.ideaToTask(e.detail.idea, e.detail.date)}
          @remove-idea=${(e: CustomEvent<Idea>) => this.editInbox((md) => removeIdea(md, e.detail))}
          @restore-idea=${(e: CustomEvent<Idea>) => this.editInbox((md) => addIdea(md, e.detail))}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
        ></inbox-view>
      </div>`;
    }
    if (this.view === 'veille') {
      return html`<div class="page">
        <veille-view
          .bookmarks=${this.bookmarks}
          .loading=${this.previewing}
          .noteId=${this.index.veilleId(this.space)}
          @add-link=${(e: CustomEvent<{ url: string }>) => this.addLink(e.detail.url)}
          @set-read=${(e: CustomEvent<{ url: string; read: boolean }>) => this.editVeille((md) => setRead(md, e.detail.url, e.detail.read ? isoDay() : undefined))}
          @remove-link=${(e: CustomEvent<Bookmark>) => this.editVeille((md) => removeBookmark(md, e.detail.url))}
          @restore-link=${(e: CustomEvent<Bookmark>) => this.editVeille((md) => addBookmark(md, e.detail))}
          @refresh-preview=${(e: CustomEvent<string>) => this.loadPreview(e.detail)}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
        ></veille-view>
      </div>`;
    }
    if (this.view === 'events') {
      return html`<div class="page">
        <events-view
          .events=${this.events}
          @new-event=${this.newEvent}
          @set-event=${this.setEventProp}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
        ></events-view>
      </div>`;
    }
    if (this.view === 'home' || this.view === 'note') {
      return html`<div class="page home">
        <home-view
          .loading=${!this.loaded}
          .notes=${this.spaceNotes}
          .tasks=${this.spaceTasks}
          .allTasks=${this.tasks}
          .space=${this.space}
          .spaceOf=${this.indexFns.spaceOf}
          .events=${this.events}
          .dailyNotes=${this.index.dailyNotes(this.space)}
          .dailyKey=${DAILY_KEY}
          .trackers=${this.trackers}
          .words=${this.index.words(this.space)}
          .goals=${this.goals}
          .bookmarks=${this.bookmarks}
          .habits=${this.habits}
          .programs=${this.index.programs(this.space)}
          @toggle-day=${this.toggleHabit}
          .loadingLinks=${this.previewing}
          @add-link=${(e: CustomEvent<{ url: string }>) => this.addLink(e.detail.url)}
          @set-goals=${this.setGoals}
          .noteIcon=${this.treeGlyph}
          .excerpt=${this.indexFns.excerpt}
          @toggle=${this.toggleTask}
          @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
          @new-note=${() => this.create()}
          @open-daily=${(e: CustomEvent<string>) => this.openDaily(e.detail)}
          @show-view=${(e: CustomEvent<View>) => this.showView(e.detail)}
        ></home-view>
      </div>`;
    }
    const tab = this.view === 'upcoming' || this.view === 'inbox' ? this.view : 'today';
    return html`<div class="page">
      ${this.renderTaskTabs(tab)}<task-list
        bare
        .tasks=${this.spaceTasks}
        .view=${tab}
        @toggle=${this.toggleTask}
        @review=${() => this.showView('review')}
        @open-note=${(e: CustomEvent<string>) => this.openById(e.detail)}
      ></task-list>
    </div>`;
  }

  render() {
    return html`
      ${this.renderSidebar()}
      <main class=${this.menu ? 'hidden-mobile' : ''}>
        ${this.renderTopbar()}
        <div class="scroll" part="scroll" tabindex="-1">${this.renderMain()}</div>
      </main>
      <!-- Always the same landmark, so screen reader users can find the toasts; updated() announces them. -->
      <div class="toasts" role="region" aria-label="Notifications">
        ${
          this.error
            ? html`<div class="toast" popover="manual">
                ${icon('alert')}<span>${this.error}</span>
                <button class="icon-btn small" @click=${() => (this.error = '')} aria-label="Fermer">${icon('x')}</button>
              </div>`
            : this.notice
              ? html`<div class="toast notice" popover="manual">
                  ${icon('check')}<span>${this.notice.text}</span>
                  ${
                    this.notice.action
                      ? html`<button
                          class="link"
                          @click=${() => {
                            this.notice?.run?.();
                            this.notice = undefined;
                          }}
                        >
                          ${this.notice.action}
                        </button>`
                      : nothing
                  }
                  <button class="icon-btn small" @click=${() => (this.notice = undefined)} aria-label="Fermer">${icon('x')}</button>
                </div>`
              : this.backupDue && !this.blocker
                ? html`<div class="toast notice backup-due" popover="manual">
                    ${icon('download')}<span>${reminderText(settings.lastBackup)}</span>
                    <button class="link" ?disabled=${!!this.backupBusy} @click=${this.backupNow}>
                      ${this.backupBusy ? 'Sauvegarde…' : 'Sauvegarder'}
                    </button>
                    <button class="link muted" @click=${this.backupLater}>Plus tard</button>
                  </div>`
                : nothing
        }
      </div>
      ${this.current || this.blocker ? nothing : html`<button class="fab" @click=${() => this.openCapture()} aria-label="Capture rapide">${icon('zap')}</button>`}
      ${this.renderTabbar()}
      <command-palette .commands=${this.commands} .search=${this.searchCommands}></command-palette>
      <quick-capture .space=${this.space} @capture=${(e: CustomEvent<string>) => this.captureIdea(e.detail)}></quick-capture>
    `;
  }

  static styles = [
    base,
    css`
      :host {
        display: grid;
        grid-template-columns: 248px 1fr;
        height: 100dvh;
        background: var(--canvas);
      }

      /* Sidebar */
      aside {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 8px;
        background: var(--sidebar);
        min-height: 0;
        color: var(--muted);
      }
      aside .item:not(.active) .label {
        color: var(--text-2);
        opacity: 0.85;
      }
      aside header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 2px;
        min-height: 36px;
        padding: 0 2px 0 6px;
        margin-bottom: 4px;
      }
      .brand {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 600;
        color: var(--text);
      }
      .logo {
        display: grid;
        place-items: center;
        width: 20px;
        height: 20px;
        border-radius: 5px;
        background: linear-gradient(135deg, var(--accent), color-mix(in srgb, var(--accent) 60%, white));
        box-shadow: var(--accent-glow);
        color: var(--on-accent);
        font-size: 0.79rem;
        font-weight: 700;
      }
      .item {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        min-height: 30px;
        padding: 0 8px;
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
      .item.active .icon,
      .item.active .count {
        color: var(--accent);
      }
      .count.hot {
        min-width: 18px;
        min-height: 18px;
        padding: 0 5px;
        box-sizing: border-box;
        border-radius: 9px;
        background: var(--accent);
        color: var(--on-accent) !important;
        font-size: 0.79rem;
        font-weight: 600;
        display: inline-grid;
        place-items: center;
      }
      .label {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .count {
        font-size: 0.86rem;
        color: var(--muted);
        font-variant-numeric: tabular-nums;
      }
      .search {
        color: var(--muted);
      }
      kbd {
        font: 0.79rem var(--font);
        padding: 1px 5px;
        border-radius: var(--radius-sm);
        color: var(--muted);
        background: var(--bg-elev);
        box-shadow:
          0 0 0 1px var(--line-strong),
          0 1px 0 var(--line-strong);
      }
      .tabbar {
        display: none;
      }
      /* Overlays: out of the page grid, so they don't add an empty row at the bottom. */
      command-palette,
      quick-capture {
        position: absolute;
      }
      nav {
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .section {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-top: 14px;
        padding-right: 2px;
      }
      .section-head {
        display: flex;
        align-items: center;
        gap: 4px;
        min-height: 26px;
        padding: 0 6px 0 4px;
        border: 0;
        border-radius: var(--radius);
        background: none;
        color: var(--muted);
        font-size: 0.86rem;
        font-weight: 500;
        cursor: pointer;
      }
      .section-head:hover {
        background: var(--hover);
        color: var(--text-2);
      }
      .section-head.static {
        cursor: default;
        padding-left: 8px;
      }
      .section-head.static:hover {
        background: none;
        color: var(--muted);
      }

      /* « Tâches » tabs and « Journal » segmented control */
      .tabs {
        display: flex;
        gap: 2px;
        margin: -0.25rem 0 1.25rem;
        box-shadow: inset 0 -1px 0 var(--line);
        overflow-x: auto;
        scrollbar-width: none;
      }
      .tabs button {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        min-height: 38px;
        padding: 0 12px;
        border: 0;
        background: none;
        color: var(--text-2);
        font: 500 1rem var(--font);
        white-space: nowrap;
        cursor: pointer;
        border-radius: var(--radius) var(--radius) 0 0;
        transition:
          color var(--fast) var(--ease),
          background var(--fast) var(--ease);
      }
      .tabs button:hover {
        background: var(--hover);
        color: var(--text);
      }
      .tabs button.on {
        color: var(--accent);
        anchor-name: --tab-on;
      }
      /* The underline slides to the chosen tab (same weight for every tab, so none of them moves). */
      .tabs {
        position: relative;
        anchor-scope: --tab-on;
      }
      .tabs::after {
        content: '';
        position: absolute;
        position-anchor: --tab-on;
        inset-block: calc(anchor(bottom) - 2px) anchor(bottom);
        inset-inline: anchor(left) anchor(right);
        background: var(--accent);
        border-radius: 2px 2px 0 0;
      }
      .tabs:has(.review.on)::after {
        background: var(--danger);
      }
      .tabs:not(:has(.on))::after {
        display: none;
      }
      @media (prefers-reduced-motion: no-preference) {
        .tabs::after {
          transition:
            inset var(--medium) var(--ease),
            background-color var(--medium) var(--ease);
        }
      }
      @media (forced-colors: active) {
        .tabs::after {
          background: CanvasText;
        }
      }
      .tabs .n {
        min-width: 18px;
        min-height: 18px;
        padding: 0 5px;
        box-sizing: border-box;
        display: inline-grid;
        place-items: center;
        border-radius: 9px;
        background: var(--active);
        color: var(--text-2);
        font-size: 0.79rem;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
      }
      .tabs .today .n {
        background: var(--accent);
        color: var(--on-accent);
      }
      .tabs .review {
        color: var(--danger);
      }
      .tabs .review .n {
        background: color-mix(in srgb, var(--danger) 13%, transparent);
        color: var(--danger);
      }
      .tabs .review.on {
        color: var(--danger);
      }
      .seg {
        display: inline-flex;
        gap: 2px;
        margin: 2rem 0 0.5rem;
        padding: 3px;
        border-radius: 8px;
        background: var(--hover);
      }
      .seg button {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 28px;
        padding: 0 12px;
        border: 0;
        border-radius: 6px;
        background: none;
        color: var(--text-2);
        font: 500 0.93rem var(--font);
        cursor: pointer;
        transition: color var(--fast) var(--ease);
      }
      .seg button:hover {
        color: var(--text);
      }
      .seg button.on {
        color: var(--text);
      }
      .seg .icon {
        width: 14px;
        height: 14px;
        color: var(--muted);
      }
      .seg button.on .icon {
        color: var(--accent);
      }
      @media (max-width: 720px) {
        .tabs button {
          padding: 0 9px;
          font-size: 0.96rem;
          gap: 5px;
        }
      }
      .section-actions {
        display: flex;
        gap: 1px;
      }
      .tree {
        flex: 1;
        min-height: 0;
        overflow: auto;
      }
      .tree[hidden] {
        display: none;
      }
      .section .icon-btn {
        opacity: 0;
      }
      .section:hover .icon-btn,
      .section .icon-btn:focus-visible {
        opacity: 1;
      }
      .chev {
        display: inline-grid;
        transition: transform var(--fast) var(--ease);
      }
      .chev .icon {
        width: 12px;
        height: 12px;
      }
      .chev.open {
        transform: rotate(90deg);
      }
      .icon-btn.small {
        width: 22px;
        height: 22px;
      }
      .icon-btn.small .icon {
        width: 14px;
        height: 14px;
      }
      aside ul {
        list-style: none;
        margin: 0;
        padding: 0;
        overflow: auto;
        flex: 1;
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      aside ul[hidden] {
        display: none;
      }
      .none {
        padding: 4px 8px;
        color: var(--muted);
        font-size: 0.93rem;
      }
      aside ul.tags {
        flex: none;
        max-height: 40vh;
      }
      .more-tags {
        color: var(--muted);
        font-size: 0.89rem;
        padding-left: 32px;
      }
      .filter-chip {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        min-height: 22px;
        margin-left: 4px;
        margin-right: auto;
        padding: 0 5px 0 8px;
        border: 0;
        border-radius: 11px;
        background: var(--accent-soft);
        color: var(--accent);
        font-size: 0.86rem;
        font-weight: 500;
        cursor: pointer;
        max-width: 140px;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .filter-chip .icon {
        width: 12px;
        height: 12px;
        flex: none;
      }
      .filter-chip:hover {
        background: color-mix(in srgb, var(--accent) 22%, transparent);
      }
      aside footer {
        display: flex;
        flex-direction: column;
        gap: 1px;
        margin-top: auto;
        padding-top: 8px;
      }
      .theme-switch {
        display: flex;
        flex: none;
        gap: 1px;
        padding: 2px;
        border-radius: var(--radius);
        background: var(--hover);
        --seg-pill-radius: var(--radius-sm);
      }
      .theme-switch button {
        display: grid;
        place-items: center;
        width: 24px;
        height: 22px;
        padding: 0;
        border: 0;
        border-radius: var(--radius-sm);
        background: none;
        color: var(--muted);
        cursor: pointer;
        transition: color var(--fast) var(--ease);
      }
      .theme-switch button:hover {
        color: var(--text-2);
      }
      .theme-switch button.on {
        color: var(--accent);
      }
      .theme-switch .icon {
        width: 14px;
        height: 14px;
      }
      .space-switch {
        display: flex;
        gap: 2px;
        padding: 3px;
        margin: 0 0 8px;
        border-radius: 8px;
        background: var(--hover);
      }
      .space-switch button {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        min-height: 28px;
        padding: 0;
        border: 0;
        border-radius: 6px;
        background: none;
        color: var(--text-2);
        font: 550 0.93rem var(--font);
        cursor: pointer;
        transition: color var(--fast) var(--ease);
      }
      .space-switch button:hover {
        color: var(--text);
      }
      .space-switch button.on {
        color: var(--c);
      }
      .space-switch .dot {
        transition: scale var(--medium) var(--ease);
      }
      .space-switch button:not(.on) .dot {
        scale: 0.7;
      }
      .space-switch .perso,
      .space-chip.perso {
        --c: var(--perso);
      }
      .space-switch .pro,
      .space-chip.pro {
        --c: var(--pro);
      }
      .space-switch .dot,
      .space-chip .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: var(--c);
        flex: none;
      }
      .store {
        padding: 4px 8px 0;
        color: var(--muted);
        font-size: 0.86rem;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      /* Main */
      /* Content sits on a raised panel, as in Linear: the sidebar recedes into the canvas. */
      main {
        display: flex;
        flex-direction: column;
        min-width: 0;
        min-height: 0;
        margin: 8px 8px 8px 0;
        background: var(--bg);
        border-radius: 12px;
        box-shadow: var(--shadow-panel);
        overflow: hidden;
      }
      .topbar {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 44px;
        padding: 0 12px;
        flex: none;
        box-shadow: 0 1px 0 var(--line);
        position: relative;
        z-index: 2;
      }
      .crumb-link {
        border: 0;
        background: none;
        padding: 0;
        font: inherit;
        color: var(--muted);
        cursor: pointer;
      }
      .crumb-link:hover {
        color: var(--text);
      }
      .raw-hint {
        color: var(--muted);
        font-size: 0.93rem;
        margin: 0 0 12px;
      }
      .raw-hint code {
        font-size: 0.86rem;
      }
      .raw-text {
        display: block;
        width: 100%;
        box-sizing: border-box;
        min-height: 50vh;
        field-sizing: content;
        padding: 12px 14px;
        margin-bottom: 16px;
        border: 1px solid var(--line-strong);
        border-radius: var(--radius);
        background: var(--bg-sunken);
        color: inherit;
        font:
          13px/1.6 ui-monospace,
          SFMono-Regular,
          Menlo,
          Consolas,
          monospace;
        resize: vertical;
        tab-size: 2;
      }
      .raw-text:focus {
        outline: 2px solid transparent;
        border-color: var(--accent);
      }
      .crumbs {
        display: flex;
        flex-direction: row;
        align-items: center;
        gap: 6px;
        flex: 1;
        min-width: 0;
        font-size: 0.93rem;
      }
      .crumb {
        color: var(--text);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .sep {
        color: var(--muted);
        opacity: 0.6;
      }
      .status {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 0.86rem;
        color: var(--muted);
      }
      .status .icon {
        width: 14px;
        height: 14px;
      }
      .status.saving {
        color: var(--accent);
      }
      .status.saving .icon {
        animation: spin 1s linear infinite;
      }
      .status.error {
        color: var(--danger);
      }
      .status.local {
        color: var(--warning, var(--muted));
      }
      .queue.offline,
      .queue.error {
        color: var(--danger);
      }
      .queue.syncing .icon {
        animation: spin 1s linear infinite;
      }
      /* Reduced motion: the color says it is saving, the icon stays still. */
      @media (prefers-reduced-motion: reduce) {
        .status.saving .icon,
        .queue.syncing .icon {
          animation: none;
        }
      }
      @keyframes spin {
        to {
          transform: rotate(360deg);
        }
      }
      .menu {
        min-width: 200px;
      }
      .menu button {
        display: flex;
        align-items: center;
        gap: 8px;
        width: 100%;
        min-height: 30px;
        padding: 0 8px;
        border: 0;
        border-radius: var(--radius-sm);
        background: none;
        cursor: pointer;
        text-align: left;
      }
      .menu button:hover {
        background: var(--accent-softer);
      }
      .danger {
        color: var(--danger);
      }
      .menu-label {
        display: flex;
        align-items: center;
        gap: 8px;
        min-height: 26px;
        padding: 0 8px;
        color: var(--muted);
        font-size: 0.86rem;
      }
      .menu-label .icon {
        width: 14px;
        height: 14px;
      }
      .menu-folders {
        max-height: 240px;
        overflow: auto;
      }
      .menu-folders button {
        padding-left: calc(14px + var(--depth, 0) * 14px);
      }
      .menu-folders .icon {
        color: var(--muted);
      }
      .menu-folders .label {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .menu hr {
        height: 1px;
        margin: 4px 0;
        border: 0;
        background: var(--line);
      }
      .scroll {
        flex: 1;
        overflow: auto;
      }
      .scroll:focus {
        outline: 2px solid transparent;
      }
      /*
       * One width for every page, so going from one to another leaves the title where it was.
       * A note is a reading column; settings and the inbox keep that measure, on the same left edge.
       */
      .page {
        max-width: 1080px;
        margin: 0 auto;
        padding: 0 clamp(16px, 5vw, 48px) 4rem;
      }
      .page.doc {
        max-width: 720px;
        padding-bottom: 30vh;
      }
      .page.narrow > * {
        max-width: 720px;
      }
      .doc {
        padding-top: 6vh;
      }
      .title {
        width: 100%;
        font-size: 2.5rem;
        font-weight: 700;
        letter-spacing: -0.025em;
        line-height: 1.2;
        border: 0;
        outline: 2px solid transparent;
        background: none;
        color: var(--text);
        padding: 0;
        margin: 0 0 0.75rem;
        font-family: inherit;
      }
      .page-head {
        position: relative;
        min-height: 28px;
        margin-bottom: 4px;
      }
      .space-chip {
        position: absolute;
        top: 0;
        right: 0;
        z-index: 1;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 26px;
        padding: 0 10px;
        border: 0;
        border-radius: 13px;
        background: color-mix(in srgb, var(--c) 12%, transparent);
        color: var(--c);
        font: 600 0.86rem var(--font);
        cursor: pointer;
      }
      .space-chip .to {
        display: none;
        font-weight: 500;
      }
      .space-chip:hover .to,
      .space-chip:focus-visible .to {
        display: inline;
      }
      .page-actions {
        opacity: 0;
        transition: opacity var(--fast) var(--ease);
      }
      .doc:hover .page-actions,
      .page-actions:focus-within {
        opacity: 1;
      }
      @media (hover: none) {
        .page-actions {
          opacity: 1;
        }
        .section .icon-btn {
          opacity: 1;
        }
      }
      .ghost {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        min-height: 28px;
        padding: 0 8px;
        border: 0;
        border-radius: var(--radius);
        background: none;
        color: var(--muted);
        cursor: pointer;
        font-size: 0.93rem;
      }
      .ghost:hover {
        background: var(--accent-softer);
        color: var(--accent);
      }
      .doc.empty .nt-editor .ProseMirror {
        min-height: 0;
      }
      .templates {
        margin-top: 32px;
      }
      .templates p {
        margin: 0 0 8px;
        font-size: 0.86rem;
        font-weight: 500;
        color: var(--muted);
      }
      .template-list {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
        gap: 10px;
      }
      .template {
        display: flex;
        flex-direction: column;
        padding: 0;
        border: 0;
        border-radius: var(--radius-lg);
        overflow: hidden;
        text-align: left;
        cursor: pointer;
        font: inherit;
        color: var(--text);
        background: var(--bg-elev);
        box-shadow:
          0 0 0 1px var(--line-strong),
          0 1px 2px rgb(60 50 30 / 0.05);
        transition: box-shadow var(--fast) var(--ease);
      }
      .template:hover {
        box-shadow:
          0 0 0 1px color-mix(in srgb, var(--hue) 50%, var(--line-strong)),
          0 10px 28px -14px color-mix(in srgb, var(--hue) 55%, transparent);
      }
      .mini {
        display: block;
        height: 116px;
        padding: 16px 18px 0;
        overflow: hidden;
        background: linear-gradient(160deg, var(--bg-sunken), color-mix(in srgb, var(--hue) 10%, var(--bg-sunken)));
        border-bottom: 1px solid var(--line);
      }
      .sheet {
        display: flex;
        flex-direction: column;
        gap: 6px;
        height: 140px;
        padding: 14px 14px 0;
        border-radius: 6px 6px 0 0;
        background: var(--bg);
        box-shadow:
          0 0 0 1px var(--line),
          0 4px 14px -6px rgb(40 30 20 / 0.18);
        transition: transform var(--medium) var(--ease);
      }
      .template:hover .sheet {
        transform: translateY(-4px);
      }
      .sheet > span {
        display: flex;
        align-items: center;
        gap: 4px;
        flex: none;
      }
      .m-title {
        width: 52%;
        height: 7px;
        border-radius: 2px;
        background: var(--text);
        opacity: 0.85;
        margin-bottom: 1px;
      }
      .m-props {
        gap: 4px;
      }
      .m-prop {
        width: var(--w);
        height: 7px;
        border-radius: 99px;
        background: var(--active);
      }
      .m-prop.first {
        background: color-mix(in srgb, var(--hue) 35%, transparent);
      }
      .m-block {
        width: var(--w);
      }
      .m-block b {
        flex: 1;
        height: 3px;
        border-radius: 2px;
        background: var(--text);
        opacity: 0.22;
      }
      .m-block.heading {
        margin-top: 3px;
      }
      .m-block.heading b {
        height: 4px;
        opacity: 0.6;
      }
      .m-block i {
        display: none;
        flex: none;
      }
      .m-block.task i {
        display: block;
        width: 5px;
        height: 5px;
        border-radius: 1.5px;
        box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--hue) 80%, transparent);
      }
      .m-block.bullet i,
      .m-block.number i {
        display: block;
        width: 3px;
        height: 3px;
        border-radius: 50%;
        background: var(--text);
        opacity: 0.4;
        margin: 0 1px;
      }
      .m-block.quote {
        padding: 4px 5px;
        border-radius: 2px;
        background: color-mix(in srgb, var(--hue) 14%, transparent);
      }
      .m-block.quote b {
        background: var(--hue);
        opacity: 0.55;
      }
      .t-foot {
        display: flex;
        align-items: flex-start;
        gap: 10px;
        padding: 11px 14px 12px;
      }
      .t-foot .glyph {
        margin-top: 1px;
      }
      .t-text {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }
      .t-label {
        font-size: 1rem;
        font-weight: 600;
      }
      .t-hint {
        font-size: 0.86rem;
        color: var(--muted);
        line-height: 1.35;
      }
      .glyph {
        display: inline-flex;
        color: var(--hue, currentColor);
        flex: none;
      }
      .crumb .glyph {
        display: inline-flex;
        vertical-align: -2px;
        margin-right: 6px;
      }
      .page-icon {
        display: grid;
        place-items: center;
        padding: 0;
        margin: 0 0 8px -4px;
        width: 72px;
        height: 72px;
        border: 0;
        border-radius: var(--radius-lg);
        background: none;
        color: var(--accent);
        cursor: pointer;
        transition: background var(--fast) var(--ease);
      }
      .page-icon .icon {
        width: 52px;
        height: 52px;
        stroke-width: 1.4;
      }
      .page-icon:hover {
        background: var(--accent-softer);
      }
      .picker {
        width: min(320px, calc(100vw - 32px));
        padding: 8px;
      }
      .picker-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: 2px 4px 8px;
        font-size: 0.86rem;
        color: var(--muted);
        font-weight: 500;
      }
      .page-icons {
        display: grid;
        grid-template-columns: repeat(8, 1fr);
        gap: 2px;
      }
      .page-icons button {
        display: grid;
        place-items: center;
        min-height: 34px;
        border: 0;
        border-radius: var(--radius);
        background: none;
        color: var(--text-2);
        cursor: pointer;
      }
      .page-icons button:hover,
      .page-icons button.on {
        background: var(--accent-soft);
        color: var(--accent);
      }
      .page-icons .icon {
        width: 18px;
        height: 18px;
      }
      .title::placeholder {
        color: var(--muted);
        opacity: 0.6;
      }
      .backlinks {
        margin-top: 48px;
        padding-top: 16px;
        box-shadow: 0 -1px 0 var(--line);
      }
      .backlinks h2 {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .backlinks ul {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .backlinks button {
        display: flex;
        flex-direction: column;
        gap: 3px;
        width: 100%;
        padding: 8px 10px;
        border: 0;
        border-radius: var(--radius);
        background: none;
        color: inherit;
        font: inherit;
        text-align: left;
        cursor: pointer;
      }
      .backlinks button:hover {
        background: var(--hover);
      }
      .b-title {
        display: flex;
        align-items: center;
        gap: 8px;
        font-weight: 500;
        font-size: 1rem;
      }
      .b-context {
        padding-left: 24px;
        color: var(--muted);
        font-size: 0.93rem;
        line-height: 1.45;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      /* Toast */
      /* The region holds no box of its own (the toasts are in the top layer), so it takes no grid cell. */
      .toasts {
        position: fixed;
      }
      .toast {
        inset: auto 16px 16px auto;
        margin: 0;
        border: 0;
        align-items: center;
        gap: 10px;
        max-width: min(420px, calc(100vw - 32px));
        padding: 10px 8px 10px 12px;
        overflow: visible;
        background: var(--bg-elev);
        color: var(--text);
        border-radius: 8px;
        box-shadow: var(--shadow-modal);
        font-size: 0.93rem;
        transition-property: opacity, translate, display, overlay;
        transition-duration: var(--fast);
        transition-timing-function: var(--ease);
        transition-behavior: allow-discrete;
      }
      .toast:popover-open {
        display: flex;
        @starting-style {
          opacity: 0;
          translate: 0 4px;
        }
      }
      .toast > .icon {
        color: var(--danger);
      }
      .toast span {
        flex: 1;
      }
      .toast.notice > .icon {
        color: var(--accent);
      }
      .toast.notice .link {
        font-weight: 550;
      }
      aside header .brand {
        margin-inline-end: auto;
      }
      .fab {
        display: none;
      }

      /* Blocker and settings */
      .blocker {
        margin-top: 2rem;
        padding: 16px;
        border-radius: var(--radius-lg);
        background: var(--bg-elev);
        box-shadow: var(--shadow-sm);
      }
      .blocker p {
        margin-top: 0;
      }
      .card {
        border-radius: var(--radius-lg);
        padding: 4px 14px;
        background: var(--bg-elev);
        box-shadow:
          inset 0 1px 0 var(--highlight),
          var(--shadow-sm);
      }
      .option {
        display: flex;
        gap: 10px;
        align-items: flex-start;
        padding: 10px 0;
        cursor: pointer;
      }
      .option + .option,
      .sub + .option {
        box-shadow: 0 -1px 0 var(--line);
      }
      .option input {
        margin-top: 3px;
        accent-color: var(--accent);
      }
      .option span {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .option b {
        font-weight: 500;
      }
      .option.row {
        align-items: center;
        justify-content: space-between;
        cursor: default;
      }
      .option.row .theme-switch button {
        width: 32px;
        height: 28px;
      }
      .option small {
        color: var(--muted);
        font-size: 0.93rem;
      }
      .option.disabled {
        opacity: 0.55;
        cursor: default;
      }
      .sub {
        margin: -4px 0 10px 24px;
        font-size: 0.93rem;
        color: var(--text-2);
      }
      .hint {
        color: var(--muted);
        font-size: 0.93rem;
        margin: 8px 2px;
      }
      .backup {
        padding: 12px 14px;
      }
      .backup-text {
        margin: 0 0 10px;
        font-size: 0.93rem;
        color: var(--text-2);
      }
      .backup-text b {
        font-weight: 500;
        color: var(--text);
      }
      .backup-actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
      }
      .backup .btn {
        --btn-bg: var(--bg);
      }
      .backup .btn.primary {
        --btn-bg: var(--accent);
      }
      .backup .btn:disabled,
      .backup .btn.disabled {
        opacity: 0.55;
        cursor: default;
        pointer-events: none;
      }
      .backup-status {
        color: var(--muted);
        font-size: 0.93rem;
      }
      .auto-backup {
        margin-top: 12px;
        padding-top: 10px;
        box-shadow: 0 -1px 0 var(--line);
      }
      .auto-backup .sub-row {
        margin: 0;
        font-size: 0.93rem;
        color: var(--text-2);
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .auto-backup .hint {
        margin: 6px 0 0;
      }
      .auto-backup .hint b {
        font-weight: 500;
        color: var(--text);
      }
      .auto-backup .backup-actions {
        margin-top: 8px;
      }
      .toast .link.muted {
        color: var(--muted);
        font-weight: 400;
      }
      .restore-plan {
        margin-top: 12px;
        padding-top: 12px;
        box-shadow: 0 -1px 0 var(--line);
        font-size: 0.93rem;
      }
      .restore-plan p {
        margin: 0 0 6px;
      }
      .restore-plan ul {
        margin: 0 0 6px;
        padding-left: 1.2em;
        color: var(--text-2);
      }
      .restore-plan .hint {
        margin: 0 0 10px;
      }

      @media (max-width: 720px) {
        main {
          margin: 0;
          border-radius: 0;
          box-shadow: none;
        }
        :host {
          grid-template-columns: 1fr;
          padding-bottom: calc(56px + env(safe-area-inset-bottom));
          box-sizing: border-box;
        }
        .tabbar {
          position: fixed;
          left: 0;
          right: 0;
          bottom: 0;
          z-index: 15;
          display: flex;
          flex-direction: row;
          height: calc(56px + env(safe-area-inset-bottom));
          padding-bottom: env(safe-area-inset-bottom);
          background: color-mix(in srgb, var(--bg-elev) 88%, transparent);
          backdrop-filter: blur(16px) saturate(1.4);
          box-shadow:
            0 -1px 0 var(--line),
            0 -8px 24px -12px rgb(0 0 0 / 0.15);
          box-sizing: border-box;
        }
        .tabbar button {
          flex: 1;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          border: 0;
          background: none;
          color: var(--muted);
          font-size: 0.79rem;
          cursor: pointer;
        }
        .tabbar button .icon {
          width: 20px;
          height: 20px;
        }
        .tabbar button.active {
          color: var(--accent);
        }
        aside .search kbd {
          display: none;
        }
        .toast {
          bottom: calc(68px + env(safe-area-inset-bottom));
        }
        /* Quick capture, one tap from any page (above the tab bar, left of where toasts rise). */
        .fab {
          display: grid;
          place-items: center;
          position: fixed;
          right: 16px;
          bottom: calc(72px + env(safe-area-inset-bottom));
          z-index: 20;
          width: 52px;
          height: 52px;
          border: 0;
          border-radius: 16px;
          background: linear-gradient(180deg, color-mix(in srgb, var(--accent) 88%, white), var(--accent));
          color: var(--on-accent);
          box-shadow:
            inset 0 1px 0 rgb(255 255 255 / 0.2),
            var(--shadow-pop),
            var(--accent-glow);
          cursor: pointer;
          transition: scale var(--fast) var(--ease);
        }
        @media (prefers-reduced-motion: no-preference) {
          .fab:active {
            scale: 0.92;
          }
        }
        .fab .icon {
          width: 22px;
          height: 22px;
        }
        main.hidden-mobile ~ .fab {
          display: none;
        }
        /* Above the quick capture button when it shows. */
        main:not(.hidden-mobile) ~ .toasts:has(~ .fab) .toast {
          bottom: calc(136px + env(safe-area-inset-bottom));
        }
        .hidden-mobile {
          display: none;
        }
        .status span {
          display: none;
        }
        .title {
          font-size: 2rem;
        }
      }
      @media (min-width: 721px) {
        .back {
          display: none;
        }
      }
    `,
    editorStyles,
  ];
}
customElements.define('app-shell', AppShell);

declare global {
  interface HTMLElementTagNameMap {
    'app-shell': AppShell;
  }
}
