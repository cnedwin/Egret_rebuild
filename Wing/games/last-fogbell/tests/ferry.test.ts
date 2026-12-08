import test from 'node:test';
import assert from 'node:assert/strict';
import {game,searchFirst} from './fixtures.ts';
import {step,startRun,restoreSave,FIXED_STEP} from '../src/rules.ts';
import {content,lootKind} from '../src/data.ts';
import {boardingCue,boardingStart,currentFerry,guideTarget,missingFare,packSailing,reachableFerry,timetable} from '../src/sim/ferries.ts';
import {distance,pathDirection,walkingDistance} from '../src/sim/geometry.ts';

test('四班的十五秒窗口左闭右开，零点关闭末班',()=>{
  const s=game();
  assert.deepEqual(timetable('quay').map(e=>e.fee),['','key','cell','']);
  assert.deepEqual(timetable('arcade').map(e=>e.start),[510,540,570,600]);
  for(const [time,id] of [[479.999,''],[480,'q1'],[494.999,'q1'],[495,'q2'],[510,'q3'],[525,'q4'],[540,'']] as const){
    s.elapsed=time;assert.equal(currentFerry(s)?.id??'',id);
  }
  s.elapsed=540-FIXED_STEP;step(s);
  assert.equal(s.reason,'timeout');
});

function atDock(id:string,items:number){
  const s=game(),e=content.exits.find(e=>e.id===id)!;
  s.guards=[];s.elapsed=e.start;Object.assign(s.player,{x:e.x,z:e.z});
  const item=lootKind(e.fee);
  for(let i=0;i<items;i++)s.bag.push({id:'cargo-'+i,kind:e.fee,w:1,h:1,col:i,row:0,grams:item.grams,origin:'locker'});
  s.carriedGrams=items*item.grams;
  step(s);return {s,e};
}
for(const id of ['q2','q3']){
  test(id+' 普通包确认后不预扣，余四秒仅交一件，续档不会再扣',()=>{
    const {s,e}=atDock(id,2);
    step(s,{fareExitId:id});
    assert.equal(s.authorizedExitId,id);assert.equal(s.bag.length,2);
    const loaded=game();restoreSave(loaded,JSON.parse(JSON.stringify(s)));
    loaded.elapsed=e.end-4-FIXED_STEP;step(loaded);
    assert.equal(loaded.outcome,'won');assert.equal(loaded.bag.length,1);
    assert.equal(loaded.lastRecoveredGrams,lootKind(e.fee).grams);
    assert.equal(loaded.warehouse[e.fee],1);
    step(loaded);assert.equal(loaded.record.wins,1);
  });
}
test('授权后移入保险袋或丢下船资，当步恢复缴资提示并列明缺额',()=>{
  for(const change of ['insure','drop'] as const){
    const {s,e}=atDock('q2',1);
    step(s,{fareExitId:e.id});assert.equal(s.authorizedExitId,e.id);
    const events=step(s,{[change]:true,itemId:s.bag[0].id});
    assert.equal(s.authorizedExitId,'');assert.equal(missingFare(s,e),1);
    assert.ok(events.some(event=>event.type==='fareMissing' && event.id===e.id));
    assert.ok(s.elapsed<boardingStart(e));s.elapsed=e.end-6;step(s);
    assert.equal(boardingCue(s,e,e.id),'fareAuthorize');
  }
});
test('保险格里的轴钥不能出票，撤回、失联和换班不扣船资',()=>{
  const {s,e}=atDock('q2',1);
  step(s,{insure:true,itemId:s.bag[0].id});step(s,{fareExitId:e.id});
  assert.equal(s.authorizedExitId,'');s.elapsed=e.end-3;step(s);assert.equal(s.outcome,'playing');
  step(s,{insure:true});step(s,{fareExitId:e.id});
  assert.equal(s.outcome,'won');
  for(const reason of ['cancel','miss','death','removed']){
    const {s,e}=atDock('q3',1);
    step(s,{fareExitId:e.id});
    if(reason==='cancel')step(s,{fareExitId:e.id});
    if(reason==='removed')step(s,{drop:true,itemId:s.bag[0].id});
    if(reason==='death')s.player.hp=0;
    s.elapsed=reason==='miss'?e.end:e.end-3;step(s);
    assert.equal(s.outcome,reason==='death'?'lost':'playing');
    assert.equal(s.lastReceipt?.paidItems[0]?.kind ?? '','');assert.equal(s.bag.length,reason==='removed'?0:1);
    if(reason==='miss')assert.equal(s.authorizedExitId,'');
  }
});
test('误过油灯驳还能沿侧巷跑到免费末班',t=>{
  const {s}=atDock('q3',0),last=content.exits.find(e=>e.id==='q4')!;
  s.elapsed=525;
  while(s.active){
    const d=distance(s.player,last)>.4?pathDirection(s.player,last):{x:0,z:0};
    step(s,{moveX:d.x,moveZ:d.z});
  }
  assert.equal(s.openExitId,'q4');assert.equal(s.outcome,'won');
  t.diagnostic('末班登舱 '+s.elapsed.toFixed(2)+' 秒');
});

