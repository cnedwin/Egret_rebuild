import test from 'node:test';
import assert from 'node:assert/strict';
import { c, fresh } from './fixture.ts';
import { location } from '../src/content.ts';
import { build, callWave, step, type Fact } from '../src/rules.ts';
import { newRun, report, restore, snapshot } from '../src/state.ts';
import { advanceWeapons, fireTowers } from '../src/weapons.ts';

test('裂壳蛛在阵亡处生两只十血小兽，下个固定步才移动，依次结算母体、子体与清波收入', () => {
    const r = fresh(), facts: Fact[] = [];
    r.phase = 'march';
    r.spawned = c.waves[0].groups.map(g => g.count);
    const mother = { id: 80, type: 'splitter', route: 'A', travel: 4, hp: 1, maxHp: 40, ...location(c.routes.A, 4) };
    r.foes = [mother];
    r.shells.push({ id: 50, x: 0, z: 0, endX: mother.x, endZ: mother.z, age: 0, flight: .01, radius: 1.35, damage: 30 });
    step(r, c, c.rules.step, facts);
    assert.equal(r.wave, 0);
    assert.equal(r.earnedSand, 5);
    assert.equal(report(r).splitChildren, 2);
    assert.deepEqual(r.foes.map(f => [f.type, f.hp, f.scale, f.travel, f.route]), Array(2).fill(['runner',10,.65,mother.travel,'A']));
    assert.equal(facts.find(f => f.kind === 'split')?.amount, 2);
    assert.equal(facts.filter(f => f.kind === 'spawn').length, 2);
    const restored = restore(snapshot(r, 0), c)!;
    assert.deepEqual(restored.foes, r.foes);
    step(r, c, c.rules.step, []);
    assert.ok(r.foes[0].travel > mother.travel);
    for (const f of r.foes) r.arrows.push({ id: r.nextId++, tower:'cape-1', target:f.id, x:f.x, z:f.z, y:.65, damage:12, speed:18 });
    step(r, c, c.rules.step, facts);
    assert.equal(r.defeated, 3);
    assert.equal(r.wave, 1);
    assert.equal(r.earnedSand, 5 + 2 + c.waves[0].reward);
});

test('裂壳蛛漏过只扣一命；炮不会锁定空中翼鳐，箭塔能命中飞行高度', () => {
    const r = fresh();
    r.phase = 'march';
    r.spawned = c.waves[0].groups.map(g => g.count);
    r.foes = [{ id: 85, type:'splitter', route:'A', travel:c.routes.A.length-.01, hp:40, maxHp:40, ...location(c.routes.A,c.routes.A.length-.01) }];
    step(r, c, c.rules.step);
    assert.equal(r.hp, c.level.hp - 1);
    assert.equal(r.splitChildren, 0);
    r.sand = 150;
    build(r,c,'cape-6','cannon');
    build(r,c,'cape-7','arrow');
    r.foes = [{ id:95, type:'flier', route:'A', travel:10, hp:28, maxHp:28, x:1,z:0,yaw:0 }];
    fireTowers(r,c,0,[]);
    assert.equal(r.shells.length,0);
    assert.equal(r.arrows.length,1);
    advanceWeapons(r,c,1,[]);
    assert.equal(r.foes[0].hp,16);
});

test('32 盾先承受 22 雷伤，剩余 10 盾再吃 30 炮伤后，余量按 15% 甲减去 17 血', () => {
    const turtle = { ...c.enemies.armor, id:'turtle', hp:48, armor:.15, shield:32 };
    const content = { ...c, enemies:{...c.enemies,turtle}, waves:[{...c.waves[0], groups:[{enemy:'turtle', route:'A', count:1, at:0, interval:1}]}] };
    const r = newRun(content);
    callWave(r);
    step(r,content,c.rules.step);
    const f = r.foes[0];
    assert.equal(f.shield,32);
    f.x=1; f.z=0;
    build(r,content,'cape-7','tesla');
    fireTowers(r,content,0,[]);
    assert.deepEqual([f.hp,f.shield,report(r).absorbedByShield],[48,10,22]);
    r.shells.push({id:90,x:0,z:0,endX:f.x,endZ:f.z,age:0,flight:.72,radius:1.35,damage:30});
    advanceWeapons(r,content,.72,[]);
    assert.deepEqual([f.hp,f.shield,report(r).absorbedByShield],[31,0,32]);
});
