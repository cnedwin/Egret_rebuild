import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { castCard, claimReward, currentScene, endTurn, startRun, swap, type Exchange } from '../src/rules.ts';
import { chooseAction, chooseReward } from '../src/policy.ts';
import { state, type Side } from '../src/state.ts';

import { stageCount, starter, tuning } from '../src/data.ts';

function median(sample: number[]): number {
  const sorted = sample.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

test('十二个种子的完整旅程：双方均可胜，胜局回合与时长达标，三关逐珠逐牌守恒', t => {
  const winningTurns: number[] = [];
  const finalDecks: number[] = [];
  const firstGateTurns: number[] = [];
  let firstGateWins = 0, gross = 0, earningTurns = 0, overflow = 0, playerDrops = 0;
  for (let seed = 1; seed <= 12; seed++) {
    startRun(seed);
    const turnsWithSwaps = new Set<number>();
    let acceptedRewards = 0, runClears = 0, turns = 1, operations = 0;
    let previousGained = 0, previousSpent = 0;
    const cleared = { player: 0, foe: 0 }, drops = { player: 0, foe: 0 };
    while (state.outcome === 'playing') {
      assert.ok(++operations < 1500 && turns <= 100, '种子 ' + seed + ' 的旅程应在100回合内结束');
      if (currentScene() === 'reward') {
        assert.equal(state.player.deck.length, starter.length + acceptedRewards);
        if (acceptedRewards === 0) {
          firstGateWins++;
          firstGateTurns.push(turns);
        }
        const choice = chooseReward();
        assert.ok(state.rewardOptions.includes(choice));
        assert.ok(claimReward(choice));
        acceptedRewards++;
        turns++;
        assert.equal(state.player.deck.length, starter.length + acceptedRewards);
        assert.equal(state.legacies.at(-1), choice);
        assert.equal(state.turn, 1);
        assert.equal(state.totalTurns, turns);
        cleared.player = cleared.foe = drops.player = drops.foe = 0;
        previousGained = state.energyGained;
        previousSpent = state.energySpent;
        continue;
      }
      const side: Side = state.active;
      const action = chooseAction(side);
      let exchange: Exchange | undefined;
      if (action.type === 'swap') {
        exchange = swap(action.a, action.b) ?? undefined;
        assert.ok(exchange, '策略必须选择合法交换');
        if (side === 'player') turnsWithSwaps.add(turns);
      } else if (action.type === 'play') {
        const result = castCard(action.index, action.targets);
        assert.ok(result, '策略必须能支付并选全目标');
        exchange = result.exchange;
      } else {
        endTurn();
        if (side === 'foe') turns++;
      }
      for (const wave of exchange?.waves ?? []) {
        cleared[side] += wave.cleared.length;
        drops[side] += wave.drops!.length;
        if (side === 'player') {
          runClears += wave.cleared.length;
          playerDrops += wave.drops!.length;
        }
      }
      for (const side of ['player','foe'] as const) {
        const who = state[side];
        assert.ok(who.energy.every(n => Number.isInteger(n) && n >= 0 && n <= tuning.energyCap));
        assert.ok(who.castsLeft >= 0 && who.castsLeft <= tuning.castsPerTurn && who.swapsLeft >= 0 && who.swapsLeft <= tuning.swapsPerTurn);
        assert.equal(who.hand.length, who.tempHand.length);
        assert.ok(who.hand.length <= 6);
        const permanent = who.hand.filter((_, i) => !who.tempHand[i]);
        assert.deepEqual([...who.draw, ...permanent, ...who.discard].sort(), who.deck.slice().sort());
        assert.equal(who.dropPips, cleared[side] % 6);
        assert.equal(drops[side], Math.floor(cleared[side] / 6));
      }
      assert.equal(state.totalTurns, turns);
      assert.equal(state.player.deck.length, starter.length + acceptedRewards);
      assert.equal(state.energyGained + state.energyOverflow, runClears);
      assert.equal(state.playerCleared, runClears);
      assert.equal(5 + state.energyGained - previousGained - state.energySpent + previousSpent,
        state.player.energy.reduce((sum, n) => sum + n, 0));
    }
    assert.ok(turns <= 100);
    assert.equal(state.legacies.length, acceptedRewards);
    if (state.outcome === 'won') {
      assert.equal(state.gatesCleared, stageCount());
      assert.equal(acceptedRewards, stageCount()-1);
      winningTurns.push(turns);
    } else {
      assert.equal(state.outcome, 'lost');
      assert.equal(state.gatesCleared, acceptedRewards);
      if (!acceptedRewards) firstGateTurns.push(turns);
    }
    finalDecks.push(state.player.deck.length);
    overflow += state.energyOverflow;
    gross += runClears;
    earningTurns += turnsWithSwaps.size;
  }
  const wins = winningTurns.length;
  const winTurns = median(winningTurns);
  const minutes = (winTurns * 15 + (stageCount()-1) * 8) / 60;
  const grossPerTurn = gross / earningTurns;
  t.diagnostic('balance ' + JSON.stringify({ runs: 12, playerWins: wins, foeWins: 12 - wins,
    firstGateWins, firstGateMedian: median(firstGateTurns), medianWinnerTurns: winTurns,
    minutes: +minutes.toFixed(2), grossPerSwapTurn: +grossPerTurn.toFixed(2),
    energyOverflow: overflow, playerDrops, finalDecks }));
  assert.ok(firstGateWins >= 9 && median(firstGateTurns) >= 2 && median(firstGateTurns) <= 8);
  assert.ok(wins >= 5 && wins <= 9, '成品十二局应有5–9胜，实际 ' + wins);
  assert.ok(winTurns >= 10 && winTurns <= 24);
  assert.ok(minutes >= 2.7 && minutes <= 6.3);
  assert.ok(grossPerTurn >= 4 && grossPerTurn <= 15);
});
