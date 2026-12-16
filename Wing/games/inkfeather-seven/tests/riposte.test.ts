import { actEnemy } from '../src/hunt.ts';
import { inRushLane, rushRemaining } from '../src/movement.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { steer } from '../src/autoplay.ts';
import { heroGesture, riposteResponse, strikeWindows } from '../src/combatFeel.ts';
import { makeEvent } from '../src/combat.ts';
import { forExpedition } from '../src/content.ts';
import { previewHold } from '../src/previewHold.ts';
import { step, type CombatEvent } from '../src/rules.ts';
import { newProfile, newRun, report, restore, snapshot } from '../src/state.ts';
import { ant, content as c, start, still } from './fixture.ts';

function opening(tick: number, x: number, z: number) {
  const r = start(), log: CombatEvent[] = [];
  while (r.tick < 75)
    log.push(...step(r, c, r.tick + 1 === tick ? {x, z, dash:true} : still));
  return { r, counters: log.filter(e => e.kind === 'riposte') };
}

test('扑线亮起后左右横闪均可回翎，过早收势、顺线闪和原地等待无奖励', () => {
  for (const [tick,x] of [[32,-1], [45,1], [48,-1]]) {
    const {r,counters} = opening(tick,x,0);
    assert.equal(counters.length, 1);
    assert.equal(r.dashRechargeAt, tick + 216);
    assert.equal(r.dashCharges, 1);
    assert.equal(r.dashImmuneUntil, tick + 11);
    assert.equal(report(r,newProfile(c)).ripostes, 1);
    assert.equal(counters[0].id, 2);
    assert.equal(r.hp, r.maxHp);
  }
  for (const [tick,x,z] of [[31,1,0], [40,0,1], [45,0,-1], [0,0,0]]) {
    const {r,counters} = opening(tick,x,z);
    assert.equal(counters.length, 0);
    assert.equal(r.dashRechargeAt, tick ? tick + 216 : 0);
  }
});

test('双岛自动驾驶用同一羽闪按键，在起扑战步只返还一次墨蚁的基础伤害', () => {
  for (const map of c.maps) {
    const level = forExpedition(c, map.id, c.normal.id);
    const r = newRun(level,1,'pilot','mobile'), seen = new Set<string>();
    let hits = 0;
    while (r.tick < 80) {
      const batch = step(r, level, steer(r,level));
      if (!batch.some(e => e.kind === 'riposte')) continue;
      hits++;
      assert.equal(r.tick,45);
      assert.equal(batch.filter(e => e.kind === 'hit' && e.id === 2).length,1);
      assert.equal(batch.find(e => e.kind === 'hit' && e.id === 2)?.amount, c.ant.damage);
      assert.equal(r.enemies.find(e => e.id === 2)?.hp, c.ant.hp - c.ant.damage);
      assert.ok(batch.some(e => e.kind === 'rush'));
      assert.ok(previewHold(r,level,batch,seen) >= .32);
      assert.equal(previewHold(r,level,batch,seen),0);
    }
    assert.equal(hits,1);
  }
});

test('同一羽闪只能反击一只，跨存档不重放，旧存档仍能续战', () => {
  const r = start(), profile = newProfile(c);
  r.tick = 2;
  r.artReady.brush = 200;
  const hound = c.firstByBehavior.hound!;
  r.enemies = [8,7].map(id => ({ ...ant(id,r.x,r.z-3), kind:hound.id, hp:hound.hp, maxHp:hound.hp }));
  step(r,c,still);
  while (r.enemies[0].windup > 4) step(r,c,still);
  step(r,c,{x:1,z:0,dash:true});
  const legacy = snapshot(r,profile);
  delete legacy.run!.ripostes;
  delete legacy.run!.riposteDash;
  const copies = [restore(legacy,c).run!];
  let hits = 0;
  for (let i=0;i<22;i++) {
    const batch = step(r,c,still);
    for (const copy of copies) {
      assert.deepEqual(step(copy,c,still),batch);
      assert.deepEqual(copy,r);
    }
    const cut = batch.find(e=>e.kind === 'riposte');
    if (cut) {
      hits++;
      assert.equal(cut.id,7);
      copies.push(restore(snapshot(r,profile),c).run!);
    }
  }
  assert.equal(hits,1);
  assert.equal(r.enemies[0].hp,hound.hp);
  assert.equal(r.enemies[1].hp,hound.hp-hound.damage);
  assert.equal(r.artReady.brush,200);
  const bad = snapshot(r,profile);
  bad.run!.riposteDash++;
  assert.equal(restore(bad,c).run,null);
});

