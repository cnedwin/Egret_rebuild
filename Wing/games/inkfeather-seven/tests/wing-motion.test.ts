import test from 'node:test';
import assert from 'node:assert/strict';
import { menuPilot, steer } from '../src/autoplay.ts';
import { dashInputTick } from '../src/movement.ts';
import { step, type MoveInput } from '../src/rules.ts';
import { wound } from '../src/enemyContact.ts';
import { newProfile, report, restore, snapshot, type Run } from '../src/state.ts';
import { ant, content as c, start, still } from './fixture.ts';

function quietRun(): Run {
  const r = start();
  r.tick = 1;
  r.x = -20;
  r.z = -12;
  return r;
}
function advance(r: Run, ticks: number, input: MoveInput = still) {
  for (let i = 0; i < ticks; i++) step(r, c, input);
}

test('两枚羽闪各行 4.2 米、14 步锁向，3.6 秒顺序回一枚；空槽与冲刺中按键不消费', () => {
  const r = quietRun(), startX = r.x;
  r.facing = Math.PI / 2;
  const launchTick = r.tick + 1;
  assert.equal(step(r, c, { ...still, dash: true })[0].kind, 'dash');
  assert.equal(r.dashCharges, 1);
  const charging = r.dashRechargeAt;
  assert.equal(charging, launchTick + 216);
  advance(r, 13, { x: -1, z: 0, dash: true });
  assert.ok(Math.abs(r.x - startX - 4.2) < 1e-9);
  assert.equal(r.dashCount, 1);
  step(r, c, { x: -1, z: 0, dash: true });
  assert.equal(r.dashCharges, 0);
  assert.equal(r.dashRechargeAt, charging);
  advance(r, 13);
  assert.ok(Math.abs(r.x - startX) < 1e-9);
  assert.ok(!step(r, c, { ...still, dash: true }).some(e => e.kind === 'dash'));
  advance(r, charging - 1 - r.tick);
  assert.equal(r.dashCharges, 0);
  step(r, c, still);
  assert.equal(r.dashCharges, 1);
  assert.equal(r.dashRechargeAt, charging + 216);
  advance(r, 216);
  assert.equal(r.dashCharges, 2);
  assert.equal(r.dashRechargeAt, 0);
});

test('羽闪前 11 步可穿叠蚁，第 12 步仍在拖尾却会掉七血；滑翔和羽闪都守湖岸', () => {
  const r = quietRun();
  r.x = -c.map.waterX - c.rules.heroRadius;
  r.z = 0;
  const limit = r.x;
  r.facing = Math.PI / 2;
  r.artReady.brush = 999;
  r.enemies = [ant(701, r.x, 0)];
  step(r, c, { x: 1, z: 0, dash: true });
  advance(r, 10, { x: 1, z: 0 });
  assert.equal(r.hp, r.maxHp);
  wound(r, c, {id: 703, kind: 'archer'}, [], 'high');
  assert.equal(r.hp, r.maxHp);
  step(r, c, { x: 1, z: 0 });
  assert.equal(r.hp, r.maxHp - c.ant.damage);
  assert.ok(r.tick < r.dashUntil);
  advance(r, 40, { x: 1, z: 0, glide: true });
  assert.equal(r.glideActive, true);
  assert.ok(Math.abs(r.x - limit) < 1e-9 && r.glideMeters < 1e-8);
});

test('按住第八步展翅，以 1.12 倍掠行、升至 1.6 米；空中免地面线但高弹可中，着地那步重新受伤', () => {
  const r = quietRun();
  const fly = { x: 1, z: 0, glide: true };
  advance(r, 7, fly);
  assert.equal(r.glideActive, false);
  assert.equal(r.altitude, 0);
  assert.ok(step(r, c, fly).some(e => e.kind === 'takeoff'));
  assert.ok(r.altitude > 0 && r.altitude < c.mobility.glideHeight);
  r.artReady.brush = 999;
  advance(r, 14, fly);
  assert.equal(r.altitude, 1.6);
  assert.ok(Math.abs(r.vx - c.hero.speed * 1.12) < 1e-9);
  assert.ok(r.glideMeters > 1);
  const airborne = structuredClone(r);
  wound(airborne, c, {id: 703, kind: 'ant'}, [], 'ground');
  assert.equal(airborne.hp, r.hp);
  wound(airborne, c, {id: 704, kind: 'archer'}, [], 'high');
  assert.equal(airborne.hp, r.hp - c.species.archer.damage);
  // The same ant at the same horizontal position stops hurting while airborne.
  const foe = ant(702, r.x, r.z);
  r.enemies = [foe];
  step(r, c, fly);
  assert.equal(r.hp, r.maxHp);
  const lastAir = r.glideMeters;
  step(r, c, still);
  assert.equal(r.glideActive, false);
  assert.equal(r.glideMeters, lastAir);
  assert.ok(r.altitude > 0 && r.altitude < 1.6);
  advance(r, 6);
  foe.x = r.x;
  foe.z = r.z;
  assert.ok(step(r, c, still).some(e => e.kind === 'land'));
  assert.equal(r.altitude, 0);
  assert.equal(r.hp, r.maxHp - c.ant.damage);
  assert.equal(r.glideReadyAt - r.tick, 144);
  const landingX = r.x;
  step(r, c, { x: -1, z: 0 });
  assert.ok(r.x < landingX, '落地后的第一步可以立即转向');
});

