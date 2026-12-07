import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { content } from '../src/data.ts';
import { selectHero, state } from '../src/state.ts';
test('三侠各按角色行建立一份满血、36 点灯能的出场状态', () => {
  assert.equal(state.heroId, '');
  for (const h of content.heroes) {
    selectHero(h.id);
    assert.equal(state.heroId, h.id);
    const s = fresh(h.id);
    assert.equal(s.player.hp, h.hp);
    assert.equal(s.player.maxHp, h.hp);
    assert.equal(s.player.energy, content.rules.combat.openingEnergy);
  }
});
