// SPDX-License-Identifier: Apache-2.0
import { CancellationController, EgretError, Scope } from '@egret/runtime';
import type { Stage, DisplayObjectContainer } from '@egret/runtime';
import type { CancellationSignal, Diagnostic, ScopeValue } from '@egret/contracts';
import type { createUiDisplayOperations, UiDisplayOperations } from '@egret/runtime/ui';
import type { PointerInputEvents, PointerRouterState } from '../input/pointerInputTypes.js';
import type { KeyboardInput } from '../input/keyboardInputTypes.js';

export interface UiScopePort {
  readonly scope: Scope;
  readonly signal: CancellationSignal;
  assertOpen(): void;
  use(value: ScopeValue): void;
  dispose(): void;
  add(listener: () => void): void;
  remove(listener: () => void): void;
}
export interface UiInputPort {
  readonly events: PointerInputEvents;
  state(): PointerRouterState;
  activeContacts(): number;
  sync(): void;
}
export interface UiKeyboardScope {
  setRoots(roots: readonly DisplayObjectContainer[] | undefined): void;
  /** Default layer focus is programmatic, never a synthetic Tab gesture. */
  focusFirst(): void;
  release(): void;
}
export interface UiEnginePort {
  readonly stage: Stage;
  terminal(): boolean;
  keyboardScope(input: KeyboardInput, owner: object): UiKeyboardScope;
  assertOpen(): void;
  assertIdle(): void;
  /** Neither a frame is drawn nor input delivered now. */
  isIdle(): boolean;
  /** Refuses while a frame is drawn; input being delivered is allowed. */
  assertNotDrawing(): void;
  isEngineScope(value: unknown): value is Scope;
  createScope(): Scope;
  scope(value: unknown): UiScopePort;
  display(factory: typeof createUiDisplayOperations): UiDisplayOperations;
  requireInput(value: unknown): UiInputPort;
  requireKeyboard(value: unknown): KeyboardInput;
  onClose(callback: () => void): () => void;
}
interface UiAssembly {
  readonly stage: Stage;
  assertOpen(): void;
  isFrameBusy(): boolean;
  createScope(): Scope;
  report(diagnostic: Diagnostic): void;
  captureCleanup(cause: unknown): void;
}
export interface UiEngineOwner {
  registerScope(scope: Scope): void;
  deliver<T>(callback: () => T): T;
  close(): void;
}
/** The Engine while it is open. Closing empties it, so an input kept after its Engine retains no closed Engine. */
interface LiveEngine {
  engine: object | undefined;
}
interface Identity {
  readonly token: object;
  readonly port: UiEnginePort;
  readonly deliver: UiEngineOwner['deliver'];
  readonly live: LiveEngine;
}
const engines = new WeakMap<object, Identity>();
const inputs = new WeakMap<object, { readonly token: object; readonly port: UiInputPort; readonly live: LiveEngine }>();
const keyboards = new WeakMap<
  object,
  { readonly token: object; readonly input: KeyboardInput; readonly claim: (owner: object) => UiKeyboardScope }
>();
const apply = Reflect.apply;
const state = Object.getOwnPropertyDescriptor(Scope.prototype, 'state')!.get!;
const use = Scope.prototype.use,
  dispose = Scope.prototype.dispose;

