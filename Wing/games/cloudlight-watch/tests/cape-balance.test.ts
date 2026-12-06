import test from 'node:test';
import assert from 'node:assert/strict';
import { completeCape as c } from './fixture.ts';
import { chooseOrder } from '../src/autoplay.ts';
import { advanceBossCinematic, bossCinematicActive } from '../src/boss.ts';
import { build, selectCrown, step, upgrade, type Fact } from '../src/rules.ts';
import { newRun } from '../src/state.ts';

function defendCape(seed: number, defended: boolean) {
    const run = newRun(c, seed), facts: Fact[] = [];
    let peakFoes = 0, peakShots = 0, realFlyover = 0, realVictory = 0, earningsAtFive = 0;
    let arrival = 0, ruptures = 0, falls = 0;
    while (run.outcome === 'playing' && run.elapsed + realFlyover + realVictory < 600) {
        facts.length = 0;
        if (bossCinematicActive(run)) {
            if (run.bossPhase === 1) realFlyover += 1/60;
            else realVictory += 1/60;
            advanceBossCinematic(run, c, 1/60, facts);
        } else {
            const order = defended && chooseOrder(run, c);
            if (order) {
                const paid = order.branch ? selectCrown(run, c, order.plot, order.branch, facts) :
                    (order.level ?? 1) > 1 ? upgrade(run, c, order.plot, facts, order.level! - 1) :
                    build(run, c, order.plot, order.type, facts);
                assert.ok(paid);
            }
            step(run,c,c.rules.step,facts);
        }
        for (const fact of facts) {
            if (fact.kind === 'bossArrival') arrival++;
            if (fact.kind === 'bossRupture') ruptures++;
            if (fact.kind === 'bossDown') falls++;
            if (fact.kind === 'clear' && run.wave === 5) earningsAtFive = run.earnedSand;
        }
        assert.equal(run.sand,c.level.sand + run.earnedSand - run.spent);
        assert.ok(run.sand >= 0);
        peakFoes = Math.max(peakFoes, run.foes.length);
        peakShots = Math.max(peakShots, run.arrows.length + run.shells.length);
    }
    return {run, peakFoes, peakShots, realFlyover, realVictory, earningsAtFive, arrival, ruptures, falls};
}

test('折帆岬十五波十二种子：标准布防至少九胜、空防全负；守住时完整播放巡岛与齐灯', t => {
    const seeds = Array.from({length:12},(_,i)=>i+1);
    const defended = seeds.map(seed=>defendCape(seed,true));
    const losses = seeds.map(seed=>defendCape(seed,false)).filter(s=>s.run.outcome==='lost').length;
    const wins = defended.filter(s=>s.run.outcome==='won');
    const seconds = wins.map(s=>s.run.elapsed).sort((a,b)=>a-b);
    const earned = wins.map(s=>s.run.earnedSand).sort((a,b)=>a-b);
    const spent = defended.map(s=>s.run.spent);
    const midpoint = Math.floor(wins.length/2);
    t.diagnostic('balance '+JSON.stringify({island:'cape', seeds, runs:defended.length, wins:wins.length, winRate:wins.length/defended.length, emptyLosses:losses,
        medianMinutes:seconds[midpoint]/60, p10Seconds:seconds[1], p90Seconds:seconds.at(-2),
        earnedRange:[earned[0],earned.at(-1)],spentRange:[Math.min(...spent),Math.max(...spent)],
        peakFoes:Math.max(...defended.map(s=>s.peakFoes)), peakShots:Math.max(...defended.map(s=>s.peakShots))}));
    assert.ok(defended.every(s=>s.run.outcome!=='playing'));
    assert.ok(wins.length>=9);
    assert.equal(losses,seeds.length);
    assert.ok(seconds[midpoint]>=180 && seconds[midpoint]<=360);
    assert.ok(earned[midpoint]>=.75*796 && earned[midpoint]<=796);
    for (const win of wins) {
        assert.deepEqual([win.arrival,win.ruptures,win.falls,win.run.bossPhase,win.run.litLamps],[1,1,1,4,6]);
        assert.ok(Math.abs(win.realFlyover-2.4)<1e-8 && Math.abs(win.realVictory-1.9)<1e-8);
        assert.ok(win.run.earnedSand<=796 && win.earningsAtFive<=196);
        if (!win.run.leaked) assert.deepEqual([win.run.earnedSand,win.earningsAtFive],[796,196]);
    }
});
