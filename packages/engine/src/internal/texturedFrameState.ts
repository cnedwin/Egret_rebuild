import type { SharedFrameOptions2D, SharedRenderFrame2D } from '@egret/contracts';
import type { DisplayObject } from '@egret/runtime';

const weakGet = WeakMap.prototype.get;
const weakSet = WeakMap.prototype.set;
const apply = Reflect.apply;

// Only the Engine registers a completed frame. The registry is not exported through the public SDK.
const completedSharedFrames = new WeakMap<object, SharedRenderFrame2D>();
type DetachedGraphicsCapture = (root: DisplayObject, options: SharedFrameOptions2D) => SharedRenderFrame2D;
const detachedGraphicsCaptures = new WeakMap<object, DetachedGraphicsCapture>();

/** Engine construction binds the private detached snapshot capability to its genuine instance. */
export function registerDetachedGraphicsCapture(engine: object, capture: DetachedGraphicsCapture): void {
  apply(weakSet, detachedGraphicsCaptures, [engine, capture]);
}

/** Only the game's named texture owner consumes this private capability; the public Engine type is unchanged. */
export function readDetachedGraphicsCapture(engine: unknown): DetachedGraphicsCapture | undefined {
  return apply(weakGet, detachedGraphicsCaptures, [engine]) as DetachedGraphicsCapture | undefined;
}

export function registerSharedFrame(frame: SharedRenderFrame2D): void {
  apply(weakSet, completedSharedFrames, [frame, frame]);
}

export function readOwnedSharedFrame(value: unknown): SharedRenderFrame2D | undefined {
  return apply(weakGet, completedSharedFrames, [value]) as SharedRenderFrame2D | undefined;
}
