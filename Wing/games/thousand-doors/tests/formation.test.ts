import {content} from '../src/data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {openingBalance} from './fixture.ts';
import { state } from '../src/state.ts';
import { initializeFront, beginPlay, newRun, enemyPoint } from '../src/rules.ts';

test('首局六角签位于第三行；开台支付八文与四文，重开不重付', () => {
  initializeFront();
  assert.equal(state.phase, 'front');
  assert.equal(state.enemies.length, 6);
  assert.deepEqual(enemyPoint(state.enemies[0]), {x:105,y:314});
  assert.equal(state.wallet, content.rules.openingPurse);
  beginPlay();
  assert.equal(state.wallet, openingBalance());
  assert.equal(state.ownedPermitCount, 2);
  newRun(2);
  assert.equal(state.wallet, openingBalance());
});
