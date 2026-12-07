import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { step, hurt } from '../src/rules.ts';
import type { FrameEvent } from '../src/rules.ts';
import { content, heroOf, strikeOf, type StrikeKind, type Tile } from '../src/data.ts';
test('轻重轻从 1 接到 3，一挥只伤与回能一次，第三拍 1.5 倍', () => {
  const s = fresh('reed'), p = s.player, foe = s.foes[0];
  s.foes = [foe];
  Object.assign(p, { x: 338, y: 448 });
  Object.assign(foe, { x: 372, y: 448, hp: 80, maxHp: 80, intent: 'recover', clock: 99 });
  const wall = (c: number, r: number): Tile => r >= 14 || c === 12 ? '#' : '.';
  const swing = (kind: StrikeKind) => {
    const events: FrameEvent[] = [...step(s, { move: 0, [kind]: true }, wall)];
    while (p.attack)
      events.push(...step(s, { move: 0 }, wall));
    return events.filter(e => e.type === 'hit').map(e => [e.amount, e.combo]);
  };
  const hero = heroOf(s.heroId);
  assert.deepEqual(swing('light'), [[hero.light, 1]]);
  assert.deepEqual(swing('heavy'), [[hero.heavy, 2]]);
  assert.deepEqual(swing('light'), [[Math.round(hero.light * content.rules.combat.finisherScale), 3]]);
  assert.deepEqual(swing('light'), [[hero.light, 1]]);
  assert.equal(p.energy, Math.min(content.rules.combat.maxEnergy,content.rules.combat.openingEnergy + 3*strikeOf('light').energy + strikeOf('heavy').energy));
  hurt(s, 9, 0);
  assert.equal(s.comboStep, 0);
  assert.equal(s.damageTaken, 9);
  hurt(s, 9, 0);
  assert.equal(s.damageTaken, 9);
});
test('挥空会送出 miss，能量和连段不变', () => {
  const s = fresh();
  s.foes = [];
  let events = step(s, { move: 0, heavy: true });
  for (let i = 0; i < 36; i++)
    events.push(...step(s, { move: 0 }));
  assert.equal(events.filter(e => e.type === 'miss').length, 1);
  assert.equal(s.player.energy, content.rules.combat.openingEnergy);
  assert.equal(s.comboStep, 0);
});
