// SPDX-License-Identifier: Apache-2.0
import type { DisplayObject } from './DisplayObject.js';
import type { DisplayObjectContainer } from './DisplayObjectContainer.js';
import type { UiTreeReplacement } from './displayTreeState.js';

/** Prepared from the last validated tree, published after the authoritative mutation. */
export interface DisplayNotice {
  publish(): void;
}

/** No listeners or storage on a display node. The observer module connects only on demand. */
interface ObserverPort {
  edge(
    node: DisplayObject,
    parent: DisplayObjectContainer | undefined,
    reason: 'add' | 'remove' | 'ui' | 'dispose' | 'paragraph'
  ): DisplayNotice | undefined;
  clear(parent: DisplayObjectContainer): DisplayNotice | undefined;
  replace(rows: readonly UiTreeReplacement[], reason: 'ui' | 'prepared'): DisplayNotice | undefined;
  terminal(node: DisplayObject): DisplayNotice | undefined;
  flush(): void;
}

export let displayObservers: ObserverPort | undefined;
export function setDisplayObservers(port: ObserverPort | undefined): void {
  displayObservers = port;
}

let depth = 0;
export function beginDisplayBatch(): void {
  depth++;
}
export function endDisplayBatch(): void {
  if (--depth === 0) displayObservers?.flush();
}
export function displayBatchOpen(): boolean {
  return depth !== 0;
}

/** @internal Delay notifications until a synchronous owner releases its commit lock. */
export function runDisplayBatch<T>(operation: () => T): T {
  beginDisplayBatch();
  try {
    return operation();
  } finally {
    endDisplayBatch();
  }
}
