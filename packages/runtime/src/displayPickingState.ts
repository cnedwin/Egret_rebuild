// SPDX-License-Identifier: Apache-2.0
import type { DisplayObject } from './DisplayObject.js';

/**
 * A disabled stage needs neither per-node state nor a new pass over the tree.
 * Only the optional picking module can install these private readers. A read
 * never calls an application hook or exposes a mutable list to the caller.
 */
interface OrderReader {
  readonly read: (node: DisplayObject, count: number) => Uint32Array | undefined;
  readonly remove: (node: DisplayObject) => boolean;
  readonly removeDepth: (node: DisplayObject) => boolean;
}
interface PixelReader {
  readonly read: (node: DisplayObject, x: number, y: number) => boolean | undefined;
  readonly remove: (node: DisplayObject) => boolean;
}
let orders: OrderReader | undefined;
let pixels: PixelReader | undefined;

export function installOrderReader(reader: OrderReader): void {
  orders ??= reader;
}
export function installPixelReader(reader: PixelReader): void {
  pixels ??= reader;
}
export function visualIndices(node: DisplayObject, count: number): Uint32Array | undefined {
  return orders?.read(node, count);
}
/** Undefined delegates to the original geometry and rectangle test. */
export function hitPixel(node: DisplayObject, x: number, y: number): boolean | undefined {
  return pixels?.read(node, x, y);
}
/** Terminal cleanup only updates private counters, references and bound WeakMap entries. */
export function releaseDisplayPicking(node: DisplayObject): void {
  orders?.remove(node);
  orders?.removeDepth(node);
  pixels?.remove(node);
}
