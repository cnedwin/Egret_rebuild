import { tables } from './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stageAt, stageCount, starter, tuning } from '../src/data.ts';
import { findMatches, inspectSwap } from '../src/board.ts';
import { castCard, claimReward, currentScene, endTurn, plannedIntent, restore, snapshot, startRun, swap } from '../src/rules.ts';
import { state } from '../src/state.ts';

import {offers, winHere} from './journey-fixture.ts';

test('三个守关人各有本命、牌组、初盘和承诺顺序', () => {
  startRun(53);
  const openingMoves = [[45,37,0],[46,54,2],[52,53,1]];
  for (let gate = 0; gate < stageCount(); gate++) {
    assert.equal(state.stageIndex, gate);
    assert.equal(state.gatesCleared, gate);
    assert.equal(currentScene(), 'battle');
    const id=tables.stages.rows[gate].foe;
    const foe=tables.foes.rows.find(row=>row.id===id)!;
    assert.equal(state.foe.hp,foe.hp);
    assert.equal(state.foe.affinity,tables.actors.rows.find(row=>row.id===id)!.elem);
    assert.deepEqual(state.foe.deck.slice().sort(),foe.deck.slice().sort());
    assert.deepEqual(state.board, stageAt(gate).board);
    assert.deepEqual(findMatches(state.board), []);
    if (openingMoves[gate]) {
      const [a,b,color] = openingMoves[gate];
      const preview = state.board.slice();
      [preview[a],preview[b]] = [preview[b],preview[a]];
      const matched = inspectSwap(state.board,a,b);
      assert.ok(matched.length >= 3 && matched.every(i => preview[i] === color));
    }
    assert.deepEqual(state.intent, plannedIntent(state.foe.hand, gate));
    winHere();
    assert.equal(state.gatesCleared, gate + 1);
    if (gate+1 < stageCount()) {
      assert.deepEqual(state.rewardOptions, offers[gate]);
      assert.ok(claimReward(offers[gate][0]));
    }
  }
  assert.equal(state.outcome, 'won');
  assert.equal(currentScene(), 'end');
  assert.deepEqual(state.rewardOptions, []);
  assert.equal(claimReward('flare'), false);
});

test('守关人仅从亮出的手牌预告，搭档齐备先配对，缺少搭档按本关顺序补足', () => {
  assert.deepEqual(plannedIntent(['shear','spark','rampart','spark'], 0), ['spark','spark']);
  assert.deepEqual(plannedIntent(['echo','shear','mountain','rampart'], 1), ['rampart','shear']);
  assert.deepEqual(plannedIntent(['shoot','echo','mountain','shear'], 1), ['mountain','echo']);
  assert.deepEqual(plannedIntent(['sluice','embers','spring','mountain'], 2), ['spring','embers']);
  assert.deepEqual(plannedIntent(['spark','spring','sluice','mountain'], 2), ['sluice','mountain']);
  assert.deepEqual(plannedIntent(['shoal'],2), ['shoal']);
  assert.deepEqual(plannedIntent([],1), []);
});

test('最后一击登记一次，末关直达胜利；第二关倒下保留一盏灯与失败来源', () => {
  startRun(67);
  const record = {...state.record};
  const bestAfterWin = Math.max(record.furthest, stageCount());
  for (const choices of offers) {
    winHere();
    assert.ok(claimReward(choices[0]));
    assert.equal(state.finishedRuns, record.runs);
  }
  winHere();
  assert.equal(state.finishedRuns,record.runs+1);
  assert.equal(state.record.wins,record.wins+1);
  assert.equal(state.gatesCleared,stageCount());
  assert.equal(state.record.furthest,bestAfterWin);
  const terminal = snapshot();
  endTurn();
  assert.equal(castCard(0),null);
  assert.ok(restore(terminal));
  assert.deepEqual(snapshot(),terminal);
  startRun(68);
  assert.deepEqual([state.player.hp,state.player.deck.length,state.gatesCleared],[tuning.playerHp,starter.length,0]);
  winHere();
  assert.ok(claimReward('flare'));
  endTurn();
  state.player.hp = 1;
  // Move an existing blade into the advertised hand and fund it.
  const foe = state.foe;
  foe.draw = [...foe.draw,...foe.hand];
  const blade = foe.draw.splice(foe.draw.indexOf('shear'),1)[0];
  foe.hand = [blade]; foe.tempHand = [false];
  state.intent = [blade];
  foe.energy[2] = 3;
  assert.ok(castCard(0));
  assert.equal(state.outcome,'lost');
  assert.equal(currentScene(),'end');
  assert.equal(state.gatesCleared,1);
  assert.equal(state.record.runs,record.runs+2);
  assert.equal(state.record.wins,record.wins+1);
  assert.equal(state.record.furthest,bestAfterWin);
  assert.equal(state.lastDefeat?.cardId,'shear');
  assert.equal(state.lastDefeat?.attacker,'foe');
  assert.equal(state.lastDefeat?.counter,false);
  assert.equal(state.lastDefeat?.damage,1);
  assert.ok(restore(snapshot()));
  assert.equal(state.record.runs,record.runs+2);
});

function legacyCopy() {
  const copy = JSON.parse(JSON.stringify(snapshot()));
  copy.version = 3;
  for (const name of ['stageIndex','rewardOptions','legacies','totalTurns','lastDefeat','rewardHeal','archivedDuel']) {
    delete copy[name];
  }
  return copy;
}

test('第三版未完单战恢复炉桥相同局面、随机流与前手，已结算单战独立保留原战记', () => {
  startRun(133);
  assert.ok(swap(45,37));
  assert.ok(castCard(0));
  endTurn();
  const old = legacyCopy();
  old.record = { runs: 4, wins: 2, furthest: 1 };
  old.finishedRuns = 4;
  const encoded = JSON.stringify(old);
  assert.ok(restore(old));
  assert.equal(JSON.stringify(old),encoded);
  assert.equal(currentScene(),'battle');
  assert.equal(state.stageIndex,0);
  assert.equal(state.totalTurns,old.turn);
  assert.deepEqual(state.board,old.board);
  assert.deepEqual(state.player,old.player);
  assert.deepEqual(state.foe,old.foe);
  assert.deepEqual(state.intent,old.intent);
  assert.deepEqual(state.rng,old.rng);
  assert.equal(state.record.wins,0);
  assert.equal(state.record.duelWins,2);

  old.outcome = 'won';
  old.gatesCleared = 1;
  old.foe.hp = 0;
  assert.ok(restore(old));
  assert.equal(currentScene(),'end');
  assert.equal(state.archivedDuel,true);
  assert.equal(state.gatesCleared,1);
  assert.equal(state.finishedRuns,4);
  assert.equal(state.record.wins,0);
  assert.equal(state.record.duelWins,2);
  assert.deepEqual(state.rewardOptions,[]);
  assert.equal(claimReward('flare'),false);
  const archived = snapshot();
  assert.ok(restore(archived));
  assert.deepEqual(snapshot(),archived);
  startRun(134);
  assert.equal(state.finishedRuns,4);
  assert.equal(state.record.duelWins,2);
  assert.equal(state.archivedDuel,false);
});
