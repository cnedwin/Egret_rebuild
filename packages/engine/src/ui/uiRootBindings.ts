// SPDX-License-Identifier: Apache-2.0
// The rows and leaves a UI root binds. Each is made in a scope of its own from its source, measured, and, for a row,
// subscribed to the root's pointer input; each is retired once, with its source told and its scope ended.
import { EgretError } from '@egret/runtime';
import type { DisplayObjectContainer } from '@egret/runtime';
import type { UiDisplayOperations, UiHeightIndex } from '@egret/runtime/ui';
import type { UiEnginePort } from '../internal/uiFactoryState.js';
import { fixedLeafMeasurement } from './leafContent.js';
import type { CapturedLeafContent } from './leafContent.js';
import type { CapturedSource } from './virtualList.js';
import type { RowUnbindInfo, UiRootOptions, UiRowPointerNotification, UiRowSnapshot } from './types.js';
import { fail, next, number } from './uiRootModel.js';
import type { Binding, LeafBinding, WindowState } from './uiRootModel.js';

type InputPort = ReturnType<UiEnginePort['requireInput']>;
const freeze = Object.freeze;

function contentOf(where: string, check: () => void): void {
  try {
    check();
  } catch (e) {
    if (!(e instanceof EgretError) || e.code !== 'UI_CONTENT_INVALID') throw e;
    const why = e.cause instanceof Error ? e.cause.message : 'it cannot be shown there';
    throw new EgretError('UI_CONTENT_INVALID', { cause: new Error('the content of ' + where + ': ' + why) });
  }
}

/** What a root's bindings are made with, read when they need it. */
export interface UiRootBindingsContext {
  readonly port: Pick<UiEnginePort, 'scope' | 'createScope'>;
  readonly display: Pick<UiDisplayOperations, 'createWrapper' | 'validateContent'>;
  /** The most rows bound or binding at once. */
  readonly residentCap: number;
  readonly listId: string | undefined;
  /** The root's `onRowPointer`. */
  readonly callback: UiRootOptions['onRowPointer'];
  readonly closed: () => boolean;
  readonly desired: () => number;
  readonly committed: () => number;
  readonly density: () => number;
  /** The root's pointer input now. */
  readonly input: () => InputPort | undefined;
  /** The committed row and leaf bindings. */
  readonly bindings: () => ReadonlyMap<string, Binding>;
  readonly leafBindings: () => ReadonlyMap<string, LeafBinding>;
  readonly committedIndex: () => UiHeightIndex | undefined;
  /** The rows of the committed snapshot. */
  readonly rows: () => readonly UiRowSnapshot[];
  /** Refuses when the root is closed or a newer revision is wanted. */
  readonly check: (revision: number) => void;
}

/** The bindings of a root, and their counts. */
export interface UiRootBindings {
  /** Every row binding not yet retired, committed or staged. */
  readonly allBindings: Set<Binding>;
  readonly allLeafBindings: Set<LeafBinding>;
  /** Row bind calls not yet settled. */
  readonly outstanding: number;
  readonly bindTotal: number;
  readonly unbindTotal: number;
  retire(binding: Binding, reason: RowUnbindInfo['reason'], errors?: unknown[]): void;
  subscriptions(binding: Binding, bridge: InputPort | undefined): (() => void)[];
  compatible(binding: Binding | undefined, w: WindowState, key: string): binding is Binding;
  makeBinding(w: WindowState, key: string): Promise<Binding>;
  retireLeaf(binding: LeafBinding, errors?: unknown[]): void;
  makeLeafBinding(w: WindowState, name: string, captured: CapturedLeafContent, width: number): Promise<LeafBinding>;
}

