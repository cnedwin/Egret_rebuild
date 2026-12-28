// What a frame goes without when it holds more than the engine draws. A canvas and its effects may take 64 MiB in one
// frame. One that takes more is not drawn: the picture before it stays on the screen while the game goes on behind it. An
// effect takes two pictures more, as large as the thing that has it, and the canvas grows with the window. So what is blurred
// all over the stage may be drawn in one window, and stand still in the next.
import type { DisplayObject, DisplayObjectContainer, PlayGame } from '@egret/2d';

/** What goes first: the effects on much of the stage. Masks go after them, as more is seen without a mask than before. */
const STEPS = [
  { share: 0.4, masks: false },
  { share: 0.4, masks: true },
  { share: 0.1, masks: true },
  { share: 0, masks: true }
] as const;
type Step = (typeof STEPS)[number];

let playing: PlayGame | undefined,
  /** How many frames the engine has not drawn. */
  refused = 0,
  /** The step that the frames are drawn at now: all is drawn at -1, and past the last one nothing helps. */
  at = -1,
  /** The step that was enough before a frame was tried with everything again. */
  enough = 0,
  /** After how many frames one is tried so, and how many of them are left. After each that is not drawn it is twice as many. */
  pause = 60,
  left = 60;

/** Has the frames of a game looked after. `openUi` begins it, once. */
export function watchFrames(game: PlayGame): void {
  playing = game;
  refused = game.browser.getFrameUsage().refusedFrames;
  at = -1;
}

/**
 * The `beforeRender` of `main.ts`. After a frame that was not drawn, the next ones are drawn without their largest effects
 * for as long as there are any. Everything has its effect again before the game goes on.
 */
export function spareFrame(): void {
  const putBack = leaveOut();
  if (putBack) queueMicrotask(putBack);
}
/** Draws a frame outside of the loop of the game in the same way. */
export function sparing<Drawn>(draw: () => Drawn): Drawn {
  const putBack = leaveOut();
  try {
    return draw();
  } finally {
    putBack?.();
  }
}

function leaveOut(): (() => void) | undefined {
  if (playing === undefined) return undefined;
  const { stage, frame, getFrameUsage } = playing.browser,
    { refusedFrames } = getFrameUsage(),
    isRefused = refusedFrames > refused;
  refused = refusedFrames;
  if (isRefused) at = at < 0 ? enough : at < STEPS.length ? at + 1 : 0;
  else if (at < 0 || at === STEPS.length) {
    // All of it was drawn.
    at = -1;
    enough = 0;
    left = pause = 60;
  } else if (--left <= 0) {
    // What was too much may have gone, while something else of that size is still there.
    enough = at;
    at = -1;
    left = pause = Math.min(2 * pause, 480);
  }
  while (at >= 0 && at < STEPS.length) {
    const putBack = strip(stage, frame, STEPS[at]!);
    if (putBack) return putBack;
    // Nothing of that size is there: more has to go, or all fits again.
    at = isRefused ? at + 1 : -1;
  }
  return undefined;
}

/**
 * Draws a photograph, which hangs on `photo`: with everything, or without its largest effects where that is too much, but
 * never without the one of `photo` itself. One that `mayShrink` is not tried without them, as with fewer pixels all of it
 * fits. It is no frame of the game, and those go on as they were.
 */
export function sparingPhoto<Drawn>(photo: DisplayObject, mayShrink: boolean, draw: () => Drawn | undefined): Drawn | 'too much' | undefined {
  if (playing === undefined) return draw();
  const { stage, frame, getFrameUsage } = playing.browser,
    count = (): number => getFrameUsage().refusedFrames,
    first = count();
  try {
    for (const step of [undefined, ...STEPS]) {
      const putBack = step && strip(stage, frame, step, photo),
        before = count();
      // Nothing of that size is there.
      if (step && !putBack) continue;
      try {
        const drawn = draw();
        if (count() === before) return drawn;
      } finally {
        putBack?.();
      }
      if (mayShrink) break;
    }
    return 'too much';
  } finally {
    refused += count() - first;
  }
}

/** Takes the effects of a step off, and gives the way to put them back, or nothing when there are none. */
function strip(stage: DisplayObjectContainer, size: Size, { share, masks }: Step, kept?: DisplayObject): (() => void) | undefined {
  const found: DisplayObject[] = [];
  const look = (node: DisplayObject): void => {
    if (!node.visible || node.alpha <= 0) return;
    const { renderEffect: effect, filters } = node,
      isMasked = effect?.shapeMask !== undefined || effect?.alphaMask !== undefined;
    if ((effect !== undefined || filters !== null) && (masks || !isMasked) && node !== kept && shareOf(node, size) >= share) found.push(node);
    const { numChildren = 0 } = node as Partial<DisplayObjectContainer>;
    for (let i = 0; i < numChildren; i++) look((node as DisplayObjectContainer).getChildAt(i));
  };
  look(stage);
  if (!found.length) return undefined;
  const back = found.map(node => {
    const { renderEffect: effect, filters } = node,
      mask = effect?.shapeMask,
      isShown = mask?.visible;
    node.renderEffect = undefined;
    if (filters !== null) node.filters = null;
    // What masks nothing is drawn itself.
    if (mask) mask.visible = false;
    return () => {
      if (mask && !mask.isDisposed) mask.visible = isShown!;
      if (node.isDisposed) return;
      node.renderEffect = effect;
      if (filters !== null) node.filters = filters;
    };
  });
  return () => back.forEach(one => one());
}

interface Size {
  readonly width: number;
  readonly height: number;
}
/** How much of the stage a node takes, from 0 to 1. */
function shareOf(node: DisplayObject, { width, height }: Size): number {
  try {
    const { x, y, width: w, height: h } = node.getBounds(),
      corners = [node.localToGlobal(x, y), node.localToGlobal(x + w, y), node.localToGlobal(x, y + h), node.localToGlobal(x + w, y + h)],
      reach = (places: readonly number[], most: number): number => Math.max(0, Math.min(most, Math.max(...places)) - Math.max(0, Math.min(...places)));
    return (reach(corners.map(one => one.x), width) * reach(corners.map(one => one.y), height)) / (width * height);
  } catch {
    // It holds more than is counted at once.
    return 1;
  }
}
