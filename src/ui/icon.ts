import { html } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import {
  Activity, CalendarDays, Check, ChevronRight, CircleAlert, Cloud, CloudOff, Ellipsis, FileText, Inbox, LoaderCircle,
  PanelLeft, Plus, RefreshCw, Search, Settings, Smile, SquarePen, Sun, Trash2, X,
  BookOpen, CalendarRange, CircleDashed, MapPin, NotebookPen, Rocket, Tag, Target, User, Users,
  House, ArrowUpRight, Flame, TrendingUp, TrendingDown, Upload, Link, Repeat, Bell, Footprints, Hash, Moon, Monitor, Ticket,
  Bookmark, BookmarkCheck, ExternalLink, Play, RotateCw, Undo2, Briefcase, ChevronLeft,
  Folder, FolderOpen, FolderPlus, FolderInput, Pencil, Download, ArchiveRestore,
  Zap, CalendarOff, FilePlus, ListTodo, SkipForward, CalendarClock, CalendarCheck,
  Star, Heart, Lightbulb, Flag, Music, Camera, Plane, Globe, Leaf, Coffee, Dumbbell, Bike, Mountain, Utensils, ShoppingCart, Wallet, ChartLine, Brain, Wrench, Laptop, Smartphone, Gamepad2, Gift, GraduationCap, Trophy, Sparkles, Info, TriangleAlert, Ban, CircleCheck, CircleHelp, SquareCheck, Quote, Palette, PawPrint, Milestone,
  Square, Circle, Minus,
  type IconNode,
} from 'lucide';

/** Lucide icons used by the app. Imported one by one so the bundle only holds these. */
const ICONS = {
  milestone: Milestone,
  activity: Activity,
  calendar: CalendarDays,
  check: Check,
  chevron: ChevronRight,
  alert: CircleAlert,
  cloud: Cloud,
  'cloud-off': CloudOff,
  more: Ellipsis,
  file: FileText,
  inbox: Inbox,
  'skip-forward': SkipForward,
  'calendar-clock': CalendarClock,
  loader: LoaderCircle,
  panel: PanelLeft,
  plus: Plus,
  sync: RefreshCw,
  search: Search,
  settings: Settings,
  smile: Smile,
  compose: SquarePen,
  sun: Sun,
  trash: Trash2,
  x: X,
  book: BookOpen,
  'calendar-range': CalendarRange,
  status: CircleDashed,
  pin: MapPin,
  notebook: NotebookPen,
  rocket: Rocket,
  tag: Tag,
  target: Target,
  user: User,
  users: Users,
  home: House,
  'arrow-up-right': ArrowUpRight,
  flame: Flame,
  'trend-up': TrendingUp,
  'trend-down': TrendingDown,
  upload: Upload,
  download: Download,
  'archive-restore': ArchiveRestore,
  link: Link,
  repeat: Repeat,
  bell: Bell,
  footprints: Footprints,
  hash: Hash,
  moon: Moon,
  monitor: Monitor,
  briefcase: Briefcase,
  'chevron-left': ChevronLeft,
  bookmark: Bookmark,
  'bookmark-check': BookmarkCheck,
  external: ExternalLink,
  play: Play,
  retry: RotateCw,
  undo: Undo2,
  ticket: Ticket,
  folder: Folder,
  'folder-open': FolderOpen,
  'folder-plus': FolderPlus,
  'folder-move': FolderInput,
  pencil: Pencil,
  zap: Zap,
  'calendar-off': CalendarOff,
  'file-plus': FilePlus,
  'list-todo': ListTodo,
  'calendar-check': CalendarCheck,
  star: Star,
  heart: Heart,
  lightbulb: Lightbulb,
  flag: Flag,
  music: Music,
  camera: Camera,
  plane: Plane,
  globe: Globe,
  leaf: Leaf,
  coffee: Coffee,
  dumbbell: Dumbbell,
  bike: Bike,
  mountain: Mountain,
  utensils: Utensils,
  cart: ShoppingCart,
  wallet: Wallet,
  chart: ChartLine,
  brain: Brain,
  wrench: Wrench,
  laptop: Laptop,
  phone: Smartphone,
  gamepad: Gamepad2,
  gift: Gift,
  graduation: GraduationCap,
  trophy: Trophy,
  sparkles: Sparkles,
  info: Info,
  warning: TriangleAlert,
  ban: Ban,
  'circle-check': CircleCheck,
  help: CircleHelp,
  'square-check': SquareCheck,
  quote: Quote,
  palette: Palette,
  paw: PawPrint,
  square: Square,
  circle: Circle,
  minus: Minus,
} satisfies Record<string, IconNode>;

export type IconName = keyof typeof ICONS;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const cache = new Map<IconName, string>();

const shapes = (name: IconName) => ICONS[name].map(([tag, attrs]) =>
  `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${esc(String(v))}"`).join(' ')}/>`).join('');

function markup(name: IconName): string {
  let s = cache.get(name);
  if (!s) {
    const body = shapes(name);
    s = `<svg class="icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
    cache.set(name, s);
  }
  return s;
}

/** An inline 16 px icon (size it with `.icon` CSS). */
export const icon = (name: IconName) => html`${unsafeSVG(markup(name))}`;

/** The icon as a CSS `url()` (an SVG data URL), for a `mask-image` that takes the text color. */
export const iconUrl = (name: IconName) => `url("data:image/svg+xml,${encodeURIComponent(markup(name).replace(' class="icon"', ''))}")`;

/** Page icons offered in a note's icon picker (front matter `icon:`), all line icons like the rest of the app. */
export const PAGE_ICONS: IconName[] = [
  'file', 'notebook', 'book', 'lightbulb', 'star', 'heart', 'flag', 'target', 'rocket', 'sparkles',
  'briefcase', 'chart', 'wallet', 'cart', 'calendar', 'home', 'users', 'graduation', 'brain', 'wrench',
  'laptop', 'phone', 'music', 'camera', 'palette', 'gamepad', 'gift', 'trophy', 'activity', 'bike',
  'dumbbell', 'mountain', 'plane', 'globe', 'pin', 'leaf', 'coffee', 'utensils', 'paw', 'sun',
];

/** Whether a front matter `icon:` value names one of the app's icons (an old emoji value doesn't). */
export const isIconName = (v: string | undefined): v is IconName => !!v && Object.hasOwn(ICONS, v);

