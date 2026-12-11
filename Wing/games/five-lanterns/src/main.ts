import type { PlayButton, PlayGame } from '@egret/2d';
import { wingPlay, type WingContext } from '@egret/wing/runtime';
import { autoplay } from './autoplay.ts';
import { loadData, stageAt } from './data.ts';
import { migrateSave, snapshot } from './rules.ts';
import { report, state } from './state.ts';
import { displayedBook, registerScreens } from './scenes/screens.ts';
import { arenaLightCue, registerBattle, showArrival, refreshArenaControls } from './scenes/battle.ts';
import { prepareSounds, speak, startScore, tickSound } from './sound.ts';
import { H, W, journeySlot } from './stage.ts';
import { confirmingJourney, fitMenuViews, lanternTheme } from './scenes/interface.ts';

let configured = false;
let lastArrival = '';
let arrangeShell = false;

// Wing attaches its standard buttons after scene setup. Place the front's two
// utilities in the footer; the playable title already owns Continue in its footer.
function fitShell(game: PlayGame, wing: WingContext) {
  const title=wing.scenes.current==='title';
  const buttons:PlayButton[]=[];
  for(let i=0;i<game.ui.numChildren;i++) {
    const button=game.ui.getChildAt(i) as PlayButton;
    if(!button.label) continue;
    if(title && button.y===30) buttons.push(button);
    else if(!title && button.x===418 && button.y===32) button.scaleX=button.scaleY=56/48;
  }
  if(!buttons.length) return;
  // Use the same public menu callbacks and labels in compact footer controls.
  for (const button of buttons) game.remove(button);
  refreshArenaControls();
}

await wingPlay({
  width: W, height: H, fit: 'contain', background: lanternTheme.palette.surface, pauseButton: { x: 418, y: 32 },
  async setup(game, wing) {
    loadData(wing);
    if (!configured) {
      wing.progress.configure({version: 4, migrations: {1: migrateSave, 2: migrateSave, 3: migrateSave}});
      for (const key of ['playerHp', 'energyCap', 'swapsPerTurn', 'castsPerTurn']) {
        wing.onTune(key, () => loadData(wing));
      }
      for (const tbl of ['cards', 'elements', 'bonds', 'starter', 'actors', 'foes', 'stages', 'rewards']) {
        wing.onTable(tbl, () => loadData(wing));
      }
      configured = true;
    }
    wing.ui.theme(lanternTheme);
    fitMenuViews(game);
    prepareSounds(game);
    registerScreens(wing);
    registerBattle(wing);
    wing.pause.items([{text: wing.text('saveQuit'), leave: true, tap: () => {
      if (wing.scenes.current === 'battle' || wing.scenes.current === 'reward') wing.progress.save(journeySlot(wing), snapshot());
      wing.pause.close();
      void wing.scenes.goto('title');
    }}]);
    await wing.scenes.start('title', game);
    // A quick press can fall between frames, including while a hit is stopped.
    // Open the same Wing menu as the touch button, outside the battle input lock.
    if (typeof window !== 'undefined' && !wing.autoplay) {
      const onEscape = (event:KeyboardEvent) => {
        if (event.key !== 'Escape' || event.isComposing || confirmingJourney()) return;
        if (event.repeat) {event.stopImmediatePropagation();return;}
        if (wing.pause.paused) wing.pause.close();
        else if (wing.scenes.current==='title' || game.paused || game.asking || !wing.pause.enabled || !wing.pause.open()) return;
        event.preventDefault();
        event.stopImmediatePropagation();
      };
      window.addEventListener('keydown',onEscape,true);
      game.scope.use({dispose:()=>window.removeEventListener('keydown',onEscape,true)});
    }
    arrangeShell=true;
    const scene = wing.scenes.current;
    const ending=scene==='end' ? displayedBook().outcome : 'playing';
    const track = scene==='battle' ? stageAt(state.stageIndex).music :
      scene==='reward' ? 'choice' : ending==='won' ? 'home' : ending==='lost' ? 'ash' : 'hearth';
    startScore(game,wing,track);
    const visit=state.runId+'/'+state.stageIndex;
    if (scene === 'battle' && state.turn === 1 && lastArrival !== visit) {
      lastArrival=visit;
      const stage=stageAt(state.stageIndex);
      speak(wing,stage.entryVoice);
      showArrival(wing.text(stage.entryLine));
    }
  },
  update(dt, game, wing) {
    if(arrangeShell) {fitShell(game,wing); arrangeShell=false;}
    tickSound();
    wing.scenes.step(dt, game);
    autoplay(dt, game, wing);
    const scene=wing.scenes.current;
    const book=scene==='end' ? displayedBook() : state;
    wing.state({...report(book),scene,lightCue:scene==='battle'||scene==='title'?arenaLightCue():'idle',
      outcome:scene==='end'?book.outcome:'playing'});
  }
});
