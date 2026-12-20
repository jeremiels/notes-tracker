/** Resolves once the transitions and animations running on `el` or inside it have ended (a closing dialog's exit). */
export async function motionEnd(el: Element): Promise<void> {
  await Promise.allSettled(el.getAnimations({ subtree: true }).map((a) => a.finished));
}