test('滑满 96 步自动收翼，落地后 144 步回气；持续长按不重起，松开再按可起飞', () => {
  const r = quietRun();
  const hold = { ...still, glide: true };
  advance(r, 8 + 95, hold);
  assert.equal(r.glideActive, true);
  advance(r, 1, hold);
  assert.equal(r.glideActive, false);
  assert.equal(r.glideNeedsRelease, true);
  advance(r, 170, hold);
  assert.ok(r.tick > r.glideReadyAt);
  assert.equal(r.glideActive, false);
  step(r, c, still);
  advance(r, 8, hold);
  assert.equal(r.glideActive, true);
  step(r, c, { x: -1, z: 0, dash: true, glide: true });
  assert.equal(r.glideActive, false);
  assert.ok(r.tick < r.dashUntil && r.glideNeedsRelease);
});

test('真实扑线锁定起点，静立会被击中，熟练走法从线旁闪出再从活蚁头顶飞过', () => {
  const standing = start(), demo = start();
  standing.artReady.brush = 200;
  const first = step(standing, c, still);
  const line = first.find(e => e.kind === 'rushTell')!;
  assert.ok(line && line.amount > 5);
  standing.enemies = standing.enemies.filter(e => e.id === line.id);
  let hurtByLine = false;
  for (let i = 0; i < 90 && !hurtByLine; i++)
    hurtByLine = step(standing, c, still).some(e => e.kind === 'hurt' && e.id === line.id);
  assert.ok(hurtByLine);
  let crossed = false, lunged = false;
  while (demo.tick < 160) {
    const events = step(demo, c, steer(demo, c));
    if (events.some(e => e.kind === 'rush')) lunged = true;
    if (demo.glideActive && demo.enemies.some(e => Math.hypot(demo.x-e.x, demo.z-e.z) < c.ant.reach))
      crossed = true;
  }
  assert.ok(lunged && crossed);
  assert.equal(demo.hp, demo.maxHp);
  assert.equal(demo.dashCharges, 0);
  assert.ok(demo.glideMeters > 5);
  assert.equal(report(demo, newProfile(c)).glideMeters, demo.glideMeters);
});

test('机动快照在蓄翼、空中、冲刺、落地与回充中逐步复现，回充时的存档保留墨晶与战钟', () => {
  const r = quietRun(), profile = newProfile(c);
  profile.wallet = 27;
  const commands: MoveInput[] = Array.from({ length: 50 }, (_, i) =>
    ({ x: 0, z: 1, glide: i < 24, dash: i === 24 }));
  const restores: Run[] = [];
  for (let i = 0; i < commands.length; i++) {
    if ([4, 12, 26, 37].includes(i)) restores.push(restore(snapshot(r, profile)).run!);
    const events = step(r, c, commands[i]);
    for (const loaded of restores) {
      assert.deepEqual(step(loaded, c, commands[i]), events);
      assert.deepEqual(loaded, r);
    }
  }
  const copy = restore(snapshot(r, profile));
  assert.equal(copy.profile.wallet, 27);
  assert.equal(copy.run!.tick, r.tick);
  assert.equal(copy.run!.dashCharges, r.dashCharges);
  assert.equal(copy.run!.dashRechargeAt, r.dashRechargeAt);
});

test('自动菜单依次点击真实可达按钮；结尾停在战报、重开题屏再启一轮', () => {
  const walked: string[] = [];
  for (const [scene, actions] of [
    ['title',['chart']], ['chart',['arts']], ['arts',['back']], ['chart',['temple','enter']],
    ['end',['scroll']], ['scroll',['back']], ['end',['case']], ['case',['back']]
  ] as const) {
    const next = menuPilot(scene, Object.fromEntries(actions.map(action => [action, () => walked.push(action)])));
    const count = walked.length;
    next(.10);
    assert.equal(walked.length, count);
    for (const _ of actions) next(.4);
    next(1);
    assert.deepEqual(walked.slice(count), actions);
  }
  menuPilot('end', { scroll: () => assert.fail('tour completed') })(3);
  menuPilot('title', { chart: () => walked.push('restart') })(1);
  assert.equal(walked.at(-1), 'restart');
});

test('羽闪只在最后 100 毫秒暂存一次按键，回充和锁向均结束才可触发', () => {
  const r = quietRun(), hz = c.rules.ticksPerSecond;
  assert.equal(dashInputTick(r, hz), r.tick + 1);
  step(r, c, { ...still, dash: true });
  assert.equal(dashInputTick(r, hz), 0);
  advance(r, r.dashUntil - r.tick - 6);
  const chained = dashInputTick(r, hz);
  assert.equal(chained, r.dashUntil);
  while (r.tick < chained + 2) step(r, c, { ...still, dash: r.tick + 1 === chained });
  assert.equal(r.dashCount, 2);
  assert.equal(dashInputTick(r, hz), 0);
  advance(r, r.dashRechargeAt - r.tick - 7);
  assert.equal(dashInputTick(r, hz), 0);
  advance(r, 1);
  const fresh = dashInputTick(r, hz);
  assert.equal(fresh, r.dashRechargeAt);
  advance(r, 5);
  assert.equal(step(r, c, { ...still, dash: true })[0].kind, 'dash');
  assert.equal(r.dashCount, 3);
});
