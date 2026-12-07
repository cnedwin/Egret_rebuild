import type { WingContext } from '@egret/wing/runtime';
import { menuControl } from './scenes/screens.ts';
import { state } from './state.ts';

/** The stagehand uses the same visible controls as a finger or controller. The map itself
 * enforces the unlock order and chooses which scene opens. Only active play is sped up. */
let previous: string | null = null;
let elapsed = 0;
let cue = 0;
let readProgramme = false;

export function driveMenus(seconds: number, wing: WingContext) {
  const scene = wing.scenes.current;
  if (scene !== previous) {
    previous = scene;
    elapsed = 0;
    cue = 0;
  }
  if (wing.pause.paused) return;
  elapsed += seconds;
  function press(time: number, index: number, action: Parameters<typeof menuControl>[0]) {
    if (elapsed >= time && cue === index && menuControl(action)) cue++;
  }
  if (scene === 'title') {
    press(.55, 0, 'map');
  } else if (scene === 'map') {
    if (state.outcome === 'won' && !readProgramme) press(.12, 0, 'talents');
    else if (state.outcome === 'won') {
      // Each new bill keeps the next scene highlighted. Rotate the lead using its cast button.
      press(.04, 0, 'cast');
      press(.065, 1, 'enter');
    } else {
      press(.30, 0, 'enter');
    }
  } else if (scene === 'talents' && elapsed >= .30 && !cue) {
    if (menuControl('back')) { readProgramme = true; cue++; }
  } else if (scene === 'result') {
    press(state.clearedIds.length === 1 ? .38 : .06, 0, 'forward');
  }
}
