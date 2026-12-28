/**
 * What goes on from frame to frame, in the order of the original: `update` of the classes that ask for it, then timers,
 * clips and tweens, and `lateUpdate` at last. `main.ts` steps it.
 */
import { Clips } from '../kit/clip.ts';
import { Frame } from '../kit/frame.ts';
import { Timers } from '../kit/timer.ts';
import { Tweens } from '../kit/tween.ts';
import { STAGE } from '../stage.ts';

export const timers = new Timers(),
  clips = new Clips(),
  tweens = new Tweens(),
  frame = new Frame([timers, clips, tweens]);

const { frameRate = 60 }: { readonly width: number; readonly frameRate?: number } = STAGE;
let last = performance.now();

/**
 * How many seconds have passed since the last frame, as the original counts them. A frame that takes long has all of them,
 * where the engine tells of a tenth at most. After more than one second it is a single frame that goes by.
 */
export function secondsPassed(): number {
  const now = performance.now(),
    seconds = Math.max(0, now - last) / 1000;
  last = now;
  return seconds > 1 ? 1 / frameRate : seconds;
}
