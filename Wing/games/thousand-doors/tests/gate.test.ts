import test from 'node:test';
import assert from 'node:assert/strict';
import { miss } from './fixture.ts';
import { state } from '../src/state.ts';
import { newRun, fireShot, simulateShot } from '../src/rules.ts';

test('十八次打空，六只同时撞门优先判败，不能重发或领取清波赏', () => {
  newRun(5);
  const initial = state.wallet;
  for (let i=0;i<18;i++) miss();
  assert.equal(state.hp,0);
  assert.equal(state.breachDamageTaken,6);
  assert.equal(state.outcome,'lost');
  assert.equal(state.wavesCleared,0);
  assert.equal(state.wallet,initial);
  assert.equal(fireShot(),null);
});
test('六个回合各三次合法角度，实走弹道也能见到失守', () => {
  newRun(9);
  // The post sends the first five turns straight back into the drain. Once the
  // beasts cover the post, the outside rail end still gives a legal empty shot.
  for(const angle of [20,20,20,20,20,-62]) {
    for(let volley=0;volley<3;volley++) {
      assert.ok(fireShot(angle));
      simulateShot();
    }
  }
  assert.equal(state.ammoSpent,18);
  assert.equal(state.kills,0);
  assert.equal(state.hp,0);
  assert.equal(state.outcome,'lost');
});
