import test from 'node:test';
import assert from 'node:assert/strict';
import './fixture.ts';
import { state } from '../src/state.ts';
import { beginPlay, initializeFront, newRun, nudgeAim, setAim, fireShot, impactEnemy, settleShot, trajectoryInfo,
  restoreGame, snapshotGame } from '../src/rules.ts';

test('题匾上每按一次金箭偏转两度，直接发射与续局都守住同一条弹线和余弹',()=>{
  initializeFront(15);
  const opening=state.aimAngle;
  nudgeAim(1);
  assert.equal(state.aimAngle,opening+2);
  nudgeAim(-1);
  assert.equal(state.aimAngle,opening);
  assert.equal(state.ammoSpent,0);
  beginPlay();
  const shot=fireShot()!;
  nudgeAim(1);
  assert.equal(state.aimAngle,opening);
  const saved=snapshotGame();
  newRun(18);
  assert.ok(restoreGame(saved));
  assert.equal(state.shot?.id,shot.id);
  assert.equal(state.aimAngle,opening);
  assert.deepEqual([state.ammo,state.ammoSpent],[2,1]);
});

test('预判与实弹共享起点，转角限制 68°，连按和子瓣均不多扣一发', () => {
  newRun(3);
  setAim(100);
  assert.equal(state.aimAngle, 68);
  assert.equal(state.ammoSpent, 0);
  const path = trajectoryInfo(0).points;
  assert.deepEqual(path[0], {x:225,y:690});
  assert.ok(path.length >= 2 && path.length <= 4);
  const shot = fireShot()!;
  assert.equal(fireShot(), null);
  assert.equal(state.ammo,2);
  const target = state.enemies[0].id;
  const hit = impactEnemy(shot.projectiles[0].id, target)!;
  assert.equal(hit.damage,2);
  assert.equal(hit.children.length,2);
  assert.ok(hit.children.every(p=>p.damage===2 && p.ignoredEnemyId===target));
  assert.equal(state.ammoSpent,1);
  settleShot();
  assert.equal(state.phase,'flight');
});
