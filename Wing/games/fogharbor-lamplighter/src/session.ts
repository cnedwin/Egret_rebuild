import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { changeStickScene } from './input.ts';
import { migrateCareer, pendingDraftSave, restore, snapshot, state, uncommittedDraft, type Career, type GameState } from './state.ts';
export { pendingDraftSave } from './state.ts';
import { unlockContent, selectContent } from './roster.ts';
import { purchaseUpgrade } from './workshop.ts';
import { chooseCard, createVoyage } from './rules.ts';
import { receiptCareer, receiptPending, requireSavedReceipt } from './economy.ts';
import { bindVoyage, data } from './data.ts';
import { autoplaySeed } from './autoplay.ts';

export function voyageMetrics(run=state.run) {
  return {level:run?.wave??0,seconds:run?.time??0,score:run?.kills??0,
    map:run?.mapId??state.career.selectedMap,keeper:run?.characterId??state.career.selectedCharacter};
}

export function completeMovementTutorial(wing:WingContext,run:NonNullable<typeof state.run>):void {
  if(state.career.tutorialComplete || run.distanceWalked<data.rules.tutorialDistance)return;
  const context={...voyageMetrics(run),step:'move'};
  state.career.tutorialComplete=true;
  wing.commercial.track('tutorial_step',context);
  wing.commercial.track('tutorial_complete',context);
  saveGame(wing);
}

let switching = false;
export async function goto(game: PlayGame, wing: WingContext, id: string): Promise<void> {
  if (switching) return;
  switching = true;
  changeStickScene(id);
  game.timeScale = 1;
  try { await wing.scenes.goto(id); } finally { switching = false; }
}

function storeCheckpoint(wing:WingContext,payload:GameState):boolean {
  try {
    if(!wing.progress.save('auto',payload))return false;
  }catch {return false;}
  state.savedRunSecond=payload.savedRunSecond;
  return true;
}

function writeAuto(wing:WingContext,career:Career):boolean {
  const payload=snapshot();
  payload.career=career;
  if(payload.run)payload.savedRunSecond=payload.run.time;
  return storeCheckpoint(wing,payload);
}

export function saveGame(wing:WingContext):boolean {
  if(state.run && receiptPending(state.run))return false;
  if(!state.run && !state.career.revision)return false;
  return writeAuto(wing,state.career);
}

function refreshFunds(wing:WingContext):void {
  const latest:GameState|null=wing.progress.load('auto');
  if(latest?.career && latest.career.revision>state.career.revision){
    migrateCareer(latest.career);
    state.career=latest.career;
  }
}

// Publish the debit and rank in one snapshot. The rule changes memory only after storage accepts it.
export function buyAtCamp(wing:WingContext,id:string,rank:number):boolean {
  if(state.run && receiptPending(state.run))return false;
  refreshFunds(wing);
  const ok=purchaseUpgrade(id,rank,candidate=>writeAuto(wing,candidate));
  if(ok){
    wing.commercial.track('purchase',{...voyageMetrics(),id,rank:rank+1,balance:state.career.coins});
    wing.emitEvent('milestone',data.metaUpgrades.find(row=>row.id===id)?.[wing.language]??id,{rank:rank+1});
  }
  return ok;
}

export function outfit(wing:WingContext,kind:'character'|'map',id:string,action:'unlock'|'select'):boolean {
  if(state.run && receiptPending(state.run))return false;
  refreshFunds(wing);
  const change=action==='unlock'?unlockContent:selectContent;
  if(!change(kind,id,candidate=>writeAuto(wing,candidate)))return false;
  wing.commercial.track(action==='unlock'?'purchase':'loadout_selected',{...voyageMetrics(),kind,id,balance:state.career.coins});
  return true;
}

export function retryDraftSave(w:WingContext):boolean {
  const run=state.run;
  if(!run)return false;
  const id=uncommittedDraft.get(run);
  if(!id || !saveGame(w))return false;
  uncommittedDraft.delete(run);
  w.commercial.track('upgrade',{...voyageMetrics(run),rank:run.level,upgrade:id});
  w.emitEvent('milestone',w.text('draftTitle'),{level:run.level,upgrade:id});
  return true;
}

export function takeDraftCard(w:WingContext,index:number):boolean {
  const run=state.run;
  const id=run?.cards[index];
  if(!run || pendingDraftSave(run) || !id || !chooseCard(index))return false;
  uncommittedDraft.set(run,id);
  return retryDraftSave(w);
}

