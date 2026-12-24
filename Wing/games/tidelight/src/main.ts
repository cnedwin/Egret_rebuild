import { configurePuzzleRules } from './rules.ts';
import { rowsOf, setting, prepareContent } from './content.ts';
import { createSharedMaterial2D, createTexturedGeometry2D, Mesh2D } from '@egret/2d';
import { wingPlay } from '@egret/wing/runtime';
import { setupAudio } from './audio.ts';
import { bindCredits } from './credits.ts';
import { autoplay, presentationSeconds } from './autoplay.ts';
import { loadLevels } from './data.ts';
import { changingScene, registerScreens } from './scenes/screens.ts';
import { alignPrints, theme } from './scenes/chrome.ts';
import { paintLights } from './scenes/light.ts';
import { afterFrame } from './scenes/presentation.ts';
import { arrange } from './scenes/room.ts';
import { H, W } from './stage.ts';
import { initialize, reportForScene } from './state.ts';

let loaded = false;
// A phone held sideways turns the picture, so that the board keeps its size. Beside a mouse the window shows more of the bay.
const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

await wingPlay({
  width: W, height: H, background: 0x0b1d28, pauseButton: true, onFrameTiming:afterFrame,
  // The bay fills the window, whatever its shape. The design stays the column in its middle.
  fit: 'expand', orientation: touch ? 'portrait' : 'any', wholeWindow: true, arrange,
  // A plain monitor gets as many pixels as it shows, so that words stay sharp in a large window. Finer screens have two for each unit anyway.
  ...(globalThis.devicePixelRatio >= 2 ? {} : { pixelRatio: 'screen' as const }),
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
    await paintLights(game,{createSharedMaterial2D,createTexturedGeometry2D,Mesh2D});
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
