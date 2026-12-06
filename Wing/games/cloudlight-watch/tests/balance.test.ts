import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh, play } from './fixture.ts';
test('十二种守法布阵守完近岸试航，空防均败，三波全歼上限 105 砂', t => {
    let peakEnemies = 0;
    let peakArrows = 0;
    const runs = Array.from({ length: 12 }, (_, i) => play(fresh(i + 1), true, state => {
        peakEnemies = Math.max(peakEnemies, state.foes.length);
        peakArrows = Math.max(peakArrows, state.arrows.length);
    }));
    const wins = runs.filter(run => run.outcome === 'won');
    const times = wins.map(run => run.elapsed / 60).sort((a, b) => a - b);
    const minutes = times[Math.floor(times.length / 2)];
    const emptyLosses = runs.filter(run => play(fresh(run.seed), false).outcome === 'lost').length;
    t.diagnostic('balance ' + JSON.stringify({
        runs: runs.length, wins: wins.length, winRate: wins.length / runs.length, emptyLosses, minutes, p10: times[1], p90: times[10],
        peakEnemies, peakArrows, seeds: runs.map(({ seed, hp, earnedSand, spent }) => ({ seed, hp, earnedSand, spent }))
    }));
    assert.equal(wins.length, 12);
    assert.equal(emptyLosses, 12);
    assert.ok(minutes >= .4 && minutes <= 1.5);
    assert.ok(peakEnemies > 1 && peakArrows > 0);
    for (const run of runs) {
        assert.equal(run.sand, 135 + run.earnedSand - run.spent);
        assert.ok(run.leaked > 0 && run.earnedSand >= .75 * 105 && run.earnedSand <= 105 && run.sand >= 0);
    }
});
