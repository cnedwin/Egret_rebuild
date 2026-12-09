/** 终章墨迹聚合、青线显现与结画的分段计时。 */
import type { BossKind } from './content.ts';
import type { Run } from './state.ts';

/** Cues on the presentation clock, in seconds from the final strike. */
export interface FinaleTiming {
  release: number;
  gather: number;
  inkFade: number;
  print: number;
  light: number;
  fullLight: number;
  paper: number;
  end: number;
}

/** Both manual play and autoplay run the sky sequence on presentation seconds. */
export function advanceFinale(cue: FinaleTiming, time: number, seconds: number) {
  return Math.min(cue.end, time + Math.max(0, seconds));
}

export function shouldShowFinale(run: Pick<Run, 'outcome' | 'bossFalls'>, finalBoss: BossKind) {
  return run.outcome === 'won' && run.bossFalls.some(fall => fall.kind === finalBoss);
}

function fraction(time: number, start: number, end: number) {
  return Math.max(0, Math.min(1, (time - start) / (end - start)));
}

export function smooth(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

export function finaleFrame(cue: FinaleTiming, time: number, calm: boolean) {
  return {
    camera: calm ? 0 : smooth(fraction(time, 0, cue.release)),
    released: time >= cue.release,
    flyInk: !calm && time >= cue.release && time < cue.light,
    rise: fraction(time, cue.release, cue.gather),
    join: smooth(fraction(time, cue.gather, cue.light)),
    wash: 1 - smooth(fraction(time, cue.inkFade, cue.light)),
    print: calm ? smooth(fraction(time, cue.release, cue.gather)) : smooth(fraction(time, cue.print, cue.light)),
    lit: time >= cue.light,
    light: smooth(fraction(time, cue.light, cue.fullLight)),
    canContinue: time >= cue.paper,
    paper: smooth(fraction(time, cue.paper, cue.end)),
    done: time >= cue.end
  };
}
