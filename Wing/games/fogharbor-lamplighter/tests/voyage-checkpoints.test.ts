import test from 'node:test';
import assert from 'node:assert/strict';
import { launch as fixture } from './fixtures.ts';
import { state, snapshot, type GameState } from '../src/state.ts';
import { closeVoyage, requireSavedReceipt } from '../src/economy.ts';
import { buyAtCamp, completeMovementTutorial, finishGame, launch, loadSession, resumeGame, saveGame } from '../src/session.ts';
import { data } from '../src/data.ts';

function storage() {
  const rows=new Map<string,GameState>(), scenes:string[]=[], events:string[]=[];
  const fault={checkpoint:false,archive:'ok'};
  const host={
    progress:{configure(){},load:(id:string)=>rows.get(id),save(id:string,s:GameState){
      if(fault.checkpoint)return false;
      rows.set(id,structuredClone(s));return true;
    }},
    save:{get:(id:string,fallback:unknown)=>rows.get(id)??fallback,set(id:string,s:GameState){
      if(fault.archive==='quota')throw new Error('quota exceeded');
      if(fault.archive==='drop')return;
      rows.set(id,structuredClone(s));return s;
    }},
    scenes:{goto:async(id:string)=>{scenes.push(id);}},text:(id:string)=>id,
    commercial:{track:(id:string)=>{events.push(id);}},emitEvent(){}
  };
  return {rows,scenes,events,fault,wing:host as never};
}
const game={random:{next:()=>0.5},timeScale:1} as never;

test('a rejected replacement preserves the five-minute voyage, its harbor and its departure number',async()=>{
  const old=fixture(14);
  old.time=300;
  state.career.unlockedMaps.push('dock');
  state.career.selectedMap='dock';
  const {rows,scenes,events,fault,wing}=storage();
  assert.ok(saveGame(wing));
  const before=snapshot();
  fault.checkpoint=true;
  assert.equal(launch(game,wing),false);
  assert.deepEqual(snapshot(),before);
  assert.deepEqual(rows.get('auto'),before);
  assert.equal(data.map.id,old.mapId);
  assert.deepEqual([scenes,events],[[],[]]);
  resumeGame(game,wing);
  assert.deepEqual([state.run!.id,state.run!.time],[old.id,300]);
  await Promise.resolve();
  fault.checkpoint=false;
  assert.ok(launch(game,wing));
  assert.deepEqual([rows.get('auto')!.run!.id,state.run!.mapId,state.run!.time],[state.run!.id,'dock',0]);
  assert.equal(state.career.voyages,before.career.voyages+1);
  assert.deepEqual(events,['level_start']);
  await Promise.resolve();
});

for(const reason of ['berth','extinguished','lostcourse'] as const)
test(reason+' receipt survives a quota error, and repeated retries bank this voyage only once',()=>{
  const r=fixture(18);
  r.coins=r.groundCoins=r.ordinaryCoinsPicked=15;
  r.time=reason==='extinguished'?300:600;
  const {rows,events,fault,wing}=storage();
  requireSavedReceipt(r);
  closeVoyage(r,reason);
  const amount=reason==='berth'?45:15;
  assert.equal(state.career.coins,0);
  fault.archive='quota';
  assert.equal(finishGame(wing),false);
  assert.deepEqual([r.phase,state.career.goldBanked,rows.get('auto')!.career.runs],['end',0,0]);
  loadSession(wing);
  assert.equal(state.run!.id,r.id);
  assert.equal(state.run!.phase,'end');
  assert.equal(buyAtCamp(wing,'glass',0),false);
  fault.archive='drop';
  assert.equal(finishGame(wing),false);
  fault.archive='ok';fault.checkpoint=true;
  assert.equal(finishGame(wing),false);
  assert.deepEqual([state.career.coins,state.career.runs,events.length],[0,0,0]);
  fault.checkpoint=false;
  assert.equal(finishGame(wing,'some-other-voyage'),false);
  assert.ok(finishGame(wing,r.id));
  assert.ok(finishGame(wing,r.id));
  loadSession(wing);
  assert.deepEqual([state.career.goldBanked,state.career.coins,state.career.runs],[amount,amount,1]);
  assert.deepEqual(events,[reason==='berth'?'level_win':'level_lose']);
  assert.equal(rows.get('auto')!.career.lastReceipt,r.id);
});

test('crossing the movement threshold records tutorial completion once, including after a reload',()=>{
  const r=fixture(9),{wing,events,rows}=storage();
  r.distanceWalked=data.rules.tutorialDistance-.01;
  completeMovementTutorial(wing,r);assert.deepEqual(events,[]);
  r.distanceWalked=data.rules.tutorialDistance;
  completeMovementTutorial(wing,r);completeMovementTutorial(wing,r);
  assert.deepEqual(events,['tutorial_step','tutorial_complete']);
  assert.equal(rows.get('auto')?.career.tutorialComplete,true);
  loadSession(wing);completeMovementTutorial(wing,state.run!);
  assert.equal(events.length,2);
});
