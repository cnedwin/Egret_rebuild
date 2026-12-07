import { inspectSwap, legalMoves } from './board.ts';
import { cardOf, tuning } from './data.ts';
import { canPlay, currentScene } from './rules.ts';
import { state } from './state.ts';
import { cardCost } from './techniques.ts';

export type OpeningGuide =
  | {type:'swap'; a:number; b:number; elem:number; opening:boolean}
  | {type:'play'; index:number; cost:number; elem:number}
  | {type:'end'};

/** Use only visible beads and cards. Consulting the guide never samples a refill or advances the AI. */
export function openingGuide():OpeningGuide|null {
  if(state.stageIndex!==0 || state.energySpent>0 || state.active!=='player' || currentScene()!=='battle') return null;
  const who=state.player, board=state.board;
  const spark=who.hand.indexOf('spark');
  const index=spark>=0 && canPlay(spark) ? spark : who.hand.findIndex((_,i)=>canPlay(i));
  if(index>=0){
    const card=cardOf(who.hand[index])!;
    return {type:'play',index,cost:cardCost(card,who),elem:card.elem};
  }
  if(!who.swapsLeft) return {type:'end'};
  if(state.turn===1 && !state.playerCleared && spark>=0 && who.castsLeft && board[45]===0 &&
    board[35]===0 && board[36]===0 && inspectSwap(board,45,37).includes(37)){
    return {type:'swap',a:45,b:37,elem:0,opening:true};
  }
  const wanted=who.castsLeft ? who.hand.map(id=>cardOf(id)?.elem) : [];
  const moves=legalMoves(board);
  // Point from the bead which actually enters the line, including leftward and upward moves.
  for(const elem of new Set([...wanted,0,1,2,3,4])){
    if(elem===undefined || who.energy[elem]>=tuning.energyCap) continue;
    for(const move of moves){
      if(board[move.a]===elem && move.cleared.includes(move.b))
        return {type:'swap',a:move.a,b:move.b,elem,opening:false};
      if(board[move.b]===elem && move.cleared.includes(move.a))
        return {type:'swap',a:move.b,b:move.a,elem,opening:false};
    }
  }
  return {type:'end'};
}
