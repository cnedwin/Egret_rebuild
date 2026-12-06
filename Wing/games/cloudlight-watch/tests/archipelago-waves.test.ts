import { compile, tables } from './project.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {  type Content } from '../src/content.ts';
import { newRun } from '../src/state.ts';
import { chooseOrder } from '../src/autoplay.ts';
import { step, build, upgrade, selectCrown, type Fact } from '../src/rules.ts';
import { bossCinematicActive, advanceBossCinematic } from '../src/boss.ts';

const campaigns = [
    { id:'ring', waves:18, gates:3, plots:9, lamps:8, minWins:7, maxWins:11, minutes:[4,8], firstFive:217, fullIncome:1119 },
    { id:'crown', waves:20, gates:4, plots:11, lamps:10, minWins:6, maxWins:10, minutes:[5,9], firstFive:239, fullIncome:1436 }
];

function play(c: Content, seed: number, defend: boolean) {
    const r = newRun(c, seed);
    const facts: Fact[] = [];
    let firstFive = 0, peakFoes = 0, peakShots = 0;
    for (let tick = 0; tick < 22000 && r.outcome === 'playing'; tick++) {
        facts.length = 0;
        if (bossCinematicActive(r)) {
            advanceBossCinematic(r, c, c.rules.step, facts);
        } else {
            const order = defend && chooseOrder(r, c);
            if (order) {
                const paid = order.branch ? selectCrown(r, c, order.plot, order.branch, facts)
                    : (order.level ?? 1) > 1 ? upgrade(r, c, order.plot, facts, order.level! - 1)
                    : build(r, c, order.plot, order.type, facts);
                assert.ok(paid, JSON.stringify(order));
            }
            step(r, c, c.rules.step, facts);
        }
        if (r.wave === 5 && facts.some(f => f.kind === 'clear')) firstFive = r.earnedSand;
        peakFoes = Math.max(peakFoes, r.foes.length);
        peakShots = Math.max(peakShots, r.arrows.length + r.shells.length);
        assert.equal(r.sand, c.level.sand + r.earnedSand - r.spent);
        assert.ok(r.sand >= 0);
    }
    assert.notEqual(r.outcome, 'playing');
    return { r, firstFive, peakFoes, peakShots };
}

test('航图内容包含五十三个不重复的波次和九条可独立编辑的入口', () => {
    assert.equal(new Set(tables.routes.map(route => route.id)).size, 9);
    assert.equal(new Set(tables.waves.map(wave => wave.id)).size, 53);
    for (const island of campaigns) {
        const c = compile(tables, island.id);
        assert.equal(Object.keys(c.routes).length, island.gates);
        assert.equal(c.plots.length, island.plots);
        assert.equal(c.level.lamps.length, island.lamps);
        assert.equal(c.waves.length, island.waves);
        for (const route of Object.values(c.routes)) assert.deepEqual(route.points.at(-1), [0,0]);
        const income = c.waves.map((wave, i) => {
            assert.equal(wave.number, i + 1);
            return wave.groups.reduce((sum, group) => {
                assert.ok(c.routes[group.route]);
                assert.ok(Number.isFinite(group.at) && group.at >= 0);
                assert.ok(Number.isFinite(group.interval) && group.interval > 0);
                assert.equal(!!group.afterEscorts, group.enemy === 'boss');
                const e = c.enemies[group.enemy];
                return sum + group.count * (e.bounty + (e.split ? e.split.count * e.split.bounty : 0));
            }, wave.reward);
        });
        assert.equal(income.slice(0,5).reduce((a,b) => a+b, 0), island.firstFive);
        assert.equal(income.reduce((a,b) => a+b, 0), island.fullIncome);
    }
});

function openingSpawns(island: string, waveNumber: number, duration: number) {
    const c = compile(tables, island);
    const r = newRun(c);
    r.wave = waveNumber - 1;
    r.wait = 0;
    const times = new Map<string, number[]>();
    for (let tick = 0; tick <= Math.ceil(duration / c.rules.step); tick++) {
        const facts: Fact[] = [];
        step(r, c, c.rules.step, facts);
        for (const fact of facts) {
            if (fact.kind !== 'spawn') continue;
            const foe = r.foes.find(f => f.id === fact.id)!;
            const key = foe.route + '-' + foe.type;
            if (!times.has(key)) times.set(key, []);
            times.get(key)!.push(tick);
        }
    }
    return (group: string, seconds: number[]) => {
        const expectedTicks = seconds.map(at => Math.max(0, Math.ceil(at / c.rules.step - 1e-8)));
        assert.deepEqual(times.get(group), expectedTicks, island + '-' + waveNumber + ' ' + group);
    };
}

