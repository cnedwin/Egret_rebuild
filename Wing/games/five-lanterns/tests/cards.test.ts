import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startRun,swap,playCard,endTurn,snapshot } from '../src/rules.ts';
import { state,report } from '../src/state.ts';
import { cardOf, foeAt } from '../src/data.ts';

test('灯花只付本色牌费，首击克炉桥金相，打完进入弃牌堆',()=>{
  startRun(1);
  const spark=cardOf('spark')!;
  state.player.energy[3]=9;
  const old=snapshot();
  assert.equal(playCard(0),false);
  assert.deepEqual(snapshot(),old);
  assert.ok(swap(45,37));
  const before=state.player.energy.slice();
  assert.ok(playCard(0));
  before[spark.elem]-=spark.cost;
  assert.deepEqual(state.player.energy,before);
  assert.equal(state.foe.hp,foeAt(state.stageIndex).hp-Math.floor(spark.value*1.25));
  assert.equal(report().energySpent,spark.cost);
  assert.deepEqual(state.player.discard,['spark']);
  assert.equal(state.player.castsLeft,1);
});

test('双方共用出牌上限、护盾吸收与本色付费；护盾在本人下回合清空',()=>{
  startRun(3);
  state.player.energy.fill(9);
  assert.ok(playCard(1)); // 垒石
  assert.equal(state.player.block,6);
  assert.ok(playCard(0));
  assert.equal(playCard(0),false);
  endTurn();
  assert.equal(state.player.block,6);
  assert.equal(state.foe.swapsLeft,2);
  state.foe.energy.fill(9);
  const promise=state.intent[0];
  const slot=state.foe.hand.indexOf(promise);
  const oldHp=state.player.hp;
  assert.ok(playCard(slot));
  assert.equal(state.player.hp,oldHp);
  assert.ok(state.player.block<6);
  endTurn();
  assert.equal(state.player.block,0);
  assert.equal(state.player.castsLeft,2);
  assert.equal(state.player.hand.length,4);
});

test('牌堆抽空后重洗，同一时刻四个区域中仅保有原牌组',()=>{
  startRun(19);
  for(let i=0;i<20;i++){
    endTurn();
    for(const who of [state.player,state.foe]){
      assert.deepEqual([...who.hand,...who.draw,...who.discard].sort(),who.deck.slice().sort());
      assert.ok(who.hand.length<=4);
    }
  }
});

test('守关人拿着预告中的手牌接权；下次发四张时才从不足的牌堆洗回弃牌',()=>{
  startRun(19);
  assert.equal(state.foe.draw.length,2);
  assert.equal(endTurn(),false);
  assert.equal(state.foe.draw.length,2);
  assert.equal(endTurn(),true);
  assert.equal(state.foe.hand.length,4);
  assert.equal(state.foe.draw.length,2);
  assert.equal(state.foe.discard.length,0);
});
