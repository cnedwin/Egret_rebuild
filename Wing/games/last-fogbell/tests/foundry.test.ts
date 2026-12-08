import {stock} from './fixtures.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {createState} from '../src/state.ts';
import {startRun, step, restoreSave} from '../src/rules.ts';
import {settle} from '../src/sim/settlement.ts';
import {installHeart} from '../src/sim/workbench.ts';
import {stageCargo} from '../src/sim/cargo.ts';
import {packing} from '../src/sim/packing.ts';
import {boardingCue,timetable,northSalvage,guideTarget,drawerNameKey,guideLocation} from '../src/sim/ferries.ts';
import {guardStep} from '../src/sim/guards.ts';
import {strikeReaches,strikeOutline} from '../src/sim/strikes.ts';
import {streetFraming} from '../src/sim/framing.ts';
import {visible,distance} from '../src/sim/geometry.ts';
import {demoInput} from '../src/autoplay.ts';
import {claspPosition,weightSource} from '../src/sim/pendulum.ts';

test('默认拨针器蹲行瞄准背扣，从射程内走到解扣不耗弹；主动击发仍能命中',()=>{
  const s=createState();s.unlockedDistrictIds.push('foundry');s.selectedDistrictId='foundry';startRun(s,3);
  const clasp=weightSource(s)!,keeper=s.guards.find(g=>g.id===clasp.carrierId)!;
  s.guards=[keeper];Object.assign(keeper,{x:0,z:0,angle:0,pauseUntil:30});
  Object.assign(s.player,{x:0,z:-4});assert.ok(s.autoFire);assert.equal(s.weaponId,'pin');
  const mag=s.magazineRounds;
  step(s,{crouch:true,aimX:0,aimZ:1});
  for(let t=0;t<150 && !s.bag.length;t++){
    step(s,{moveZ:s.player.z< -1.5?1:0,aimX:0,aimZ:1,interact:s.player.z>=-1.5,itemId:clasp.items[0]?.id});
  }
  assert.equal(s.bag[0]?.kind,'heart');assert.equal(s.magazineRounds,mag);assert.equal(s.shots,0);
  const before=s.player.z;
  for(let n=0;n<30;n++){
    step(s,{moveZ:-1,aimX:0,aimZ:1});
    assert.equal(s.shots,0);assert.equal(s.hits,0);assert.equal(s.magazineRounds,mag);
  }
  assert.ok(s.player.z<before);
  const resumed=createState();assert.ok(restoreSave(resumed,JSON.parse(JSON.stringify(s))));
  step(resumed,{aimX:0,aimZ:1});assert.equal(resumed.shots,0);
  step(resumed,{crouch:true,aimX:0,aimZ:1});assert.equal(resumed.hits,1);
  step(s,{fire:true,aimX:0,aimZ:1});assert.equal(s.hits,1);
});
test('选渡口后可重新追踪背扣与残骸，装袋随即恢复原渡口',()=>{
  const s=createState();s.selectedDistrictId='foundry';s.unlockedDistrictIds.push('foundry');startRun(s,3);
  const chosen=timetable('foundry')[2];s.guidedExitId=chosen.id;
  assert.equal(guideTarget(s).ferry?.id,chosen.id);
  s.trackWeight=true;const clasp=weightSource(s)!;assert.equal(guideTarget(s).drawer?.id,clasp.id);
  const g=s.guards.find(g=>g.id===clasp.carrierId)!;s.guards=[g];
  Object.assign(g,{x:0,z:0,hp:1});Object.assign(s.player,{x:0,z:-1});
  step(s,{fire:true,aimZ:1});const body=guideTarget(s).drawer!;assert.equal(body.id,'husk-'+g.id);
  packing(s,1,{interact:true},false,[]);packing(s,1/30,{interact:true,itemId:body.items.find(i=>i.kind==='heart')!.id},false,[]);
  assert.equal(guideTarget(s).ferry?.id,chosen.id);
});
test('炉庭母摆占四格，失联后重置；末班交割、续档与复鸣各保留一个实物去向',()=>{
  const s=createState();s.unlockedDistrictIds.push('arcade','foundry');s.selectedDistrictId='foundry';
  const collect=()=>{
    const c=weightSource(s)!;
    const heart=c.items.find(i=>i.kind==='heart')!;
    assert.equal(heart.grams,2200);assert.equal(heart.w*heart.h,4);
    const keeper=s.guards.find(g=>g.id===c.carrierId)!;
    Object.assign(s.player,claspPosition(keeper));s.crouched=true;
    packing(s,.04,{interact:true,itemId:heart.id},false,[]);
    assert.equal(s.bag[0].id,heart.id);
    return heart;
  };
  startRun(s,3);assert.equal(s.guards.length,18);
  assert.equal(new Set(s.crates.map(c=>c.id)).size,s.crates.length);
  const first=collect();packing(s,.04,{drop:true,itemId:first.id},false,[]);
  assert.equal(s.crates.flatMap(c=>c.items).filter(i=>i.kind==='heart').length,1);
  settle(s,'lost','down');assert.equal(s.warehouse.heart,undefined);
  startRun(s,4);const second=collect();assert.notEqual(first.id,second.id);
  const exit=timetable('foundry')[3];Object.assign(s.player,{x:exit.x,z:exit.z});s.elapsed=exit.end-3;
  step(s,{});assert.equal(s.outcome,'won');assert.equal(s.lastManifest[0].id,second.id);
  const copy=createState();assert.ok(restoreSave(copy,s));startRun(copy,8);
  assert.ok(copy.crates.every(c=>!c.items.some(i=>i.kind==='heart')));
  assert.ok(installHeart(s));assert.equal(s.warehouse.heart,0);assert.ok(!installHeart(s));
  assert.ok(restoreSave(copy,s));assert.ok(copy.heartInstalled);
  startRun(copy,9);assert.ok(copy.active);assert.ok(copy.crates.every(c=>!c.items.some(i=>i.kind==='heart')));
});
test('正面、站立和已交战时不能解扣；四格不连通时母摆仍留在背架',()=>{
  const s=createState();s.unlockedDistrictIds.push('foundry');s.selectedDistrictId='foundry';startRun(s,4);
  const c=weightSource(s)!,g=s.guards.find(g=>g.id===c.carrierId)!;
  const tryTake=()=>packing(s,1/30,{interact:true,itemId:c.items[0].id},false,[]);
  Object.assign(g,{x:0,z:0,angle:0});
  Object.assign(s.player,{x:0,z:1});s.crouched=true;tryTake();assert.equal(s.bag.length,0);
  s.player.z=-1;s.crouched=false;tryTake();assert.equal(s.bag.length,0);
  s.crouched=true;g.mode='engage';tryTake();assert.equal(s.bag.length,0);
  g.mode='patrol';s.fieldGear.cols=1;tryTake();assert.equal(s.bag.length,0);assert.equal(c.items.length,1);
  s.fieldGear.cols=4;s.fieldGear.capacity=2199;tryTake();assert.equal(s.carriedGrams,0);
  s.fieldGear.capacity=2200;tryTake();assert.equal(s.carriedGrams,2200);assert.equal(weightSource(s),undefined);
});
test('司摆倒地时原件转到残骸，先潜取再击倒不会多出母摆',()=>{
  for(const steal of [false,true]){
    const s=createState();s.unlockedDistrictIds.push('foundry');s.selectedDistrictId='foundry';startRun(s,1);
    const c=weightSource(s)!,id=c.items[0].id,g=s.guards.find(g=>g.id===c.carrierId)!;
    Object.assign(g,{x:0,z:0,angle:0,hp:20});s.guards=[g];
    Object.assign(s.player,{x:0,z:-1});s.crouched=true;
    if(steal)packing(s,1/30,{interact:true},false,[]);
    step(s,{fire:true,aimZ:1,aimX:0});assert.equal(g.hp,0);
    const corpse=s.crates.find(box=>box.id==='husk-'+g.id)!;
    assert.equal(corpse.items.some(i=>i.id===id),!steal);
    assert.ok(corpse.items.some(i=>i.kind==='lens'));
    if(!steal){
      Object.assign(s.player,{x:g.x,z:g.z});packing(s,1,{interact:true},false,[]);
      assert.ok(corpse.opened);packing(s,1/30,{interact:true,itemId:id},false,[]);
    }
    assert.equal(s.bag[0].id,id);assert.ok(s.crates.every(box=>box.items.every(i=>i.kind!=='heart')));
  }
});
test('罩炉卒亮区的左右边、弧顶与墙后逐点结算',()=>{
  const s=createState();startRun(s);const g=s.guards[0];s.guards=[g];
  Object.assign(g,{kind:'mantle',x:0,z:8,angle:0,aimAngle:0,mode:'engage',cooldown:2});
  for(const [angle,r,hit] of [[-44.9,1,true],[-45.1,1,false],[44.9,1,true],[45.1,1,false],[0,2.239,true],[0,2.241,false]] as const){
    Object.assign(s.player,{x:g.x+r*Math.sin(angle*Math.PI/180),z:g.z+r*Math.cos(angle*Math.PI/180),hp:100});
    g.windup=.01;assert.equal(strikeReaches(g,s.player),hit);guardStep(s,.02,[]);assert.equal(s.player.hp,hit?76:100);
  }
  Object.assign(g,{x:-10,z:-4,angle:0,aimAngle:0,windup:.01});
  assert.ok(strikeOutline(g).every(p=>p.z<=1.001));
  Object.assign(s.player,{x:-10,z:-3.01,hp:100});assert.ok(strikeReaches(g,s.player));
  s.player.z=-2.99;guardStep(s,.02,[]);assert.equal(s.player.hp,100);
});
test('北岸补料可选；末钟下有目视进场的存活巡逻者',()=>{
  const s=createState();startRun(s,5);s.tutorialStep=3;
  assert.equal(northSalvage(s)?.id,'north-drawer');assert.ok(guideTarget(s).ferry);
  s.trackSalvage=true;assert.equal(guideTarget(s).drawer?.id,'north-drawer');s.trackSalvage=false;
  const gate=timetable('quay')[0],start=new Map<string,number>(),closing=new Set<string>();let bothInFrame=false;
  while(s.active){
    step(s,demoInput(s,{}));
    if(!s.rallyExitId)continue;
    let advancing=0;
    for(const g of s.guards.filter(g=>g.hp>0&&g.mode==='rally'&&visible(s.player,g)&&distance(s.player,g)<23)){
      // 投影至真实的 960×540 取景框，必须同时看得到吊篮与追兵上身。
      const cam=streetFraming(s,s.player,s.elapsed-(gate.end-10),0);
      const vy=.28-cam.y,vz=cam.focusZ-cam.z,norm=Math.hypot(vy,vz),focal=270/Math.tan(cam.fov*Math.PI/360);
      const onStreet=(p:{x:number,z:number},h:number)=>{
        const y=h-cam.y,z=p.z-cam.z,depth=(y*vy+z*vz)/norm;
        const px=480+focal*(p.x-cam.x)/depth,py=270-focal*(-vz*y+vy*z)/(norm*depth);
        return depth>0 && px>22 && px<938 && py>108 && py<420;
      };
      if(!onStreet(gate,1)||!onStreet(g,1.6))continue;
      const d=distance(gate,g);if(!start.has(g.id))start.set(g.id,d);const gain=start.get(g.id)!-d;if(gain>2)advancing++;if(gain>5)closing.add(g.id);
    }
    bothInFrame ||= advancing>=2;
  }
  assert.ok(bothInFrame);assert.ok(closing.has('cup-2')&&closing.has('ticker-2'));assert.ok(s.benchReceipt);
});

