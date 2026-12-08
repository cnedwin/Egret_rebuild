import test from 'node:test';
import assert from 'node:assert/strict';
import { game } from './fixtures.ts';
import { demoInput, demoSeed, demoSpeed, demoKit, demoBlueprint, demoWatchGate, voyageOutcome } from '../src/autoplay.ts';
import {installHeart,installPlan,selectFieldKit} from '../src/sim/workbench.ts';
import {createState} from '../src/state.ts';
import { FIXED_STEP, step, startRun, restoreSave } from '../src/rules.ts';
import { streetFraming } from '../src/sim/framing.ts';
import {timetable} from '../src/sim/ferries.ts';
import {distance,visible} from '../src/sim/geometry.ts';

test('街面快进跨过路口时跟镜焦点仍在折灯两米内',()=>{
  const s=game(5);
  const shot=streetFraming(s,{x:s.player.x+24,z:s.player.z-32},0,0);
  assert.ok(Math.hypot(shot.x-s.player.x,shot.focusZ-s.player.z)<=2.00001);
});

test('首班出勤在一分钟试玩内展示灯下眼睛、真搜查、全城调头和七件货单', () => {
  const s = game(5);
  const events = new Set<string>();
  let realSeconds = 0;
  let seenInLight = false;
  let livingWhenBellRang = 0;
  while (s.active) {
    realSeconds += FIXED_STEP / demoSpeed(s);
    for (const event of step(s, demoInput(s))) {
      events.add(event.type);
      if (event.type === 'bell' && event.kind === '10') {
        livingWhenBellRang = s.guards.filter(g => g.hp > 0 && g.mode === 'rally').length;
      }
    }
    const gate=demoWatchGate(s);
    if(gate && [483,485.2,491.8].some(t=>Math.abs(s.elapsed-t)<.01)){
      for(const id of ['ticker-2','cup-2']){
        const g=s.guards.find(g=>g.id===id)!;
        assert.ok(g.hp>0 && visible(s.player,g));
        assert.equal(g.mode,s.elapsed<485?'patrol':'rally');
        if(s.elapsed<485)assert.ok(distance(g,gate)>10);
        if(s.elapsed>491)assert.ok(distance(g,gate)<3);
      }
    }
    seenInLight ||= !!s.litThreatId;
  }
  assert.equal(s.outcome, 'won');
  assert.ok(seenInLight && livingWhenBellRang >= 2);
  for (const key of ['search','opened','take','pack','shot','hit','fall','call','bell','win']) assert.ok(events.has(key), key);
  assert.equal(s.lastManifest.length, 7);
  assert.equal(s.lastRecoveredGrams, 2900);
  assert.ok(realSeconds < 60);
});
test('首趟末钟连续跟拍至少四秒后入圈，三城归舱后复鸣，重访栈桥失联时实保一件',()=>{
  const s=createState(),visited=new Set<string>();let streetSeconds=0,firstBellSeconds=0,postSeconds=0;
  for(let run=0;run<15&&!s.heartInstalled;run++){
    const kit=demoKit(s);assert.ok(selectFieldKit(s,kit.district,kit.weapon));
    startRun(s,demoSeed(s));visited.add(s.currentDistrictId);
    while(s.active){
      const speed=demoSpeed(s);
      if(run===0 && demoWatchGate(s)){
        assert.equal(speed,s.rallyExitId?1.4:3);
        if(s.rallyExitId)firstBellSeconds+=FIXED_STEP;
        else postSeconds+=FIXED_STEP;
      }
      streetSeconds+=FIXED_STEP/speed;step(s,demoInput(s));
    }
    if(run===0)assert.ok(s.lastManifest.some(i=>i.origin==='scale-drawer'));
    assert.equal(s.outcome,'won');
    for(let n=0;n<2;n++){
      const plan=demoBlueprint(s);if(plan)assert.ok(installPlan(s,plan.id));
    }
    installHeart(s);
  }
  assert.equal(visited.size,3);assert.ok(s.heartInstalled);assert.equal(voyageOutcome(s),'won');
  assert.ok(postSeconds>=3.95 && postSeconds<=4.05);
  assert.ok(firstBellSeconds>6 && firstBellSeconds<10);
  assert.ok(firstBellSeconds/1.4>4);assert.ok(streetSeconds<20);assert.equal(s.warehouse.heart,0);
  const loaded=createState();assert.ok(restoreSave(loaded,JSON.parse(JSON.stringify(s))));
  assert.ok(selectFieldKit(loaded,'quay','pin'));startRun(loaded,1);assert.ok(loaded.active);
  assert.equal(loaded.heartInstalled,true);assert.equal(loaded.runId,s.runId+1);assert.equal(loaded.remainingSeconds,540);
  const revisit=demoKit(s);
  assert.ok(selectFieldKit(s,revisit.district,revisit.weapon));startRun(s,demoSeed(s));
  while(s.active)step(s,demoInput(s));
  assert.equal(s.outcome,'lost');assert.equal(s.lastManifest.length,1);
  assert.equal(s.lastManifest[0].id,s.insured?.id);assert.ok(s.heartInstalled);
});
test('廊市试航保留栈桥首胜货单，经过整备再持簧梭枪开柜',()=>{
  const s=game(5);let wall=0;
  while(s.active){wall+=FIXED_STEP/demoSpeed(s);step(s,demoInput(s,{}));}
  assert.equal(s.outcome,'won');assert.equal(voyageOutcome(s),'playing');
  assert.ok(installPlan(s,'bench1'));assert.ok(installPlan(s,'gun1'));
  const kit=demoKit(s);assert.ok(selectFieldKit(s,kit.district,kit.weapon));startRun(s,5);
  assert.equal(s.currentDistrictId,'arcade');assert.equal(s.weaponId,'reed');
  while(s.active&&!s.crates.some(c=>c.kind==='locker'&&c.opened)){wall+=FIXED_STEP/demoSpeed(s);step(s,demoInput(s,{}));}
  assert.ok(s.crates.some(c=>c.kind==='locker'&&c.opened));
  assert.ok(wall<35,'两趟街面时间 '+wall);
  while(s.active)step(s,demoInput(s,{}));
  assert.equal(s.outcome,'won');assert.equal(voyageOutcome(s),'playing');
});
