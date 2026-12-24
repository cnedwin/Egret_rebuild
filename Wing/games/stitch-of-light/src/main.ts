import { wingPlay } from '@egret/wing/runtime';
import { prepareContent } from './content.ts';
import { content, loadData } from './data.ts';
import { report, restore } from './state.ts';
import { setupAudio } from './audio.ts';
import { driveMenus } from './menu-autoplay.ts';
import { registerLevel } from './scenes/level.ts';
import { warmStage } from './scenes/stage-world.ts';
import { prepareCurtain } from './scenes/curtain-art.ts';
import { finaleVisible, registerScreens, theme } from './scenes/screens.ts';
import { arrangeScreen, clearPlaces } from './scenes/screen-fit.ts';
import { fitShellControls } from './scenes/shell-layout.ts';
import { W, H } from './stage.ts';

let initialized = false;

await wingPlay({
  width: W, height: H, background: 0x28171d, pauseButton: true,
  // The stage reaches to every edge of the screen, and a phone that is held upright shows it a quarter turned.
  fit: 'expand', orientation: 'landscape', wholeWindow: true, arrange: arrangeScreen,
  // A phone draws two pixels a unit. A plain monitor would draw one, so there the stage takes the screen's own pixels.
  ...(globalThis.devicePixelRatio >= 2 ? {} : { pixelRatio: 'screen' as const }),
  // Let the GPU filter the large cloth texture and the joint atlas in one sample.
  webgl2Sampling:'hardware', webgl2PageBatching:'single-page',
  async setup(game, wing) {
    clearPlaces();
    fitShellControls(game);
    wing.ui.theme(theme);
    const opening = !initialized;
    if (!initialized) {
      await prepareContent(wing);
      loadData(wing);
      await Promise.all(['title-stage',...content.heroes.map(h=>h.slot)].map(id=>prepareCurtain(game,wing,id)));
      wing.progress.configure({ version: 1 });
      if (!wing.autoplay) restore(wing.progress.load('auto'));
      initialized = true;
    }
    setupAudio(game, wing);
    registerScreens(wing);
    registerLevel(wing);
    await wing.scenes.start('title', game);
    // The title is already playable while common actors, plates and the next cloth decode.
    if(opening) void Promise.allSettled([prepareCurtain(game,wing,'stage-back'),warmStage(game,wing)]);
  },
  update(seconds, game, wing) {
    wing.scenes.step(seconds, game);
    if (wing.autoplay) {
      if (wing.scenes.current !== 'level') game.timeScale = 1;
      driveMenus(seconds, wing);
    }
    const scene = wing.scenes.current, run = report();
    // A per-level win belongs on the score sheet. The production ends when its curtain is actually on screen.
    wing.state({ ...run, scene, phase: scene === 'result' || scene === 'end' ? 'results' : scene,
      outcome: scene === 'end' && finaleVisible && run.clearedLevels === content.levels.length ? 'won' : run.outcome === 'won' ? 'playing' : run.outcome });
  }
});
