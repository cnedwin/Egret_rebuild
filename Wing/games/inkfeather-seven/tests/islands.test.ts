import { advanceArts } from '../src/arts.ts';
import { actEnemy, advanceHazards } from '../src/hunt.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { forExpedition } from '../src/content.ts';
import { chase, wound } from '../src/enemyContact.ts';
import { displace, moveHero } from '../src/movement.ts';
import { clearSegment, walkable } from '../src/navigation.ts';
import { step } from '../src/rules.ts';
import { newProfile, newRun, report, restore, settle, snapshot } from '../src/state.ts';
import { tide } from '../src/tides.ts';
import { ant, content, still } from './fixture.ts';

test('两岛十景与各自两条闭合环线能以角色半径走通，山门正中可穿过', () => {
  assert.equal(content.maps.length, 2);
  const margin = content.rules.heroRadius;
  for (const map of content.maps) {
    assert.equal(map.landmarks.length, 5);
    assert.equal(map.chart, 'map-' + map.id);
    for (const l of map.landmarks) assert.ok(walkable(map, l.x, l.z, margin), l.id);
    assert.equal(map.routes.length, 2);
    for (const route of map.routes) {
      route.points.forEach((a, i) => {
        const b = route.points[(i + 1) % route.points.length];
        assert.ok(walkable(map, a.x, a.z, margin) && clearSegment(map, a, b, margin), route.id + '/' + i);
      });
    }
  }
  const temple = content.mapById.temple;
  assert.ok(clearSegment(temple, {x:0,z:18}, {x:0,z:11}, margin));
  assert.ok(!clearSegment(temple, {x:-19,z:4}, {x:-7,z:4}, margin));
});

test('羽闪、滑翔、长距离风压均被西廊墙体挡住，沿廊轴可穿行', () => {
  const c = forExpedition(content,'temple','normal'), wall = c.map.obstacles.find(w => w.id === 'gallery-inner')!;
  const contactX = wall.x - wall.halfWidth - c.rules.heroRadius;
  for (const action of [{dash:true}, {glide:true}]) {
    const r = newRun(c,19,'west-gallery'); r.x = -13; r.z = 4;
    for (let i = 0; i < 70; i++) {
      r.tick++; moveHero(r, c, {x:1,z:0,...action}, []);
      assert.ok(r.x <= contactX + 1e-8);
    }
    assert.ok(Math.abs(r.x - contactX) < 1e-7);
  }
  const target = {x:-13,z:4};
  displace(target, 12, 0, c.map, c.rules.heroRadius);
  assert.ok(Math.abs(target.x - contactX) < 1e-7);
  const r = newRun(c,2,'aisle'); r.x = -13; r.z = 8;
  for (let i = 0; i < 160; i++) { r.tick++; moveHero(r,c,{x:0,z:-1},[]); }
  assert.ok(r.z < -4 && r.x === -13);
});

test('三种首领都能从两岛各地标追到其余四景，沿途不穿墙、不落水', () => {
  for (const map of content.maps) {
    const c = forExpedition(content, map.id, 'normal'), r = newRun(c,1,'paths');
    for (const spawn of map.landmarks) for (const goal of map.landmarks) for (const boss of c.bosses) {
      r.x = goal.x; r.z = goal.z;
      const e = {...ant(1,spawn.x,spawn.z),kind:boss.id};
      let i = 0;
      for (; i < 3600 && Math.hypot(r.x-e.x,r.z-e.z) > .45; i++) {
        chase(e,r,c,c.species[e.kind].speed);
        assert.ok(walkable(map,e.x,e.z,c.rules.heroRadius));
      }
      assert.ok(i < 3600, [map.id,boss.id,spawn.id,goal.id,e.x,e.z].join('/'));
    }
  }
});

test('难度的敌血、敌伤、补员和战利品分别生效；旧局快照与结算不受新选卷影响', () => {
  const {light,dense} = content.difficultyById;
  for (const factor of ['hp','damage','spawn','reward'] as const) {
    assert.ok(light[factor] < content.normal[factor] && dense[factor] > content.normal[factor]);
    assert.equal(content.normal[factor],1);
  }
  for (const map of content.maps) for (const d of content.difficulties) {
    const p = newProfile(content); p.selectedMapId = map.id; p.selectedDifficultyId = d.id;
    const r = newRun(content,17,'receipt-' + map.id + d.id,'mobile',p);
    const c = forExpedition(content,r.mapId,r.difficultyId);
    assert.deepEqual([r.x,r.z],[map.startX,map.startZ]);
    assert.equal(c,forExpedition(content,map.id,d.id));
    assert.equal(report(r,p).activeMapId,map.id);
    wound(r,c,{id:3,kind:'ant'},[]);
    assert.equal(r.incomingDamage,Math.round(c.ant.damage * d.damage));
    r.tick = 1; tide(r,c,[]);
    assert.equal(r.enemies[0].hp, c.ant.hp * d.hp);
    assert.ok(Math.abs(r.spawnBudget - c.waves[0].rate * d.spawn / c.rules.ticksPerSecond) < 1e-8);
    assert.ok(r.enemies.every(e => walkable(map,e.x,e.z,c.rules.heroRadius)));
    p.selectedMapId = 'lake'; p.selectedDifficultyId = 'light';
    const copy = restore(snapshot(r,p));
    assert.deepEqual(copy.run,r);
    for (let i=0;i<100;i++) { step(r,content,still); step(copy.run!,c,still); }
    assert.deepEqual(copy.run,r);
    copy.run!.defeated = 39; copy.run!.bossKills = 1; copy.run!.eliteKills = 2; copy.run!.outcome = 'won';
    const rules = c.rules;
    const expected = Math.floor((Math.floor(36/rules.antsPerCrystal) + rules.bossCrystals + 2*rules.eliteCrystals + rules.victoryCrystals)*d.reward);
    assert.equal(settle(copy.run!,p,content),expected);
    assert.equal(settle(copy.run!,p,content),expected);
    assert.deepEqual([p.receipts[r.id].mapId,p.receipts[r.id].difficultyId,p.wallet],[map.id,d.id,expected]);
  }
});

