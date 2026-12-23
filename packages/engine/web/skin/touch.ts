// SPDX-License-Identifier: Apache-2.0
// Whose a touch is. It goes to every part under the finger, and each of them may have to know that another one uses it.
import type { PointerSession } from '@egret/engine/input';

const kept = new WeakSet<PointerSession>(),
  holders = new WeakMap<PointerSession, (() => void)[]>();

/** Keeps a touch for the part that it came down on, as a slider does: what is around it does not scroll with it. */
export const keep = (touch: PointerSession): void => void kept.add(touch);
/** Whether a part keeps a touch for itself. */
export const isKept = (touch: PointerSession): boolean => kept.has(touch);
/** Lets go of what a finger holds down when an area begins to scroll with it. */
export function whenTaken(touch: PointerSession, letGo: () => void): void {
  const others = holders.get(touch);
  if (others === undefined) holders.set(touch, [letGo]);
  else others.push(letGo);
}
/** An area scrolls with a touch: from here on it is no tap. */
export const take = (touch: PointerSession): void => holders.get(touch)?.forEach(letGo => letGo());
