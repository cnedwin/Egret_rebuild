// SPDX-License-Identifier: Apache-2.0
// Host seam for declarative game views: no canvas, document or platform dependencies.
import type { DisplayObject, Graphics, Sprite } from '@egret/runtime';
import type { Engine } from '../core/Engine.js';
import type { PointerInput } from '../input.js';
import type { ViewRect } from './gameView.js';
import type { PlayTapActivation } from './gameViewActivation.js';

export interface GameViewTextOptions {
  readonly x?: number;
  readonly y?: number;
  readonly size?: number;
  readonly color?: number;
  readonly align?: 'left' | 'center' | 'right';
  readonly bold?: boolean;
  readonly fontFamily?: string;
  readonly fontWeight?: number;
  readonly italic?: boolean;
  readonly layer?: 'ui' | 'world' | Sprite;
  readonly baseline?: 'top' | 'middle';
  readonly locale?: string;
  readonly retainLastText?: boolean;
}
export interface GameViewText extends Sprite {
  get text(): string;
  set text(value: string | number);
  color: number;
  size: number;
  readonly ready: Promise<void>;
}
export interface GameViewImageOptions {
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  readonly smooth?: boolean;
  readonly layer?: 'ui' | 'world' | Sprite;
}
export interface GameViewHost {
  readonly engine: Engine;
  readonly ui: Sprite;
  readonly screen: ViewRect;
  readonly safe: ViewRect;
  readonly orientation: 'portrait' | 'landscape';
  readonly paused: boolean;
  readonly surface: {
    readonly screen: { readonly width: number; readonly height: number; readonly scale: number };
    readonly stage: DisplayObject;
    readonly pointer: PointerInput | undefined;
  };
  sprite(draw?: (graphics: Graphics) => void, layer?: Sprite): Sprite;
  remove(node: DisplayObject): void;
  text(words: string | number, options?: GameViewTextOptions): GameViewText;
  image(url: string, options?: GameViewImageOptions): Promise<Sprite>;
  onTap(
    node: DisplayObject,
    callback: (activation: PlayTapActivation) => void,
    options?: { readonly name?: string }
  ): void;
}
export interface GameViewKeySample {
  readonly code: string;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly repeat: boolean;
}

/** Native editing adapters own platform projection and cancellation. */
export interface GameViewTextInputRequest extends ViewRect {
  readonly value?: string;
  readonly multiline?: boolean;
  readonly password?: boolean;
  readonly maxLength?: number;
  readonly placeholder?: string;
  readonly placeholderColor?: number;
  readonly label?: string;
  readonly locale?: string;
  readonly inputMode?: 'text' | 'numeric' | 'decimal' | 'tel' | 'email' | 'url' | 'search' | 'none';
  readonly enterKeyHint?: 'enter' | 'done' | 'go' | 'next' | 'previous' | 'search' | 'send';
  readonly fontFamily?: string;
  readonly fontSize?: number;
  readonly fontWeight?: number | 'normal' | 'bold';
  readonly lineHeight?: number;
  readonly color?: number;
  readonly backgroundColor?: number;
  readonly textAlign?: 'left' | 'center' | 'right';
  readonly padding?: number;
  readonly select?: 'all' | 'end';
  readonly blur?: 'commit' | 'cancel';
  readonly onChange?: (change: { readonly value: string; readonly composing: boolean }) => void;
  readonly onCommit?: (value: string) => void;
  readonly onCancel?: () => void;
}
export interface GameViewEditor {
  open(request: GameViewTextInputRequest): void;
  cancel(): void;
  move(rectangle: ViewRect): void;
  resize(width: number, height: number): void;
  dispose(): void;
}
