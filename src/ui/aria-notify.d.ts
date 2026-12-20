// Element.ariaNotify() (Baseline 2026), not yet in TypeScript's DOM types. Optional: a browser a little older lacks it.
interface AriaNotificationOptions {
  priority?: 'normal' | 'high';
}

interface Element {
  ariaNotify?(announcement: string, options?: AriaNotificationOptions): void;
}
