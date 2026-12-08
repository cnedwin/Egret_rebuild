import test from 'node:test';
import assert from 'node:assert/strict';
import {game,advance} from './fixtures.ts';
import {step, restoreSave} from '../src/rules.ts';
import {settle} from '../src/sim/settlement.ts';
import {content} from '../src/data.ts';
import {createState,type Item} from '../src/state.ts';
const part=(kind='spring',id='a'):Item=>{
  const d=content.loot.find(o=>o.id===kind)!;
  return {kind,id,w:d.w,h:d.h,grams:d.grams,col:0,row:0,origin:'drawer'};
};
test('五种搜查模板分别在指定秒数揭示原柜、每次仅取指定的一件',()=>{
  for(const [kind,seconds] of [['drawer',1],['locker',1.8],['husk',1.2],['strongbox',2.4],['fallen',.8]] as const){
    const s=game();s.guards=[];s.crates=[{x:s.player.x,z:s.player.z,id:'c',kind,opened:false,items:[part(),part('key','k')]}];
    const c=s.crates[0];step(s,{interact:true});advance(s,seconds-2/30);assert.equal(c.opened,false);
    step(s);assert.equal(c.opened,true);step(s,{interact:true,itemId:'k'});
    assert.deepEqual(c.items.map(i=>i.id),['a']);assert.equal(s.bag[0].id,'k');
    const other=createState();assert.ok(restoreSave(other,JSON.parse(JSON.stringify(s))));
    assert.deepEqual(other.crates.find(b=>b.id==='c'),c);settle(s,'won','escaped');assert.equal(c.items.length,1);
  }
});
test('长件可指定旋转位置，重叠和越界不会改变原件或扣重',()=>{
  const s=game();s.guards=[];s.bag=[part(),{...part('key','k'),col:2,row:0}];s.carriedGrams=700;
  step(s,{itemId:'a',arrange:{col:2,row:0,rotate:true}});assert.equal(s.bag[0].w,1);
  step(s,{itemId:'a',arrange:{col:3,row:2,rotate:true}});assert.equal(s.bag[0].col,0);
  step(s,{itemId:'a',arrange:{col:2,row:2,rotate:true}});
  assert.deepEqual([s.bag[0].col,s.bag[0].row,s.bag[0].w,s.bag[0].h],[2,2,2,1]);assert.equal(s.carriedGrams,700);
});
test('保险件丢弃后可按同一编号拾回，重读存档不会再生成一件',()=>{
  const s=game();s.guards=[];s.crates=[];s.bag=[part('key','k')];s.carriedGrams=150;
  step(s,{insure:true,itemId:'k'});step(s,{drop:true,itemId:'k'});
  assert.equal(s.insured,null);assert.equal(s.carriedGrams,0);assert.equal(s.crates[0].items[0].id,'k');
  const other=createState();restoreSave(other,JSON.parse(JSON.stringify(s)));
  step(other,{interact:true,itemId:'k',arrange:{col:3,row:2}});
  assert.equal(other.bag[0].col,3);assert.equal(other.carriedGrams,150);assert.ok(!other.crates.some(c=>c.kind==='groundBundle'));
});
test('针匣一次补十二发且不超过七十二发，包扎需静止两秒',()=>{
  const s=game();s.guards=[];s.bag=[part('rounds','r'),part('wrap','w')];s.carriedGrams=450;s.reserveRounds=61;s.player.hp=40;
  step(s,{use:true,itemId:'r'});assert.equal(s.reserveRounds,61);s.reserveRounds=60;step(s,{use:true,itemId:'r'});assert.equal(s.reserveRounds,72);
  step(s,{use:true,itemId:'w'});advance(s,1);step(s,{roll:true});assert.equal(s.player.hp,40);assert.equal(s.bag.length,1);advance(s,.5);
  step(s,{use:true,itemId:'w'});advance(s,2);assert.equal(s.player.hp,75);assert.equal(s.carriedGrams,0);
});
