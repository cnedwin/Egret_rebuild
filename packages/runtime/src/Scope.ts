import { beginDisplayBatch, endDisplayBatch } from "./displayObserverPort.js";
import { cleanupManagedWrapper } from "./ui/managedState.js";
import type { CancellationSignal, ScopeValue } from "@egret/contracts";
import { isAssetLease, isReleasedAssetLease } from "./AssetLease.js";
import { CancellationController } from "./CancellationController.js";
import { isDisplayNode, isTerminated } from "./displayNodeState.js";
import { EgretError } from "./EgretError.js";
import { claimOwner, commitBinding, engineOf, ownerOf, preflightBinding, validateBinding } from "./ownership.js";
import type { EngineContext } from "./ownership.js";
import { ended, giveUp, hold, placeOf } from "./scopeHoldings.js";

/** Whether a scope is open, disposing what it owns, or closed. */
export type ScopeState = "open" | "closing" | "closed";

export let createScope: (engine: EngineContext, onClosed: (scope: Scope) => void) => Scope;
const CREATION_TOKEN: unique symbol = Symbol("egret.scopeFactory");
const scopes = new WeakSet<object>();
/** Runtime-private identity for owner-chain lifetime validation. */
export function isScope(value: object): value is Scope {
  return scopes.has(value);
}
const activeRegistrations = new WeakSet<object>();

function cleanup(value: ScopeValue): void {
  if (cleanupManagedWrapper(value)) return;
  if ("dispose" in value) value.dispose();
  else value.release();
}

/** A display object or an asset lease that has ended already: its scope owns it and has nothing left to clean. */
function hasEnded(value: ScopeValue): boolean {
  return isDisplayNode(value) ? isTerminated(value) : isReleasedAssetLease(value);
}

/**
 * Synchronous ownership boundary: it holds each value given to `use` until that value ends, `forget` gives it up or
 * the scope closes, and `size` counts the values it holds. Use Engine.createScope() to obtain one.
 *
 * Only these values leave by themselves when they end, and stop counting in `size`: a display object when it
 * is disposed, an asset lease when it is released or revoked, a game clock subscription (`onTick`) and a tween when
 * it is retired, and the timers, delayed calls and motions that run on those two. Every other value, such as the
 * other engine factories' controllers, slots, groups, inputs, UI and views, or a texture given to `use`, stays
 * held, and counted, until the scope closes or `forget` gives it up, also after it ended.
 */
export class Scope {
  #currentState: ScopeState = "open";
  // Runtime-private ownership paths ignore harmless public old-name shadows.
  // What this scope will clean, in the order it accepted it. Whose a value is stays in the owner record for good;
  // this set lets go of a value when the value ends, when `forget` gives it up and when the scope closes.
  readonly #held = new Set<ScopeValue>();
  readonly #controller: CancellationController;
  readonly #engine: EngineContext;
  readonly #onClosed: (scope: Scope) => void;
  public readonly signal: CancellationSignal;

