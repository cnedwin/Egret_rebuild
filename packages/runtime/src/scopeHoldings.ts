// SPDX-License-Identifier: Apache-2.0
// What each Scope holds: the values it will clean when it closes. Holding is strong and ends when a value ends or
// when its scope gives it up; whose a value is (the owner record of ownership.ts) is separate, weak and permanent.
// This module imports nothing, so that the terminal paths of display objects and of asset leases can call `ended`
// without an import cycle through ownership or Scope.

/** The values one scope holds, in the order it accepted them. */
export type ScopeHolding = Set<object>;

// Where a value is held now. null: it was held and has ended. undefined, or no entry: it was never held, or was
// given up while it lived. An entry is overwritten and never deleted: deleting from a WeakMap that has served many
// short-lived values costs the runtime far more than an overwrite, and the entry goes with its value anyway.
const places = new WeakMap<object, ScopeHolding | null | undefined>();

/** Hold a value as the newest acquisition of one scope. */
export function hold(holding: ScopeHolding, value: object): void {
  holding.add(value);
  places.set(value, holding);
}

/** Where a value is held: its scope's set, null once it ended while held, undefined when no scope holds it. */
export function placeOf(value: object): ScopeHolding | null | undefined {
  return places.get(value);
}

/**
 * For the terminal path of a first-party value, at the point where it is marked terminal: its scope stops holding
 * it. No callback, no allocation and no failure; a value that no scope holds costs one lookup.
 */
export function ended(value: object): void {
  const holding = places.get(value);
  if (holding === undefined || holding === null) return;
  holding.delete(value);
  places.set(value, null);
}

/** The holder gives up a value that still lives. False, with nothing changed, when it does not hold the value. */
export function giveUp(holding: ScopeHolding, value: object): boolean {
  if (places.get(value) !== holding) return false;
  holding.delete(value);
  places.set(value, undefined);
  return true;
}
