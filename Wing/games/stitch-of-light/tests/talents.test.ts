import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { step, hurt } from '../src/rules.ts';
import { emptyState, startRun, restore, snapshot, report, type GameState } from '../src/state.ts';
import { unlockedTalentCount } from '../src/talents.ts';
import type { StrikeKind, TileQuery } from '../src/data.ts';

const flat: TileQuery = (_, r) => r >= 14 ? '#' : '.';

function book(stars: number) {
  const scores: Record<string, number> = {};
  for (const id of ['drying', 'bridge', 'drum', 'gallery']) {
    if (!stars) break;
    scores[id] = Math.min(stars, 3);
    stars -= scores[id];
  }
  return scores;
}

function cast(hero: string, stars: number) {
  const s = fresh(hero);
  s.bestStars = book(stars);
  return startRun(hero, s);
}

function hit(s: GameState, kind: StrikeKind) {
  const foe = s.foes[0];
  s.foes = [foe];
  Object.assign(s.player, {x: 100, y: 448});
  Object.assign(foe, {x: 130, y: 448, hp: 200, intent: 'recover', clock: 99});
  const energy = s.player.energy, health = foe.hp;
  step(s, {move: 0, [kind]: true}, flat);
  while (s.player.attack) step(s, {move: 0}, flat);
  return [health - foe.hp, s.player.energy - energy];
}

test('2 星、12 星各为三位侠客开一孔，最高纪录在本次入关时生效', () => {
  for (const [stars, count] of [[0, 0], [1, 0], [2, 3], [11, 3], [12, 6], [27, 6]]) {
    assert.equal(unlockedTalentCount(stars), count);
  }
  const s = fresh('anvil');
  s.bestStars = book(2);
  assert.equal(report(s).unlockedTalentCount, 3);
  assert.equal(s.player.maxHp, 120);
  startRun('anvil', s);
  assert.equal(s.player.hp, 136);
  startRun('anvil', s);
  assert.equal(s.player.maxHp, 136);
  startRun('needle', s);
  assert.equal(s.player.maxHp, 96);
});

test('密脚增加普通轻击伤害，续丝只提高命中重击的回能，仍封顶 100', () => {
  assert.deepEqual(hit(cast('needle', 1), 'light'), [12, 9]);
  assert.deepEqual(hit(cast('needle', 2), 'light'), [14, 9]);
  assert.equal(hit(cast('needle', 11), 'heavy')[1], 14);
  assert.equal(hit(cast('needle', 12), 'heavy')[1], 19);
  const full = cast('needle', 12);
  full.player.energy = 96;
  assert.equal(hit(full, 'heavy')[1], 4);
  for (const stars of [11, 12]) {
    const s = cast('needle', stars);
    s.player.energy = 81;
    hit(s, 'heavy');
    const castEvents = step(s, {move: 0, ultimate: true}, flat);
    assert.equal(castEvents.some(e => e.type === 'ultimate'), stars === 12);
    assert.equal(s.player.energy, stars === 12 ? 0 : 95);
  }
});

test('厚裥的 136 点血量续演时不回复，压纹将重击从 28 提到 34', () => {
  assert.equal(hit(cast('anvil', 11), 'heavy')[0], 28);
  const s = cast('anvil', 12);
  assert.equal(s.player.maxHp, 136);
  assert.deepEqual(hit(s, 'heavy'), [34, 14]);
  hurt(s, 11, 0);
  const save = snapshot(s), resumed = emptyState();
  for (let i = 0; i < 2; i++) {
    assert.ok(restore(save, resumed));
    assert.equal(resumed.player.maxHp, 136);
    assert.equal(resumed.player.hp, 125);
    assert.equal(resumed.runStars, 12);
    assert.equal(report(resumed).unlockedTalentCount, 6);
  }
});

test('顺风边增加实跑速度，藏袖将折袖冷却减至 0.66 秒，并保留 0.16 秒护身', () => {
  for (const [stars, speed, cooldown] of [[1, 316, .84], [2, 338, .84], [12, 338, .66]]) {
    const s = cast('reed', stars);
    s.foes = [];
    for (let i = 0; i < 20; i++) step(s, {move: 1}, flat);
    assert.equal(s.player.vx, speed);
    assert.ok(step(s, {move: 1, dodge: true}, flat).some(e => e.type === 'dodge'));
    assert.equal(s.player.dodgeCooldown, cooldown);
    for (let i = 0; i < 9; i++) step(s, {move: 0}, flat);
    hurt(s, 5, 0);
    assert.equal(s.damageTaken, 0);
    step(s, {move: 0}, flat);
    hurt(s, 5, 0);
    assert.equal(s.damageTaken, 5);
    for (let i = 10; i < 40; i++) step(s, {move: 0}, flat);
    assert.equal(step(s, {move: 1, dodge: true}, flat).some(e => e.type === 'dodge'), stars >= 12);
  }
});
