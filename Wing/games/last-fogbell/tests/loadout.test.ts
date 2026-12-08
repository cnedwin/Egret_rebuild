import test from 'node:test';
import assert from 'node:assert/strict';
import {game,stock} from './fixtures.ts';
import {step, startRun, restoreSave} from '../src/rules.ts';
import {settle} from '../src/sim/settlement.ts';
import {stageCargo,unstageCargo} from '../src/sim/cargo.ts';
import {createState} from '../src/state.ts';
test('钥匙跨夜往返保留编号，预装不扣库，开工才扣，归舱不重复计算新打捞',()=>{
  const s=game();s.guards=[];const c=s.crates.find(c=>c.id==='yard-locker')!;
  Object.assign(s.player,{x:c.x,z:c.z});c.opened=true;const k=c.items.find(i=>i.kind==='key')!;
  step(s,{interact:true,itemId:k.id});settle(s,'won','escaped');assert.equal(s.lastNewGrams,150);
  assert.ok(stageCargo(s,'key'));assert.ok(!stageCargo(s,'key'));assert.ok(unstageCargo(s,'key'));assert.equal(s.warehouse.key,1);
  stageCargo(s,'key');const other=createState();restoreSave(other,JSON.parse(JSON.stringify(s)));startRun(other);
  startRun(other);assert.equal(other.warehouse.key,0);assert.equal(other.bag[0].id,k.id);assert.equal(other.carriedGrams,150);
  step(other,{insure:true,itemId:k.id});settle(other,'lost','health');settle(other,'lost','health');
  assert.equal(other.warehouse.key,1);assert.equal(other.lastRecoveredGrams,150);assert.equal(other.lastNewGrams,0);
});
test('仓库里的蓝钢壳受本包八千克上限约束，出勤重载只扣一次',()=>{
  const s=createState();stock(s,{plate:4});
  for(let i=0;i<3;i++)assert.ok(stageCargo(s,'plate'));
  assert.ok(!stageCargo(s,'plate'));startRun(s);assert.equal(s.carriedGrams,7800);
  const restored=createState();restoreSave(restored,JSON.parse(JSON.stringify(s)));
  assert.equal(restored.warehouse.plate,1);assert.equal(new Set(restored.bag.map(i=>i.id)).size,3);
  settle(restored,'lost','timeout');assert.equal(restored.warehouse.plate,1);
});
