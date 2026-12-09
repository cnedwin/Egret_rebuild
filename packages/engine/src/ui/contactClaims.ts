// SPDX-License-Identifier: Apache-2.0
// The contacts a scroll view has taken to pan its content. A press held by one of them ends without activating, so a
// drag that scrolls a list never presses the row it began on. The claim is private to the controls of this entry.
import type { PointerInput, PointerSession } from '../input/pointerInputTypes.js';

type ClaimListener = (session: PointerSession) => void;
const listeners = new WeakMap<PointerInput, Set<ClaimListener>>();
const claimed = new WeakSet<PointerSession>();

/** Tells `listener` of each contact of `input` that a pan takes. Returns the call that stops it. */
export function onContactClaim(input: PointerInput, listener: ClaimListener): () => void {
  let set = listeners.get(input);
  if (set === undefined) {
    set = new Set();
    listeners.set(input, set);
  }
  set.add(listener);
  const own = set;
  return () => {
    own.delete(listener);
    if (own.size === 0 && listeners.get(input) === own) listeners.delete(input);
  };
}

/** Whether a pan has taken the contact. */
export function isContactClaimed(session: PointerSession): boolean {
  return claimed.has(session);
}

/** A pan takes the contact: every control of the same input that holds it lets it go, once. */
export function claimContact(input: PointerInput, session: PointerSession): void {
  if (claimed.has(session)) return;
  claimed.add(session);
  let failed = false,
    failure: unknown;
  for (const listener of [...(listeners.get(input) ?? [])])
    try {
      listener(session);
    } catch (cause) {
      // Every holder lets go even when a callback of an earlier one throws; the first failure is reported after.
      if (!failed) {
        failed = true;
        failure = cause;
      }
    }
  if (failed) throw failure;
}
