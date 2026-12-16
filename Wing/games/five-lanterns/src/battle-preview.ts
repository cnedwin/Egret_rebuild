import { adjacent, findMatches, inspectSwap, legalMoves } from './board.ts';
import { cardOf, elementRules, tuning } from './data.ts';
import { cardCost } from './techniques.ts';
import type { Fighter } from './state.ts';

/** Only the first visible clear is promised. A refill can add a cascade, never a promised reward. */
export function readClear(board:number[], cells:number[], who:Pick<Fighter,'energy'|'dropPips'>, spendWater=0) {
  const energy=who.energy.slice();
  energy[3]-=spendWater;
  const gains=new Map<number,number>();
  const drops:string[]=[];
  for(const [i,cell] of cells.entries()) {
    const elem=board[cell];
    const gain=Number(energy[elem]<tuning.energyCap);
    energy[elem]+=gain;
    gains.set(elem,(gains.get(elem)??0)+gain);
    if((who.dropPips+i+1)%6===0) drops.push(elementRules[elem].dropCard);
  }
  return {board,cells,gains,drops,energy};
}

export function readSwap(board:number[], a:number, b:number, who:Fighter) {
  const cells=inspectSwap(board,a,b);
  const next=board.slice();
  [next[a],next[b]]=[next[b],next[a]];
  const clear=readClear(next,cells,who);
  const funded=who.castsLeft ? who.hand.findIndex(id=>{
    const c=cardOf(id);
    if(!c) return false;
    const cost=cardCost(c,who);
    return who.energy[c.elem]<cost && clear.energy[c.elem]>=cost;
  }) : -1;
  return {...clear,funded};
}

/** Point from the bead that enters the line. Prefer usable energy, then the larger clear. */
export function chargeMove(board:number[], who:Fighter, elem:number) {
  if(!who.swapsLeft || !who.castsLeft || who.energy[elem]>=tuning.energyCap) return null;
  let best:{a:number;b:number;gain:number;size:number}|null=null;
  for(const {a,b,cleared} of legalMoves(board)) {
    const from=board[a]===elem ? a : b;
    const to=from===a ? b : a;
    if(board[from]!==elem || !cleared.includes(to)) continue;
    const count=cleared.filter(i=>i===to || (i!==from && board[i]===elem)).length;
    const gain=Math.min(count,tuning.energyCap-who.energy[elem]);
    if(!best || gain>best.gain || (gain===best.gain && cleared.length>best.size))
      best={a:from,b:to,gain,size:cleared.length};
  }
  return best;
}

/** Rank legal water targets once on entering aim mode. Preserve reading order on ties. */
export function waterPlans(board:number[], options:number[][],
  forecast?: {actor: Pick<Fighter, 'hp'>; target: Pick<Fighter, 'hp'>}) {
  // A finishing hit still needs a legal target, but the turn ends before conversion.
  const terminal = !!forecast && (!forecast.actor.hp || !forecast.target.hp);
  return options.map(group=>{
    if (terminal) return {group, board, cells: [] as number[], terminal};
    const next=board.slice();
    for(const i of group) next[i]=3;
    return {group,board:next,cells:findMatches(next),terminal};
  }).sort((a,b)=>b.cells.length-a.cells.length);
}

export function aimWater(plans:ReturnType<typeof waterPlans>, picked:number[], focus:number) {
  return plans.find(({group})=>group.includes(focus) && picked.every(i=>group.includes(i)));
}

export function swapDest(from:number, dx:number, dy:number, pitch:number) {
  const distance=Math.max(Math.abs(dx),Math.abs(dy));
  if(distance<23 || distance>pitch*1.75) return -1;
  const to=from+(Math.abs(dx)>=Math.abs(dy) ? Math.sign(dx) : Math.sign(dy)*8);
  return adjacent(from,to) ? to : -1;
}

/** Touch events may skip an intermediate frame when the player turns on release. */
export function followsPreview(held: number, partner: number, from: number, to: number) {
  return held === from && (partner === to || partner < 0);
}
