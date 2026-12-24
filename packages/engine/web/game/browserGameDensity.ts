// SPDX-License-Identifier: Apache-2.0
// How many pixels a game draws for a unit of its stage: as many as the screen shows, when it asks for them, and in words.
import { planScreen } from '../screen.js';
import type { ScreenFit, ScreenSize } from '../screen.js';
import { createGameOrientation } from './browserGameOrientation.js';

/**
 * The most pixels of a canvas that is as sharp as its screen. An effect on the whole of the stage takes twelve bytes for
 * each of them, and a frame may hold 64 MiB.
 */
const MOST_PIXELS = 5.5e6;

/** Pixels for a unit of a stage of this size, where a unit covers `shown` pixels of the screen. */
function pixelsForUnit({ width, height }: ScreenSize, shown: number): number {
  // What is over a whole number only by the arithmetic does not count.
  let rows = Math.floor(Math.min(Math.ceil(shown - 1e-6), Math.sqrt(MOST_PIXELS / (width * height))) * height);
  // A canvas has whole pixels. One that the stage covers by half or less would show as a line along its edge.
  const bare = (units: number): boolean => Math.ceil(units * (rows / height)) - units * (rows / height) >= 0.5;
  while (rows > 1 && (bare(width) || bare(height))) rows--;
  return rows / height;
}

/**
 * Pixels for a unit in the picture of words. It has 0.5 to 4, whatever the canvas has: with others it is drawn larger or
 * smaller than it is.
 */
export const textDensity = (pixelRatio: number): number => Math.max(0.5, Math.min(4, pixelRatio));

/** What the canvas of a game is fitted by when it is made. */
export interface GameSharpness {
  readonly canvas: HTMLCanvasElement;
  /** The element the canvas fills. */
  readonly holder: HTMLElement;
  readonly fit: ScreenFit;
  readonly design: ScreenSize;
  /** The design in an element that is taller than it is wide, when the game has one. */
  readonly portrait: ScreenSize | undefined;
  readonly orientation: 'any' | 'portrait' | 'landscape';
  /** The size of the design in the orientation the game is made for. */
  readonly shape: ScreenSize;
  /** The screen's pixels in a pixel of the page. */
  readonly deviceRatio: number;
}
/**
 * Pixels for a stage unit, as many as it covers on the screen, rounded up as Egret 5 does, so that words and pictures
 * stay sharp where a window enlarges the stage. Undefined while the element has no size to go by.
 */
export function screenDensity(game: GameSharpness): number | undefined {
  const { canvas, holder, fit, design, portrait, orientation, shape, deviceRatio } = game,
    // Read as the canvas will be fitted.
    projected = holder.getBoundingClientRect(),
    box = { width: holder.clientWidth || projected.width, height: holder.clientHeight || projected.height };
  if (!(box.width > 0 && box.height > 0)) return undefined;
  const room = createGameOrientation(canvas, orientation, shape)?.stand(box)?.room ?? box,
    stage = planScreen({ box: room, design, fit, ...(portrait === undefined ? {} : { portrait }) });
  return pixelsForUnit(stage, stage.scale * deviceRatio);
}
