import test from 'node:test';
import assert from 'node:assert/strict';
import { miss } from './fixture.ts';
import { state } from '../src/state.ts';
import { newRun, fireShot, impactEnemy, retireProjectile, settleShot, snapshotGame, restoreGame } from '../src/rules.ts';

test('散瓣途中保存重进能接回该发，末发收束只推进一格', () => {
  newRun(4);
  miss(); miss();
  const shot = fireShot()!;
  impactEnemy(shot.projectiles[0].id,state.enemies[0].id);
  shot.age=.32;
  shot.projectiles[0].x=146.25;
  const save = snapshotGame();
  newRun();
  assert.equal(restoreGame(save),true);
  assert.deepEqual(snapshotGame(),save);
  assert.equal(state.ammo,0);
  for (const p of [...state.shot!.projectiles]) retireProjectile(p.id);
  settleShot(); settleShot();
  assert.equal(state.turn,2);
  assert.equal(state.ammo,3);
  assert.ok(state.enemies.every(e=>e.row===4));
});
test('已结账局冒充进行中或越出已开放波数的存档均拒收，活动局保持原状', () => {
  newRun(7);
  const initial=snapshotGame();
  assert.equal(restoreGame({...initial,lastSettledRun:initial.runId}),false);
  assert.equal(restoreGame({...initial,wave:2}),false);
  assert.equal(restoreGame({...initial,enemies:[initial.enemies[0],initial.enemies[0]]}),false);
  assert.deepEqual(snapshotGame(),initial);
});
