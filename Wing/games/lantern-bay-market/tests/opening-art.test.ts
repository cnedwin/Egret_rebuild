import test from 'node:test';
import assert from 'node:assert/strict';
import { openingArt, welcomeArt, sceneArt } from '../src/scene-art.ts';
import { fresh, data } from './market-fixture.ts';

test('the illustrated front warms the live pair only for a new stall',()=>{
  const state=fresh();
  assert.deepEqual(welcomeArt(state,data,false),['lantern-welcome','food-a02']);
  assert.deepEqual(welcomeArt(state,data,true),['lantern-welcome']);
  state.board.fill(null);
  assert.deepEqual(welcomeArt(state,data,false),['lantern-welcome']);
});

test('the first playable board waits only for the starter pair and the seven opening pictures',()=>{
  const state=fresh();
  const critical=openingArt(state,data), all=sceneArt('title',state,data);
  assert.ok(critical.every(id=>all.includes(id)));
  for(const id of state.board)if(id)assert.ok(critical.includes(data.items[id].slot));
  for(const id of ['guest-zhou','food-a01','ui-parcel'])assert.ok(!critical.includes(id));
  assert.equal(critical.length,7);
  state.stalls.west.grade=2;
  assert.ok(openingArt(state,data).includes('stall-a2'));
  assert.ok(!openingArt(state,data).includes('stall-a1'));
});
