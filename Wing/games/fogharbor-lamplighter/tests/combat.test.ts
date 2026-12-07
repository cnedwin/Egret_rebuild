import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/rules.ts';
import { launch, tick, idle } from './fixtures.ts';

test('the nearest moth has a safe entrance, dies to the starter and leaves experience on the ground', () => {
  const r = launch();
  assert.equal(r.foes[0].hp, 12);
  for (let n = 0; n < 11; n++) step(tick, idle);
  assert.equal(r.kills, 0);
  for (let n = 0; n < 4; n++) step(tick, idle);
  assert.equal(r.kills, 1);
  assert.equal(r.xp, 0);
  assert.equal(r.gems.length, 1);
  for (let n = 0; n < 30; n++) step(tick, { x: 1, y: 0 });
  assert.equal(r.xp, 1);
});

test('a second-rank shuttle hits two separate targets for 16 with its own 0.76 second cooldown', () => {
  const r = launch(4);
  r.foes = [1, 2, 3].map(id => ({id, x: id*55, y: 0, hp: 50, flash: 0, facing: -1, telegraph: 0}));
  r.nextId = 4;
  r.owned.wire = 2;
  const hits = step(tick, idle).filter(e => e.type === 'hit');
  assert.deepEqual(hits.map(h => [h.targetId,h.value]), [[1,16],[2,16]]);
  assert.equal(r.cooldowns.wire, 0.76);
  assert.ok(r.foes[0].flash > 0 && r.foes[0].x > 55);
  assert.equal(step(tick, idle).filter(e => e.type === 'attack').length, 0);
});

test('one contact hurts for seven and grants immunity against all moths for 0.65 seconds', () => {
  const r = launch();
  r.cooldowns.wire=3;
  r.foes=[1,2].map(id => ({id, x: 0,y: 0,hp:12,flash:0,facing:1,telegraph:0}));
  r.nextId=3;
  step(tick, idle);
  assert.equal(r.hp,93);
  assert.equal(r.invulnerable,0.65);
  for (let i = 0; i < 19; i++) step(tick,idle);
  assert.equal(r.hp,93);
  step(tick,idle);
  assert.equal(r.hp,86);
});
