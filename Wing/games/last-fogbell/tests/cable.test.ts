import {slotAt,placeFirst} from '../src/sim/cargo.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {game} from './fixtures.ts';
import {FIXED_STEP,restoreSave,step} from '../src/rules.ts';
import {content,lootKind} from '../src/data.ts';
import {drawerNameKey,reachableFerry,boardingCue,canGrabCable,guideTarget,timetable} from '../src/sim/ferries.ts';
import {distance} from '../src/sim/geometry.ts';
import {tuningValues} from '../src/sim/catalog.ts';

function approach(gap=3,left=4,index=0){
  const s=game(),exit=timetable('quay')[index];
  s.guards=[];s.tutorialStep=3;
  s.elapsed=exit.end-left-FIXED_STEP;
  Object.assign(s.player,{x:exit.x,z:exit.z+exit.radius+gap});
  step(s);
  return {s,exit};
}

test('抓缆只在当班末四秒、圈外三米内开放，短登舱设置仍生效',()=>{
  const {s,exit}=approach(3,4+FIXED_STEP);
  assert.equal(boardingCue(s,exit,exit.id),'ringApproach');
  step(s);
  assert.equal(boardingCue(s,exit,exit.id),'grabCable');
  assert.equal(boardingCue(s,exit,'q2'),undefined);
  assert.equal(canGrabCable(approach(3.01).s,exit),false);
  assert.equal(canGrabCable(approach(0).s,exit),false);
  assert.equal(canGrabCable(approach(3,5).s,exit),false);
  const original=tuningValues.boardSeconds;
  try{
    tuningValues.boardSeconds=2;
    assert.equal(canGrabCable(s,exit),false);
    tuningValues.boardSeconds=6;
    assert.equal(canGrabCable(approach(3,5).s,exit),false);
  }finally{tuningValues.boardSeconds=original;}
  const z=s.player.z;
  step(s,{cableExitId:'q2'});
  assert.equal(s.player.z,z);
  assert.equal(s.cableExitId,'');
});

test('余半秒仍能指向可抓的吊篮，轻包能赶上，重包同距误班，关舱松缆',()=>{
  for(const heavy of [false,true]){
    const {s,exit}=approach(3,.5);
    if(heavy)s.carriedGrams=s.fieldGear.capacity;
    else assert.equal(guideTarget(s).ferry?.id,exit.id);
    const z=s.player.z;
    const events=step(s,{cableExitId:exit.id});
    assert.ok(events.some(e=>e.type==='cable'));
    assert.equal(s.outcome,'playing');
    assert.ok(s.player.z<z && distance(s.player,exit)>exit.radius);
    assert.equal(boardingCue(s,exit,exit.id),'hauling');
    step(s,{},.6);
    assert.equal(s.cableExitId,'');
    assert.equal(s.outcome,heavy?'playing':'won');
    if(heavy){
      assert.ok(distance(s.player,exit)>exit.radius);
      assert.equal(s.openExitId,'q2');
      const stopped=s.player.z;step(s);assert.equal(s.player.z,stopped);
    }else assert.equal(s.lastReceipt?.exitId,exit.id);
  }
});

test('抓缆按下沿跨显示帧保留，拖行中续档与逐步重放一致，旧档不继承拉力',()=>{
  const {s,exit}=approach();
  step(s,{cableExitId:exit.id},FIXED_STEP/2);
  assert.equal(s.cableExitId,'');
  step(s,{},FIXED_STEP/2);
  assert.equal(s.cableExitId,exit.id);
  const loaded=game(),snapshot=JSON.parse(JSON.stringify(s));
  assert.ok(restoreSave(loaded,snapshot));
  const legacy=game();legacy.cableExitId='q2';delete snapshot.cableExitId;
  assert.ok(restoreSave(legacy,snapshot));assert.equal(legacy.cableExitId,'');
  delete snapshot.searchId;assert.equal(restoreSave(legacy,snapshot),false);
  step(s,{},.3);
  for(let i=0;i<9;i++)step(loaded);
  assert.ok(Math.abs(loaded.secondsFraction-s.secondsFraction)<1e-10);
  assert.deepEqual({...loaded,secondsFraction:s.secondsFraction},s);
  step(s,{},1);step(loaded,{},1);
  assert.deepEqual(loaded.lastReceipt,s.lastReceipt);
  assert.equal(s.outcome,'won');
});

