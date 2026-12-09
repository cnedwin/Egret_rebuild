import test from 'node:test';
import assert from 'node:assert/strict';
import { compileContent } from '../src/content.ts';
import { tide } from '../src/tides.ts';
import { actEnemy, advanceHazards } from '../src/hunt.ts';
import { steer } from '../src/autoplay.ts';
import { step } from '../src/rules.ts';
import { newProfile, restore, snapshot } from '../src/state.ts';
import type { CombatEvent } from '../src/rules.ts';
import { ant, content as c, start, tables } from './fixture.ts';

test('整分钟配额、阵容权重与手机 / 桌面席位来自同一七行表', () => {
  assert.equal(c.waves[0].second, 0);
  for (const [index, wave] of c.waves.entries()) {
    assert.ok(wave.rate > 0 && wave.desktopCap >= wave.cap);
    if (index > 0) {
      const before = c.waves[index - 1];
      assert.equal(wave.second - before.second, 60);
      assert.ok(wave.rate > before.rate && wave.cap >= before.cap && wave.desktopCap >= before.desktopCap);
    }
    assert.equal(c.wavePools[index].total, 100);
    for (const slot of c.wavePools[index].entries) {
      assert.ok(c.species[slot.enemy] && slot.weight >= 0);
    }
    for (const elite of wave.elites) {
      assert.equal(c.species[elite.enemy].behavior, 'elite');
      assert.ok(elite.second >= wave.second && elite.second < (c.waves[index+1]?.second ?? c.boss.second));
    }
  }
});

test('两档挤满后舍弃超额普通入场，四次留席给精英，420 秒只入一只 2600 体力墨渊', () => {
  const finalTick = c.boss.second * c.rules.ticksPerSecond;
  for (const tier of ['mobile', 'desktop'] as const) {
    const r = start(), arrivals: number[] = [], events: CombatEvent[] = [];
    r.crowdTier = tier;
    const kept = ant(0, r.x, r.z);
    r.enemies.push(kept);
    for (r.tick = 1; r.tick <= finalTick + c.rules.ticksPerSecond; r.tick++) {
      events.length = 0;
      tide(r, c, events);
      if (events.some(e => e.kind === 'elite')) arrivals.push(r.tick);
      assert.ok(r.enemies.includes(kept));
      assert.ok(r.enemies.length <= (tier === 'desktop' ? c.waves[r.nextTide].desktopCap : c.waves[r.nextTide].cap));
      if (r.tick >= finalTick) assert.equal(r.pressurePerMinute, 0);
      else assert.equal(r.nextTide, c.waves.findLastIndex(wave => wave.second * c.rules.ticksPerSecond <= r.tick));
    }
    assert.deepEqual(arrivals, c.eliteSeconds.map(s => Math.round(s*c.rules.ticksPerSecond)));
    assert.equal(r.enemies.filter(e => c.species[e.kind].behavior === 'elite').length, c.eliteSeconds.length);
    assert.equal(r.enemies.length, tier === 'mobile' ? c.waves.at(-1)!.cap : c.waves.at(-1)!.desktopCap);
    const bosses = r.enemies.filter(e => e.kind === c.boss.id);
    assert.equal(bosses.length, 1);
    assert.equal(bosses[0].hp, c.abyss.hp);
    assert.ok(r.spawnBudget < 1);
    assert.equal(r.bossSpawnTicks[c.boss.id], finalTick);
  }
});

test('开局 8 秒只来蚁；第一只犬入场就读条，续档不重复精英', () => {
  const r = start(), events: CombatEvent[] = [];
  for (r.tick = 1; r.tick < c.waves[0].introSecond! * c.rules.ticksPerSecond; r.tick++) tide(r, c, events);
  assert.ok(r.enemies.every(e => e.kind === 'ant'));
  tide(r, c, events);
  const dog = r.enemies.find(e => e.kind === 'hound')!;
  actEnemy(r, c, dog, events);
  assert.ok(events.some(e => e.kind === 'houndTell'));
  r.tick = c.eliteSeconds[0] * c.rules.ticksPerSecond;
  tide(r, c, events);
  const restored = restore(snapshot(r, newProfile(c))).run!;
  restored.tick++;
  const after: CombatEvent[] = [];
  tide(restored, c, after);
  assert.ok(!after.some(e => e.kind === 'elite'));
  assert.equal(restored.enemies.filter(e => e.kind === 'elite').length, 1);
});


test('桌面首局使用正常拾羽择艺输入，解出五槽七斩后战胜满体力墨渊', t => {
  const run = start(1);
  run.crowdTier = 'desktop';
  let firstUpgrade = 0, sevens = 0;
  const elites: number[] = [];
  while (run.outcome === 'playing' && run.tick < 540 * c.rules.ticksPerSecond) {
    const events = step(run, c, steer(run, c));
    if (events.some(e => e.kind === 'elite')) elites.push(run.tick / c.rules.ticksPerSecond);
    if (!firstUpgrade && run.level > 1) firstUpgrade = run.tick / c.rules.ticksPerSecond;
    if (events.some(e => e.kind === 'seven')) sevens++;
  }
  assert.deepEqual(elites, c.eliteSeconds);
  assert.equal(run.bossSpawnTicks[c.boss.id], c.boss.second * c.rules.ticksPerSecond);
  assert.equal(run.outcome, 'won');
  assert.equal(Object.keys(run.weapons).length, 5);
  assert.ok(firstUpgrade > 0 && firstUpgrade <= 25 && sevens > 0);
  assert.ok(run.incomingDamage > 0 && run.hp > 0);
  t.diagnostic('slice ' + JSON.stringify({ device: 'desktop', seed: 1, firstUpgrade, sevens,
    peak: run.peakHordeSize, seconds: run.tick / c.rules.ticksPerSecond, hp: run.hp }));
});


test('敌人新增一行就加入同类波次、复用弓术，弹速和伤害仍取自新行', () => {
  const rows = structuredClone(tables);
  const archer = c.firstByBehavior.archer!;
  const variant = {...archer, id: 'test-archer', damage: archer.damage + 2, projectileSpeed: archer.projectileSpeed! + 1};
  rows.enemies.rows.push(variant);
  const custom = compileContent(id => rows[id].rows);
  const waveIndex = custom.waves.findIndex(wave => Number(wave.weights.archer) > 0);
  const r = start(), events: CombatEvent[] = [];
  r.tick = c.rules.ticksPerSecond * custom.waves[waveIndex].second;
  r.spawnBudget = custom.waves[waveIndex].cap;
  tide(r, custom, events);
  const shooter = r.enemies.find(e => e.kind === variant.id)!;
  assert.ok(shooter);
  Object.assign(shooter, {x:r.x, z:r.z - 1, readyAt:0});
  actEnemy(r, custom, shooter, events);
  assert.ok(events.some(event => event.kind === 'archerTell'));
  shooter.windup = 1;
  actEnemy(r, custom, shooter, events);
  const shot = r.hazards[0];
  assert.equal(shot.enemy, variant.id);
  const z = shot.z;
  r.tick++;
  advanceHazards(r, custom, events);
  assert.ok(Math.abs(shot.z - z - variant.projectileSpeed / c.rules.ticksPerSecond) < 1e-6);
  shot.z = r.z;
  advanceHazards(r, custom, events);
  assert.equal(r.incomingDamage, variant.damage);
});