  private constructor(engine: EngineContext, onClosed: (scope: Scope) => void, token: typeof CREATION_TOKEN) {
    if (token !== CREATION_TOKEN) throw new EgretError("SCOPE_FACTORY_REQUIRED");
    scopes.add(this);
    this.#engine = engine;
    this.#onClosed = onClosed;
    this.#controller = new CancellationController(diagnostic => {
      this.#engine.captureCleanup(diagnostic.cause);
      this.#engine.report(diagnostic);
    });
    this.signal = this.#controller.signal;
  }

  static {
    createScope = (engine, onClosed): Scope => new Scope(engine, onClosed, CREATION_TOKEN);
  }

  public get state(): ScopeState {
    return this.#currentState;
  }

  /**
   * How many values this scope holds now: those it accepted that have neither ended nor been given up. Only a
   * display object (disposed), an asset lease (released or revoked), a game clock subscription and a tween (retired)
   * leave when they end; any other value is counted until the scope closes or `forget` gives it up. A closed scope
   * holds none.
   */
  public get size(): number {
    return this.#held.size;
  }

  /**
   * Accept one cleanup owner after callback-free validation of the current tree. The value is held, as the newest
   * acquisition, until it ends, `forget` gives it up or this scope closes; this scope remains its owner for good.
   */
  public use<T extends ScopeValue>(value: T): T {
    if (activeRegistrations.has(value)) throw new EgretError("SCOPE_REGISTRATION_ACTIVE");
    activeRegistrations.add(value);
    try {
      const existingOwner = this.#validateAcceptance(value);
      if (existingOwner === this) {
        // Held: nothing to do. Ended: nothing to hold. Given up while it lived, or owned by this scope without
        // ever having been held: hold it now.
        if (placeOf(value) === undefined && !hasEnded(value)) hold(this.#held, value);
        return value;
      }
      preflightBinding(value, this.#engine);
      // Subclass preflight may close a Scope/Engine or mutate the tree. Nothing
      // can invoke user code between the checks below and the ownership commit.
      this.#validateAcceptance(value);
      const binding = validateBinding(value, this.#engine);
      commitBinding(binding, this.#engine);
      claimOwner(value, this);
      // A disposed display object was refused above. A lease released before it was given is owned, not held.
      if (!isReleasedAssetLease(value)) hold(this.#held, value);
      return value;
    } finally {
      activeRegistrations.delete(value);
    }
  }

  /**
   * Stop holding a value that this scope holds and that still lives, for a value whose own end the scope cannot
   * see: its `dispose` calls `scope.forget(this)`. No cleanup runs and nothing is thrown. This scope stays the
   * owner, so no other scope may take the value, and `use` holds it again. Returns true when the value was held and
   * no longer is; false, with nothing changed, when this scope does not hold the value, when the scope is closed,
   * and for a display object or an asset lease, which leave by themselves when they end. Use it for values whose
   * end the scope cannot see; a clock subscription or a tween needs no call, as it leaves when it is retired.
   */
  public forget(value: ScopeValue): boolean {
    if (this.#currentState === "closed") return false;
    if (isDisplayNode(value) || isAssetLease(value)) return false;
    return giveUp(this.#held, value);
  }

  #validateAcceptance(value: ScopeValue): object | undefined {
    const existingOwner = ownerOf(value);
    if (existingOwner !== undefined && existingOwner !== this) throw new EgretError("OWNERSHIP_CONFLICT");
    const existingEngine = engineOf(value);
    if (existingEngine !== undefined && existingEngine !== this.#engine) throw new EgretError("ENGINE_MISMATCH");
    let closedError: EgretError | undefined;
    if (this.#currentState !== "open") closedError = new EgretError("SCOPE_CLOSED");
    else {
      try {
        this.#engine.assertOpen();
      } catch (cause) {
        closedError = cause instanceof EgretError ? cause : new EgretError("ENGINE_CLOSED", { cause });
      }
    }
    if (closedError !== undefined) {
      const cleanupErrors: unknown[] = [];
      // A late unowned value must be cleaned up; a foreign owner stays authoritative.
      if (existingOwner === undefined) {
        try {
          cleanup(value);
        } catch (cause) {
          cleanupErrors.push(cause);
          this.#engine.captureCleanup(cause);
          this.#engine.report({ code: "SCOPE_LATE_CLEANUP_FAILED", phase: "scope", severity: "error", cause });
        }
      }
      throw new EgretError(closedError.code, { cause: closedError.cause, cleanupErrors });
    }
    return existingOwner;
  }

  /** Cancel first, then clean up what is still held, in reverse acquisition order despite failures. */
  public dispose(): void {
    if (this.#currentState !== "open") return;
    beginDisplayBatch();
    this.#currentState = "closing";
    try {
      this.#controller.abort(new EgretError("SCOPE_CLOSED"));
      // Nothing is accepted while closing, so this snapshot is every value the pass can meet.
      const values = [...this.#held];
      for (let index = values.length - 1; index >= 0; index--) {
        const value = values[index]!;
        // It ended or was given up since the snapshot, as a child does when its container is cleaned.
        if (!this.#held.has(value)) continue;
        try {
          cleanup(value);
        } catch (cause) {
          this.#engine.captureCleanup(cause);
          this.#engine.report({ code: "SCOPE_CLEANUP_FAILED", phase: "scope", severity: "error", cause });
        } finally {
          // Cleaned once, whether or not it reported its own end: this scope holds it no longer.
          ended(value);
        }
      }
    } finally {
      // What remains reported no end of its own, or failed in its cleanup: a closed scope holds nothing.
      try {
        for (const value of this.#held) ended(value);
        this.#currentState = "closed";
        this.#onClosed(this);
      } finally {
        endDisplayBatch();
      }
    }
  }
}
