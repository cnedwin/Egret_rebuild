import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { currentLevel } from '../src/state.ts';
import { content } from '../src/data.ts';
import { step } from '../src/rules.ts';
test('半径 22 的芯位只领取一次，14 灯能封顶 100，重演归零', () => {
  const s = fresh();
  s.foes = [];
  const [first, second, third] = currentLevel(s).wicks;
  Object.assign(s.player, { x: first.x + 23, y: first.y + 24 });
  step(s, { move: 0 });
  assert.equal(s.pickedIds.length, 0);
  for (const w of [first, first, second, third]) {
    if (w === third) {
      const entry = content.secrets.find(route => route.levelId === s.levelId)!.entry;
      Object.assign(s.player, { x: entry.x + 2, y: entry.y + 2, vy: 0 });
      assert.ok(step(s, {move:0}).some(event => event.type === 'secret'));
    }
    if (w === second)
      s.player.energy = 97;
    Object.assign(s.player, { x: w.x, y: w.y + 24, vy: 0 });
    const gained = step(s, { move: 0 }).find(event => event.type === 'wick');
    if (w === second) assert.equal(gained?.amount, 3);
    if (w === third) assert.equal(gained?.amount, 0);
    if (w === first)
      assert.equal(s.player.energy, 50);
  }
  assert.equal(s.pickedIds.length, 3);
  assert.equal(s.player.energy, 100);
  assert.deepEqual(fresh().pickedIds, []);
});
