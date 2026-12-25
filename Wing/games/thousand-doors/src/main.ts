import { wingPlay } from '@egret/wing/runtime';
import { W, H } from './stage.ts';
import { content, loadData } from './data.ts';
import { bindStreet } from './workshop.ts';
import { report, state } from './state.ts';
import { registerLevel } from './scenes/level.ts';
import { registerScreens } from './scenes/screens.ts';
import { warmPrints } from './scenes/prints.ts';
import { arrangeScreen, clearPlaces } from './scenes/screen-fit.ts';
import { fitWingDialogs } from './scenes/shell.ts';
import { theme } from './scenes/street.ts';
import { setupAudio, stepAudio, localizeCredits } from './audio.ts';
import { initializeSession } from './persistence.ts';
import { autoplay } from './autoplay.ts';
import { reading } from './scenes/reading.ts';

let initialized=false;
let paintedLanguage='';
await wingPlay({
  width:W,height:H,background:0x0a1120,pauseButton:{x:416,y:47},semantics:reading,
  // The street reaches to every edge of the screen, and a phone that is held sideways shows it a quarter turned.
  fit:'expand',orientation:'portrait',wholeWindow:true,arrange:arrangeScreen,
  async setup(game,wing) {
    clearPlaces();
    await loadData(wing);
    if(!initialized) {
      // The counter's and the stall's pictures load once the title's own have had the network to themselves.
      const cabinet=[...Object.values(content.heroes),...Object.values(content.arenas),...Object.values(content.permanentUpgrades)];
      game.after(1.5,()=>warmPrints(game,wing,['bg-workshop','ui-slip',...cabinet.map(row=>row.slot)]));
    }
    if(!initialized) { initializeSession(wing);initialized=true; }
    else bindStreet(state.activeHero,state.activeArena);
    wing.theme({panel:theme.palette.surface,onPanel:theme.palette.onSurface,accent:theme.palette.primary,onAccent:theme.palette.onPrimary});
    wing.ui.theme(theme);
    fitWingDialogs(game,wing);
    localizeCredits(wing);
    setupAudio(game,wing);
    registerLevel(wing);
    registerScreens(wing);
    paintedLanguage=wing.language;
    game.canvas.setAttribute?.('aria-label',wing.text('title'));
    await wing.scenes.start('title',game);
  },
  update(seconds,game,wing) {
    // A storefront or accessibility setting can change language outside the
    // settings dialog. Rebuild the current print, including its static labels,
    // from the same run state. A bound pair has already committed its receipt.
    const here=wing.scenes.current;
    if(here && paintedLanguage!==wing.language) {
      paintedLanguage=wing.language;
      game.canvas.setAttribute?.('aria-label',wing.text('title'));
      localizeCredits(wing);
      const woven=here==='fusion' && state.phase!=='fusion' && state.phase!=='draft' && state.pendingIgnitionIds.length;
      void wing.scenes.goto(woven?'level':here);
      return;
    }
    wing.scenes.step(seconds,game);
    autoplay(seconds,game,wing);
    stepAudio(game,seconds);
    wing.state({scene:wing.scenes.current,...report()});
  }
});
