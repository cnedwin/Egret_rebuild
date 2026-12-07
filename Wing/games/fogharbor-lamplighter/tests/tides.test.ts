import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { data } from '../src/data.ts';
import { state, snapshot, restore, report } from '../src/state.ts';
import { launch, tick, idle } from './fixtures.ts';

test('each two-minute tide opens 320 by 200 more walkable pixels, stopping after ring five',()=>{
  const r=launch();
  for (let ring=2;ring<=5;ring++){
    r.time=(ring-1)*120-tick;
    const events=step(tick,idle);
    assert.equal(r.ring,ring);
    assert.equal(report().walkableWidth,1120+320*(ring-1));
    assert.equal(r.halfHeight*2,700+200*(ring-1));
    assert.equal(events.filter(e=>e.type==='tide').length,1);
  }
});
test('240 actual formation bodies warn for 1.1s, then count toward the visible peak',()=>{
  const r=launch(2);
  r.time=198-tick;r.foes=[];r.owned={};
  const events=step(tick,idle);
  assert.equal(events.filter(e=>e.type==='formation').length,1);
  assert.equal(r.foes.filter(f=>f.formationAt===198).length,240);
  assert.equal(r.visibleFoes,0);
  step(1,idle);assert.equal(r.visibleFoes,0);
  step(.15,idle);assert.ok(r.visibleFoes>=200);
  assert.ok((report().peakVisibleFoes as number)>=200);
  const live=r.foes.find(f=>f.kind==='crab')!,x=live.x;
  step(.1,idle);assert.notEqual(live.x,x);
});
test('over-cap reinforcements resume on vacancies after save and do not replace existing enemies',()=>{
  const r=launch(1);r.time=198-tick;r.owned={};
  r.foes=Array.from({length:110},(_,i)=>({id:i+1,x:400,y:230,hp:12,flash:0,telegraph:0,facing:-1}));
  r.nextId=111;
  step(tick,idle);assert.equal(r.foes.length,320);
  assert.equal(r.foes.filter(f=>f.id<=110).length,110);
  const save=snapshot();
  r.foes.splice(0,30);
  const events=step(tick,idle),after=snapshot();
  assert.equal(r.foes.filter(f=>f.formationAt===198).length,240);
  assert.ok(restore(save));
  state.run!.foes.splice(0,30);
  assert.deepEqual(step(tick,idle),events);
  assert.deepEqual(snapshot(),after);
});
test('the ten-second reservation suppresses ordinary spawn and an edge formation leaves lamp clearance',()=>{
  const r=launch(1);r.time=188;r.foes=[];r.owned={};r.spawnCredit=.9;
  step(9,idle);assert.equal(r.foes.length,0);
  r.x=-r.halfWidth+10;r.y=r.halfHeight-10;
  step(1.01,idle);
  assert.equal(r.foes.length,240);
  assert.ok(r.foes.every(f=>Math.hypot(f.x-r.x,f.y-r.y)>=data.rules.formationSafeRadius));
});

test('a legacy mid-voyage save adopts its current rings without replaying past formations',()=>{
  launch(3);
  const old=JSON.parse(JSON.stringify(snapshot()));
  const r=old.run;
  r.time=430;r.wave=8;r.halfWidth=560;r.halfHeight=350;
  for(const key of ['ring','lastFormationAt','formations','patternIndex','visibleFoes','peakVisibleFoes','shots']) delete r[key];
  assert.ok(restore(old));
  const live=state.run!;
  assert.equal(live.halfWidth*2,2080);
  assert.equal(live.ring,4);
  assert.equal(live.lastFormationAt,378);
  assert.equal(step(tick,idle).filter(e=>e.type==='formation').length,0);
  live.time=438-tick;
  assert.equal(step(tick,idle).filter(e=>e.type==='formation').length,1);
});
