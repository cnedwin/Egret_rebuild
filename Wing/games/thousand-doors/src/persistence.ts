import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { restoreGame, snapshotGame, initializeFront } from './rules.ts';
import { state } from './state.ts';

interface SavedStreet {game:ReturnType<typeof snapshotGame>;screen:string}
const slot=(w:WingContext)=>w.autoplay?'preview':'auto';
const locations=new Set(['level','workshop','draft','fusion','win','loss']);
let checkpointScreen='level';
export function initializeSession(wing:WingContext) {
  // The outer slot still holds {game,screen}. restoreGame migrates the nested
  // street and profile together, preserving the original receipt/run number.
  wing.progress.configure({version:1,migrations:{0:(raw)=>raw}});
  const old=wing.autoplay?null:wing.progress.load<SavedStreet>(slot(wing));
  if(old && restoreGame(old.game)) checkpointScreen=old.screen;
  else initializeFront();
}
export function save(wing:WingContext,screen?:string) {
  const here=screen??wing.scenes.current??'level';
  checkpointScreen=locations.has(here)?here:'level';
  const ok=wing.progress.save(slot(wing),{game:snapshotGame(),screen:checkpointScreen});
  if(!ok) wing.ui.toast(wing.text('saveFailed'));
  return ok;
}
/** Whether the slot holds a run still to be played: one past the front and not settled,
 * or a won night whose creation still waits for its curtain-call shot. A finished
 * receipt is not something to continue. */
export function unfinishedSave(wing:WingContext):boolean {
  const run=wing.progress.load<SavedStreet>(slot(wing))?.game;
  if(!run) return false;
  if(run.outcome==='playing') return run.phase!=='front';
  return run.outcome==='won' && (run.phase==='encore' ||
    (run.phase==='cleared' && Array.isArray(run.pendingIgnitionIds) && run.pendingIgnitionIds.includes(run.selectedTube)));
}
export function resume(_game:PlayGame,wing:WingContext) {
  const data=wing.progress.load<SavedStreet>(slot(wing));
  if(data && restoreGame(data.game)) checkpointScreen=data.screen;
  const dest=locations.has(checkpointScreen)?checkpointScreen:'level';
  // A checkpoint saved between the last impact and the booth animation can
  // still name the battlefield. Recover from the authoritative run phase.
  let next=dest;
  if(dest==='level' || dest==='draft' || dest==='fusion') {
    if(state.outcome==='lost') next='loss';
    else if(state.phase==='fusion') next='fusion';
    else if(state.phase==='encore' || (state.phase==='cleared' && state.pendingIgnitionIds.includes(state.selectedTube))) next='level';
    else if(state.outcome==='won') next='win';
    else if(state.phase==='draft') next=dest==='fusion'?'fusion':'draft';
    else next='level';
  }
  void wing.scenes.goto(next);
}