test('断潮环第十波护盾和隐身同步夹击，第三路在四秒后快攻', () => {
    const check = openingSpawns('ring', 10, 5.2);
    check('A-shield', [0, .6, 1.2, 1.8]);
    check('B-cloak', [0, .6, 1.2, 1.8]);
    check('C-runner', [4.2, 4.52, 4.84, 5.16]);
});

test('断潮环第十六波治疗两次穿插同路护盾，重甲维持另一侧压力', () => {
    const check = openingSpawns('ring', 16, 7);
    check('A-shield', [0, 1.4, 2.8, 4.2, 5.6, 7]);
    check('A-healer', [1, 5.2]);
    check('B-armor', [.6, 2.1, 3.6, 5.1, 6.6]);
});

test('长夜灯冠第十二波由盾兵先行，二点四秒时两路空地同时突袭', () => {
    const check = openingSpawns('crown', 12, 5.6);
    check('D-shield', [0, 1.4, 2.8, 4.2, 5.6]);
    check('A-runner', [2.4, 2.7, 3, 3.3, 3.6, 3.9, 4.2, 4.5]);
    check('B-flier', [2.4, 2.96, 3.52, 4.08, 4.64]);
});

test('长夜灯冠第十七波重甲纵队持续九秒，同路三名治疗分批入场', () => {
    const check = openingSpawns('crown', 17, 9);
    check('A-armor', [0, 1.8, 3.6, 5.4, 7.2, 9]);
    check('A-healer', [1.5, 5.1, 8.7]);
    check('B-shield', [1, 2.9, 4.8, 6.7, 8.6]);
});

for (const island of campaigns) {
    test(island.id + ' 种子一能点亮全岛，十二种子检验守军、空防和经济', t => {
        const c = compile(tables, island.id);
        const seeds = Array.from({length:12}, (_, i) => i + 1);
        const results = seeds.map(seed => play(c, seed, true));
        const wins = results.filter(result => result.r.outcome === 'won');
        const emptyLosses = seeds.filter(seed => play(c, seed, false).r.outcome === 'lost').length;
        assert.equal(results[0].r.outcome, 'won');
        assert.equal(emptyLosses, seeds.length);
        assert.ok(wins.length >= island.minWins && wins.length <= island.maxWins);
        const seconds = wins.map(({r}) => r.elapsed).sort((a,b) => a-b);
        const medianMinutes = (seconds[Math.floor((seconds.length-1)/2)] + seconds[Math.floor(seconds.length/2)]) / 120;
        assert.ok(medianMinutes >= island.minutes[0] && medianMinutes <= island.minutes[1]);
        for (const {r, firstFive} of wins) {
            assert.deepEqual([r.wave+1,r.bossPhase,r.litLamps], [island.waves,4,island.lamps]);
            assert.ok(firstFive <= island.firstFive);
            assert.ok(r.earnedSand >= island.fullIncome * .75 && r.earnedSand <= island.fullIncome);
        }
        const incomes = wins.map(({r}) => r.earnedSand);
        const spending = results.map(({r}) => r.spent);
        t.diagnostic('balance ' + JSON.stringify({island:island.id, seeds, runs:results.length, wins:wins.length, winRate:wins.length/results.length, emptyLosses,
            medianMinutes, p10Seconds:seconds[Math.floor(.1 * (seconds.length-1))], p90Seconds:seconds[Math.ceil(.9 * (seconds.length-1))],
            earnedRange:[Math.min(...incomes),Math.max(...incomes)], spentRange:[Math.min(...spending),Math.max(...spending)],
            peakFoes:Math.max(...results.map(r => r.peakFoes)), peakShots:Math.max(...results.map(r => r.peakShots))}));
    });
}
