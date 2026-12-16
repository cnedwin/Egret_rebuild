import { actorAffinity, cardOf, cards, elementRules, foeAt, isFinalStage, rewardAt, stageAt, stageCount, tuning, type Card } from './data.ts';
import { fall, findMatches, inspectSwap, legalMoves, playableBoard, shuffle, validBoard, type Wave } from './board.ts';
import { fighter, fresh, random, state, type Fighter, type GameState, type Side } from './state.ts';
import { applyChill, cardCost, quote, resolveHits, type CardPreview, type Combat, type Effect } from './techniques.ts';
export type { CardPreview } from './techniques.ts';

const boardRandom=()=>random('board');
const deckRandom=()=>random('deck');

function deal(who:Fighter):boolean {
  let shuffled=false;
  while(who.hand.length<4){
    if(!who.draw.length && who.discard.length) {
      who.draw=shuffle(who.discard.splice(0),deckRandom);
      shuffled=true;
    }
    const card=who.draw.pop();
    if(card===undefined) break;
    who.hand.push(card);
    who.tempHand.push(false);
  }
  return shuffled;
}

export function plannedIntent(hand:string[],stageIndex:number):string[] {
  const foeData=foeAt(stageIndex);
  if(foeData.combo.length && foeData.combo.every(id=>hand.includes(id))) return foeData.combo.slice();
  const rank=(id:string):number=>{
    const index=foeData.priority.indexOf(id);
    return index<0 ? foeData.priority.length : index;
  };
  return hand.slice().sort((a,b)=>rank(a)-rank(b)).slice(0,2);
}
function prepareIntent():boolean {
  const shuffled=deal(state.foe);
  state.intent=plannedIntent(state.foe.hand,state.stageIndex);
  return shuffled;
}

export function startRun(seed:number):void {
  Object.assign(state,fresh(seed,state.runId+1,state.record));
  prepareBattle();
}
function prepareBattle():void {
  state.board=playableBoard(stageAt(state.stageIndex).board,boardRandom);
  const opening=stageAt(state.stageIndex).openingHand ?? [];
  for(const id of opening){
    const pos=state.player.draw.indexOf(id);
    if(pos>=0){
      state.player.hand.push(...state.player.draw.splice(pos,1));
      state.player.tempHand.push(false);
    }
  }
  shuffle(state.player.draw,deckRandom);
  shuffle(state.foe.draw,deckRandom);
  deal(state.player);
  prepareIntent();
}

export function currentScene():'battle'|'reward'|'end' {
  if(state.outcome!=='playing') return 'end';
  return state.rewardOptions.length ? 'reward' : 'battle';
}

export function claimReward(id:string):boolean {
  if(currentScene()!=='reward' || !state.rewardOptions.includes(id)) return false;
  const award=rewardAt(state.stageIndex);
  if(!award || state.stageIndex+1>=stageCount()) return false;
  const old=state.player;
  state.rewardHeal=Math.min(old.maxHp-old.hp,award.heal);
  state.legacies.push(id);
  state.stageIndex++;
  state.levelSeconds=null;
  state.totalTurns++;
  state.turn=1;
  state.active='player';
  state.rewardOptions=[];
  state.player=fighter(old.maxHp,[...old.deck,id],old.affinity);
  state.player.hp=old.hp+state.rewardHeal;
  const foe=foeAt(state.stageIndex);
  state.foe=fighter(foe.hp,foe.deck,actorAffinity('foe',state.stageIndex));
  prepareBattle();
  return true;
}

export interface Exchange { waves:Wave[]; reshuffled:boolean }
const isDropCard=(id:string)=>elementRules.some(row=>row.dropCard===id);

function fillFromReserve(actor:Fighter):void {
  while(actor.hand.length<6 && actor.reserve.length){
    actor.hand.push(actor.reserve.shift()!);
    actor.tempHand.push(true);
  }
}

export function swap(a:number,b:number):Exchange|null {
  const actor=state[state.active];
  if(currentScene()!=='battle' || !actor.swapsLeft) return null;
  const cleared=inspectSwap(state.board,a,b);
  if(!cleared.length) return null;
  [state.board[a],state.board[b]]=[state.board[b],state.board[a]];
  actor.swapsLeft--;
  return settle(cleared);
}

function settle(cleared:number[]):Exchange {
  const actor=state[state.active];
  const waves:Wave[]=[];
  while(cleared.length){
    const before=state.board.slice();
    const drops:string[]=[];
    for(const i of cleared){
      const color=before[i];
      if(++actor.dropPips===6){
        const card=elementRules[color].dropCard;
        actor.dropPips=0;
        drops.push(card);
        actor.reserve.push(card);
        fillFromReserve(actor);
      }
      const fits=actor.energy[color]<tuning.energyCap;
      if(fits) actor.energy[color]++;
      if(state.active==='player'){
        state.playerCleared++;
        if(fits) state.energyGained++;
        else state.energyOverflow++;
      }
    }
    state.board=fall(before,cleared,boardRandom);
    waves.push({before,after:state.board.slice(),cleared,drops});
    cleared=findMatches(state.board);
  }
  const reshuffled=!legalMoves(state.board).length;
  if(reshuffled) state.board=playableBoard(state.board,boardRandom);
  if(waves.length>=2) actor.cascaded=true;
  return {waves,reshuffled};
}