test('身体宽度撞墙不能抓，翻滚脱缆，受击致死优先于入圈',()=>{
  const {s,exit}=approach();
  const wall={...content.map.walls[0],x:exit.x+.5,z:exit.z+3.5,w:.5,d:.6};
  content.map.walls.push(wall);
  try{
    const z=s.player.z;
    step(s,{cableExitId:exit.id});assert.equal(s.player.z,z);assert.equal(s.cableExitId,'');
  }finally{content.map.walls.pop();}
  step(s,{cableExitId:exit.id});step(s,{roll:true,moveX:1});
  assert.equal(s.cableExitId,'');assert.equal(s.stance,'roll');
  const late=approach(.16,1).s;
  const guard=game().guards[0];
  Object.assign(guard,{x:late.player.x,z:late.player.z+.45,mode:'rally',windup:.01});
  late.guards=[guard];late.autoFire=false;late.player.hp=1;
  step(late,{cableExitId:exit.id});
  assert.ok(distance(late.player,exit)<=exit.radius);
  assert.equal(late.reason,'health');assert.equal(late.record.wins,0);
  const last=approach(.4,FIXED_STEP,3);
  step(last.s,{cableExitId:last.exit.id});
  assert.equal(last.s.reason,'timeout');
});

test('收费舱先在票口授权，收缆中船资离包即松脱，正常登舱只交一件',()=>{
  for(const remove of [false,true]){
    const {s,exit}=approach(1,3,1),item=lootKind(exit.fee);
    s.bag.push({kind:item.id,id:'ticket',grams:item.grams,col:0,row:0,w:1,h:1,origin:'locker'});
    s.carriedGrams=item.grams;
    assert.equal(boardingCue(s,exit,exit.id),'fareAuthorize');
    step(s,{cableExitId:exit.id});assert.equal(s.cableExitId,'');
    step(s,{fareExitId:exit.id});assert.equal(s.authorizedExitId,exit.id);
    step(s,{cableExitId:exit.id});assert.equal(s.cableExitId,exit.id);
    if(remove){
      step(s,{itemId:'ticket',insure:true});assert.equal(s.cableExitId,'');
      step(s,{},1);assert.equal(s.outcome,'playing');assert.equal(s.insured?.id,'ticket');
    }else{
      step(s,{},1);assert.equal(s.outcome,'won');
      assert.deepEqual(s.lastReceipt?.paidItems.map(i=>i.id),['ticket']);
    }
  }
});

test('关门的那一拍已换班，不把它算作收缆位移',()=>{
  for(const ticks of [11,12]){
    const {s,exit}=approach(3,ticks*FIXED_STEP);
    assert.equal(!!reachableFerry(s,[exit]),ticks===12);
    step(s,{cableExitId:exit.id});step(s,{},.45);
    assert.equal(s.outcome==='won',ticks===12);
  }
});

test('高亮的自动转向物件两格都指向同一个落点，手动摆放仍按原手势',()=>{
  const bar={id:'bar',kind:'gear',w:2,h:1,col:-1,row:-1,grams:300,origin:'loot'};
  const hint={...bar};
  assert.ok(placeFirst([],hint,{cols:1,rows:2}));
  for(const r of [0,1])assert.deepEqual(slotAt(bar,hint,0,r,false),{col:0,row:0,rotate:true});
  assert.deepEqual(slotAt(bar,null,0,1,false),{col:0,row:1,rotate:false});
  assert.equal(bar.w,2);
  const heart={...bar,kind:'heart'};
  for(const [id,kind,key] of [['husk-g','fallen','wardenRemains'],['bundle-2','groundBundle','looseWeight']]){
    assert.equal(drawerNameKey(id,{kind,items:[bar]}),kind);
    assert.equal(drawerNameKey(id,{kind,items:[heart]}),key);
  }
});
