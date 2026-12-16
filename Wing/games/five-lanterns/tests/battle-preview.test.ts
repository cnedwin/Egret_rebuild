import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import type { WingContext } from '@egret/wing/runtime';
import { aimWater, chargeMove, followsPreview, readClear, readSwap, swapDest, waterPlans } from '../src/battle-preview.ts';
import { inspectSwap, legalMoves } from '../src/board.ts';
import { cardOf, cards, tuning } from '../src/data.ts';
import { castCard, forecastCast, snapshot, startRun, swap, targetOptions } from '../src/rules.ts';
import { castReadout } from '../src/scenes/card-readout.ts';
import { state } from '../src/state.ts';
import { wavePitch } from '../src/sound.ts';
import { tables } from './project-data.ts';

function locale(language:'en'|'zh') {
  return {language,text:(key:string)=>tables.strings.rows.find(row=>row.id===key)![language]} as WingContext;
}

test('首消只许诺眼前的三火，灯花按实际扣血显示，预判不改变回放',()=>{
  startRun(3);
  const before=snapshot();
  const opening=readSwap(state.board,45,37,state.player);
  assert.deepEqual(opening.cells,[35,36,37]);
  assert.deepEqual(opening.energy,[4,1,1,1,1]);
  assert.equal(state.player.hand[opening.funded],'spark');
  assert.deepEqual(snapshot(),before);
  const exchange=swap(45,37)!;
  assert.equal(exchange.waves.length,3);
  const charged=snapshot();
  const spark=cardOf('spark')!;
  const cast=forecastCast(spark,state.player,state.foe,'player');
  for(const lang of ['zh','en'] as const) {
    const text=castReadout(locale(lang),spark,state.player,state.foe,cast);
    assert.match(text.headline,/7 .*24 → 17/);
    assert.doesNotMatch(text.headline,/6/);
    assert.match(text.fee,/4 → 1 \(−3\)/);
  }
  assert.deepEqual(snapshot(),charged);
  assert.deepEqual(castCard(opening.funded)!.preview,cast.preview);
  assert.equal(state.foe.hp,17);
  assert.equal(state.player.energy[0],1);
});

test('五色寻路给出能兑现的首消，处理能量上限、落牌次序和额度耗尽',()=>{
  for(let seed=1;seed<=12;seed++) {
    startRun(seed);
    swap(45,37);
    const who=state.player;
    who.dropPips=5;
    const before=snapshot();
    for(let elem=0;elem<5;elem++) {
      const move=chargeMove(state.board,who,elem);
      const possible=legalMoves(state.board).some(({a,b,cleared})=>
        (state.board[a]===elem && cleared.includes(b)) || (state.board[b]===elem && cleared.includes(a)));
      assert.equal(!!move,possible && who.energy[elem]<tuning.energyCap);
      if(!move) continue;
      assert.equal(state.board[move.a],elem);
      const plan=readSwap(state.board,move.a,move.b,who);
      assert.equal(plan.gains.get(elem),move.gain);
      assert.ok(plan.cells.includes(move.b));
      assert.deepEqual(plan.cells,inspectSwap(state.board,move.a,move.b));
      assert.ok(plan.drops.length);
    }
    assert.deepEqual(snapshot(),before);
  }
  startRun(3);
  const who=state.player;
  who.energy[0]=tuning.energyCap-1;
  who.dropPips=5;
  const move=chargeMove(state.board,who,0)!;
  assert.equal(move.gain,1);
  const plan=readSwap(state.board,move.a,move.b,who);
  assert.deepEqual(swap(move.a,move.b)!.waves[0].drops,plan.drops);
  assert.equal(chargeMove(state.board,who,0),null);
  who.swapsLeft=0;
  assert.equal(chargeMove(state.board,who,1),null);
});

