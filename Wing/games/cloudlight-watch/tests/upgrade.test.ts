import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh } from './fixture.ts';
import { build, upgrade, type Fact } from '../src/rules.ts';
import { report, restore, snapshot, SAVE_VERSION } from '../src/state.ts';

test('15 项等级数据可购买；升级保留装填比例，过期请求、缺一砂及满级均不扣款', () => {
    assert.equal(c.ranks.length, 15);
    for (const type of c.towers) {
        const r = fresh(), plot = c.plots[0].id, events: Fact[] = [];
        const [one, two, three] = c.ranks.filter(rank => rank.tower === type.id).sort((a,b) => a.level-b.level);
        r.sand = one.price + two.price + three.price - 1;
        assert.ok(build(r, c, plot, type.id));
        r.towers[0].cooldown = one.reload / 2;
        assert.ok(upgrade(r, c, plot, events, 1));
        assert.equal(upgrade(r, c, plot, events, 1), false);
        assert.equal(upgrade(r, c, plot, events, 2), false);
        assert.ok(Math.abs(r.towers[0].cooldown - two.reload / 2) < 1e-8);
        assert.equal(r.sand, three.price - 1);
        r.sand++;
        assert.ok(upgrade(r, c, plot, events, 2));
        assert.equal(upgrade(r, c, plot, events, 3), false);
        assert.equal(r.sand, 0);
        assert.equal(r.spent, one.price + two.price + three.price);
        assert.equal(report(r).highestTowerLevel, 3);
        assert.deepEqual(events.map(e => e.amount), [2,3]);
    }
});

test('第二版战斗存档迁移到当前版本，沿用波次与炮塔，新增战况值从零开始', () => {
    const run = fresh();
    build(run, c, 'cape-3', 'cannon');
    run.wave = 1;
    const legacy = snapshot(run, 12);
    legacy.run.contentVersion = 2;
    legacy.run.towers[0].yaw = 0;
    Reflect.deleteProperty(legacy.run,'absorbedByShield');
    Reflect.deleteProperty(legacy.run,'splitChildren');
    const loaded = restore(legacy, c)!;
    assert.deepEqual([loaded.contentVersion, loaded.wave, loaded.absorbedByShield, loaded.splitChildren], [SAVE_VERSION,1,0,0]);
    assert.deepEqual(loaded.towers, run.towers);
});
