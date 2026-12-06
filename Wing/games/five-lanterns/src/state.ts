import { actorAffinity, bondRules, elementRules, foeAt, stageAt, starter, tuning } from './data.ts';
export type Side = 'player' | 'foe';
export type Outcome = 'playing' | 'won' | 'lost';
export interface Fighter {
  hp:number; maxHp:number; block:number; energy:number[];
  deck:string[]; draw:string[]; hand:string[]; discard:string[];
  tempHand:boolean[]; reserve:string[]; dropPips:number;
  counter:number; chill:number; growth:number;
  affinity:number; lastElement:number|null; turnTag:string|null; cascaded:boolean;
  swapsLeft:number; castsLeft:number;
}
export function fighter(maxHp:number,deck:string[],affinity=actorAffinity('player')):Fighter {
  return {hp:maxHp,maxHp,block:0,energy:[1,1,1,1,1],deck:deck.slice(),draw:deck.slice(),
    hand:[],discard:[],tempHand:[],reserve:[],dropPips:0,counter:0,chill:0,growth:0,
    affinity,lastElement:null,turnTag:null,cascaded:false,
    swapsLeft:tuning.swapsPerTurn,castsLeft:tuning.castsPerTurn};
}
export function bondWindow(who:Fighter):'sword'|'ember'|'none' {
  if(who.turnTag===bondRules.origin.from) return 'sword';
  if(who.turnTag===bondRules.chain.from && who.cascaded) return 'ember';
  return 'none';
}
export interface RecordBook { runs:number; wins:number; furthest:number; duelWins?:number }
export interface LastDefeat { cardId:string; attacker:Side; damage:number; counter:boolean }
export interface GameState {
  version:number; runId:number; board:number[]; player:Fighter; foe:Fighter;
  active:Side; turn:number; intent:string[]; outcome:Outcome;
  levelSeconds:number|null; // null until this gate is entered; persisted across Continue.
  energySpent:number; playerCleared:number; energyGained:number; energyOverflow:number;
  gatesCleared:number; finishedRuns:number; record:RecordBook;
  stageIndex:number; totalTurns:number; rewardOptions:string[]; legacies:string[]; rewardHeal:number;
  lastDefeat:LastDefeat|null; archivedDuel:boolean;
  rng:{board:number; deck:number; policy:number};
}
export function fresh(seed:number,runId:number,record:RecordBook):GameState {
  return {
    version:4,runId,board:stageAt(0).board.slice(),player:fighter(tuning.playerHp,starter,actorAffinity('player')),
    foe:fighter(foeAt(0).hp,foeAt(0).deck,actorAffinity('foe')),active:'player',turn:1,intent:[],outcome:'playing',
    stageIndex:0,totalTurns:1,levelSeconds:null,rewardOptions:[],legacies:[],rewardHeal:0,lastDefeat:null,archivedDuel:false,
    energySpent:0,playerCleared:0,energyGained:0,energyOverflow:0,gatesCleared:0,
    finishedRuns:record.runs,record:{...record},
    rng:{board:(seed^0x243f6a88)>>>0,deck:(seed^0x517cc1b7)>>>0,policy:(seed^0xb7e15162)>>>0}
  };
}
export const state = fresh(1,0,{runs:0,wins:0,furthest:0});

/** Three independent, saved streams keep peeking at a board from changing refills or deals. */
export function random(stream:keyof GameState['rng']):number {
  const next=(state.rng[stream]+0x6d2b79f5)>>>0;
  state.rng[stream]=next;
  let t=Math.imul(next^(next>>>15),next|1);
  t^=t+Math.imul(t^(t>>>7),t|61);
  return ((t^(t>>>14))>>>0)/4294967296;
}
export function report(book:GameState=state):Record<string,unknown> {
  return {runId:book.runId,turn:book.turn,active:book.active,swapsLeft:book.player.swapsLeft,
    castsLeft:book.player.castsLeft,energySpent:book.energySpent,foeIntent:book.intent.join(','),
    gatesCleared:book.gatesCleared,finishedRuns:book.finishedRuns,stageIndex:book.stageIndex,
    totalTurns:book.totalTurns,rewardOptions:book.rewardOptions.slice(),legacies:book.legacies.slice(),
    hp:book.player.hp,foeHp:book.foe.hp,deckSize:book.player.deck.length,
    dropPips:book.player.dropPips,playerGrowth:book.player.growth,
    lastPlayerElement:book.player.lastElement===null?'none':elementRules[book.player.lastElement].id,
    bondWindow:bondWindow(book.player),
    energy:book.player.energy.slice(),outcome:book.outcome};
}
