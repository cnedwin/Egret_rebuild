import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { state } from './state.ts';
import { chooseAction } from './policy.ts';
import { enterTitleBattle, isArenaBusy, performAction } from './scenes/battle.ts';
import { canPlay } from './rules.ts';
import { takeRewardExit } from './scenes/screens.ts';

let delay = .7;
let rewardTime = 0;
let opening: 'exchange'|'spark'|'earth'|'recover'|'finished'='exchange';

export function autoplay(seconds: number, game: PlayGame, wing: WingContext): void {
  const scene = wing.scenes.current;
  if (wing.autoplay) {
    if(scene==='title') opening='exchange';
    if(scene==='battle' && (state.stageIndex!==0 || state.turn!==1)) opening='finished';
    game.timeScale = scene === 'battle' && opening==='finished' ? 8 : scene === 'reward' ? 3 : 1;
  }
  if (scene === 'reward') {
    if (wing.autoplay && !wing.pause.paused) {
      rewardTime += seconds;
      if (rewardTime >= 1.8) takeRewardExit();
    }
    return;
  }
  rewardTime = 0;
  if (wing.pause.paused || (scene !== 'title' && scene !== 'battle') || isArenaBusy()) return;
  if (!wing.autoplay && (scene === 'title' || state.active === 'player')) return;
  if (state.outcome !== 'playing') return;
  delay -= seconds;
  if (delay > 0) return;
  delay = wing.autoplay ? .12 : .53;
  if(scene==='title') { enterTitleBattle(); delay=.24; return; }
  if(wing.autoplay && opening==='exchange') {
    opening='spark';
    if(!state.playerCleared && performAction(game,wing,{type:'swap',a:45,b:37})) {delay=.23;return;}
  }
  if(wing.autoplay && opening==='spark') {
    opening='earth';
    const lamp=state.player.hand.indexOf('spark');
    if(lamp>=0 && canPlay(lamp) && performAction(game,wing,{type:'play',index:lamp})) {delay=.32;return;}
  }
  if(wing.autoplay && opening==='earth') {
    opening='recover';
    const ward=state.player.hand.indexOf('rampart');
    if(ward>=0 && canPlay(ward) && performAction(game,wing,{type:'play',index:ward})) {delay=1.1;return;}
  }
  if(wing.autoplay && opening==='recover') opening='finished';
  const action = chooseAction(state.active);
  performAction(game, wing, action);
}