test('实际穿出扑线才反击，隔墙、墙阻、起点在线外和越过扑线末端均不算', () => {
  for (const miss of ['wall','blocked','side','end','behind']) {
    const r = start();
    r.tick = 2;
    r.artReady.brush = 200;
    const enemy = ant(7, r.x + (miss === 'side' ? 1.3 : 0), r.z + (miss === 'behind' ? 2 : -3));
    enemy.rushSpeed = 14;
    enemy.windup = 3;
    enemy.targetZ = r.z + (miss === 'end' ? -1.4 : 5);
    r.enemies.push(enemy);
    const obstacles = miss === 'wall'
      ? [{id:'across', x:r.x, z:r.z-1.5, halfWidth:5, halfDepth:.35}]
      : miss === 'blocked' ? [{id:'beside', x:r.x+1, z:r.z, halfWidth:.4, halfDepth:2}] : [];
    const level = {...c,map:{...c.map,obstacles}};
    for (let i = 0; i < 14; i++) step(r,level,{x:1,z:0,dash:i===0});
    assert.equal(r.ripostes,0,miss);
    assert.equal(r.dashRechargeAt,219,miss);
  }
});

test('用最后一枚羽闪打出回翎斩，当前回充缩短一秒', () => {
  const r = start();
  while (r.tick < 35) step(r,c,still);
  r.dashCharges = 1;
  r.dashRechargeAt = 200;
  while (r.tick < 50) step(r,c,{x:-1,z:0,dash:r.tick===35});
  assert.equal(r.ripostes,1);
  assert.equal(r.dashCharges,0);
  assert.equal(r.dashRechargeAt,140);
});

test('回充即将完成时只返还当前一枚，余量不移给下一枚，击杀走正常结算', () => {
  const r = start();
  r.tick = 2;
  r.artReady.brush = 200;
  r.dashCharges = 1;
  r.dashRechargeAt = 18;
  const enemy = ant(7,r.x,r.z-3);
  Object.assign(enemy,{rushSpeed:14,windup:4,targetZ:r.z+4,hp:3});
  r.enemies.push(enemy);
  const events: CombatEvent[] = [];
  for (let i = 0; i < 14; i++) events.push(...step(r,c,{x:1,z:0,dash:i===0}));
  assert.equal(r.dashCharges,1);
  assert.equal(r.dashRechargeAt,6+216);
  assert.equal(r.weaponDamage,3);
  assert.equal(r.defeated,1);
  assert.equal(r.marks.length,1);
  assert.equal(r.feathers.length,1);
  assert.equal(events.filter(e => e.kind === 'kill').length,1);
});

test('回翎先开近翼，镜像反向，受击与减弱动效均收势，单帧只顿一次且伤害字不翻倍', () => {
  const a = riposteResponse(), b = riposteResponse();
  a.begin(1, -Math.PI/2, 0);
  b.begin(1, Math.PI/2, 0);
  const lead = a.sample(1.03,false), mirror = b.sample(1.03,false);
  assert.ok(lead.left < -.4 && lead.right === 0);
  assert.equal(mirror.right,lead.left);
  assert.equal(mirror.twist,-lead.twist);
  assert.ok(a.sample(1.14,false).right < -.3);
  assert.equal(a.sample(1.15,true).twist,0);
  assert.equal(a.sample(1.16,false).left,0);
  assert.equal(b.sample(1.4,false).twist,0);
  const counter = makeEvent('riposte',still,8,7);
  const gesture = heroGesture(false);
  assert.equal(gesture([counter],1),'attack');
  assert.equal(gesture([counter,makeEvent('hurt',still,9)],2),'hit');
  const windows = strikeWindows(.1), impacts: string[] = [], labels: number[] = [];
  for (const e of [makeEvent('hit',still,1,60),counter,makeEvent('hit',still,8,7)]) windows.hit(e,0);
  for (const t of [0,.11]) windows.flush(t,e=>labels.push(e.amount),(_,e)=>impacts.push(e.kind));
  assert.deepEqual(impacts,['riposte']);
  assert.deepEqual(labels,[60,7]);
});

test('横向击退只平移扑线，冲刺止于原终点的横截面，越线后不再命中', () => {
  const r = start(), events: CombatEvent[] = [];
  const e = Object.assign(ant(99, r.x, r.z - 2), {
    facing: 0, windup: 0, rushSpeed: 12, targetX: r.x + 2, targetZ: r.z - 1.9,
  });
  assert.ok(Math.abs(rushRemaining(e) - .1) < 1e-6);
  actEnemy(r, c, e, events);
  assert.equal(e.rushSpeed, undefined);
  assert.equal(e.x, r.x);
  assert.ok(Math.abs(e.z - e.targetZ) < 1e-6);
  Object.assign(e, { z: r.z, rushSpeed: 12, windup: 1 });
  assert.equal(inRushLane(r, e, c), false);
  actEnemy(r, c, e, events);
  assert.equal(e.rushSpeed, undefined);
  assert.equal(r.hp, r.maxHp);
  assert.ok(!events.some(event => event.kind === 'rush'));
});