test('司摆第三击锁定敲地，半径四米内受 28 点伤害，越过圆边可避开',()=>{
  for(const [radius,damage] of [[3.99,28],[4.01,0]]){
    const s=createState();s.unlockedDistrictIds.push('foundry');s.selectedDistrictId='foundry';startRun(s,2);
    const boss=s.guards.find(g=>g.kind==='warden')!;s.guards=[boss];
    Object.assign(boss,{x:0,z:0,angle:0,mode:'engage',swingCount:2,cooldown:0});
    Object.assign(s.player,{x:0,z:1.8});guardStep(s,1/30,[]);
    assert.equal(boss.windup,1.5);assert.ok(boss.pulse);
    s.player.z=radius;
    for(let i=0;i<46;i++)guardStep(s,1/30,[]);
    assert.equal(s.player.hp,100-damage);
  }
});
test('炉庭续玩保留开柜状态、司摆巡点与母摆的唯一编号',()=>{
  const s=createState();s.unlockedDistrictIds.push('foundry');s.selectedDistrictId='foundry';startRun(s,4);
  s.crates.find(c=>c.id==='cradle-tools')!.opened=true;
  step(s,{},1);
  const saved=structuredClone(s),copy=createState();
  assert.ok(restoreSave(copy,saved));assert.ok(restoreSave(copy,saved));
  assert.deepEqual(copy,s);
  assert.equal(copy.crates.flatMap(c=>c.items).filter(i=>i.kind==='heart').length,1);
});

