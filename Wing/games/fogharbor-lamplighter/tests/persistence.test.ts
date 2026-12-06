import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { state, restore, snapshot } from '../src/state.ts';
import { data } from '../src/data.ts';
import { buyAtCamp, outfit, finishGame, loadSession, resumeGame, saveGame } from '../src/session.ts';
import { launch, nextVoyage } from './fixtures.ts';

test('restoring an in-flight save preserves positions, randomness, cooldowns and future events', () => {
  const r=launch(19);
  step(3.1,{x:0,y:-1});
  const saved=snapshot();
  const events=step(4,{x:1,y:0});
  const future=snapshot();
  assert.ok(restore(saved));
  assert.equal(state.run?.id,r.id);
  assert.deepEqual(step(4,{x:1,y:0}),events);
  assert.deepEqual(snapshot(),future);
  assert.equal(restore({career:{runs:1}}),false);
  assert.deepEqual(snapshot(),future);
});

test('returning from an archived pre-boss voyage opens its paid receipt and awards the 30 coins only once', () => {
  const r=launch(1);
  data.encounters=[];
  const before=state.career.coins;
  r.time=600-1/30;
  step(1/30,{x:0,y:0});
  const progress=new Map(), archive=new Map();
  let opened='',published=0;
  const host={
    progress:{configure:()=>{},save:(id,s)=>{progress.set(id,structuredClone(s));return true;},load:id=>progress.get(id)},
    save:{set:(id,s)=>archive.set(id,structuredClone(s)),get:(id,fallback)=>archive.get(id)??fallback},
    commercial:{track:()=>{published++;}},emitEvent:()=>{},text:key=>key,
    scenes:{goto:async id=>{opened=id;}}
  };
  finishGame(host as never);
  assert.equal(progress.get('auto').run.outcome,'won');
  const payout=before+r.coins+30;
  assert.equal(state.career.coins,payout);
  loadSession(host as never);
  resumeGame({timeScale:1} as never,host as never);
  assert.equal(opened,'end');
  finishGame(host as never);
  assert.equal(published,1);
  assert.equal(state.career.coins,payout);
});

test('reopening a settled ticket after a 24-coin debit preserves the rank, next voyage and lifetime deposits',()=>{
  const r=launch(33);state.career.campRanks={};state.career.coins=0;
  const before=state.career.goldBanked;
  data.encounters=[];r.time=600-1/30;
  step(1/30,{x:0,y:0});
  const stores=new Map<string,ReturnType<typeof snapshot>>();
  let accept=true;
  const host={
    progress:{configure(){},save(id:string,s:ReturnType<typeof snapshot>){
      if(accept)stores.set(id,structuredClone(s));return accept;
    },load:(id:string)=>stores.get(id)},
    save:{set:(id:string,s:ReturnType<typeof snapshot>)=>stores.set(id,structuredClone(s)),
      get:(id:string,fallback:unknown)=>stores.get(id)??fallback},
    commercial:{track(){}},emitEvent(){},text:(key:string)=>key,language:'zh'
  } as never;
  finishGame(host);
  const initial=state.career.coins;
  assert.equal(initial,30);accept=false;
  assert.equal(buyAtCamp(host,'glass',0),false);
  assert.equal(state.career.coins,initial);
  accept=true;
  assert.equal(buyAtCamp(host,'glass',0),true);
  assert.equal(buyAtCamp(host,'glass',0),false);
  loadSession(host);finishGame(host);loadSession(host);
  assert.deepEqual([state.career.goldBanked,state.career.coins,state.career.campRanks.glass],[before+initial,initial-24,1]);
  const next=nextVoyage(22);assert.equal(next.hp,108);
  assert.ok(saveGame(host));loadSession(host);
  assert.deepEqual([state.run?.id,state.run?.maxHp,state.career.coins],[next.id,108,initial-24]);
});

test('a paid version-five receipt takes priority over an earlier checkpoint of the same voyage',()=>{
  const r=launch(7);
  const old=snapshot();old.career.coins=9;
  const paid=structuredClone(old);paid.run!.outcome='won';paid.run!.phase='end';
  paid.career.lastReceipt=r.id;paid.career.coins=39;paid.career.runs++;
  for(const s of [old,paid]){
    for(const key of ['settledThrough','goldBanked','revision','lastSettlement','campRanks'])
      delete (s.career as unknown as Record<string,unknown>)[key];
  }
  const host={progress:{configure(){},load:()=>old,save:()=>true},save:{get:()=>paid}} as never;
  loadSession(host);
  assert.equal(state.run!.outcome,'won');
  assert.deepEqual([state.career.coins,state.career.goldBanked,state.career.lastReceipt],[39,39,r.id]);
});




test('choosing a paid keeper and harbor survives reopening an older in-flight voyage',()=>{
  const underway=launch(52),old=snapshot();
  old.career.coins=210;old.career.revision=10;
  for(const key of ['selectedMap','selectedCharacter','unlockedMaps','unlockedCharacters'])
    delete (old.career as unknown as Record<string,unknown>)[key];
  let saved=old;
  const host={progress:{configure(){},load:()=>structuredClone(saved),
    save:(_id:string,candidate:typeof saved)=>{saved=structuredClone(candidate);return true;}},
    save:{get:()=>null},commercial:{track(){}}} as never;
  assert.ok(outfit(host,'character','qi','unlock'));
  assert.ok(outfit(host,'map','dock','unlock'));
  assert.ok(outfit(host,'character','qi','select'));
  assert.ok(outfit(host,'map','dock','select'));
  loadSession(host);
  assert.deepEqual([state.run!.id,data.character.id,data.map.id],[underway.id,'cen','bank']);
  assert.deepEqual([state.career.selectedCharacter,state.career.selectedMap,state.career.coins],['qi','dock',0]);
  const departure=nextVoyage(53);
  assert.deepEqual([departure.characterId,departure.mapId,departure.owned],['qi','dock',{bell:1}]);
});
