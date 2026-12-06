import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { cardOf } from '../src/data.ts';
import { canPlay, castCard, endTurn, previewCard, restore, snapshot, startRun, swap } from '../src/rules.ts';
import { bondWindow, report, state, type Side } from '../src/state.ts';
import { chooseAction, forecastIntent } from '../src/policy.ts';

function prepare(ids:string[], side:Side = 'player', seed = 16) {
  startRun(seed);
  if (side === 'foe') endTurn();
  const actor = state[side];
  actor.deck = ids.slice();
  actor.hand = ids.slice();
  actor.discard = [];
  actor.draw = [];
  actor.tempHand = ids.map(() => false);
  actor.energy.fill(9);
  if (side === 'foe') state.intent = ids.slice();
  const target = side === 'player' ? state.foe : state.player;
  target.affinity = 0;
  return {actor, target};
}

test('任一土盾接任一金剑少付1金，仅有减费后的能量也能出牌；双方各用自己的窗口', () => {
  for (const side of ['player', 'foe'] as const) {
    for (const shield of ['rampart', 'echo', 'mountain']) {
      for (const [sword, cost] of [['shear', 3], ['edge', 3], ['cleave', 5]] as const) {
        const {actor, target} = prepare([shield, sword], side);
        actor.energy[2] = cost - 2;
        assert.ok(castCard(0));
        assert.equal(bondWindow(actor), 'sword');
        assert.equal(bondWindow(target), 'none');
        assert.equal(report().bondWindow, side === 'player' ? 'sword' : 'none');
        const preview = previewCard(0)!;
        assert.deepEqual([preview.sameOrigin, preview.generating, preview.cost, preview.missing],
          [true, true, cost - 1, 1]);
        const before = snapshot();
        assert.equal(canPlay(0), false);
        assert.equal(castCard(0), null);
        assert.deepEqual(snapshot(), before);
        actor.energy[2]++;
        assert.ok(canPlay(0));
        const spent = state.energySpent;
        assert.ok(castCard(0));
        assert.equal(actor.energy[2], 0);
        assert.equal(state.energySpent - spent, side === 'player' ? cost - 1 : 0);
        assert.equal(bondWindow(actor), 'none');
      }
    }
  }
});

test('剑盾减费的下限是一金', () => {
  const card = cardOf('shear')!;
  const ordinaryCost = card.cost;
  try {
    card.cost = 1;
    const {actor} = prepare(['rampart', 'shear']);
    actor.energy[2] = 0;
    assert.ok(castCard(0));
    assert.equal(previewCard(0)!.cost, 1);
    assert.equal(canPlay(0), false);
    actor.energy[2] = 1;
    assert.ok(castCard(0));
    assert.equal(actor.energy[2], 0);
  } finally {
    card.cost = ordinaryCost;
  }
});

test('敌方双牌预告按顺序计算减费与破盾，兑现两张牌时与预告相同', () => {
  const {actor,target}=prepare(['rampart','shear'],'foe');
  actor.energy[2]=2;
  target.affinity=4;
  target.block=2;
  const before=snapshot();
  const promised=forecastIntent();
  assert.deepEqual(snapshot(),before);
  assert.deepEqual([promised[1].preview.cost,promised[1].preview.damage,promised[1].preview.missing],[2,14,0]);
  for(const entry of promised) {
    const action=chooseAction('foe');
    if(action.type!=='play') assert.fail('预告的牌已经付得起');
    assert.equal(actor.hand[action.index],entry.id);
    assert.deepEqual(castCard(action.index)!.preview,entry.preview);
  }
  assert.equal(actor.energy[2],0);
});

test('潮印后手中火牌已可支付，自玩能用盘上现珠找到第二批，再打出双烬', () => {
  const {actor}=prepare(['shoal','embers']);
  assert.ok(castCard(0));
  const streams={...state.rng};
  const arrange=chooseAction('player');
  assert.equal(state.rng.board,streams.board);
  assert.equal(state.rng.deck,streams.deck);
  if(arrange.type!=='swap') assert.fail('牌前还有机会安排二次消除');
  assert.ok(swap(arrange.a,arrange.b)!.waves.length>=2);
  assert.equal(bondWindow(actor),'ember');
  const finish=chooseAction('player');
  if(finish.type!=='play') assert.fail('连锁亮起后可以兑现');
  assert.equal(actor.hand[finish.index],'embers');
  assert.deepEqual(castCard(finish.index)!.preview.rawHits,[8,4]);
});

test('收手清本人羁绊而相生跨回合保留，对手的施牌不接走这一手', () => {
  startRun(3);
  state.player.energy.fill(9);
  assert.ok(castCard(state.player.hand.indexOf('rampart')));
  assert.equal(report().bondWindow, 'sword');
  endTurn();
  assert.equal(report().bondWindow, 'none');
  state.foe.energy.fill(9);
  assert.ok(castCard(state.foe.hand.indexOf(state.intent[0])));
  assert.equal(report().lastPlayerElement, 'earth');
  endTurn();
  state.player.hand = ['shear'];
  state.player.tempHand = [false];
  const preview = previewCard(0)!;
  assert.deepEqual([preview.generating, preview.sameOrigin, preview.cost], [true, false, 3]);
  assert.ok(castCard(0));
  assert.equal(report().lastPlayerElement, 'metal');
});