test('续玩保留原巡逻伤势、已开柜和剩余物资，重复读取无增量',()=>{
  const s=game(5);s.guards[0].hp=7;
  s.crates[0].opened=true;s.crates[0].items.pop();
  const saved=structuredClone(s),loaded=game(9);
  assert.ok(restoreSave(loaded,saved));assert.deepEqual(loaded,s);
  assert.ok(restoreSave(loaded,saved));assert.deepEqual(loaded,s);
});

test('首件取走后指路，自选口与靠岸口独立，到期报出下一班',()=>{
  const s=game();
  assert.equal(guideTarget(s).drawer?.id,'scale-drawer');
  s.tutorialStep=3;assert.equal(guideTarget(s).drawer,undefined);
  assert.equal(guideTarget(s).ferry?.id,'q1');
  s.guidedExitId='q2';s.elapsed=487;
  assert.equal(currentFerry(s)?.id,'q1');assert.equal(guideTarget(s).ferry?.id,'q2');
  assert.equal(boardingStart(guideTarget(s).ferry!),506);
  const barge=atDock('q3',1);
  s.elapsed=510;s.bag=barge.s.bag;Object.assign(s.player,{x:barge.e.x,z:barge.e.z});
  const next=guideTarget(s);
  assert.equal(next.expired?.id,'q2');assert.equal(next.ferry?.id,'q3');
  assert.equal(boardingStart(next.ferry!),521);
});

test('08:15 在秤盘吊篮误班，即使备齐两种船资也直接指向能赶上的免费末班',()=>{
  const s=game(),[lift,,,last]=timetable('quay');
  s.guards=[];s.elapsed=lift.end;s.guidedExitId=lift.id;
  Object.assign(s.player,{x:lift.x,z:lift.z});
  s.bag=[...atDock('q2',1).s.bag,...atDock('q3',1).s.bag];
  s.bag[1].id='cargo-1';s.bag[1].col=1;s.carriedGrams=s.bag.reduce((sum,it)=>sum+it.grams,0);
  const route=guideTarget(s);
  assert.equal(route.expired?.id,lift.id);assert.equal(route.ferry?.id,last.id);
  while(s.active){
    const d=distance(s.player,last)>1?pathDirection(s.player,last):{x:0,z:0};
    step(s,{moveX:d.x,moveZ:d.z});
  }
  assert.equal(s.openExitId,last.id);assert.equal(s.outcome,'won');
});

test('船资在保险格时不推荐收费口，最后一秒够不到光圈时也不报方位',()=>{
  const {s,e}=atDock('q2',1);
  assert.equal(reachableFerry(s)?.id,e.id);
  step(s,{insure:true,itemId:s.bag[0].id});assert.notEqual(reachableFerry(s)?.id,e.id);
  s.elapsed=539;s.guidedExitId=e.id;
  assert.equal(guideTarget(s).ferry,undefined);
});

