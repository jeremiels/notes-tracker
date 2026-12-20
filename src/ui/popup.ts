import type { ReactiveController, ReactiveControllerHost } from 'lit';

type Host = ReactiveControllerHost & { renderRoot: ParentNode };

/**
 * A popup (menu, picker) opened from a button, shown as a native `popover`: the browser closes it on
 * a click outside or Esc, puts it in the top layer and gives focus back to the trigger. Its `source`
 * is the trigger, which CSS anchor positioning places it against (`.popup` in ui/base.ts).
 *
 * The host renders the panel only while `key` is set (one popup open at a time, e.g. one row's
 * menu): `<div class="popup" popover @toggle=${popup.toggled}>`, found with the `panel` selector.
 * Its trigger gets `@pointerdown=${popup.press}` and `@click=${(e) => popup.toggle(key, e)}`.
 */
export class Popup<K = true> implements ReactiveController {
  key?: K;
  private source?: HTMLElement;
  /** What was open when a trigger was pressed: a light dismiss closes it before the click arrives. */
  private pressed?: K;

  constructor(
    private host: Host,
    private panel: string,
  ) {
    host.addController(this);
  }

  is(key: K): boolean {
    return this.key === key;
  }

  get open(): boolean {
    return this.key !== undefined;
  }

  press = () => {
    this.pressed = this.key;
  };

  toggle(key: K, e: Event) {
    // A keyboard click (detail 0) had no press before it.
    const wasOpen = this.is(key) || ((e as MouseEvent).detail > 0 && this.pressed === key);
    this.pressed = undefined;
    if (wasOpen) return this.close();
    this.source = e.currentTarget as HTMLElement;
    this.key = key;
    this.host.requestUpdate();
  }

  /** Hides it first, so that focus goes back to the trigger, then lets the host stop rendering it. */
  close() {
    const el = this.element();
    if (el?.matches(':popover-open')) el.hidePopover();
    this.set(undefined);
  }

  /** The panel's `toggle` event: a light dismiss or Esc closed it. */
  toggled = (e: Event) => {
    if ((e as ToggleEvent).newState === 'closed') this.set(undefined);
  };

  hostUpdated() {
    const el = this.element();
    if (!el || el.matches(':popover-open')) return;
    el.showPopover(this.source?.isConnected ? { source: this.source } : undefined);
  }

  private set(key: K | undefined) {
    if (this.key === key) return;
    this.key = key;
    this.host.requestUpdate();
  }

  private element(): HTMLElement | null {
    return this.open ? this.host.renderRoot.querySelector<HTMLElement>(this.panel) : null;
  }
}
