import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { castCard, claimReward, currentScene, startRun, endTurn, swap, snapshot, restore } from '../src/rules.ts';
import { chooseAction, chooseReward } from '../src/policy.ts';
import { stageCount, starter } from '../src/data.ts';
import { report, state } from '../src/state.ts';

test('继续后补珠、双方牌堆、承诺与决策随机数逐项复现',()=>{
  startRun(518); endTurn();
  const raw=JSON.parse(JSON.stringify(snapshot()));
  function step(){
    const action=chooseAction('foe');
    assert.equal(action.type,'swap');
    if(action.type!=='swap') assert.fail();
    return {action,resolution:swap(action.a,action.b),state:snapshot()};
  }
  const first=step();
  assert.ok(restore(raw));
  assert.deepEqual(step(),first);
  assert.equal(restore({version:1}),false);
  assert.deepEqual(snapshot(),first.state);
});

test('从首手到战记可逐手续局，十二张牌与灯数随胜败保存，重看战记只算一局', () => {
  const outcomes = new Set<string>();
  for (const seed of [1, 3]) {
    startRun(seed);
    const priorRuns = state.finishedRuns;
    // A new player can take the highlighted swap directly on the title board.
    assert.ok(swap(45, 37));
    for (let actions = 0; currentScene() !== 'end'; actions++) {
      assert.ok(actions < 300);
      const before = snapshot();
      assert.ok(restore(JSON.parse(JSON.stringify(before))));
      assert.deepEqual(snapshot(), before);
      if (currentScene() === 'reward') {
        assert.equal(state.rewardOptions.length, 3);
        assert.equal(report().finishedRuns, priorRuns);
        assert.ok(claimReward(chooseReward()));
        continue;
      }
      const action = chooseAction(state.active);
      if (action.type === 'end') endTurn();
      else if (action.type === 'swap') assert.ok(swap(action.a, action.b));
      else assert.ok(castCard(action.index, action.targets));
    }
    const ending = report();
    assert.equal(ending.finishedRuns, priorRuns + 1);
    assert.equal(ending.gatesCleared, ending.outcome === 'won' ? stageCount() : state.legacies.length);
    assert.equal(ending.deckSize, starter.length + state.legacies.length);
    assert.equal(ending.totalTurns, state.totalTurns);
    assert.ok(restore(snapshot()));
    endTurn();
    assert.deepEqual(report(), ending);
    outcomes.add(state.outcome);
    const savedBook=snapshot();
    startRun(seed+20);
    const newRun=snapshot();
    assert.deepEqual(report(savedBook),ending);
    assert.deepEqual(snapshot(),newRun);
  }
  assert.deepEqual(outcomes, new Set(['won', 'lost']));
});
