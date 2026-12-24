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
import { standOn } from './scenes/stand.ts';
import { arrangeScene, openStand } from './scenes/arrange.ts';
import { closeWindow, softenBehind } from './scenes/depth.ts';

let configured = false;
let lastArrival = '';
let arrangeShell = false;

// Wing attaches its standard buttons after scene setup. Place the front's two
// utilities in the footer; the playable title already owns Continue in its footer.
function fitShell(game: PlayGame, wing: WingContext) {
  if(wing.scenes.current!=='title') return;
  const buttons:PlayButton[]=[];
  for(let i=0;i<game.ui.numChildren;i++) {
    const button=game.ui.getChildAt(i) as PlayButton;
    if(button.label && button.y===30) buttons.push(button);
  }
  if(!buttons.length) return;
  // Use the same public menu callbacks and labels in compact footer controls.
  for (const button of buttons) game.remove(button);
  refreshArenaControls();
}

const pauseAt = { x: 418, y: 32 };
let pauseButton: PlayButton | undefined;

// Found once a scene: from then on it is a node to move, wherever the last arrangement left it.
function findPause(game: PlayGame) {
  for(let i=0;i<game.ui.numChildren;i++) {
    const button=game.ui.getChildAt(i) as PlayButton;
    if(button.label && button.x===pauseAt.x && button.y===pauseAt.y) return button;
  }
}

// A phone on its side turns the print a quarter and keeps it whole. Beside a mouse the window is filled as it is,
// with the stage's own scenery on both sides of the column.
const held = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

await wingPlay({
  width: W, height: H, fit: 'expand', wholeWindow: true, orientation: held ? 'portrait' : 'any',
  // Beside a mouse the picture is drawn at the screen's own pixels, however large the window is.
  pixelRatio: held ? 2 : 'screen',
  background: lanternTheme.palette.surface, pauseButton: pauseAt,
  arrange(game) {
    const stand=standOn(game.screen,game.safe);
    if(!pauseButton || pauseButton.isDisposed) pauseButton=findPause(game);
    // Small enough for the status bar, with the reach of a fingertip.
    if(pauseButton) Object.assign(pauseButton,{x:424,y:stand.top+20,scaleX:.75,scaleY:.75,
      hitArea:{x:-38,y:-38,width:76,height:76}});
    arrangeScene(stand);
  },
  async setup(game, wing) {
    openStand(standOn(game.screen,game.safe));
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
        else if (!closeWindow() && (wing.scenes.current==='title' || game.paused || game.asking || !wing.pause.enabled || !wing.pause.open())) return;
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
    // A menu holds the game still. The first step after it, unless a question is open, has the scene sharp again.
    softenBehind('menu',confirmingJourney());
    tickSound();
    wing.scenes.step(dt, game);
    autoplay(dt, game, wing);
    const scene=wing.scenes.current;
    const book=scene==='end' ? displayedBook() : state;
    wing.state({...report(book),scene,lightCue:scene==='battle'||scene==='title'?arenaLightCue():'idle',
      outcome:scene==='end'?book.outcome:'playing'});
  }
});
