import { findMatches, legalMoves, type Move } from './board.ts';
import { cardOf, type Card } from './data.ts';
import { canPlay, forecastCast, previewCard, targetOptions, type CardPreview } from './rules.ts';
import { random, state, type Side } from './state.ts';

export type Action = {type: 'swap'; a: number; b: number}
  | {type: 'play'; index: number; targets?: number[]}
  | {type: 'end'};

function rankedPick<T>(items: T[], allowMistake: boolean): T {
  return items.length > 1 && allowMistake && random('policy') < .125 ? items[1] : items[0];
}

/** Among the visible rewards, prefer the school least represented in this deck. */
export function chooseReward(): string {
  const counts = [0, 0, 0, 0, 0];
  for (const id of state.player.deck) {
    const card = cardOf(id);
    if (card) counts[card.elem]++;
  }
  const ranked = state.rewardOptions.slice().sort((a, b) =>
    counts[cardOf(a)!.elem] - counts[cardOf(b)!.elem]);
  return ranked.length ? rankedPick(ranked, true) : '';
}

export function forecastIntent(): { id:string; preview:CardPreview }[] {
  let actor=state.foe, target=state.player;
  // At handoff, the smith's old ward/chill expire and growth restores health.
  if(state.active==='player') actor={...actor,block:0,chill:0,hp:Math.min(actor.maxHp, actor.hp+actor.growth)};
  const result:{id:string;preview:CardPreview}[]=[];
  for(const id of state.intent){
    const card=cardOf(id);
    if(!card) continue;
    const next=forecastCast(card,actor,target,'foe');
    result.push({id,preview:next.preview});
    actor=next.actor;
    target=next.target;
  }
  return result;
}

/** Compact only the beads already visible. Every unseen refill is a different blank. */
function visibleCascade(board:number[],clear:number[]):boolean {
  if (!clear.length) return false;
  const removed=new Set(clear);
  const after=board.map((_,index)=>-1-index);
  for(let col=0;col<8;col++){
    let write=56+col;
    for(let cell=56+col;cell>=0;cell-=8){
      if(!removed.has(cell)){after[write]=board[cell];write-=8;}
    }
  }
  return findMatches(after).length>0;
}

/** Evaluate only the first visible clear. Refills and future cards stay unknown. */
function chooseTargets(index: number): number[] {
  let best: number[] = [];
  let bestCount = -1;
  const actor=state[state.active];
  const canLink=actor.castsLeft>1 && actor.hand.some(id=>cardOf(id)?.tag==='ember');
  for (const targets of targetOptions(index)) {
    const preview = state.board.slice();
    for (const cell of targets) preview[cell] = 3;
    const clear=findMatches(preview);
    const count = clear.length + (canLink && visibleCascade(preview,clear) ? 5 : 0);
    if (count > bestCount) {
      best = targets;
      bestCount = count;
    }
  }
  return best;
}

function value(card: Card, index: number, preview:CardPreview, exposure:number, nextHit:number): number {
  const hit = preview.damage;
  if (hit >= state.foe.hp) return 100 + hit;
  const prevented = Math.min(exposure, card.block + card.chill);
  const defense = prevented + (card.counter && prevented ? card.counter : 0);
  // Prioritize a ward that can cover the announced strike on its own.
  // A small extra ward on top of an existing chill should not interrupt a ready bond.
  if (nextHit && card.block >= nextHit + state.player.chill) return 70 + defense + hit;
  if (state.player.hp <= exposure && prevented) return 65 + defense;
  const layers = Math.min(card.growth, 3 - state.player.growth);
  const recovery = Math.min(card.heal, state.player.maxHp - state.player.hp);
  // An early growth layer can heal and strengthen several later wood attacks.
  const growth = layers * 3;
  const paidNow = state.player.tempHand[index] ? .4 : 0;
  // A setup has value only when a second real card in this hand can follow it.
  let followUp=0;
  if(state.player.castsLeft>1 && (card.tag==='shield' || card.tag==='tide')){
    const {actor,target}=forecastCast(card,state.player,state.foe,'player');
    state.player.hand.forEach((id,i)=>{
      const follow=cardOf(id);
      if(i===index || !follow || !(follow.tag==='sword' || follow.tag==='ember')) return;
      const next=forecastCast(follow,actor,target,'player').preview;
      if(!next.missing && (next.sameOrigin || next.chain)){
        const standalone=previewCard(i)!;
        followUp=Math.max(followUp,next.damage-standalone.damage + standalone.cost-next.cost);
      }
    });
  }
  if (preview.sameOrigin || preview.chain || followUp>0) return 32 + hit + defense + followUp;
  if (state.turn <= 2 && layers > 0) return 20 + growth + hit;
  return hit + defense + growth + recovery + paidNow;
}

