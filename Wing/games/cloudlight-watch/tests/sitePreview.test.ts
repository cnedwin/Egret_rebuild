import assert from 'node:assert/strict';
import test from 'node:test';
import { completeCape as c } from './fixture.ts';
import { newRun } from '../src/state.ts';
import { build } from '../src/rules.ts';
import { location } from '../src/content.ts';
import { fireTowers } from '../src/weapons.ts';
import { deploymentFrame, pickFramePlot, screenPoint } from '../src/camera.ts';
import { compile, tables } from './project.ts';
import { sitePreview } from '../src/sitePreview.ts';

test('三岛选址镜头旋转后，远近缩放的塔基可点、路线在卡片上方', () => {
    for (const { id, lens } of tables.levels) {
        const island = compile(tables, id), camera = newRun(island).camera;
        for (const distance of [island.rules.minDistance, camera.distance, island.rules.maxDistance]) {
          camera.distance = distance;
          for (camera.yaw = -180; camera.yaw < 180; camera.yaw += 15) {
            const frame = deploymentFrame(island, camera, true);
            for (const plot of island.plots) {
                const {x,y} = screenPoint(camera, plot.x,.34,plot.z,false,lens,frame);
                assert.ok(y >= 121 && y < 283);
                assert.equal(pickFramePlot(frame,island.plots,x,y,lens),plot.id);
            }
            for (const road of Object.values(island.routes)) for (const [x,z] of road.points) {
                const point = screenPoint(camera,x,.18,z,false,lens,frame);
                assert.ok(point.y >= 121 && point.y < 283);
            }
          }
        }
    }
});

test('第五波炮塔跳过空路，箭塔按工坊射程在折线路面标出真实开火区间', () => {
    const r = newRun(c);
    r.wave = 4;
    r.research = { arrowRange: .6, towerRange: .2 };
    const plot = c.plots[2];
    const mortar = sitePreview(c, r, plot, 'cannon');
    assert.deepEqual(mortar.lanes.map(l => l.id), ['B']);
    assert.ok(mortar.groundOnly);
    assert.equal(r.sand, c.level.sand);
    const sight = sitePreview(c, r, plot, 'arrow');
    assert.equal(sight.range, 4.8);
    assert.deepEqual(sight.lanes.map(l => l.id), ['A', 'B']);
    assert.ok(build(r, c, plot.id, 'arrow'));
    for (const { route, enemy } of c.waves[r.wave].groups) {
        const road = c.routes[route];
        const lane = sight.lanes.find(l => l.id === route)!;
        for (let travel = 0; travel < road.length; travel += .125) {
            r.foes = [{ ...location(road, travel), route, travel, type: enemy, id: 1, hp: 10, maxHp: 10 }];
            r.towers[0].cooldown = 0;
            r.arrows = [];
            fireTowers(r, c, 0, []);
            assert.equal(lane.spans.some(s => travel >= s.from && travel <= s.to), !!r.arrows.length);
        }
    }
});

test('已过路段与隐身目标不误报，显形后只预演前方路线', () => {
    const r = newRun(c), plot = c.plots[2];
    r.wave = 9;
    r.phase = 'march';
    r.spawned = c.waves[r.wave].groups.map(g => g.count);
    const foe = { ...location(c.routes.B, 7), id: 1, type: 'cloak', route: 'B', hp: 10, maxHp: 10, travel: 7, hidden: true, revealedFor: 0 };
    r.foes.push(foe);
    assert.deepEqual(sitePreview(c, r, plot, 'arrow').lanes, []);
    assert.equal(sitePreview(c, r, plot, 'arrow').hiddenInReach, true);
    assert.equal(sitePreview(c, r, c.plots[0], 'arrow').hiddenInReach, false);
    foe.revealedFor = .5;
    const sight = sitePreview(c, r, plot, 'arrow');
    assert.deepEqual(sight.lanes.map(l => l.id), ['B']);
    assert.ok(sight.lanes[0].spans[0].from >= foe.travel);
});

test('支援塔不作火力预报，加速对象与实建结果一致，已有同强增益不叠加', () => {
    const r = newRun(c);
    r.sand = 500;
    const [a, b, , , , d, e] = c.plots;
    for (const p of [a, d, e]) assert.ok(build(r, c, p.id, 'arrow'));
    const sight = sitePreview(c, r, b, 'support');
    assert.deepEqual(sight.lanes, []);
    assert.deepEqual(sight.allies, [a]);
    assert.ok(build(r, c, b.id, 'support'));
    assert.deepEqual(r.towers.filter(t => t.boost).map(t => t.plot), sight.allies.map(p => p.id));
    assert.deepEqual(sitePreview(c, r, b, 'support').allies, []);
});