test('化水目标只按可见珠排序，先付费再回能；横邻双选可反向，跨行无效',()=>{
  startRun(3);
  swap(45,37);
  const index=state.player.hand.indexOf('spring');
  const before=snapshot();
  const plans=waterPlans(state.board,targetOptions(index));
  const best=aimWater(plans,[],53)!;
  assert.deepEqual(best,plans[0]);
  const paid=readClear(best.board,best.cells,state.player,cardOf('spring')!.cost);
  assert.equal(paid.energy[3],6);
  assert.deepEqual(snapshot(),before);
  const wave=castCard(index,best.group)!.exchange!.waves[0];
  assert.deepEqual(wave.cleared,best.cells);
  assert.deepEqual(wave.before,best.board);
  assert.ok(state.player.energy[3]>=paid.energy[3]);
  state.player.hand[0]='sluice';
  const pairs=waterPlans(state.board,targetOptions(0));
  const [a,b]=pairs[0].group;
  assert.equal(aimWater(pairs,[b],a),pairs[0]);
  assert.equal(aimWater(pairs,[7],8),undefined);
});

test('十五张牌的预览逐项符合实付、破盾、反击、成长和多段结算',()=>{
  for(const card of cards) {
    startRun(3);
    const {player,foe}=state;
    player.energy.fill(tuning.energyCap);
    player.hand[0]=card.id;
    player.hp-=2;
    player.growth=2;
    player.block=1;
    foe.counter=4;
    foe.block=4;
    const before=snapshot();
    const cast=forecastCast(card,player,foe,'player');
    assert.deepEqual(snapshot(),before);
    const actual=castCard(0,targetOptions(0)[0])!;
    assert.deepEqual(actual.preview,cast.preview);
    assert.deepEqual(actual.effects.filter(e=>e.kind!=='shift'),cast.effects);
    assert.equal(player.hp,cast.actor.hp);
    assert.equal(foe.hp,cast.target.hp);
  }
});

test('拖动边界、拖回、越界和横竖等距，连消音高最多升八度',()=>{
  assert.equal(swapDest(45,0,-22,52),-1);
  assert.equal(swapDest(45,0,-23,52),37);
  assert.equal(swapDest(45,0,0,52),-1);
  assert.equal(swapDest(45,-35,-35,52),44);
  assert.equal(swapDest(45,0,108,52),-1);
  assert.equal(swapDest(7,52,0,52),-1);
  assert.equal(swapDest(63,0,52,52),-1);
  assert.equal(wavePitch(0),1);
  assert.ok(wavePitch(2)>wavePitch(1));
  assert.equal(wavePitch(42),2);
});

test('引泉击杀和反击致死均保留合法选位，不预告化水、消珠或回能', () => {
  for (const retaliate of [false, true]) {
    startRun(3);
    swap(45, 37);
    const {player, foe} = state;
    if (retaliate) {
      player.hp = 1;
      foe.block = 1;
      foe.counter = 2;
    } else foe.hp = 1;
    const i = player.hand.indexOf('spring');
    const predicted = forecastCast(cardOf('spring')!, player, foe, 'player');
    const choices = targetOptions(i);
    const plans = waterPlans(state.board, choices, predicted);
    assert.ok(plans.length);
    assert.deepEqual(plans.map(plan => plan.group), choices);
    assert.ok(plans.every(plan => plan.terminal && !plan.cells.length));
    const before = [...state.board];
    assert.equal(castCard(i, plans[0].group)!.exchange, undefined);
    assert.equal(retaliate ? player.hp : foe.hp, 0);
    assert.deepEqual(state.board, before);
  }
});

test('上拖后在松手帧改向右，先复位上方的珠子，同方向保留手势位置', () => {
  const from = 45;
  const up = swapDest(from, 0, -42, 52);
  const right = swapDest(from, 38, -21, 52);
  assert.equal(up, 37);
  assert.equal(right, 46);
  assert.ok(!followsPreview(from, up, from, right));
  assert.ok(followsPreview(from, up, from, up));
});
