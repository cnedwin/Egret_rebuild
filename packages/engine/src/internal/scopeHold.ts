// SPDX-License-Identifier: Apache-2.0
// How a first-party value of the engine enters and leaves the Scope it was created for. A Scope holds what it was
// given until that value ends; an engine facade is neither a display object nor an asset lease, so the Scope cannot
// see its end, and its terminal path says so here.
import type { ScopeValue } from '@egret/contracts';
import { Scope } from '@egret/runtime';

// Captured when the module loads: a `use` or `forget` that an application defined on one scope object is never
// consulted, and neither is a later change of the prototype.
const scopeUse = Scope.prototype.use;
const scopeForget = Scope.prototype.forget;

/** Gives a value to a scope, which owns it from then on and holds it until `leave`, or until the scope closes. */
export function holdIn<T extends ScopeValue>(scope: Scope, value: T): T {
  return Reflect.apply(scopeUse, scope, [value]) as T;
}

/**
 * For the terminal path of a value given with `holdIn`, at the point where the value is marked terminal: its scope
 * stops holding it and stays its owner. Runs no cleanup and cannot fail; it does nothing when the scope has closed
 * or no longer holds the value.
 */
export function leave(scope: Scope, value: ScopeValue): void {
  Reflect.apply(scopeForget, scope, [value]);
}
