/** Resolves once the transitions and animations running on `el` or inside it have ended (a closing dialog's exit). */
export async function motionEnd(el: Element): Promise<void> {
  await Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished));
}

/**
 * Marks a list component `data-live` once its first render is on screen: its rules for added items
 * (`:host([data-live]) .row` with @starting-style) then animate what arrives later, not what it opened with.
 */
export function liveAfterFirstPaint(el: HTMLElement) {
  requestAnimationFrame(() => el.toggleAttribute('data-live', true));
}
