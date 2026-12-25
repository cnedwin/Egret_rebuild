import { wingPlay3d } from '@egret/wing/runtime';
import { createBrowserAudio } from '@egret/3d';
import { prepareAudio } from './audio.ts';
import { loadData } from './data.ts';
import { arrangeScreen,phoneTheme,stageScale } from './presentation.ts';
import { fitWingMenus } from './shellLayout.ts';
import { preloadCostumes } from './rig.ts';
import { registerArena } from './scenes/arena.ts';
import { registerScreens } from './scenes/screens.ts';
import { report,reset,SAVE_VERSION } from './state.ts';
import { H,W } from './stage.ts';

let initialized=false;
let language='';
await wingPlay3d({
  width:W,height:H,background:0x182a34,pauseButton:{x:910,y:48},
  // The lake and its pages reach to every edge of the window. The design keeps its size and stays in the middle, and
  // the meters, the stick and the keys move out to the edges of the clear part of the screen.
  fit: 'expand',
  arrange:arrangeScreen,
  async setup(game,wing) {
    if(!initialized){
      loadData(wing);
      reset();
      wing.progress.configure({version:SAVE_VERSION});
      initialized=true;
    }
    language=wing.language;
    wing.ui.theme(phoneTheme(stageScale(game)));
    fitWingMenus(game,wing);
    prepareAudio(game,wing,createBrowserAudio);
    await preloadCostumes([wing.asset('traveller-skin'),wing.asset('keeper-skin')]);
    registerScreens(wing);
    registerArena(wing);
    await wing.scenes.start('title',game);
  },
  update(dt,game,wing) {
    if(language!==wing.language && !wing.pause.paused && wing.scenes.current){
      language=wing.language;
      void wing.scenes.goto(wing.scenes.current);
      return;
    }
    wing.scenes.step(dt,game);
    const current=wing.scenes.current,values=report();
    // 落刀或落败后仍有收势镜头，待真正到达结算页再向试玩报告本章结束。
    const phase=current==='end'?(values.outcome==='playing'?'journey':'results'):current;
    wing.state({scene:current,...values,phase,outcome:current==='arena'?'playing':values.outcome});
  }
});
