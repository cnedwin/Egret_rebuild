/**
 * How many pixels the game draws for a unit of its stage. The engine settles that once, as the game begins, where Egret 5
 * did it anew for every size of the window. A stage that follows the window grows with it: when a phone is turned, when a
 * browser takes its bars away, when a window on a desk is given the shape of a phone. A canvas of more than 16.7 million
 * pixels ends the game, and from 5.6 million on no frame is drawn that has an effect on all of the stage.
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

/** The engine's own bound for a canvas that is as sharp as its screen. */
const MOST_PIXELS = 5.5e6,
  /** The most that a canvas may have without the end of the game, less what is lost by rounding up. */
  LAST_PIXELS = 16.5e6,
  /** The longest phones. A browser on a desk shows a page in their shape too. */
  LONG = { width: 9, height: 21 };

/** The stage as a window of this size shows it, and how many of the window's pixels a unit of it has. */
function stageIn({ width: w, height: h }: Size, isHeld: boolean, { width, height, fit, orientation }: Stage): Size & { readonly scale: number } {
  const isWrong = orientation === 'portrait' ? w > h : orientation === 'landscape' && h > w,
    // The other way round it lies on its side in the hand, and has the shape of the design on a desk.
    [across, down] = !isWrong ? [w, h] : isHeld ? [h, w] : [Math.min(w, (h * width) / height), Math.min(h, (w * height) / width)],
    [x, y] = [across / width, down / height],
    scale = fit === 'fixedWidth' ? x : fit === 'fixedHeight' ? y : fit === 'fixedWide' ? Math.max(x, y) : Math.min(x, y);
  return fit === 'contain' ? { width, height, scale } : { width: across / scale, height: down / scale, scale };
}

/** `'screen'`, for as many pixels as the screen has, or as many as fit in every shape that the window may take. */
export function sharpnessIn({ window, screen, ratio, isHeld }: Place, stage: Stage): number | 'screen' {
  const most = (shape: Size, pixels = MOST_PIXELS): number => {
      const { width, height } = stageIn(shape, isHeld, stage);
      return Math.sqrt(pixels / (width * height));
    },
    turned = ({ width, height }: Size): Size => ({ width: height, height: width }),
    [usual, odd] = stage.width > stage.height ? [turned(LONG), LONG] : [LONG, turned(LONG)],
    // On a desk the window may be given the other shape as well. An effect on all of it is left out then, but the game goes on.
    bound = isHeld ? Math.min(...[turned(window), screen, turned(screen)].map(one => most(one))) : Math.min(most(usual), most(odd, LAST_PIXELS)),
    // Rounded up, as Egret 5 did.
    asked = Math.ceil(stageIn(window, isHeld, stage).scale * ratio - 1e-6);
  return Math.min(asked, most(window)) <= bound ? 'screen' : bound;
}

/** The `pixelRatio` of the game. */
export function sharpness(): number | 'screen' {
  // An installed game and a mini game are no page: they lack some of this. The engine draws two pixels for a unit there at
  // most, and their window keeps its shape.
  const { innerWidth = 0, innerHeight = 0, devicePixelRatio, screen, matchMedia } = globalThis as Partial<typeof globalThis>;
  if (!(innerWidth > 0 && innerHeight > 0 && screen && screen.width > 0 && screen.height > 0 && matchMedia)) return 'screen';
  return sharpnessIn(
    {
      window: { width: innerWidth, height: innerHeight },
      screen: { width: screen.width, height: screen.height },
      ratio: devicePixelRatio || 1,
      isHeld: matchMedia('(pointer: coarse)').matches
    },
    STAGE
  );
}
