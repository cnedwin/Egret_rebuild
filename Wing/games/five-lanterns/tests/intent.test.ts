import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startRun,endTurn,swap,playCard,canPlay } from '../src/rules.ts';
import { legalMoves } from '../src/board.ts';
import { cardOf, tuning } from '../src/data.ts';
import { state } from '../src/state.ts';
import { chooseAction } from '../src/policy.ts';

test('敌方只准备一次手牌，公开的承诺按序扣费消耗',()=>{
  startRun(14);
  const prepared=state.foe.hand.slice(), promises=state.intent.slice();
  assert.equal(promises.length,2);
  endTurn();
  assert.deepEqual(state.foe.hand,prepared);
  assert.deepEqual(state.intent,promises);
  state.foe.energy.fill(9);
  for(const id of promises){
    const a=chooseAction('foe');
    assert.equal(a.type,'play');
    if(a.type!=='play') assert.fail('承诺应可支付');
    assert.equal(state.foe.hand[a.index],id);
    assert.ok(playCard(a.index));
  }
  assert.deepEqual(state.intent,[]);
  assert.equal(chooseAction('foe').type,'end');
  assert.deepEqual(state.foe.energy.reduce((sum,v)=>sum+v,0),45-6);
  endTurn();
  assert.equal(state.intent.length,2);
});

test('优先牌最终缺色可放弃，仅能打已预告的第二张',()=>{
  startRun(4); endTurn();
  state.foe.hand=['spark','shear','rampart'];
  state.intent=['spark','shear'];
  state.foe.energy=[0,9,3,0,0];
  assert.equal(canPlay(1),false);
  assert.equal(chooseAction('foe').type,'swap');
  state.foe.swapsLeft=0;
  assert.equal(canPlay(2),false);
  assert.ok(playCard(1));
  assert.deepEqual(state.intent,[]);
  assert.equal(state.player.hp,tuning.playerHp-Math.floor(cardOf('shear')!.value*1.25));
  assert.equal(state.foe.energy[2],0);
});

test('同样的换珠对双方用同一结算规则，双方能量独立',()=>{
  startRun(91); const {a,b}=legalMoves(state.board)[0];
  const outcome=swap(a,b), energy=state.player.energy.slice(), board=state.board.slice();
  startRun(91); endTurn();
  assert.deepEqual(swap(a,b),outcome);
  assert.deepEqual(state.board,board);
  assert.deepEqual(state.foe.energy,energy);
  assert.deepEqual(state.player.energy,[1,1,1,1,1]);
});
