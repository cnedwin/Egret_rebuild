import test from 'node:test';
import assert from 'node:assert/strict';
import { firstStreet, miss, takeFirstSign } from './fixture.ts';
import { fireShot, impactEnemy, retireProjectile, settleShot } from '../src/rules.ts';
import { state } from '../src/state.ts';

test('只剩一点门火也能守住街，逃走的纸妖没有击破赏', () => {
  firstStreet();
  const shot=fireShot()!;
  impactEnemy(shot.projectiles[0].id,state.enemies[0].id);
  for(const part of [...shot.projectiles]) retireProjectile(part.id);
  settleShot();
  for(let n=1;n<18;n++) miss();
  takeFirstSign();
  assert.equal(state.hp,1);
  assert.equal(state.breachDamageTaken,5);
  assert.equal(state.outcome,'won');
  assert.equal(state.earnings,4);
  assert.equal(state.wavesCleared,1);
  assert.equal(fireShot(),null);
});
