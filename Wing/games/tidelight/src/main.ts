import { configurePuzzleRules } from './rules.ts';
import { rowsOf, setting, prepareContent } from './content.ts';
import { wingPlay } from '@egret/wing/runtime';
import { setupAudio } from './audio.ts';
import { bindCredits } from './credits.ts';
import { autoplay, presentationSeconds } from './autoplay.ts';
import { loadLevels } from './data.ts';
import { changingScene, registerScreens } from './scenes/screens.ts';
import { alignPrints, theme } from './scenes/chrome.ts';
import { afterFrame } from './scenes/presentation.ts';
import { H, W } from './stage.ts';
import { initialize, reportForScene } from './state.ts';

let loaded = false;

await wingPlay({
  width: W, height: H, background: 0x0b1d28, pauseButton: true, onFrameTiming:afterFrame,
  async setup(game, wing) {
    await prepareContent(wing);
    configurePuzzleRules(setting(wing,'searchLimit'),setting(wing,'twoStarSlack'));
    const firstMount=!loaded;
    if (firstMount) {
      wing.progress.configure({ version: 1, migrations: {0: data => data} });
      initialize(loadLevels(wing), wing.autoplay ? undefined : wing.progress.load('auto'));
      loaded = true;
    }
    wing.theme({ panel:theme.palette.surface, onPanel:theme.palette.onSurface,
      accent:theme.palette.primary, onAccent:theme.palette.onPrimary });
    wing.ui.theme(theme);
    bindCredits(wing);
    setupAudio(game,wing);
    registerScreens(game,wing,firstMount);
    await wing.scenes.start('title', game);
  },
  update(dt,game,wing) {
    if(changingScene()) return;
    wing.scenes.step(presentationSeconds(dt,wing),game);
    alignPrints();
    if(!changingScene()) autoplay(dt,game,wing);
    if(changingScene()) return;
    wing.state(reportForScene(wing.scenes.current, rowsOf<{id:string}>(wing,'chapters')));
  }
});
