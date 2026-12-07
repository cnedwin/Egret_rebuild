import test from 'node:test';
import assert from 'node:assert/strict';
import { c } from './fixture.ts';
import { build, upgrade, selectCrown } from '../src/rules.ts';
import { newRun, snapshot, restore, type Enemy } from '../src/state.ts';
import { effectiveRank } from '../src/content.ts';
import { researchPreview } from '../src/research.ts';
import { settleWave } from '../src/settleWave.ts';
import { refreshFields } from '../src/fields.ts';
import { fireTowers, advanceWeapons } from '../src/weapons.ts';

const ids = c.research.map(n => n.id);
const plot = c.plots[0];
function near(actual: number, expected: number) {
    assert.ok(Math.abs(actual - expected) < 1e-8, actual + ' ≠ ' + expected);
}
function foe(id: number, offset = 0, type = 'runner'): Enemy {
    return { id, type, x: plot.x + offset, z: plot.z, yaw: 0, route: 'A', travel: 10, hp: 300, maxHp: 300 };
}

test('工坊数字从当前岛和实际射击、结算、改造数据取得，十二项都随购买变化', () => {
    const examples: Record<string, [number, number]> = {
        stockpile: [135, 150], reclaim: [10, 13], jig: [32, 27], mould: [60, 50],
        bowstring: [4, 4.35], 'heavy-shot': [30, 33], conductor: [.75, .8], winch: [.65, .611],
        resonance: [3.8, 4.2], coolant: [1.6, 1.9], afterglow: [1, 1.5], lens: [4.35, 4.70]
    };
    for (const row of c.research) {
        const prev = row.id === 'lens' ? ['bowstring'] : [];
        const { before, after } = researchPreview(c, prev, row);
        near(before, examples[row.id][0]);
        near(after, examples[row.id][1]);
    }
});

test('研究随出征冻结，旧战和半途读档不会补发开局砂，改表只影响新战', () => {
    const learned = ['stockpile'];
    const old = newRun(c, 1, 1, learned);
    learned.push('reclaim');
    const edited = { ...c, research: c.research.map(row => row.id === 'stockpile' ? { ...row, value: 29 } : row) };
    assert.equal(old.sand, 150);
    assert.ok(Object.isFrozen(old.research));
    const loaded = restore(snapshot(old, 0), edited)!;
    assert.ok(Object.isFrozen(loaded.research));
    settleWave(loaded, edited, []);
    assert.deepEqual([loaded.sand, loaded.earnedSand], [160, 10]);
    const fresh = newRun(edited, 1, 2, learned);
    settleWave(fresh, edited, []);
    assert.deepEqual([fresh.sand, fresh.earnedSand], [177, 13]);
    const legacy = snapshot(old, 0);
    legacy.run.contentVersion = 6;
    delete (legacy.run as Partial<typeof old>).research;
    assert.deepEqual(restore(legacy, c)!.research, {});
});

test('五塔建造原价；Ⅱ和Ⅲ各减五，十个塔冠各减十，余额少一砂时不能扣款', () => {
    for (const branch of c.branches) {
        const r = newRun(c, 1, 1, ids);
        const ranks = c.ranks.filter(rank => rank.tower === branch.tower).sort((a,b) => a.level-b.level);
        r.sand = ranks[0].price;
        assert.ok(build(r, c, plot.id, branch.tower));
        assert.equal(r.sand, 0);
        for (const rank of ranks.slice(1)) {
            r.sand = rank.price - 6;
            assert.equal(upgrade(r, c, plot.id), false);
            r.sand++;
            assert.ok(upgrade(r, c, plot.id));
            assert.equal(r.sand, 0);
        }
        r.sand = branch.price - 11;
        assert.equal(selectCrown(r, c, plot.id, branch.id), false);
        r.sand++;
        assert.ok(selectCrown(r, c, plot.id, branch.id));
        assert.equal(selectCrown(r, c, plot.id, branch.id), false);
        assert.deepEqual([r.sand, r.spent], [0, ranks.reduce((sum, row) => sum + row.price, 0) + branch.price - 20]);
    }
});

test('塔冠先于研究，厚弹的原始伤害保留到最终扣甲再四舍五入', () => {
    const r = newRun(c, 1, 1, ids);
    r.towers = [{ plot: plot.id, type: 'cannon', level: 3, branch: 'meteor', cooldown: 0, yaw: 0 }];
    r.foes = [foe(1, 0, 'armor')];
    fireTowers(r, c, 0, []);
    const shell = r.shells[0];
    near(shell.damage, 68 * 1.65 * 1.10);
    Object.assign(r.foes[0], { x: shell.endX, z: shell.endZ });
    advanceWeapons(r, c, 1, []);
    assert.equal(r.foes[0].hp, 238);
    const bloom = effectiveRank(c, {type:'cannon', level:3, branch:'bloom'}, r.research);
    near(bloom.reload, 1.45 * .94);
});

test('两项箭塔射程叠加，支援放大同时影响友塔与显形，最终装填除以光环加速', () => {
    const r = newRun(c, 1, 1, ids);
    const ally = {...plot, id:'ally', x:plot.x + 6.39};
    const world = {...c, plots:[plot, ally]};
    r.towers = [
        { plot:plot.id, type:'support', level:3, branch:'scope', cooldown:0, yaw:0 },
        { plot:ally.id, type:'arrow', level:1, cooldown:0, yaw:0 }
    ];
    r.foes = [foe(1,6.39,'cloak'), foe(2,6.39+4.69)];
    refreshFields(r,world);
    assert.equal(r.towers[1].boost,.24);
    assert.equal(r.foes[0].revealedFor,2.5);
    r.foes[0].x += 1;
    refreshFields(r,world,.4);
    near(r.foes[0].revealedFor!,2.1);
    r.foes = [r.foes[1]];
    fireTowers(r,world,0,[]);
    assert.equal(r.arrows[0].target,2);
    near(r.towers[1].cooldown,.65*.94/1.24);
    near(effectiveRank(world,r.towers[0],r.research).range,6.4);
});

test('深霜持续 2.4 秒，导体射击在后两段分别保留 0.8 和 0.64 倍原始伤害', () => {
    const r = newRun(c, 1, 1, ids);
    r.towers = [{ plot:plot.id, type:'ice', level:3, branch:'deep', cooldown:0, yaw:0 }];
    r.foes = [foe(1)];
    fireTowers(r,c,0,[]);
    near(r.foes[0].slows![0].remaining,2.4);
    r.towers = [{ plot:plot.id, type:'tesla', level:3, branch:'short', cooldown:0, yaw:0 }];
    r.foes = [foe(1),foe(2,1),foe(3,2)];
    fireTowers(r,c,0,[]);
    advanceWeapons(r,c,1,[]);
    assert.deepEqual(r.foes.map(f=>300-f.hp),[48,38,31]);
});
