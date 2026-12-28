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
 * How many seconds a frame goes on by, as the original counts them. What the engine has `given` is right up to a tenth of a
 * second, and leaves out what the game stood still for. Of a longer frame the original has all, and after more than one
 * second a single frame.
 */
export function secondsPassed(given: number, scale = 1): number {
  const now = performance.now(),
    seconds = Math.max(0, now - last) / 1000;
  last = now;
  if (given < 0.099 * scale) return given;
  return (seconds > 1 ? 1 / frameRate : seconds) * scale;
}
