/** Optional browser mouse input; importing the entry performs no DOM acquisition. */
export { createMouseInput } from './input/MouseInput.js';
export type {
  MouseInputOptions,
  MouseInput,
  MouseInputState,
  MouseInputEvents,
  MouseInputPayload,
  MouseInputCancelReason
} from '#egret-mouse-input';
export { createBitmapButton } from '#egret-mouse-input';
export type { BitmapButton, BitmapButtonOptions, BitmapButtonState } from '#egret-mouse-input';
