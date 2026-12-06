import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { castCard, endTurn, previewCard, snapshot, startRun } from '../src/rules.ts';
import { state, report, type Side } from '../src/state.ts';

import { cardOf, elementRules } from '../src/data.ts';
const attacks = ['spark', 'mountain', 'shear', 'shoal', 'shoot'];
const sides: Side[] = ['player', 'foe'];

function prepare(side:Side, ids:string[]) {
  startRun(16);
  if (side === 'foe') endTurn();
  const actor = state[side];
  actor.hand = ids.slice();
  actor.tempHand = ids.map(() => false);
  actor.energy.fill(9);
  if (side === 'foe') state.intent = ids.slice();
  return {actor, target:side === 'player' ? state.foe : state.player};
}

test('双方五系各攻五种本命，只有五对相克增伤；棋盘、随机流、落印和本色费用一致', () => {
  for (const side of sides) for (let elem = 0; elem < 5; elem++) {
    for (let affinity = 0; affinity < 5; affinity++) {
      const {actor, target} = prepare(side, [attacks[elem]]);
      target.affinity = affinity;
      actor.dropPips = 5;
      const before = snapshot();
      const preview = previewCard(0)!;
      const strong = elementRules[elem].overcomes === affinity;
      const amount = Math.floor(cardOf(attacks[elem])!.value * (strong ? 1.25 : 1));
      assert.deepEqual([preview.overcoming, preview.generating, preview.damage, preview.cost],
        [strong, false, amount, cardOf(attacks[elem])!.cost], [side, elem, affinity].join('/'));
      assert.deepEqual(snapshot(), before);
      const hp = target.hp;
      const paid = actor.energy.slice();
      paid[elem] -= cardOf(attacks[elem])!.cost;
      const result = castCard(0)!;
      assert.deepEqual(result.preview, preview);
      assert.equal(hp - target.hp, amount);
      assert.deepEqual(actor.energy, paid);
      assert.equal(actor.dropPips, 5);
      assert.deepEqual(state.rng, before.rng);
      assert.deepEqual(state.board, before.board);
      assert.equal(actor.lastElement, elem);
      assert.equal(report().lastPlayerElement, side === 'player' ? elementRules[elem].id : 'none');
    }
  }
});

test('逐一打出二十五种前后手，双方仅有相生的五对得到五成直接伤害', () => {
  for (const side of sides) for (let prev = 0; prev < 5; prev++) {
    for (let next = 0; next < 5; next++) {
      const {actor, target} = prepare(side, [attacks[prev], attacks[next]]);
      // Use the same affinity as the second card to isolate generation.
      target.affinity = next;
      assert.ok(castCard(0));
      const base = cardOf(attacks[next])!.value + (next === 4 ? actor.growth : 0);
      const follows = elementRules[prev].generates === next;
      const expected = Math.floor(base * (follows ? 1.5 : 1));
      const preview = previewCard(0)!;
      assert.equal(preview.generating, follows);
      assert.equal(preview.overcoming, false);
      assert.deepEqual(preview.rawHits, [expected]);
      const hp = target.hp;
      assert.equal(castCard(0)!.generationFrom, follows ? prev : null);
      assert.equal(hp - target.hp, expected, [side, prev, next].join('/'));
    }
  }
});

test('垒石后剪铁攻木得9，无余盾的破甲暴击得14；乘区全部完成才取整，之后扣寒意与挡盾', () => {
  for (const side of sides) {
    for (const [shield, chill, raw, hpLoss, counter] of [
      [0, 0, 9, 9, false],
      [2, 0, 14, 14, false],
      [2, 3, 14, 11, false],
      [3, 3, 9, 5, true],
    ] as const) {
      const {actor, target} = prepare(side, ['rampart', 'shear']);
      target.affinity = 4;
      target.block = shield;
      target.chill = chill;
      target.counter = 5;
      assert.ok(castCard(0));
      const before = snapshot();
      const preview = previewCard(0)!;
      assert.deepEqual([preview.generating, preview.overcoming, preview.critical, preview.cost],
        [true, true, shield === 2, 2]);
      assert.deepEqual(preview.rawHits, [raw]);
      assert.deepEqual(preview.hits, [hpLoss]);
      assert.deepEqual(snapshot(), before);
      const hp = target.hp;
      const result = castCard(0)!;
      assert.deepEqual(result.preview, preview);
      assert.equal(hp - target.hp, hpLoss);
      assert.equal(target.counter, counter ? 0 : 5);
      // A retaliation stays a fixed five damage against the six-point rampart.
      assert.equal(actor.block, counter ? 1 : 6);
      assert.deepEqual(state.rng, before.rng);
      assert.deepEqual(state.board, before.board);
    }
  }
});

test('不造成伤害的土牌接走上张元素且不给护盾增幅；未成功施放的牌保留上一元素', () => {
  const {actor} = prepare('player', ['spark', 'rampart']);
  assert.ok(castCard(0));
  actor.energy[1] = 0;
  const old = snapshot();
  assert.equal(castCard(0), null);
  assert.deepEqual(snapshot(), old);
  actor.energy[1] = 3;
  assert.equal(castCard(0)!.generationFrom,0);
  assert.equal(actor.block, 6);
  assert.equal(actor.counter, 2);
  assert.equal(report().lastPlayerElement, 'earth');
  assert.equal(state.foe.lastElement, null);
  startRun(3);
  assert.equal(report().lastPlayerElement, 'none');
});

test('引泉克火时只多算伤害，指定同一颗珠所得的下落、掉牌和随机数完全相同', () => {
  function flow(affinity:number) {
    startRun(3);
    state.foe.affinity=affinity;
    state.player.energy[3]=2;
    const card=state.player.hand.indexOf('spring');
    state.player.lastElement=2;
    const result=castCard(card,[2])!;
    assert.equal(result.preview.cost,2);
    assert.ok(result.exchange!.waves.length>=2);
    return {hit:result.preview.damage,other:[result.exchange,snapshot().board,snapshot().rng,
      state.player.dropPips,state.player.energy.slice(),state.player.hand.slice()]};
  }
  const neutral=flow(3),strong=flow(0);
  assert.equal(neutral.hit,4);
  assert.equal(strong.hit,5);
  assert.deepEqual(strong.other,neutral.other);
});
