// SPDX-License-Identifier: Apache-2.0
// How many pixels a game draws for a unit of its stage: as many as the screen shows, when it asks for them, and in words;
// and how many whole ones its canvas has.
import { planScreen } from '../screen.js';
import type { ScreenFit, ScreenSize, ScreenUiScale } from '../screen.js';
import { createGameOrientation } from './browserGameOrientation.js';
import { sizeInside } from './browserGameScreen.js';

/**
 * The most pixels of a canvas that is as sharp as its screen. An effect on the whole of the stage takes twelve bytes for
 * each of them, and a frame may hold 64 MiB.
 */
const MOST_PIXELS = 5.5e6;

/** Pixels for a unit of a stage of this size, where a unit covers `shown` pixels of the screen. */
function pixelsForUnit({ width, height }: ScreenSize, shown: number, turned?: ScreenSize): number {
  // What is over a whole number only by the arithmetic does not count.
  let rows = Math.floor(Math.min(Math.ceil(shown - 1e-6), Math.sqrt(MOST_PIXELS / (width * height))) * height);
  // An overlay may have a much wider stage after rotation, while its host keeps its initial ratio.
  if (turned !== undefined) {
    const limit = Math.sqrt(MOST_PIXELS / (turned.width * turned.height));
    // Round both dimensions down before converting to the initial stage's whole rows.
    const across = Math.floor(turned.width * limit) / turned.width;
    const down = Math.floor(turned.height * limit) / turned.height;
    rows = Math.min(rows, Math.max(1, Math.floor(Math.min(across, down) * height)));
  }
  // A canvas has whole pixels. One that the stage covers by half or less would show as a line along its edge.
  const bare = (units: number): boolean => Math.ceil(units * (rows / height)) - units * (rows / height) >= 0.5;
  while (rows > 1 && (bare(width) || bare(height))) rows--;
  return rows / height;
}

/** A fixed stage on a canvas sized by the page. Either axis may be stretched. */
export function displayedDensity(stage: ScreenSize, box: ScreenSize, deviceRatio: number): number | undefined {
  if (
    !(box.width > 0 && box.height > 0) ||
    !Number.isSafeInteger(stage.width) ||
    !Number.isSafeInteger(stage.height) ||
    !(stage.width > 0 && stage.height > 0)
  )
    return undefined;
  const scale = Math.max(box.width / stage.width, box.height / stage.height);
  return pixelsForUnit(stage, scale * (deviceRatio > 0 && Number.isFinite(deviceRatio) ? deviceRatio : 1));
}

/**
 * Pixels for a unit in the picture of words. It has 0.5 to 4, whatever the canvas has: with others it is drawn larger or
 * smaller than it is.
 */
export const textDensity = (pixelRatio: number): number => Math.max(0.5, Math.min(4, pixelRatio));

/**
 * How much of its last pixel a stage has to cover for it to be drawn. A GPU draws those whose middle is covered, and may
 * place an edge no finer than to a sixteenth of a pixel. A hair beyond the middle is not enough: 375 units end there in
 * a page that is shown at 110 %, whose ratio is told as 1.100000023841858.
 */
const COVERED = 9 / 16;

/**
 * The frame a Host draws of a stage of this size. A canvas has whole pixels, and a Host takes the next number above what
 * the stage covers. A last column or row whose middle is not covered would keep what the frame is cleared to, a line
 * along the edge of the screen: the frame ends before it. The stage keeps its size, as does a frame without one.
 */
export function framePixels<Frame extends ScreenSize>(stage: Frame, pixelRatio: number): Frame {
  const side = (units: number): number => {
    const pixels = units * pixelRatio,
      kept = Math.max(1, Math.ceil(pixels - COVERED));
    // The Host rounds up again: this much less than a whole number of pixels is that number.
    return kept < pixels ? (kept - 1e-6) / pixelRatio : units;
  };
  const width = side(stage.width),
    height = side(stage.height);
  return width === stage.width && height === stage.height ? stage : { ...stage, width, height };
}

/** What the canvas of a game is fitted by when it is made. */
export interface GameSharpness {
  readonly canvas: HTMLCanvasElement;
  /** The element the canvas fills. */
  readonly holder: HTMLElement;
  readonly fit: ScreenFit;
  /** Bounds on the scale of an overlay's planned stage, when set. */
  readonly uiScale?: ScreenUiScale;
  readonly reserveTurn?: boolean;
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
    inside = sizeInside(holder),
    box = { width: inside.width || projected.width, height: inside.height || projected.height };
  if (!(box.width > 0 && box.height > 0)) return undefined;
  const room = createGameOrientation(canvas, orientation, shape)?.stand(box)?.room ?? box,
    layout = (box: ScreenSize) =>
      planScreen({
        box,
        design,
        fit,
        ...(portrait === undefined ? {} : { portrait }),
        ...(game.uiScale === undefined ? {} : { uiScale: game.uiScale })
      });
  const stage = layout(room);
  const turned =
    game.reserveTurn && room.width !== room.height ? layout({ width: room.height, height: room.width }) : undefined;
  return pixelsForUnit(stage, stage.scale * deviceRatio, turned);
}
