import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { advance, desk, go, playLevel } from './scenes/screens.ts';
import { paintingUnveiled } from './scenes/folio.ts';
import { currentLevel, state } from './state.ts';
import { solve } from './rules.ts';
import type { Action } from './rules.ts';
import { demonstrationTurn } from './demo-timing.ts';

let wait = 0;
let shownScene = '';
let practice = 0;
let inspectedMap = false;
let selectedTray = false;
let stonePractice = 0;
let hintLesson = 0;
const opticalStops=new Set(['first','mix','portal','final']);


/** Run the routine develop-and-file sequence as a short time lapse. The
 * featured plates retain their individual wavefronts at demonstration speed. */
export function presentationSeconds(dt:number,wing:WingContext):number {
  if(!wing.autoplay || !state.won) return dt;
  return opticalStops.has(currentLevel().demo) ? dt : Math.min(dt*12,1.25);
}

// The Wing studio simulator pauses the game clock while its video choices are
// on screen. Use those same preview controls for the skip and completion takes.
function studioVideoAvailable():boolean {
  if(typeof window==='undefined' || !/\/stage\.html$/.test(window.location.pathname)) return false;
  return !('__WING_INLINE_BOOT__' in window && window['__WING_INLINE_BOOT__'])
    && !('__WING_WEAPP_REWARDED_AD__' in window && window['__WING_WEAPP_REWARDED_AD__']);
}

function chooseStudioVideo(button:'skip'|'reward') {
  const current=desk;
  current.watchHint();
  const preview=document.querySelector<HTMLButtonElement>(`button[data-testid="btn-sim-ad-${button}"]`);
  if(preview) window.setTimeout(()=>{
    if(preview.isConnected && current===desk && current.hintPhase()==='video') preview.click();
  },button==='skip' ? 110 : 160);
}

/** Follows the same cell taps, confirmation and move entry points as a player. */
export function autoplay(dt: number, game: PlayGame, wing: WingContext) {
  if (!wing.autoplay || wing.pause.paused) return;
  const scene=wing.scenes.current ?? '';
  const level=currentLevel();
  // Leave time to follow each new optical behavior in both directions.
  const opticsLesson=opticalStops.has(level.demo);
  const mark=scene + '/' + state.current;
  if (mark !== shownScene) {
    shownScene=mark;
    wait=opticsLesson ? .55 : .08;
    selectedTray=false;
  }
  game.timeScale=scene==='end' ? 1 : opticsLesson && (scene==='title' || scene==='level') ? (state.won ? 3.5 : 5) : 12;
  wait-=dt;
  if (wait>0) return;
  if (scene==='end') return;
  if (scene==='chapter') {
    if(paintingUnveiled) advance(wing);
    return;
  }
  wait=opticsLesson ? .40 : .03;
  if (scene==='result') {
    if (!inspectedMap && state.current===0) { inspectedMap=true;go(wing,'map'); }
    else advance(wing);
    return;
  }
  if(scene==='map') {
    if(state.current+1<state.levels.length) playLevel(wing,state.current+1);
    else go(wing,'end');
    return;
  }
  if(!desk || state.won) return;
  if(level.demo==='undo' && practice<5) {
    switch(practice++) {
      case 0: desk.cell(state.board[1].cell);wait=1.55;break;
      case 1: desk.rewind();wait=.45;break;
      case 2: desk.cell(state.board[0].cell);wait=.75;break;
      case 3: desk.reset();wait=.65;break;
      case 4: desk.reset();break;
    }
    return;
  }
  if(level.demo==='hint' && hintLesson<6 && studioVideoAvailable()) {
    switch(hintLesson++) {
      case 0: desk.hint();wait=.36;return;
      case 1: chooseStudioVideo('skip');wait=.22;return;
      case 2: desk.hint();wait=.36;return;
      case 3: chooseStudioVideo('reward');wait=.20;return;
      case 4: wait=4.8;return;
    }
  }
  const path=state.hintAction ? [state.hintAction] : solve(level,state.board);
  if(!path?.length) return;
  takeAction(demonstrationTurn(level.demo,state.board,path));
}

function takeAction(action:Action) {
  const piece=state.board[action.piece];
  if(action.kind==='push') {
    // On the bent rail a player can test the first shove, undo it and inspect
    // the beam before committing to the route.
    if(currentLevel().demo==='stone' && stonePractice===1) {
      desk.rewind();
      stonePractice++;
    } else {
      desk.pushStone(piece.cell,action.to!);
      if(currentLevel().demo==='stone' && stonePractice===0) stonePractice++;
    }
  } else if(action.kind==='rotate') desk.cell(piece.cell);
  else if(piece.cell===-1) {
    if(!selectedTray) {desk.tray(action.piece);selectedTray=true;}
    else {desk.cell(action.to!);selectedTray=false;}
  } else desk.movePiece(piece.cell,action.to!);
}
