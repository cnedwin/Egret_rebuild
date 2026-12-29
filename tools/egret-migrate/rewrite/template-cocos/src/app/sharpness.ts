/**
 * How many pixels the game draws for a unit of its stage: as many as the original, whose canvas has a pixel for each one of
 * the window, and no more than two for one of the page. So letters and pictures lie on the same pixels as there.
 *
 * The engine settles that once, as the game begins, where Cocos did it anew for every size of the window. In the hand it
 * goes by the way round that the game is made for, however it is held at first. A window on a desk that is made larger shows
 * the same pixels larger, until the page is loaded anew. A canvas of more than 16.7 million pixels ends the game.
 */
import { STAGE } from '../stage.ts';

interface Size {
  readonly width: number;
  readonly height: number;
}
interface Stage extends Size {
  readonly fit: string;
  readonly orientation?: string;
}
/** The page, and the device that shows it. */
export interface Place {
  readonly window: Size;
  readonly screen: Size;
  /** The screen's pixels in one of the page. */
  readonly ratio: number;
  /** Whether it is held in the hand: a phone or a tablet. */
  readonly isHeld: boolean;
}

/** The most that a canvas may have without the end of the game, less what is lost by rounding up. */
const LAST_PIXELS = 16.5e6,
  /** The longest phones. A browser on a desk shows a page in their shape too. */
  LONG = { width: 9, height: 21 },
  turned = ({ width, height }: Size): Size => ({ width: height, height: width }),
  lies = ({ width, height }: Size): boolean => width > height;

/** What a window shows of the stage. */
interface Seen extends Size {
  /** How many of the window's pixels a unit of it has. */
  readonly scale: number;
  /** Whether it lies on its side there. */
  readonly isTurned: boolean;
}
/**
 * What a window of this size shows. One of the other shape than the game is made for has the game on its side in the hand,
 * and on a desk no more of it than the design.
 */
export function seenIn({ width: w, height: h }: Size, isHeld: boolean, { width, height, fit, orientation }: Stage): Seen {
  const isWrong = orientation === 'portrait' ? w > h : orientation === 'landscape' && h > w,
    isTurned = isWrong && isHeld,
    [across, down] = isTurned
      ? [h, w]
      : isWrong
        ? [Math.min(w, (h * width) / height), Math.min(h, (w * height) / width)]
        : [w, h],
    [x, y] = [across / width, down / height],
    scale = fit === 'fixedWidth' ? x : fit === 'fixedHeight' ? y : fit === 'fixedWide' ? Math.max(x, y) : Math.min(x, y);
  return { width: across / scale, height: down / scale, scale, isTurned };
}

/** As many as the window has where the game is played, or as many as fit in every shape that it may take. */
export function sharpnessIn({ window, screen, ratio, isHeld }: Place, stage: Stage): number {
  const isPlayed = (shape: Size): boolean => lies(shape) === lies(stage),
    // Held the other way round, the page has the bars of its browser above it. Once it is turned they are gone, or beside it.
    played = !isHeld || isPlayed(window) ? [window] : [turned(window), isPlayed(screen) ? screen : turned(screen)],
    shapes = isHeld ? [window, turned(window), screen, turned(screen)] : [window, LONG, turned(LONG)];
  return Math.min(
    Math.max(...played.map(shape => seenIn(shape, isHeld, stage).scale)) * Math.min(ratio, 2),
    ...shapes.map(shape => {
      const { width, height } = seenIn(shape, isHeld, stage);
      return Math.sqrt(LAST_PIXELS / (width * height));
    })
  );
}

/** Whether the page is on a phone or a tablet, as the engine has it. */
export const isInHand = (): boolean => matchMedia('(pointer: coarse)').matches;

let settled: number | 'screen' | undefined;
/** The `pixelRatio` of the game, which stays as it was when the page was opened. */
export function sharpness(): number | 'screen' {
  if (settled !== undefined) return settled;
  // An installed game and a mini game are no page: they lack some of this. The engine draws two pixels for a unit there at
  // most, and their window keeps its shape.
  const { innerWidth = 0, innerHeight = 0, devicePixelRatio, screen, matchMedia } = globalThis as Partial<typeof globalThis>;
  if (!(innerWidth > 0 && innerHeight > 0 && screen && screen.width > 0 && screen.height > 0 && matchMedia)) return (settled = 'screen');
  return (settled = sharpnessIn(
    {
      window: { width: innerWidth, height: innerHeight },
      screen: { width: screen.width, height: screen.height },
      ratio: devicePixelRatio || 1,
      isHeld: isInHand()
    },
    STAGE
  ));
}
