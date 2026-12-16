import test from 'node:test';
import assert from 'node:assert/strict';
import { steer, chooseAutoplayCard } from '../src/autoplay.ts';
import { idle, launch, tick } from './fixtures.ts';
import { chooseCard, startRun, step, xpNeeded } from '../src/rules.ts';
import { beacons, guardLeft, crossingSeconds } from '../src/beacons.ts';
import { report, restore, snapshot, state } from '../src/state.ts';
import { data } from '../src/data.ts';
import { dropExperience, dropMoney } from '../src/loot.ts';
import { makeFoe } from '../src/enemies.ts';

function quietBank(){
  const r=launch(40);
  r.foes=[];r.owned={};data.waves[0].rate=0;
  return r;
}

test('the opening salt star lights the east beacon on one continuous drag, keeping its XP',()=>{
  const r=launch(40);
  const events=step(1.55,{x:1,y:0});
  assert.equal(events.filter(e=>e.type==='beacon').length,1);
  assert.ok(r.litAt[0]>0);
  assert.equal(r.picked,1);assert.equal(r.xp,1);
  assert.equal(r.ember,false);
});

test('one carried ember, no coin ignition or repeated toll, and guard starts before contact',()=>{
  const r=quietBank();
  Object.assign(r,beacons[1]);
  dropMoney(r,r,'coin');step(tick,idle);
  assert.ok(r.coins>0);assert.equal(report().beaconsLit,0);
  r.x=0;r.y=0;
  dropExperience(r,r,2);step(tick,idle);
  const carry=snapshot();
  assert.ok(restore(carry));
  const live=state.run!;
  Object.assign(live,beacons[1]);
  const moth=makeFoe(live,'moth',live.x,live.y);
  moth.telegraph=0;live.foes.push(moth);
  assert.equal(step(tick,idle).filter(e=>e.type==='beacon').length,1);
  assert.equal(live.hp,live.maxHp);
  assert.equal(live.ember,false);
  dropExperience(live,live,1);
  assert.ok(!step(tick,idle).some(e=>e.type==='beacon'));
  assert.equal(live.ember,true);
  assert.equal(live.picked,3);
  step(guardLeft(live)+tick,idle);
  assert.ok(live.hp<live.maxHp);
});

test('lighting on a level-up, draft pause, restored crossing and a fresh voyage are independent',()=>{
  const r=quietBank();
  for(const i of [2,0,1]){
    Object.assign(r,beacons[i]);
    dropExperience(r,r,i===1?xpNeeded(1)-2:1);
    const lights=step(tick,idle).filter(e=>e.type==='beacon');
    assert.equal(lights.length,1);assert.equal(lights[0].value,report().beaconsLit);
  }
  assert.equal(report().beaconsLit,3);
  assert.equal(r.level,2);assert.equal(r.xp,0);assert.equal(r.coins,0);
  assert.ok(Math.abs(guardLeft(r)-crossingSeconds)<1e-8);
  step(.3,idle);assert.equal(r.phase,'draft');
  const saved=snapshot();
  step(3,idle);assert.deepEqual(snapshot(),saved);
  assert.ok(restore(saved));assert.ok(chooseCard(0));
  const live=state.run!;
  const left=guardLeft(live);
  assert.ok(left>0 && left<crossingSeconds);
  dropExperience(live,live,1);
  assert.ok(!step(crossingSeconds,idle).some(e=>e.type==='beacon'));
  assert.equal(live.ember,false);
  assert.equal(guardLeft(live),0);assert.equal(live.outcome,'playing');
  startRun(41);assert.equal(report().beaconsLit,0);
  assert.equal(state.run!.ember,false);
});

test('the first preview tide can light the whole route by steering and collecting real drops',t=>{
  const r=launch(40);
  let next=0,move=idle;
  const lights:number[]=[];
  for(let n=0;n<2000 && r.time<60 && lights.length<3;n++){
    if(r.phase==='draft'){assert.ok(chooseCard(chooseAutoplayCard(r)));continue;}
    assert.equal(r.phase,'field');
    if(r.time>=next){move=steer(r);next=r.time+.18-1e-9;}
    for(const e of step(tick,move))if(e.type==='beacon')lights.push(e.value!);
  }
  assert.deepEqual(lights,[1,2,3]);
  assert.equal(report().beaconsLit,3);
  assert.ok(r.level>1 && r.picked>=xpNeeded(1) && r.hp>0);
  t.diagnostic('East, west and south ignition times: '+r.litAt.map(n=>n.toFixed(2)).join(', '));
});

test('legacy salt totals do not create embers and the three sites clear both harbors',()=>{
  quietBank();
  const legacy=JSON.parse(JSON.stringify(snapshot()));
  delete legacy.run.litAt;delete legacy.run.ember;legacy.run.picked=99;
  assert.ok(restore(legacy));
  assert.equal(state.run!.ember,false);assert.equal(report().beaconsLit,0);
  for(const m of data.maps)for(const b of beacons){
    assert.ok(Math.abs(b.x)+60<m.width/2 && Math.abs(b.y)+60<m.height/2);
    for(const post of data.allLandmarks.filter(p=>p.map===m.id && p.radius))
      assert.ok(Math.hypot(b.x-post.x,b.y-post.y)>post.radius+60);
  }
});

test('a restored crossing survives the next tide without a second ignition',()=>{
  const r=quietBank();
  r.time=data.map.expandEvery-1.5*tick;
  for(const i of [0,1,2]) {
    Object.assign(r,beacons[i]);
    dropExperience(r,r,1);
    step(tick,idle);
    if(i===0){
      assert.equal(r.ring,1);
      const before=snapshot();
      for(const invalid of [{litAt:42},{litAt:[0]},{litAt:[0,-1,0]},{litAt:[2000,0,0]},{ember:1}]){
        assert.equal(restore({...before,run:{...before.run,...invalid}}),false);
        assert.deepEqual(snapshot(),before);
      }
    }
  }
  assert.equal(r.ring,2);
  assert.equal(report().beaconsLit,3);
  const left=guardLeft(r);
  assert.ok(left>4);
  assert.ok(restore(snapshot()));
  const live=state.run!;
  assert.deepEqual(live.litAt,r.litAt);
  assert.equal(guardLeft(live),left);
  dropExperience(live,live,1);
  assert.ok(!step(tick,idle).some(e=>e.type==='beacon'));
  assert.ok(guardLeft(live)<left);
});