function clearedColors(move: Move): number[] {
  const colors = [0,0,0,0,0];
  for (const i of move.cleared) {
    const source = i === move.a ? move.b : i === move.b ? move.a : i;
    colors[state.board[source]]++;
  }
  return colors;
}

export function chooseAction(side: Side): Action {
  if (state.active !== side || state.outcome !== 'playing') return {type:'end'};
  const who = state[side];
  const player = side === 'player';
  if (!who.castsLeft || (!player && !state.intent.length)) return {type:'end'};
  const incoming = player ? forecastIntent().flatMap(e => e.preview.hits).filter(n => n > 0) : [];
  const exposure = incoming.reduce((sum, n) => sum + n, 0);
  const wanted = (player ? who.hand : state.intent).map((id,i)=>{
    const index=player ? i : who.hand.findIndex((held,j)=>held===id && !who.tempHand[j]);
    const card=cardOf(id)!;
    const preview=previewCard(index)!;
    return {index,card,preview,score:player ? value(card,index,preview,exposure,incoming[0] ?? 0) : 0};
  });
  if(player) wanted.sort((a,b)=>b.score-a.score);
  const payable = wanted.filter(entry => canPlay(entry.index));
  const seekCascade=player && !who.cascaded && who.hand.some(id=>cardOf(id)?.tag==='ember')
    && (who.turnTag==='tide' || (who.castsLeft>1 && who.hand.some(id=>cardOf(id)?.tag==='tide')));
  const moves = who.swapsLeft ? legalMoves(state.board).map(move => {
    let cascade=false;
    if(seekCascade){
      const board=state.board.slice();
      [board[move.a],board[move.b]]=[board[move.b],board[move.a]];
      cascade=visibleCascade(board,move.cleared);
    }
    return {move,colors:clearedColors(move),cascade};
  }) : [];
  // If a visible match funds the best card this turn, consider making it before settling for a weaker card.
  const desired = wanted.find(({preview}) => preview.missing>0)?.card;
  const preferred = wanted[0];
  const canFundPreferred = player && who.castsLeft > 0 && preferred && !canPlay(preferred.index)
    && moves.some(({colors}) => colors[preferred.card.elem] > 0 &&
      colors[preferred.card.elem] >= preferred.preview.missing);
  // A payable flame can wait for a guaranteed cascade while the tide seal is still open.
  if(who.turnTag==='tide' && payable[0]?.card.tag==='ember' && payable[0].preview.damage<state.foe.hp){
    const link=moves.find(m=>m.cascade);
    if(link) return {type:'swap',a:link.move.a,b:link.move.b};
  }
  if (payable.length && !canFundPreferred) {
    const {index,card} = rankedPick(payable,player);
    return card.targets ? {type:'play',index,targets:chooseTargets(index)} : {type:'play',index};
  }
  if (!moves.length) return {type:'end'};
  moves.sort((a,b) => (desired ? b.colors[desired.elem] - a.colors[desired.elem] : 0)
    || Number(b.cascade)-Number(a.cascade)
    || b.move.cleared.length - a.move.cleared.length || a.move.a - b.move.a || a.move.b - b.move.b);
  const {a,b} = rankedPick(moves,player).move;
  return {type:'swap',a,b};
}