test('最后十秒主提示从赶圈变为留圈，收费班先确认船资',()=>{
  const s=createState();startRun(s);
  for(const e of timetable('quay').slice(0,2)){
    s.rallyExitId=e.id;s.elapsed=e.end-8;
    Object.assign(s.player,{x:e.x+6,z:e.z});assert.equal(boardingCue(s,e,e.id),'ringApproach');
    s.player.x=e.x;assert.equal(boardingCue(s,e,e.id),e.fee?'fareAuthorize':'ringHold');
    s.authorizedExitId=e.id;assert.equal(boardingCue(s,e,e.id),'ringHold');
    s.rallyExitId='';assert.equal(boardingCue(s,e,e.id),undefined);
  }
});

test('炉庭四班在 540、585、630、675 秒交接，只在成功登舱时扣除本班实物',()=>{
  const shifts=timetable('foundry');
  assert.deepEqual(shifts.map(e=>[e.id,e.start,e.end,e.fee,e.quantity]),[
    ['f1',540,585,'',0],['f2',585,630,'key',1],['f3',630,675,'cell',2],['f4',675,720,'',0]
  ]);
  for(const e of shifts){
    const s=createState();s.unlockedDistrictIds.push('foundry');s.selectedDistrictId='foundry';
    if(e.fee){stock(s,{[e.fee]:e.quantity});for(let i=0;i<e.quantity;i++)assert.ok(stageCargo(s,e.fee));}
    startRun(s,3);
    const sources=s.crates.filter(c=>!c.carrierId);
    assert.equal(sources.length,20);
    assert.deepEqual(['drawer','locker','strongbox','husk'].map(k=>sources.filter(c=>c.kind===k).length),[8,5,3,4]);
    assert.equal(new Set(s.guards.map(g=>g.kind)).size,6);
    s.elapsed=e.start-1/30;Object.assign(s.player,{x:e.x,z:e.z});step(s,{});
    assert.equal(s.openExitId,e.id);
    if(e.fee){
      step(s,{fareExitId:e.id});assert.equal(s.authorizedExitId,e.id);assert.equal(s.bag.length,e.quantity);
      step(s,{fareExitId:e.id});assert.equal(s.authorizedExitId,'');assert.equal(s.bag.length,e.quantity);
    }
    s.elapsed=e.end-4-1/30;step(s,{});if(e.fee){assert.equal(s.active,true);step(s,{fareExitId:e.id});}
    assert.equal(s.outcome,'won');assert.equal(s.lastReceipt!.paidItems.length,e.quantity);assert.equal(s.lastRecoveredGrams,0);
    assert.equal(settle(s,'won','escaped',e),false);
  }
});

test('北岸与炉庭的路标按选中实物给出各自的名称、方位和距离',()=>{
  const s=createState();startRun(s);s.tutorialStep=3;s.trackSalvage=true;
  const north=guideTarget(s).drawer!;
  assert.equal(drawerNameKey(north.id),'northGoal');
  assert.deepEqual(guideLocation({x:-5,z:-12},north),{dir:'north',meters:7});
  settle(s,'lost','down');s.unlockedDistrictIds.push('foundry');s.selectedDistrictId='foundry';startRun(s);
  const cradle=guideTarget(s).drawer!;
  assert.equal(drawerNameKey(cradle.id),'cradleGoal');
  assert.deepEqual(guideLocation({x:cradle.x+3,z:cradle.z-4},cradle),{dir:'sw',meters:5});
});
