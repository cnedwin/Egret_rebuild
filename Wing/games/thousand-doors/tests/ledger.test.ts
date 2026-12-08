import test from 'node:test';
import assert from 'node:assert/strict';
import {firstStreet,takeFirstSign} from './fixture.ts';
import { state } from '../src/state.ts';
import { fireShot, impactEnemy, retireProjectile, settleShot, snapshotGame, restoreGame } from '../src/rules.ts';

test('六次击破与一波封红入账九文，重复结算和读档不重发', () => {
  firstStreet(6);
  const initial = state.wallet;
  while(state.outcome==='playing') {
    const shot=fireShot()!;
    impactEnemy(shot.projectiles[0].id,state.enemies[0].id);
    for(const p of [...shot.projectiles]) retireProjectile(p.id);
    settleShot();
    takeFirstSign();
  }
  assert.equal(state.wavesCleared,1);
  assert.equal(state.outcome,'won');
  assert.equal(state.wallet-initial,9);
  const save=snapshotGame();
  restoreGame(save); settleShot();
  assert.equal(state.wallet-initial,9);
});