test('湖岸败局的凭据、跑线与遇到的首领在读档后原样重现', () => {
  const p=newProfile(content), r=newRun(content,1,'prior');
  r.outcome='lost'; r.tick=11110; r.defeated=38; r.bossKills=1; r.bossSpawnTicks.reed=10800;
  settle(r,p,content);
  const expected=snapshot(r,p);
  const restored=restore(JSON.parse(JSON.stringify(expected)));
  assert.deepEqual(snapshot(restored.run,restored.profile),expected);
  assert.deepEqual(report(null,p).activeMapId,'');
});

test('西廊挡住两侧的羽镖与墨弓，双方在廊口可以互射', () => {
  const c=forExpedition(content,'temple','normal'), wall=c.map.obstacles.find(w=>w.id==='gallery-inner')!;
  const r=newRun(c,3,'gallery-duel');
  r.x=wall.x-2; r.z=wall.z; r.weapons={dart:1};
  const archer={...ant(19,wall.x+2,wall.z),kind:'archer' as const,hp:200,maxHp:200};
  r.enemies=[archer];
  advanceArts(r,c,[]); actEnemy(r,c,archer,[]);
  assert.equal(r.darts.length,0); assert.equal(archer.windup,0);
  archer.z=r.z=wall.z+wall.halfDepth+1;
  advanceArts(r,c,[]); actEnemy(r,c,archer,[]);
  assert.ok(r.darts.length && archer.windup);
  const hp=r.hp;
  for(let i=0;i<100;i++) { r.tick++; advanceArts(r,c,[]); actEnemy(r,c,archer,[]); advanceHazards(r,c,[]); }
  assert.ok(r.hp<hp && archer.hp<200);
});

test('飞行中转入墙后的靶与隔墙候补都不会收到羽镖伤害', () => {
  const c=forExpedition(content,'temple','normal');
  const wall=c.map.obstacles.find(w=>w.id==='gallery-inner')!;
  const r=newRun(c,21,'dart-wall');
  r.x=wall.x-2; r.z=wall.z; r.weapons={dart:1};
  const near=ant(10,r.x,r.z+4), hidden=ant(11,wall.x+2,r.z);
  r.enemies=[near,hidden];
  advanceArts(r,c,[]); assert.ok(r.darts.length>0);
  const copy=structuredClone(r);
  near.x=hidden.x; near.z=hidden.z;
  copy.enemies[0].hp=0;
  for (const run of [r,copy]) for(let i=0;i<20;i++){run.tick++;advanceArts(run,c,[]);}
  assert.equal(r.darts.length,0);assert.equal(copy.darts.length,0);
  assert.equal(near.hp,near.maxHp);assert.equal(hidden.hp,hidden.maxHp);
  assert.equal(copy.enemies[1].hp,hidden.maxHp);
});

test('笔锋横扫不能隔西廊面板锁敌，廊口出剑只伤弧内可见者', () => {
  const c=forExpedition(content,'temple','normal');
  const wall=c.map.obstacles.find(w=>w.id==='gallery-inner')!;
  const r=newRun(c,1,'sweep-panel');
  r.weapons={brush:1};
  r.x=wall.x-wall.halfWidth-.42; r.z=wall.z+wall.halfDepth-.6;
  const blocked=ant(40,wall.x+wall.halfWidth+.15,r.z);
  r.enemies=[blocked];
  const events:Parameters<typeof advanceArts>[2]=[];
  advanceArts(r,c,events);
  assert.ok(!events.some(e=>e.kind==='slash'));
  assert.equal(blocked.hp,blocked.maxHp);
  const visible=ant(41,r.x+.85,r.z+2.4);
  r.enemies.push(visible);
  advanceArts(r,c,events);
  assert.equal(events.find(e=>e.kind==='slash')?.id,visible.id);
  assert.ok(visible.hp<visible.maxHp);
  assert.equal(blocked.hp,blocked.maxHp);
  // Same separation, moved past the end of the panel.
  r.z=blocked.z=wall.z+wall.halfDepth+.5;
  r.enemies=[blocked]; r.tick+=60;
  advanceArts(r,c,events);
  assert.ok(blocked.hp<blocked.maxHp);
});