test('空手失联并读档重试仍教首柜，成功装袋后再次失联也会记住',()=>{
  const s=game();
  assert.ok(guideTarget(s).drawer);
  s.guidedExitId='q2';assert.equal(guideTarget(s).drawer,undefined);assert.equal(guideTarget(s).ferry?.id,'q2');
  s.player.hp=0;step(s,{});assert.equal(s.outcome,'lost');
  assert.ok(restoreSave(s,structuredClone(s)));startRun(s,2);s.guards=[];
  assert.equal(guideTarget(s).drawer?.id,'scale-drawer');
  searchFirst(s);assert.equal(s.firstPickupComplete,true);
  s.player.hp=0;step(s,{});assert.ok(restoreSave(s,structuredClone(s)));startRun(s,3);
  assert.equal(guideTarget(s).drawer,undefined);assert.equal(guideTarget(s).ferry?.id,'q1');
});

test('秤盘吊篮鸣末钟时背包仍报票孔门的登舱倒数，两班分别具名',()=>{
  const s=game();s.guidedExitId='q2';s.elapsed=487;s.rallyExitId='q1';
  const {tracked,bell}=packSailing(s);
  assert.equal(tracked?.id,guideTarget(s).ferry?.id);assert.equal(tracked?.id,'q2');
  assert.equal(boardingStart(tracked!)-s.elapsed,19);
  assert.equal(bell?.id,'q1');assert.equal(bell!.end-s.elapsed,8);assert.notEqual(tracked!.zh,bell!.zh);
});

test('距秤盘吊篮直线约 22 米，余五秒须按绕墙的 24 米判定',()=>{
  const s=game(),lift=timetable('quay')[0];
  Object.assign(s.player,{x:-20,z:-30});s.elapsed=490;
  assert.equal(Math.round(distance(s.player,lift)),22);
  assert.equal(Math.round(walkingDistance(s.player,lift)),24);
  assert.equal(reachableFerry(s,[lift]),undefined);
  s.elapsed=489;assert.equal(reachableFerry(s,[lift])?.id,lift.id);
});

test('开放中绕路或收起轴钥会重选自动路线，手选班次则保留并标出不可达',()=>{
  const {s,e}=atDock('q2',1),[first]=timetable('quay');
  s.tutorialStep=3;s.elapsed=490;
  Object.assign(s.player,{x:first.x,z:first.z});
  assert.equal(guideTarget(s).ferry?.id,first.id);
  Object.assign(s.player,{x:e.x,z:e.z});
  assert.equal(guideTarget(s).ferry?.id,e.id);
  assert.equal(s.guidedExitId,'');
  assert.equal(packSailing(s).tracked?.id,e.id);
  step(s,{insure:true,itemId:s.bag[0].id});
  assert.notEqual(guideTarget(s).ferry?.id,e.id);
  s.guidedExitId=e.id;
  assert.equal(guideTarget(s).ferry?.id,e.id);
  assert.equal(guideTarget(s).unreachable,true);
  assert.equal(boardingCue(s,first,e.id),undefined);
  step(s,{insure:true});
  assert.equal(guideTarget(s).unreachable,false);
});
test('首次打开秤抽屉仍在教学导航时，背包显示可达首班的登舱时刻',()=>{
  const s=game();
  const drawer=s.crates.find(c=>c.id==='scale-drawer')!;
  Object.assign(s.player,{x:drawer.x,z:drawer.z});
  step(s,{interact:true});step(s,{},1.1);
  assert.ok(drawer.opened);
  assert.equal(guideTarget(s).drawer?.id,drawer.id);
  assert.equal(packSailing(s).tracked?.id,'q1');
  assert.equal(boardingStart(packSailing(s).tracked!),491);
});
