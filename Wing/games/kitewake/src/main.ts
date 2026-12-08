import { wingPlay3d } from '@egret/wing/runtime';
import { readRacePackage } from './data.ts';
import { W, H } from './stage.ts';
import { initialize, session, getStats, reportChampionship } from './session.ts';
import { reportRace } from './state.ts';
import { autoplay } from './autoplay.ts';
import { registerRoad, takeDownRace } from './scenes/road.ts';
import { registerScreens, applyRaceTheme } from './scenes/screens.ts';
import { configureAudio } from './audio.ts';
import { releaseDrivingInputs } from './controls.ts';

let initialized = false;
await wingPlay3d({
  width: W, height: H, background: 0x172e38, pauseButton: { x: 917, y: 34 },
  async setup(game, wing) {
    releaseDrivingInputs();
    takeDownRace();
    if (!initialized) { initialize(wing,await readRacePackage()); initialized = true; }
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
