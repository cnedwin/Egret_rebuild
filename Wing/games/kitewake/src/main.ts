import { wingPlay3d } from '@egret/wing/runtime';
import { readRacePackage } from './data.ts';
import { W, H } from './stage.ts';
import { initialize, session, getStats, reportChampionship } from './session.ts';
import { reportRace } from './state.ts';
import { autoplay } from './autoplay.ts';
import { registerRoad } from './scenes/road.ts';
import { registerScreens, applyRaceTheme } from './scenes/screens.ts';
import { configureAudio } from './audio.ts';
import { arrangeScreen, pauseAt } from './screen.ts';

let initialized = false;
await wingPlay3d({
  // The stage covers the whole window, a long phone's too. The road keeps the proportions it was designed in.
  width: W, height: H, fit: 'expand', background: 0x172e38, pauseButton: pauseAt,
  arrange: arrangeScreen,
  async setup(game, wing) {
    if (!initialized) { initialize(wing,await readRacePackage()); initialized = true; }
    // A tablet is squarer than the design: it sees the same width of road, and more above and below.
    game.camera.keepWidthBelow = W / H;
    applyRaceTheme(wing);
    configureAudio(game);
    registerScreens(wing);
    registerRoad(wing);
    await wing.scenes.start('title', game);
  },
  update(dt, game, wing) {
    wing.scenes.step(dt, game);
    autoplay(dt, game, wing);
    const scene = wing.scenes.current;
    const state = reportRace(session.race);
    if (scene === 'garage' || scene === 'title') state.gridMassKg = getStats(session.data,session.loadout).mass;
    wing.state({scene, ...state, ...reportChampionship(scene)});
  }
});