test('两次独立单批换珠不触发连锁；一次换珠内有第二批才使潮接焰首段加4', () => {
  for (const side of ['player', 'foe'] as const) for (const cascade of [false, true]) {
    const {actor, target} = prepare(['shoal', 'embers'], side);
    if (cascade) {
      assert.equal(swap(45, 37)!.waves.length, 2);
    } else {
      assert.equal(swap(21, 22)!.waves.length, 1);
      assert.equal(swap(22, 30)!.waves.length, 1);
    }
    assert.equal(actor.cascaded, cascade);
    assert.equal(bondWindow(actor), 'none');
    assert.ok(castCard(0));
    assert.equal(bondWindow(actor), cascade ? 'ember' : 'none');
    const preview = previewCard(0)!;
    assert.equal(preview.chain, cascade);
    assert.equal(preview.generating, false);
    const segments = cascade ? [8, 4] : [4, 4];
    assert.deepEqual(preview.rawHits, segments);
    assert.deepEqual(preview.hits, segments);
    const hp = target.hp;
    const result = castCard(0)!;
    assert.deepEqual(result.effects.filter(e => e.kind === 'damage').map(e => e.value), segments);
    assert.equal(hp - target.hp, segments[0] + segments[1]);
    assert.equal(bondWindow(actor), 'none');
    endTurn();
    assert.equal(actor.cascaded, false);
    assert.equal(target.cascaded, false);
  }
});

test('引泉自己改盘接出第二批；取消目标完整回退，存档恢复后连锁、相克和实际逐段扣血一致', () => {
  for (const side of ['player', 'foe'] as const) {
    const {actor, target} = prepare(['spring', 'embers'], side, 3);
    target.affinity = 2;
    const before = snapshot();
    assert.equal(castCard(0, []), null);
    assert.equal(castCard(0, [3]), null);
    assert.deepEqual(snapshot(), before);
    const moved = castCard(0, [2])!;
    assert.equal(moved.exchange!.waves.length, 2);
    assert.equal(actor.swapsLeft, 2);
    assert.equal(bondWindow(actor), 'ember');
    const saved = snapshot();
    const preview = previewCard(0)!;
    assert.deepEqual([preview.chain, preview.overcoming, preview.cost, preview.rawHits],
      [true, true, 3, [10, 5]]);
    assert.deepEqual(snapshot(), saved);
    const resolved = castCard(0)!;
    assert.deepEqual(resolved.preview, preview);
    const after = snapshot();
    assert.ok(restore(JSON.parse(JSON.stringify(saved))));
    assert.deepEqual(previewCard(0), preview);
    assert.deepEqual(castCard(0), resolved);
    assert.deepEqual(snapshot(), after);
  }
});

test('先打潮牌后换珠出现第二批也能点亮焰印；跨回合打火不享受旧连锁', () => {
  const {actor} = prepare(['shoal', 'embers']);
  assert.ok(castCard(0));
  assert.equal(bondWindow(actor), 'none');
  assert.equal(swap(45, 37)!.waves.length, 2);
  assert.equal(bondWindow(actor), 'ember');
  endTurn();
  assert.equal(bondWindow(actor), 'none');
  endTurn();
  const i = actor.hand.indexOf('embers');
  assert.ok(i >= 0);
  assert.deepEqual(previewCard(i)!.rawHits, [4, 4]);
  assert.equal(previewCard(i)!.chain, false);
});

test('第二版存档升级后保留满手待领、掉牌进度和随机数，双方都从空羁绊和各自本命接局', () => {
  startRun(16);
  while (state.player.hand.length < 6) {
    state.player.hand.push(state.player.draw.pop()!);
    state.player.tempHand.push(false);
  }
  state.player.dropPips = 5;
  assert.equal(swap(45, 37)!.waves.length, 2);
  assert.equal(state.player.reserve.length, 2);
  const current = snapshot();
  const old = JSON.parse(JSON.stringify(current));
  old.version = 2;
  // This save predates the three-gate campaign and contains only Furnace Bridge results.
  old.record = { runs: 4, wins: 2, furthest: 1 };
  old.finishedRuns = 4;
  for (const field of ['stageIndex', 'totalTurns', 'legacies', 'rewardOptions', 'rewardHeal', 'lastDefeat', 'archivedDuel']) {
    delete old[field];
  }
  for (const who of [old.player, old.foe]) {
    for (const field of ['affinity', 'lastElement', 'turnTag', 'cascaded']) delete who[field];
  }
  const input = JSON.stringify(old);
  assert.ok(restore(old));
  assert.equal(JSON.stringify(old), input);
  // Version 2 never recorded whether the preceding action cascaded.
  current.player.cascaded = false;
  assert.deepEqual(snapshot(), {
    ...current,
    finishedRuns: 4,
    record: { runs: 4, wins: 0, duelWins: 2, furthest: 1 }
  });
  assert.equal(state.player.affinity, 4);
  assert.equal(state.foe.affinity, 2);
  for (const who of [state.player, state.foe]) {
    assert.equal(bondWindow(who), 'none');
    assert.equal(who.lastElement, null);
  }
});