export function targetOptions(handIndex:number):number[][] {
  const card=cardOf(state[state.active].hand[handIndex]);
  if(!card) return [];
  if(!card.targets) return [[]];
  const choices:number[][]=[];
  for(let cell=0;cell<64;cell++){
    if(state.board[cell]===3) continue;
    if(card.targets===1) choices.push([cell]);
    else if(cell%8<7 && state.board[cell+1]!==3) choices.push([cell,cell+1]);
  }
  return choices;
}

export function validTargets(handIndex:number,targets:number[]):boolean {
  const card=cardOf(state[state.active].hand[handIndex]);
  if(!card || !Array.isArray(targets) || targets.length!==card.targets) return false;
  if(!targets.every(i=>Number.isInteger(i) && i>=0 && i<64 && state.board[i]!==3)) return false;
  return targets.length<2 || ((targets[0]>>3)===(targets[1]>>3) && Math.abs(targets[0]-targets[1])===1);
}

function affordable(who:Fighter,id:string):boolean {
  const card=cardOf(id);
  return !!card && who.energy[card.elem]>=cardCost(card,who) &&
    (!card.targets || targetOptions(who.hand.indexOf(id)).length>0);
}
function nextFoeCard():number {
  if(!state.intent.length) return -1;
  if(affordable(state.foe,state.intent[0])) return 0;
  if(state.foe.swapsLeft) return -1;
  return state.intent.findIndex(id=>affordable(state.foe,id));
}

export function canPlay(handIndex:number):boolean {
  const actor=state[state.active];
  const id=actor.hand[handIndex];
  return currentScene()==='battle' && actor.castsLeft>0 && Number.isInteger(handIndex) &&
    affordable(actor,id) && (state.active==='player' || (!actor.tempHand[handIndex] && id===state.intent[nextFoeCard()]));
}

function finish(winner:'player'|'foe'):void {
  if(winner==='player'){
    state.gatesCleared=state.stageIndex+1;
    state.record.furthest=Math.max(state.record.furthest,state.gatesCleared);
    if(!isFinalStage(state.stageIndex)){
      const award=rewardAt(state.stageIndex);
      if(!award) throw new Error('关卡缺少传承奖励 '+stageAt(state.stageIndex).id);
      state.rewardOptions=award.cards.slice();
      return;
    }
  }
  state.outcome=winner==='player'?'won':'lost';
  state.record.runs++;
  if(winner==='player') state.record.wins++;
  state.finishedRuns=state.record.runs;
}

export interface CastResult { effects:Effect[]; preview:CardPreview; generationFrom:number|null; exchange?:Exchange }

function combat(actor:Fighter,target:Fighter,side:Side):Combat {
  const other=side==='player'?'foe':'player';
  return {actor,target,side,other,effects:[]};
}

function rememberCard(actor:Fighter,card:Card):void {
  actor.lastElement=card.elem;
  actor.turnTag=card.tag;
}

/** Forecast promised cards in sequence using visible defenses, without sampling the board or decks. */
export function forecastCast(card:Card,who:Fighter,opponent:Fighter,side:Side) {
  const actor={...who,energy:who.energy.slice()};
  const target={...opponent};
  const ctx=combat(actor,target,side);
  const preview=quote(card,actor,target);
  actor.energy[card.elem]=Math.max(0,actor.energy[card.elem]-preview.cost);
  actor.castsLeft=Math.max(0,actor.castsLeft-1);
  resolveHits(card,ctx,preview);
  rememberCard(actor,card);
  if(actor.hp && target.hp) applyChill(card,ctx);
  return {actor,target,preview,effects:ctx.effects};
}

export function previewCardAgainst(card:Card,actor:Fighter,target:Fighter,side:Side):CardPreview {
  return forecastCast(card,actor,target,side).preview;
}

export function previewCard(handIndex:number,side:Side=state.active):CardPreview|null {
  const actor=state[side], target=state[side==='player'?'foe':'player'];
  const card=cardOf(actor.hand[handIndex]);
  return card ? previewCardAgainst(card,actor,target,side) : null;
}

export function previewDamage(handIndex:number,side:Side=state.active):number {
  return previewCard(handIndex,side)?.damage ?? 0;
}