/** Makes the bindings of a root. */
export function createUiRootBindings(context: UiRootBindingsContext): UiRootBindings {
  const {
    port,
    display,
    residentCap,
    listId,
    callback,
    closed,
    desired,
    committed,
    density,
    input,
    bindings,
    leafBindings,
    committedIndex,
    rows,
    check
  } = context;
  const allBindings = new Set<Binding>(),
    allLeafBindings = new Set<LeafBinding>();
  let outstanding = 0,
    outstandingLeaves = 0,
    bindTotal = 0,
    unbindTotal = 0,
    generation = 0;
  // Mark terminal before callbacks so cancellation and unbind reentry cannot retire twice.
  function retire(binding: Binding, reason: RowUnbindInfo['reason'], errors: unknown[] = []) {
    if (binding.terminal) return;
    binding.terminal = true;
    const pairedSource = binding.source;
    binding.source = undefined;
    allBindings.delete(binding);
    for (const remove of binding.subscriptions.splice(0)) {
      try {
        remove();
      } catch (e) {
        errors.push(e);
      }
    }
    if (binding.entered) {
      unbindTotal++;
      try {
        pairedSource!.unbind.call(
          pairedSource!.identity,
          freeze({
            key: binding.key,
            bindingGeneration: binding.generation,
            contentVersion: binding.version,
            reason
          })
        );
      } catch (e) {
        errors.push(e);
      }
    }
    try {
      binding.scope.dispose();
    } catch (e) {
      errors.push(e);
    }
  }
  function subscriptions(binding: Binding, bridge: InputPort | undefined): (() => void)[] {
    if (bridge === undefined || callback === undefined) return [];
    const result: (() => void)[] = [];
    try {
      for (const kind of ['begin', 'move', 'end', 'cancel'] as const) {
        const descriptor = bridge.events[kind];
        result.push(
          binding.wrapper.on(descriptor as typeof bridge.events.begin, event => {
            if (closed() || binding.terminal || bindings().get(binding.key) !== binding) return;
            const row = rows().find(row => row.key === binding.key);
            if (row === undefined) return;
            return callback(
              freeze({
                kind,
                listId: listId!,
                key: binding.key,
                index: row.index,
                bindingGeneration: binding.generation,
                contentVersion: binding.version,
                layoutRevision: committed(),
                target: binding.wrapper,
                event
              }) as UiRowPointerNotification
            );
          })
        );
      }
      return result;
    } catch (e) {
      for (const remove of result) remove();
      throw e;
    }
  }
  function compatible(binding: Binding | undefined, w: WindowState, key: string): binding is Binding {
    const record = w.source?.byKey.get(key);
    return (
      binding !== undefined &&
      !binding.terminal &&
      record !== undefined &&
      binding.theme === w.theme &&
      binding.version === record.contentVersion &&
      binding.width === w.width &&
      binding.density === density()
    );
  }
  function makeBinding(w: WindowState, key: string): Promise<Binding> {
    if (outstanding >= residentCap) fail('UI_PENDING_LIMIT');
    if (allBindings.size - bindings().size >= residentCap) fail('UI_LIMIT');
    generation = next(generation);
    const record = w.source!.byKey.get(key)!;
    const scope = port.scope(port.createScope());
    let wrapper: DisplayObjectContainer;
    try {
      wrapper = display.createWrapper(scope.scope);
    } catch (e) {
      scope.dispose();
      throw e;
    }
    const binding: Binding = {
      theme: w.theme,
      key,
      version: record.contentVersion,
      generation,
      width: w.width,
      density: density(),
      source: { identity: w.source!.identity, bind: w.source!.bind, unbind: w.source!.unbind },
      scope,
      wrapper,
      entered: false,
      terminal: false,
      subscriptions: []
    };
    // A single replaceable listener set follows this binding Scope across input swaps.
    scope.add(() => {
      for (const remove of binding.subscriptions.splice(0)) remove();
    });
    allBindings.add(binding);
    w.bindings.set(key, binding);
    const context = freeze({
      theme: w.theme,
      key,
      index: w.index!.indexOf(key),
      value: record.value,
      contentVersion: record.contentVersion,
      bindingGeneration: binding.generation,
      width: w.width,
      density: density(),
      scope: scope.scope,
      signal: scope.signal,
      target: wrapper
    });
    binding.entered = true;
    bindTotal++;
    outstanding++;
    let returned: ReturnType<CapturedSource['bind']>;
    try {
      returned = binding.source!.bind.call(binding.source!.identity, context);
    } catch (e) {
      outstanding--;
      retire(binding, 'error', w.cleanupErrors);
      return Promise.reject(e);
    }
    return Promise.resolve(returned)
      .then(value => {
        if (binding.terminal || closed() || desired() !== w.revision) {
          retire(binding, 'cancel');
          fail('UI_STALE');
        }
        const content = value.content,
          height = number(value.measuredHeight, 1, 1048576);
        contentOf('row ' + JSON.stringify(key), () => display.validateContent(content, scope.scope));
        check(w.revision);
        // Explicit height updates can supersede the measurement retained by a binding.
        const committedPosition = committedIndex()?.indexOf(key) ?? -1;
        if (w.paintOnly && (committedPosition < 0 || height !== committedIndex()!.heightAt(committedPosition)))
          fail('UI_THEME_METRICS_CHANGED');
        binding.content = content;
        binding.height = height;
        binding.subscriptions = subscriptions(binding, input());
        w.heights.set(key, {
          key,
          height,
          contentVersion: binding.version
        });
        return binding;
      })
      .catch(e => {
        retire(binding, 'error', w.cleanupErrors);
        throw e;
      })
      .finally(() => {
        outstanding--;
      });
  }
  function retireLeaf(binding: LeafBinding, errors: unknown[] = []) {
    if (binding.terminal) return;
    binding.terminal = true;
    binding.source = undefined;
    delete binding.content;
    delete binding.measure;
    allLeafBindings.delete(binding);
    try {
      binding.scope.dispose();
    } catch (cause) {
      errors.push(cause);
    }
  }
  function makeLeafBinding(
    w: WindowState,
    name: string,
    captured: CapturedLeafContent,
    width: number
  ): Promise<LeafBinding> {
    if (outstandingLeaves >= 4096) fail('UI_PENDING_LIMIT');
    if (allLeafBindings.size - leafBindings().size >= 4096) fail('UI_LIMIT');
    const scope = port.scope(port.createScope());
    let wrapper: DisplayObjectContainer;
    try {
      wrapper = display.createWrapper(scope.scope);
    } catch (cause) {
      scope.dispose();
      throw cause;
    }
    const binding: LeafBinding = {
      theme: w.theme,
      id: name,
      width,
      density: density(),
      scope,
      wrapper,
      source: captured,
      terminal: false
    };
    allLeafBindings.add(binding);
    w.leafBindings.set(name, binding);
    const context = freeze({ theme: w.theme, scope: scope.scope, width, density: density(), signal: scope.signal });
    outstandingLeaves++;
    let returned: ReturnType<CapturedLeafContent['prepare']>;
    try {
      returned = captured.prepare.call(captured.identity, context);
    } catch (cause) {
      outstandingLeaves--;
      retireLeaf(binding, w.cleanupErrors);
      return Promise.reject(cause);
    }
    return Promise.resolve(returned)
      .then(value => {
        if (binding.terminal || closed() || desired() !== w.revision) {
          retireLeaf(binding, w.cleanupErrors);
          fail('UI_STALE');
        }
        const content = value.content,
          height = number(value.measuredHeight, 0, 1048576);
        contentOf('leaf ' + JSON.stringify(name), () => display.validateContent(content, scope.scope));
        check(w.revision);
        if (w.paintOnly && height !== leafBindings().get(name)?.height) fail('UI_THEME_METRICS_CHANGED');
        binding.content = content;
        binding.height = height;
        binding.measure = fixedLeafMeasurement(width, height, binding.source!.revision);
        return binding;
      })
      .catch(cause => {
        retireLeaf(binding, w.cleanupErrors);
        throw cause;
      })
      .finally(() => {
        outstandingLeaves--;
      });
  }
  return {
    allBindings,
    allLeafBindings,
    get outstanding() {
      return outstanding;
    },
    get bindTotal() {
      return bindTotal;
    },
    get unbindTotal() {
      return unbindTotal;
    },
    retire,
    subscriptions,
    compatible,
    makeBinding,
    retireLeaf,
    makeLeafBinding
  };
}
