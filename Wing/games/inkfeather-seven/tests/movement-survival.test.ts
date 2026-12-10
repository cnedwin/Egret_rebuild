import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { steer } from '../src/autoplay.ts';
import { ant, content as c, start, still } from './fixture.ts';

test('墨羽在五个战步内起速，斜向归一；四步收住，湖水推回岸线', () => {
  const r = start();
  for (let i = 0; i < 5; i++)
    step(r, c, { x: 1, z: 1 });
  assert.ok(Math.abs(Math.hypot(r.vx, r.vz) - 7.2) < 1e-8);
  assert.ok(r.travelMeters > 0 && r.travelMeters <= 5 * 7.2 / 60);
  for (let i = 0; i < 4; i++)
    step(r, c, still);
  assert.ok(Math.hypot(r.vx, r.vz) < 1e-8);
  r.x = -9;
  r.z = 0;
  for (let i = 0; i < 120; i++)
    step(r, c, { x: 1, z: 0 });
  assert.ok(r.x <= -8.31);
  const meters = r.travelMeters;
  step(r, c, { x: 1, z: 0 });
  assert.ok(Math.abs(r.travelMeters - meters) < 1e-8);
});

test('两蚁同一步挨身只扣七点，33 步伤害保护；停在原地的真实普通局会败', () => {
  const r = start();
  r.tick = 1;
  r.artReady.brush = 200;
  r.enemies = [ant(2, r.x, r.z), ant(3, r.x, r.z)];
  step(r, c, still);
  assert.equal(r.hp, 93);
  for (let i = 0; i < 32; i++)
    step(r, c, still);
  assert.equal(r.hp, 93);
  step(r, c, still);
  assert.equal(r.hp, 86);
  const idle = start();
  while (idle.outcome === 'playing' && idle.tick < 32400)
    step(idle, c, { ...still, pick: idle.offers[0] });
  assert.equal(idle.outcome, 'lost');
  assert.equal(idle.hp, 0);
  assert.ok(idle.incomingDamage >= 100 && idle.lastCause !== '');
});

test('七行墨潮按整分钟接续；三首领各入场一次，决战无新蚁', () => {
  const finalTick = c.boss.second*c.rules.ticksPerSecond;
  assert.equal(c.waves[0].second,0);
  for (const [i,wave] of c.waves.entries()) assert.equal(wave.second,i*60);
  for (let i = 1; i < c.waves.length; i++)
    assert.ok(c.waves[i].rate > c.waves[i - 1].rate);
  const r = start();
  let arrivals = 0;
  while (r.tick < finalTick && r.outcome === 'playing') {
    const events = step(r, c, steer(r, c));
    arrivals += events.filter(e => e.kind === 'boss').length;
    if (r.tick >= c.rules.ticksPerSecond * 60 && r.tick < finalTick)
      assert.equal(r.nextTide, Math.floor(r.tick / (60*c.rules.ticksPerSecond)));
    if (r.tick < finalTick)
      assert.equal(r.bossSpawnTicks[c.boss.id], undefined);
  }
  assert.equal(r.bossSpawnTicks[c.boss.id], finalTick);
  assert.equal(r.pressurePerMinute, 0);
  assert.equal(arrivals, c.bosses.length);
  assert.equal(r.enemies.find(e => e.kind === c.boss.id)?.maxHp, c.abyss.hp);
  const entered = r.enemies.length + r.defeated;
  while (r.outcome === 'playing' && r.tick < 32400)
    arrivals += step(r, c, steer(r, c)).filter(e => e.kind === 'boss').length;
  assert.equal(r.outcome, 'won');
  assert.equal(arrivals, c.bosses.length);
  assert.equal(r.enemies.length + r.defeated, entered);
});
