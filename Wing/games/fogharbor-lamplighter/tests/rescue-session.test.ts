import test from 'node:test';
import assert from 'node:assert/strict';
import { hasRewardProvider,rescueSession,type RescueStatus } from '../src/rescueSession.ts';
import { report,restore,snapshot,state,type GameState } from '../src/state.ts';
import { step } from '../src/rules.ts';
import { idle,launch,nextVoyage,tick } from './fixtures.ts';

type Offer={placement:string;onReward:()=>void;onSkip:()=>void};
function harness(){
  const r=launch(18);r.hp=0;r.coins=r.groundCoins=12;
  step(tick,idle);assert.equal(r.phase,'rescue');
  const offers:Offer[]=[],saved:GameState[]=[],updates:RescueStatus[]=[];
  const host={active:true,available:true,throws:false,disk:'ok',relit:0,settled:0,saveAttempts:0};
  const wing={language:'en',text:(key:string)=>key,commercial:{rewardedAd:(ad:Offer)=>{
    if(host.throws)throw Error('provider unavailable');offers.push(ad);
  }},progress:{save:(slot:string,save:GameState)=>{
    host.saveAttempts++;assert.equal(slot,'auto');
    if(host.disk==='throw')throw Error('storage full');
    if(host.disk==='false')return false;
    saved.push(structuredClone(save));return true;
  }}};
  const controls=rescueSession(wing as never,r,()=>host.active,s=>updates.push(s),()=>host.relit++,
    ()=>host.settled++,()=>host.available);
  return {r,offers,saved,updates,host,...controls};
}

test('skipped videos can retry; repeated requests and stale reward or skip callbacks never duplicate a relight',()=>{
  const h=harness();h.watch();h.watch();assert.equal(h.offers.length,1);assert.equal(h.offers[0].placement,'voyage_relight');
  h.offers[0].onSkip();h.watch();assert.equal(h.offers.length,2);
  h.offers[0].onReward();h.offers[0].onSkip();assert.equal(h.host.relit,0);
  h.offers[1].onReward();h.offers[1].onReward();h.offers[1].onSkip();h.watch();h.settle();
  assert.deepEqual(h.updates,['waiting','skipped','waiting']);
  assert.equal(h.host.relit,1);assert.equal(h.host.settled,0);assert.equal(h.saved.length,1);
  assert.equal(h.saved[0].run!.reviveUsed,true);assert.equal(h.r.hp,50);assert.equal(report().reviveUsed,1);
});

test('an unavailable provider, thrown adapter or missing callback leaves the voyage frozen and can settle for its 12 coins',()=>{
  assert.equal(hasRewardProvider({__WING_INLINE_BOOT__:true}),false);
  assert.equal(hasRewardProvider({__WING_INLINE_BOOT__:true,__WING_REWARDED_AD__:()=>{}}),true);
  assert.equal(hasRewardProvider({__WING_INLINE_BOOT__:true,__WING_WEAPP_REWARDED_AD__:()=>{}}),true);
  for(const mode of ['disabled','throws','silent']){
    const h=harness(),before=snapshot();h.host.available=mode!=='disabled';h.host.throws=mode==='throws';
    h.watch();step(10,idle);
    assert.deepEqual(snapshot(),before);assert.equal(h.offers.length,mode==='silent'?1:0);
    assert.equal(h.updates.at(-1),mode==='silent'?'waiting':'unavailable');
    h.settle();h.settle();h.offers[0]?.onReward();h.offers[0]?.onSkip();h.watch();
    assert.equal(h.r.endReason,'extinguished');assert.equal(state.career.coins,12);assert.equal(state.career.runs,1);
    assert.equal(h.host.settled,1);assert.equal(h.host.relit,0);assert.equal(h.host.saveAttempts,0);
  }
});

test('a callback from a discarded field or an older run object cannot reward the replacement, even with an identical voyage ID',()=>{
  for(const change of ['fieldClosed','reloaded','anotherVoyage']){
    const h=harness();h.watch();
    if(change==='fieldClosed')h.host.active=false;
    if(change==='reloaded'){assert.ok(restore(snapshot()));assert.equal(state.run!.id,h.r.id);assert.notEqual(state.run,h.r)}
    if(change==='anotherVoyage')nextVoyage(333);
    const before=snapshot();h.offers[0].onReward();h.offers[0].onSkip();h.settle();
    assert.deepEqual(snapshot(),before);assert.equal(h.host.relit,0);assert.equal(h.host.settled,0);
    assert.equal(h.host.saveAttempts,0);
  }
});

test('a delivered reward retries the atomic save after a failed or thrown write, with one video and one successful relight',()=>{
  for(const failure of ['false','throw']){
    const h=harness(),before=snapshot();h.watch();h.host.disk=failure;h.offers[0].onReward();
    assert.deepEqual(snapshot(),before);assert.deepEqual(h.updates,['waiting','saveFailed']);
    assert.equal(h.host.relit,0);h.offers[0].onReward();assert.equal(h.host.saveAttempts,1);
    h.host.disk='ok';h.watch();h.watch();
    assert.equal(h.offers.length,1);assert.equal(h.host.saveAttempts,2);assert.equal(h.host.relit,1);
    assert.equal(h.saved.length,1);assert.equal(h.saved[0].run!.hp,50);
    assert.equal(h.saved[0].run!.reviveProtectionLeft,3);assert.deepEqual(h.saved[0],snapshot());
  }
});
