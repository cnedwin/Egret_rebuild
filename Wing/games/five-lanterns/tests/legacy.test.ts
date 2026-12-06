import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {cardOf,rewardAt,tuning} from '../src/data.ts';
import {legalMoves} from '../src/board.ts';
import {chooseReward} from '../src/policy.ts';
import {castCard,claimReward,currentScene,endTurn,restore,snapshot,startRun,swap} from '../src/rules.ts';
import {state,report} from '../src/state.ts';
import {offers,winHere} from './journey-fixture.ts';

test('两次三选一的全部九条组合都能成组，两次烈照保留两份永久牌', () => {
  for (const first of offers[0]) {
    for (const second of offers[1]) {
      startRun(57);
      const initial = state.player.deck.slice();
      winHere();
      assert.ok(claimReward(first));
      winHere();
      assert.ok(claimReward(second));
      assert.deepEqual(state.legacies, [first,second]);
      const expected = [...initial,first,second].sort();
      assert.deepEqual(state.player.deck.slice().sort(), expected);
      assert.deepEqual([...state.player.hand,...state.player.draw].sort(), expected);
    }
  }
});

test('领奖存档恢复同一候选，选牌仅一次；伤后生命继承、永久牌可抽，双方临时战斗状态清零', () => {
  startRun(91);
  const woundedHp=tuning.playerHp-19;
  const heal=rewardAt(state.stageIndex)!.heal;
  state.player.hp = woundedHp;
  const runId = state.runId;
  const record = {...state.record};
  const move = legalMoves(state.board)[0];
  assert.ok(swap(move.a,move.b));
  for (const actor of [state.player,state.foe]) {
    actor.dropPips = 4; actor.block = 5; actor.counter = 2; actor.growth = 2; actor.chill = 3;
    actor.lastElement = 2; actor.turnTag = 'shield'; actor.cascaded = true;
    actor.energy.fill(8);
  }
  state.foe.block = state.foe.chill = 0;
  winHere();
  assert.equal(state.outcome, 'playing');
  assert.equal(state.record.runs, record.runs);
  assert.equal(state.player.hp,woundedHp);
  assert.equal(currentScene(),'reward');
  const pending = snapshot();
  endTurn();
  assert.equal(swap(move.a,move.b),null);
  assert.equal(castCard(0),null);
  assert.equal(claimReward('edge'),false);
  assert.deepEqual(snapshot(),pending);
  assert.ok(restore(JSON.parse(JSON.stringify(pending))));
  assert.deepEqual(state.rewardOptions,offers[0]);
  assert.ok(claimReward('return'));
  const next = snapshot();
  assert.equal(state.runId,runId);
  assert.equal(state.player.hp,Math.min(tuning.playerHp,woundedHp+heal));
  assert.equal(state.rewardHeal,state.player.hp-woundedHp);
  assert.deepEqual(state.legacies,['return']);
  assert.equal(state.player.deck.length,11);
  assert.ok([...state.player.hand,...state.player.draw].includes('return'));
  assert.equal(report().deckSize,11);
  assert.equal(state.turn,1);
  assert.equal(state.totalTurns,pending.totalTurns+1);
  assert.equal(state.active,'player');
  for (const who of [state.player,state.foe]) {
    assert.deepEqual(who.energy,[1,1,1,1,1]);
    assert.deepEqual([who.block,who.counter,who.growth,who.chill,who.dropPips],[0,0,0,0,0]);
    assert.deepEqual([who.lastElement,who.turnTag,who.cascaded],[null,null,false]);
    assert.equal(who.hand.length,4);
    assert.deepEqual(who.tempHand,[false,false,false,false]);
    assert.deepEqual(who.discard,[]);
    assert.deepEqual(who.reserve,[]);
    assert.deepEqual([who.swapsLeft,who.castsLeft],[2,2]);
  }
  assert.equal(claimReward('return'),false);
  assert.equal(restore(pending),false);
  assert.deepEqual(snapshot(),next);
  assert.ok(restore(next));
  state.player.hp = tuning.playerHp-2;
  winHere();
  assert.ok(claimReward('cleave'));
  assert.equal(state.player.hp,tuning.playerHp);
  assert.equal(state.rewardHeal,2);
  assert.equal(state.player.deck.length,12);
  assert.deepEqual(state.legacies,['return','cleave']);
});

test('公平择牌只按永久牌组流派比较，平手按牌面先后；每次决策的偏差可复现', () => {
  startRun(22);
  winHere();
  state.player.deck.push('spark','rampart');
  const counts = state.rewardOptions.map(id => state.player.deck.filter(held => cardOf(held)!.elem === cardOf(id)!.elem).length);
  assert.deepEqual(counts,[3,3,2]);
  const options = state.rewardOptions.slice(), rng = {...state.rng};
  const choices = Array.from({length:64}, () => chooseReward());
  assert.deepEqual(state.rewardOptions,options);
  assert.deepEqual(new Set(choices),new Set(['return','flare']));
  assert.ok(choices.filter(id => id === 'return').length > choices.length / 2);
  assert.equal(state.rng.board,rng.board);
  assert.equal(state.rng.deck,rng.deck);
  state.rng.policy = rng.policy;
  assert.deepEqual(Array.from({length:64}, () => chooseReward()),choices);
});