export function castCard(handIndex:number,targets:number[]=[]):CastResult|null {
  if(!canPlay(handIndex) || !validTargets(handIndex,targets)) return null;
  const actor=state[state.active];
  const ctx=combat(actor,state[state.active==='player'?'foe':'player'],state.active);
  const id=actor.hand[handIndex];
  const card=cardOf(id)!;
  const preview=quote(card,actor,ctx.target);
  const previous=actor.lastElement;
  const generationFrom=previous!==null && elementRules[previous].generates===card.elem ? previous : null;
  // Resolve the promised index before changing energy, including two identical promises.
  if(state.active==='foe') state.intent.splice(0,nextFoeCard()+1);
  actor.hand.splice(handIndex,1);
  const [temporary]=actor.tempHand.splice(handIndex,1);
  if(!temporary) actor.discard.push(id);
  fillFromReserve(actor);
  actor.energy[card.elem]-=preview.cost;
  actor.castsLeft--;
  if(state.active==='player') state.energySpent+=preview.cost;
  resolveHits(card,ctx,preview);
  rememberCard(actor,card);
  const result:CastResult={effects:ctx.effects,preview,generationFrom};
  if(!actor.hp || !ctx.target.hp){
    const winner=actor.hp ? ctx.side : ctx.other;
    if(winner==='foe'){
      const fatal=ctx.effects.filter(effect=>effect.kind==='damage' && effect.side==='player').pop();
      state.lastDefeat={cardId:id,attacker:winner,damage:fatal?.value ?? 0,counter:ctx.side==='player'};
    }
    finish(winner);
    return result;
  }
  if(targets.length){
    for(const i of targets) state.board[i]=3;
    ctx.effects.push({kind:'shift',side:ctx.side,value:targets.length});
    result.exchange=settle(findMatches(state.board));
  }
  applyChill(card,ctx);
  return result;
}

export function playCard(handIndex:number,targets:number[]=[]):boolean {
  return castCard(handIndex,targets)!==null;
}

/** Reports a discard shuffle so the new hand can play the corresponding sound. */
export function endTurn():boolean {
  if(currentScene()!=='battle') return false;
  let shuffled=false;
  const old=state[state.active];
  old.discard.push(...old.hand.filter((_,i)=>!old.tempHand[i]));
  old.hand=[];
  old.tempHand=[];
  old.reserve=[];
  old.turnTag=null;
  old.cascaded=false;
  if(state.active==='player'){
    state.active='foe';
  } else {
    const foeShuffled=prepareIntent();
    state.active='player';
    state.turn++;
    state.totalTurns++;
    shuffled=deal(state.player) || foeShuffled;
  }
  const actor=state[state.active];
  actor.block=0;
  actor.chill=0;
  actor.hp=Math.min(actor.maxHp,actor.hp+actor.growth);
  actor.swapsLeft=tuning.swapsPerTurn;
  actor.castsLeft=tuning.castsPerTurn;
  return shuffled;
}

export function snapshot():GameState {
  return JSON.parse(JSON.stringify(state)) as GameState;
}

function uint(v:unknown):v is number {
  return typeof v==='number' && Number.isSafeInteger(v) && v>=0;
}
function knownCards(list:unknown):list is string[] {
  return Array.isArray(list) && list.every(id=>typeof id==='string' && !!cardOf(id));
}
function validFighter(f:Fighter):boolean {
  if(!f || !uint(f.maxHp) || !f.maxHp || !uint(f.hp) || f.hp>f.maxHp ||
     !uint(f.affinity) || f.affinity>4 ||
     (f.lastElement!==null && (!uint(f.lastElement) || f.lastElement>4)) ||
     (f.turnTag!==null && !cards.some(card=>card.tag===f.turnTag)) || typeof f.cascaded!=='boolean' ||
     !uint(f.block) || f.block>18 || !uint(f.swapsLeft) || !uint(f.castsLeft) ||
     !Array.isArray(f.energy) || f.energy.length!==5 || !f.energy.every(uint) ||
     ![f.deck,f.draw,f.hand,f.discard,f.reserve].every(knownCards) || f.hand.length>6 ||
     !Array.isArray(f.tempHand) || f.tempHand.length!==f.hand.length ||
     !f.tempHand.every((flag,i)=>typeof flag==='boolean' && (!flag || isDropCard(f.hand[i]))) ||
     !f.reserve.every(id=>isDropCard(id)) || (f.reserve.length>0 && f.hand.length!==6) ||
     !uint(f.dropPips) || f.dropPips>5 || !uint(f.growth) || f.growth>3 ||
     !uint(f.counter) || !uint(f.chill)) return false;
  const pile=[...f.draw,...f.hand.filter((_,i)=>!f.tempHand[i]),...f.discard].sort();
  return pile.length===f.deck.length && f.deck.slice().sort().every((id,i)=>id===pile[i]);
}

