import test from 'node:test';
import assert from 'node:assert/strict';
import { game, searchFirst } from './fixtures.ts';
import {step, startRun, restoreSave} from '../src/rules.ts';
import {settle} from '../src/sim/settlement.ts';

function openScaleDrawer(){
  const s=game(1),drawer=s.crates[0];
  Object.assign(s.player,{x:drawer.x,z:drawer.z});
  step(s,{interact:true});
  step(s,{},1.1);
  assert.ok(drawer.opened);
  return {s,drawer,item:drawer.items[0]};
}

test('满十二格仍可将抽屉里的齿片直接扣入空保险袋，只在入袋时增加350克',()=>{
  const {s,drawer,item}=openScaleDrawer();
  s.bag=Array.from({length:12},(_,i)=>({...item,id:'cargo-'+i,col:i%4,row:Math.floor(i/4)}));
  s.carriedGrams=4200;
  const move={interact:true,insure:true,itemId:item.id};
  const events=step(s,move);
  assert.equal(s.insured,item);
  assert.deepEqual([item.col,item.row,s.carriedGrams,s.bag.length],[0,0,4550,12]);
  assert.ok(!drawer.items.includes(item) && !s.bag.includes(item));
  assert.ok(s.firstPickupComplete);
  assert.deepEqual(events.filter(e=>e.type==='take'||e.type==='pack').map(e=>[e.type,e.id]),
    [['take',item.id],['pack',item.id]]);
  step(s,move);
  assert.equal(s.insured,item);
  assert.equal(s.carriedGrams,4550);
});

test('抽屉直扣保险格在尺寸超出、满重或已有实保件时拒收并原样留柜',()=>{
  for(const reason of ['size','weight','space']){
    const {s,drawer,item}=openScaleDrawer();
    if(reason==='size')item.w=2;
    if(reason==='weight')s.fieldGear.capacity=item.grams-1;
    if(reason==='space'){
      s.insured={...item,id:'sealed',col:0,row:0};
      s.carriedGrams=item.grams;
    }
    const before=structuredClone({remaining:drawer.items,bag:s.bag,insured:s.insured,grams:s.carriedGrams});
    const events=step(s,{interact:true,insure:true,itemId:item.id});
    assert.ok(events.some(e=>e.type==='denied'&&e.kind===reason));
    assert.deepEqual({remaining:drawer.items,bag:s.bag,insured:s.insured,grams:s.carriedGrams},before);
  }
});

test('齿片从秤抽屉直扣且同刻受致命伤，只归档一个原编号、350克和一件入库',()=>{
  const {s,drawer,item}=openScaleDrawer();
  const guard=s.guards[0];
  s.guards=[guard];
  Object.assign(guard,{x:s.player.x,z:s.player.z+1,angle:Math.PI,aimAngle:Math.PI,mode:'engage',windup:.01});
  s.autoFire=false;s.player.hp=1;
  const events=step(s,{interact:true,insure:true,itemId:item.id});
  assert.deepEqual(events.filter(e=>['take','pack','hurt','loss'].includes(e.type)).map(e=>e.type),
    ['take','pack','hurt','loss']);
  assert.equal(s.reason,'health');
  assert.deepEqual(s.lastManifest.map(i=>i.id),[item.id]);
  assert.equal(s.lastReceipt?.insuredId,item.id);
  assert.deepEqual(s.lastReceipt?.warehouseDelta,{teeth:1});
  assert.equal(s.lastRecoveredGrams,350);
  assert.equal(drawer.items.includes(item),false);
  const resumed=game();
  assert.ok(restoreSave(resumed,JSON.parse(JSON.stringify(s))));
  assert.equal(settle(resumed,'lost','health'),false);
  assert.deepEqual(resumed.stockItems.map(i=>i.id),[item.id]);
  assert.equal(resumed.record.runs,1);
});
test('遭遇失联仅保全具体保险件且不会发放两次', () => {
  const s = game();
  searchFirst(s);
  const id = s.bag[0].id;
  step(s, { insure: true });
  step(s, { interact: true });
  assert.equal(s.insured?.id, id);
  settle(s, 'lost', 'health');
  settle(s, 'lost', 'health');
  assert.equal(s.warehouse.teeth, 1);
  assert.equal(s.warehouse.wrap ?? 0, 0);
  assert.equal(s.lastRecoveredGrams, 350);
});
test('带保物在街上遭击倒，交割只保实物并可开始全新一局', () => {
  const s = game();
  searchFirst(s);
  step(s, { insure: true });
  step(s, { interact: true });
  s.guards = s.guards.slice(0, 1);
  Object.assign(s.guards[0], {
    x: s.player.x,
    z: s.player.z + 1,
    mode: 'engage',
    angle: Math.PI,
    windup: .01
  });
  s.autoFire = false;
  s.player.hp = 9;
  step(s, {});
  assert.equal(s.outcome, 'lost');
  assert.equal(s.reason, 'health');
  assert.equal(s.record.runs, 1);
  assert.equal(s.warehouse.teeth, 1);
  assert.equal(s.warehouse.wrap ?? 0, 0);
  assert.equal(s.player.hp, 0);
  startRun(s, 2);
  assert.equal(s.warehouse.teeth, 1);
  assert.equal(s.bag.length, 0);
  assert.equal(s.player.hp, 100);
  assert.equal(s.record.runs, 1);
});
