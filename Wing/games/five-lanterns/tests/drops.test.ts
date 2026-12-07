import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { castCard, canPlay, endTurn, migrateSave, restore, snapshot, startRun, swap } from '../src/rules.ts';
import { state } from '../src/state.ts';

function fullHand():void {
  while(state.player.hand.length<6){
    state.player.hand.push(state.player.draw.pop()!);
    state.player.tempHand.push(false);
  }
}

test('两手各消三金，落印三格再归零，听锷立刻可以支付三金出牌',()=>{
  startRun(16);
  const first=swap(21,22)!;
  assert.equal(first.waves.length,1);
  assert.deepEqual(first.waves[0].drops,[]);
  assert.equal(state.player.dropPips,3);
  const next=swap(22,30)!;
  assert.equal(next.waves.length,1);
  assert.deepEqual(next.waves[0].drops,['edge']);
  assert.equal(state.player.dropPips,0);
  assert.equal(state.player.energy[2],7);
  assert.ok(castCard(state.player.hand.indexOf('edge')));
  assert.equal(state.player.energy[2],4);
  assert.equal(state.player.discard.includes('edge'),false);
});

test('五格起连消八珠，满能仍掉双烬和听锷；满手六张按顺序补位，可中断续局',()=>{
  startRun(16);
  fullHand();
  state.player.energy.fill(9);
  state.player.dropPips=5;
  state.player.growth=2;
  state.player.counter=5;
  state.foe.chill=3;
  const exchange=swap(45,37)!;
  assert.deepEqual(exchange.waves.map(w=>w.drops),[['embers'],['edge']]);
  assert.equal(state.energyOverflow,8);
  assert.equal(state.player.dropPips,1);
  assert.deepEqual(state.player.reserve,['embers','edge']);
  const saved=snapshot();
  const castThenCheck=()=>{
    assert.ok(castCard(0));
    assert.equal(state.player.hand.length,6);
    assert.equal(state.player.hand[5],'embers');
    assert.equal(state.player.tempHand[5],true);
    assert.deepEqual(state.player.reserve,['edge']);
    assert.ok(castCard(5));
    assert.equal(state.player.hand[5],'edge');
    assert.deepEqual(state.player.reserve,[]);
    assert.deepEqual(state.player.discard,['spark']);
    return snapshot();
  };
  const next=castThenCheck();
  assert.ok(restore(saved));
  assert.deepEqual(castThenCheck(),next);
  endTurn();
  assert.deepEqual(state.player.hand,[]);
  assert.deepEqual(state.player.tempHand,[]);
  assert.ok(!state.player.discard.includes('edge'));
  assert.equal(state.player.dropPips,1);
  assert.equal(state.player.deck.length,10);
});

test('手中相同牌名的临牌与永久牌分别弃洗，收手时待领整队消散',()=>{
  startRun(16); fullHand();
  const actor=state.player;
  actor.deck.push('embers');
  actor.discard.push(actor.hand[0]);
  actor.hand[0]='embers';
  actor.dropPips=5;
  swap(45,37);
  actor.energy[0]=9;
  assert.ok(castCard(0));
  assert.equal(actor.discard.filter(id=>id==='embers').length,1);
  assert.equal(actor.hand[5],'embers');
  assert.deepEqual(actor.reserve,['edge']);
  endTurn();
  assert.deepEqual(actor.reserve,[]);
  assert.equal(actor.discard.filter(id=>id==='embers').length,1);
  assert.ok(restore(snapshot()));
});

test('同名敌方临牌不能占用普通牌的预告名额',()=>{
  startRun(5); endTurn();
  state.foe.hand=['embers','embers'];
  state.foe.tempHand=[true,false];
  state.foe.energy[0]=6;
  state.intent=['embers'];
  assert.equal(canPlay(0),false);
  assert.equal(canPlay(1),true);
  assert.ok(castCard(1));
  assert.equal(canPlay(0),false);
});

test('第一版存档补齐双方零落印、零状态和普通牌来源，迁移不改原对象',()=>{
  startRun(16);
  const current=snapshot();
  const old=JSON.parse(JSON.stringify(current));
  old.version=1;
  old.finishedRuns=3;
  old.record={runs:3,wins:2,furthest:1};
  for(const field of ['stageIndex','totalTurns','legacies','rewardOptions','rewardHeal','lastDefeat','archivedDuel']){
    delete old[field];
  }
  for(const who of [old.player,old.foe]){
    for(const key of ['tempHand','reserve','dropPips','growth','chill','counter',
      'affinity','lastElement','turnTag','cascaded']) delete who[key];
  }
  const encoded=JSON.stringify(old);
  const expected={...current,finishedRuns:3,record:{runs:3,wins:0,duelWins:2,furthest:1}};
  assert.deepEqual(migrateSave(old),expected);
  assert.equal(JSON.stringify(old),encoded);
  assert.ok(restore(old));
  assert.deepEqual(snapshot(),expected);
  const corrupt=snapshot();
  corrupt.player.tempHand[0]=true;
  assert.equal(restore(corrupt),false);
  assert.deepEqual(snapshot(),expected);
});