function readSavedGame(wing:WingContext):void {
  let raw:GameState|null=null;
  try {raw=wing.save.get<GameState|null>('harborReceipt',null);}catch {/* Try the independent checkpoint. */}
  const receipt=raw && restore(raw)?snapshot():null;
  let auto:unknown;
  try {auto=wing.progress.load('auto');}catch {return;}
  if(!auto || !restore(auto) || !receipt?.run)return;
  const autoCareer=state.career;
  const same=state.run?.id===receipt.run.id;
  const outdatedRun=receipt.career.voyages>autoCareer.voyages ||
    (same && state.run?.outcome==='playing' && receipt.run.outcome!=='playing');
  if(outdatedRun)restore(receipt);
  const archive=receipt.career;
  const newerArchive=archive.revision>autoCareer.revision ||
    (archive.revision===autoCareer.revision && archive.settledThrough>autoCareer.settledThrough);
  state.career=newerArchive?archive:autoCareer;
  if(outdatedRun || state.career.revision>autoCareer.revision)writeAuto(wing,state.career);
}

export function loadSession(wing:WingContext):void {
  wing.progress.configure({version:8,migrations:{0:v=>v,1:v=>v,2:v=>v,3:v=>v,4:v=>v,5:v=>v,6:v=>v,7:v=>v}});
  migrateCareer(state.career);
  readSavedGame(wing);
}

export function resumeGame(game:PlayGame,wing:WingContext):void {
  if(!state.run || (!pendingDraftSave(state.run) && !receiptPending(state.run)))readSavedGame(wing);
  const scene=state.run ? (state.run.phase==='end' ? 'end' : 'field') : 'camp';
  void goto(game,wing,scene);
}

export function launch(game: PlayGame, wing: WingContext): boolean {
  if(switching || (state.run && receiptPending(state.run)))return false;
  const oldKeeper=data.character.id,oldMap=data.map.id;
  const career={...state.career,voyages:state.career.voyages+1};
  const seed=wing.autoplay ? autoplaySeed(state.career) : Math.floor(game.random.next()*0x7fffffff)+1;
  const run=createVoyage(seed,career.voyages);
  if(!storeCheckpoint(wing,{run,career,savedRunSecond:0})){
    bindVoyage(oldKeeper,oldMap);
    return false;
  }
  state.career=career;
  state.run=run;
  requireSavedReceipt(run);
  wing.commercial.track('level_start', { ...voyageMetrics(run), seed: run.seed });
  void goto(game, wing, 'field');
  return true;
}

export function finishGame(wing: WingContext, expectedId=state.run?.id): boolean {
  const run = state.run;
  if (!run || run.id!==expectedId || run.outcome === 'playing') return false;
  function preserveTicket(){
    // If only the archive is full, Continue can reopen this unpaid receipt.
    if(state.run && state.run===run && receiptPending(state.run))writeAuto(wing,state.career);
    return false;
  }
  let issued=false;
  try {
    const last=wing.save.get<GameState|null>('harborReceipt',null);
    const payload=snapshot();
    payload.savedRunSecond=run.time;
    if(last?.run?.id===run.id && last.career.lastReceipt===run.id){
      if(receiptPending(run)){payload.career=last.career;issued=true;}
    }else{
      payload.career=receiptCareer(run);
      if((wing.save.set('harborReceipt',payload) as unknown)===false)return preserveTicket();
      const written=wing.save.get<GameState|null>('harborReceipt',null);
      if(written?.run?.id!==run.id || written.career.lastReceipt!==run.id)return preserveTicket();
      issued=true;
    }
    // Some hosts mirror raw save.set in memory even on quota errors. The versioned
    // checkpoint returns the storage write result and must acknowledge the same payout.
    if(!storeCheckpoint(wing,payload))return false;
    state.career=payload.career;
  }catch {return preserveTicket();}
  if(issued){
    const won = run.outcome === 'won';
    wing.commercial.track(won ? 'level_win' : 'level_lose', voyageMetrics(run));
    wing.emitEvent(won ? 'win' : 'fail', wing.text(won ? 'berth' : run.endReason==='lostcourse'?'voyage.misguided':'extinguished'));
  }
  return true;
}
