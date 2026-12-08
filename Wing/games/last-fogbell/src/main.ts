import {bindTuning} from './sim/catalog.ts';
import { wingPlay3d } from '@egret/wing/runtime';
import {voyageOutcome} from './autoplay.ts';
import { loadData } from './data.ts';
import { checkpoint } from './persistence.ts';
import { registerMission } from './scenes/mission.ts';
import { registerScreens } from './scenes/screens.ts';
import { installSounds } from './sound.ts';
import { createState,report,state } from './state.ts';
import { W, H } from './stage.ts';

import { ticketTheme } from './scenes/theme.ts';
import { useLanguage } from './scenes/paper.ts';

import { styleShellViews,fitShellButtons } from './scenes/shell.ts';

let initialized = false;
let shellPending=false;
let resumeTitle:()=>void;

await wingPlay3d({
  width: W, height: H, uiScale: { min: .9 }, background: 0x10252b,
  pauseButton: { x: 914, y: 44 },
  async setup(game, wing) {
    if (!initialized) {
      bindTuning(wing);
      loadData(wing);
      Object.assign(state,createState());
      wing.progress.configure({ version: 1 });
      initialized = true;
    }
    useLanguage(wing.language);
    installSounds(game);
    wing.ui.theme(ticketTheme);
    styleShellViews(game);
    shellPending=true;
    wing.pause.items([{ text: wing.text('saveExit'), leave: true, tap() {
      if (!checkpoint(wing)) {
        wing.ui.toast(wing.text('saveFailed'));
        return;
      }
      wing.pause.close();
      void wing.scenes.goto('title');
    } }]);
    resumeTitle=registerScreens(wing);
    registerMission(wing);
    await wing.scenes.start('title', game);
  },
  update(seconds, game, wing) {
    if(shellPending){fitShellButtons(game,wing,resumeTitle);shellPending=false;}
    wing.scenes.step(seconds, game);
    const voyage = voyageOutcome(state);
    wing.state({ phase:!state.active && state.outcome!=='playing' && wing.scenes.current!=='title'?'results':wing.scenes.current, scene: wing.scenes.current, ...report(),outcome:wing.autoplay?voyage:state.outcome,shiftOutcome:state.outcome,voyageOutcome:voyage });
  }
});