/** Eager assembly captures authority; optional UI logic and numerical modules stay lazy. */
export function registerUiEngine(engine: object, assembly: UiAssembly): UiEngineOwner {
  const token = {};
  const scopes = new WeakMap<Scope, CancellationSignal>();
  const closers = new Set<() => void>();
  let closed = false;
  const delivery = { depth: 0 };
  // This function retains only a tiny counter, never a closed Engine or Stage.
  const deliver = <T>(callback: () => T): T => {
    delivery.depth++;
    try {
      return callback();
    } finally {
      delivery.depth--;
    }
  };
  const signalPrototype = Object.getPrototypeOf(new CancellationController().signal) as object;
  const aborted = Object.getOwnPropertyDescriptor(signalPrototype, 'aborted')!.get!;
  const add = Object.getOwnPropertyDescriptor(signalPrototype, 'addEventListener')!
    .value as CancellationSignal['addEventListener'];
  const remove = Object.getOwnPropertyDescriptor(signalPrototype, 'removeEventListener')!
    .value as CancellationSignal['removeEventListener'];
  const port: UiEnginePort = Object.freeze({
    stage: assembly.stage,
    terminal: () => closed,
    keyboardScope(input: KeyboardInput, owner: object): UiKeyboardScope {
      const identity = keyboards.get(input);
      if (identity === undefined || identity.token !== token) throw new EgretError('UI_KEYBOARD_INVALID');
      return identity.claim(owner);
    },
    assertOpen: assembly.assertOpen,
    assertIdle(): void {
      assembly.assertOpen();
      if (assembly.isFrameBusy())
        throw new EgretError('UI_BUSY', {
          cause: new Error('a frame is being drawn: call this after the frame, not from inside it')
        });
      if (delivery.depth !== 0)
        throw new EgretError('UI_BUSY', {
          cause: new Error(
            'input is being delivered: call this after the delivery, as from a promise that has settled or the next frame'
          )
        });
    },
    isIdle(): boolean {
      return !assembly.isFrameBusy() && delivery.depth === 0;
    },
    assertNotDrawing(): void {
      assembly.assertOpen();
      if (assembly.isFrameBusy())
        throw new EgretError('UI_BUSY', {
          cause: new Error('a frame is being drawn: call this after the frame, not from inside it')
        });
    },
    isEngineScope(value: unknown): value is Scope {
      return scopes.has(value as Scope);
    },
    createScope: assembly.createScope,
    scope(value: unknown): UiScopePort {
      assembly.assertOpen();
      const signal = scopes.get(value as Scope);
      if (signal === undefined) throw new EgretError('UI_SCOPE_INVALID');
      const scope = value as Scope;
      const assertOpen = (): void => {
        assembly.assertOpen();
        if (apply(state, scope, []) !== 'open' || apply(aborted, signal, []) === true)
          throw new EgretError('SCOPE_CLOSED');
      };
      assertOpen();
      return Object.freeze({
        scope,
        signal,
        assertOpen,
        use(value: ScopeValue): void {
          apply(use, scope, [value]);
        },
        dispose(): void {
          apply(dispose, scope, []);
        },
        add(listener: () => void): void {
          apply(add, signal, ['abort', listener, Object.freeze({ once: true })]);
        },
        remove(listener: () => void): void {
          apply(remove, signal, ['abort', listener]);
        }
      });
    },
    display(factory: typeof createUiDisplayOperations): UiDisplayOperations {
      assembly.assertOpen();
      return factory(assembly.stage);
    },
    requireInput(value: unknown): UiInputPort {
      assembly.assertOpen();
      const identity = inputs.get(value as object);
      if (identity === undefined || identity.token !== token) throw new EgretError('UI_INPUT_INVALID');
      return identity.port;
    },
    requireKeyboard(value: unknown): KeyboardInput {
      assembly.assertOpen();
      const identity = keyboards.get(value as object);
      if (identity === undefined || identity.token !== token || identity.input.getSnapshot().state === 'closed')
        throw new EgretError('UI_KEYBOARD_INVALID');
      return identity.input;
    },
    onClose(callback: () => void): () => void {
      assembly.assertOpen();
      closers.add(callback);
      return () => {
        closers.delete(callback);
      };
    }
  });
  const live: LiveEngine = { engine };
  engines.set(engine, { token, port, deliver, live });
  return Object.freeze({
    registerScope(scope: Scope): void {
      scopes.set(scope, scope.signal);
    },
    deliver,
    close(): void {
      if (closed) return;
      closed = true;
      live.engine = undefined;
      const callbacks = [...closers];
      closers.clear();
      for (const callback of callbacks)
        try {
          callback();
        } catch (cause) {
          assembly.captureCleanup(cause);
          assembly.report({ code: 'UI_CLEANUP_FAILED', phase: 'engine', severity: 'error', cause });
        }
    }
  });
}

/** Genuine Engine and PointerInput facades are admitted by identity, never shape. */
export function requireUiEngine(engine: unknown): UiEnginePort {
  const identity = engines.get(engine as object);
  if (identity === undefined) throw new EgretError('UI_ENGINE_INVALID');
  identity.port.assertOpen();
  return identity.port;
}
export function captureUiInputDelivery(engine: object): UiEngineOwner['deliver'] {
  const identity = engines.get(engine);
  if (identity === undefined) throw new EgretError('UI_ENGINE_INVALID');
  return identity.deliver;
}
export function registerUiPointerInput(input: object, engine: object, port: UiInputPort): void {
  const identity = engines.get(engine);
  if (identity === undefined) throw new EgretError('UI_ENGINE_INVALID');
  inputs.set(input, { token: identity.token, port, live: identity.live });
}
/**
 * The open Engine a genuine pointer input was made for, so that a control of the UI entry can move on that Engine's
 * clock, as a scroll view glides after a pan. Undefined for anything else, and once the Engine has closed.
 */
export function uiInputEngine(input: unknown): object | undefined {
  if (input === null || typeof input !== 'object') return undefined;
  return inputs.get(input)?.live.engine;
}

/** Register only an authentic channel assembled against this Engine. */
export function registerUiKeyboardInput(
  input: KeyboardInput,
  engine: object,
  claim: (owner: object) => UiKeyboardScope
): void {
  const identity = engines.get(engine);
  if (identity === undefined) throw new EgretError('UI_ENGINE_INVALID');
  keyboards.set(input, { token: identity.token, input, claim });
}