export function migrateSave(raw:unknown):unknown {
  if(!raw || typeof raw!=='object') return raw;
  let saved=raw as GameState;
  if(![1,2,3].includes(saved.version)) return raw;
  if(!Array.isArray(saved.player?.hand) || !Array.isArray(saved.foe?.hand) || !saved.record) return raw;
  if(saved.version===1){
    const addTechniques=(who:Fighter):Fighter=>({...who,tempHand:who.hand.map(()=>false),
      reserve:[],dropPips:0,counter:0,chill:0,growth:0});
    saved={...saved,version:2,player:addTechniques(saved.player),foe:addTechniques(saved.foe)};
  }
  if(saved.version===2){
    const addLinks=(side:Side):Fighter=>({...saved[side],affinity:actorAffinity(side),
      lastElement:null,turnTag:null,cascaded:false});
    saved={...saved,version:3,player:addLinks('player'),foe:addLinks('foe')};
  }
  const record={...saved.record,wins:0};
  if(saved.record.wins) record.duelWins=saved.record.wins;
  return {...saved,record,version:4,stageIndex:0,totalTurns:saved.turn,legacies:[],rewardOptions:[],
    rewardHeal:0,lastDefeat:null,archivedDuel:saved.outcome!=='playing'};
}

function promisedCardsPresent(next:GameState):boolean {
  const hand=next.foe.hand.filter((_,i)=>!next.foe.tempHand[i]);
  return next.intent.every(id=>{
    const index=hand.indexOf(id);
    if(index<0) return false;
    hand.splice(index,1);
    return true;
  });
}

function validJourney(next:GameState):boolean {
  if(!uint(next.stageIndex) || next.stageIndex>=stageCount() ||
    !uint(next.totalTurns) || next.totalTurns<next.turn+next.stageIndex ||
    !uint(next.rewardHeal) || !knownCards(next.legacies) || next.legacies.length!==next.stageIndex ||
    !knownCards(next.rewardOptions) || typeof next.archivedDuel!=='boolean' ||
    !next.legacies.every((id,i)=>rewardAt(i)?.cards.includes(id))) return false;
  const fatal=next.lastDefeat;
  if(fatal!==null && (!fatal || !cardOf(fatal.cardId) || fatal.attacker!=='foe' ||
    typeof fatal.counter!=='boolean' || !uint(fatal.damage) || next.outcome!=='lost')) return false;
  if(next.archivedDuel && (next.stageIndex!==0 || next.outcome==='playing')) return false;
  if(next.rewardOptions.length){
    const award=rewardAt(next.stageIndex);
    return next.outcome==='playing' && next.foe.hp===0 && next.gatesCleared===next.stageIndex+1 &&
      !!award && next.rewardOptions.length===award.cards.length &&
      next.rewardOptions.every((id,i)=>id===award.cards[i]);
  }
  if(next.outcome==='won') return next.foe.hp===0 && next.gatesCleared===next.stageIndex+1 &&
    (next.archivedDuel || next.gatesCleared===stageCount());
  if(next.gatesCleared!==next.stageIndex) return false;
  return next.outcome==='lost' ? next.player.hp===0 : next.player.hp>0 && next.foe.hp>0;
}

export function restore(raw:unknown):boolean {
  if(!raw || typeof raw!=='object') return false;
  const next=migrateSave(raw) as GameState;
  if(next.version!==4 || !uint(next.runId) || !next.runId || !uint(next.turn) || !next.turn ||
    !['player','foe'].includes(next.active) || !['playing','won','lost'].includes(next.outcome) ||
    !validBoard(next.board) || findMatches(next.board).length || !legalMoves(next.board).length ||
    !validFighter(next.player) || !validFighter(next.foe) || !knownCards(next.intent) ||
    next.intent.length>2 || !promisedCardsPresent(next) ||
    !next.record || !next.rng ||
    ![next.record.runs,next.record.wins,next.record.furthest,next.finishedRuns,next.energySpent,
      next.energyGained,next.playerCleared,next.energyOverflow,next.gatesCleared,
      next.rng.board,next.rng.deck,next.rng.policy].every(uint) ||
    next.record.runs!==next.finishedRuns || next.record.wins>next.record.runs ||
    (next.record.duelWins!==undefined && (!uint(next.record.duelWins) ||
      next.record.duelWins+next.record.wins>next.record.runs)) || !validJourney(next)) return false;
  if(next.runId<state.runId) return false;
  if(state.runId===next.runId && (next.stageIndex<state.stageIndex || next.gatesCleared<state.gatesCleared ||
    state.legacies.some((id,i)=>next.legacies[i]!==id) ||
    (state.outcome!=='playing' && state.outcome!==next.outcome))) return false;
  // Older journeys already entered their gate, but did not measure its duration.
  Object.assign(state,{levelSeconds:0},JSON.parse(JSON.stringify(next)));
  return true;
}
