import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { findMatches, legalMoves } from '../src/board.ts';
import { cardOf, foeAt, tuning } from '../src/data.ts';
import { canPlay, castCard, endTurn, previewDamage, snapshot, startRun, targetOptions, validTargets } from '../src/rules.ts';
import { state } from '../src/state.ts';

function prepare(card:string):void {
  startRun(12);
  // A same-element target keeps these tests on the card's printed technique.
  state.foe.affinity=cardOf(card)!.elem;
  state.player.hand=[card];
  state.player.tempHand=[false];
  state.player.energy.fill(9);
}

test('十五式按牌面先后结算，预估扣血和实际一致',()=>{
  const cases=[
    ['spark',6,0,0,0,0,0],['embers',8,0,0,0,0,0],['flare',13,0,0,0,0,0],
    ['rampart',0,6,2,0,0,0],['echo',0,3,5,0,0,0],['mountain',4,8,0,0,0,0],
    ['shear',5,0,0,0,0,0],['edge',6,0,0,0,0,0],['cleave',9,0,0,0,0,0],
    ['spring',3,0,0,0,0,0],['shoal',5,0,0,3,0,0],['sluice',0,0,0,6,0,0],
    ['shoot',4,0,0,0,1,0],['rings',5,0,0,0,1,0],['return',7,0,0,0,2,5],
  ] as const;
  for(const [id,damage,block,counter,chill,growth,heal] of cases){
    prepare(id);
    const woundedHp=tuning.playerHp-17;
    state.player.hp=woundedHp;
    const old=snapshot();
    assert.equal(previewDamage(0),damage,id);
    assert.deepEqual(snapshot(),old,'预览不推进战局或随机流');
    const result=castCard(0,targetOptions(0)[0]);
    assert.ok(result,id);
    assert.deepEqual([foeAt(state.stageIndex).hp-state.foe.hp,state.player.block,state.player.counter,state.player.chill,
      state.player.growth,state.player.hp-woundedHp],[damage,block,counter,chill,growth,heal],id);
    if(id==='embers') assert.deepEqual(result.effects.filter(e=>e.kind==='damage').map(e=>e.value),[4,4]);
    if(id==='mountain') assert.deepEqual(result.effects.map(e=>e.kind),['block','damage']);
    if(id==='return') assert.deepEqual(result.effects.map(e=>e.kind),['growth','heal','damage']);
  }
});

test('金术只在剥尽正盾时暴击，单次吸收才兑付反击，反击不能递归',()=>{
  for(const [id,pierce,damage] of [['shear',2,5],['edge',4,6],['cleave',6,9]] as const){
    for(const shield of [0,pierce,pierce+1]){
      prepare(id);
      state.foe.block=shield;
      state.foe.counter=5;
      state.player.block=2;
      state.player.counter=2;
      const retaliation=state.foe.counter-state.player.block;
      const result=castCard(0)!;
      assert.equal(result.effects.some(e=>e.kind==='critical'),shield===pierce);
      const expected=shield===pierce ? Math.floor(damage*1.5) : damage-(shield>pierce?1:0);
      assert.equal(foeAt(state.stageIndex).hp-state.foe.hp,expected);
      assert.equal(state.foe.counter,shield>pierce ? 0 : 5);
      assert.equal(state.player.hp,tuning.playerHp-(shield>pierce ? retaliation : 0));
      assert.equal(state.player.counter,2);
    }
  }
});

test('命中和反击后才判胜负：两人同时倒地防守方胜，多段与后效立即停止',()=>{
  prepare('embers');
  state.foe.block=1;
  state.foe.hp=3;
  state.foe.counter=5;
  state.player.hp=5;
  const effects=castCard(0)!.effects;
  assert.equal(state.foe.hp,0);
  assert.equal(state.player.hp,0);
  assert.equal(state.outcome,'lost');
  assert.deepEqual(effects.map(e=>e.kind),['absorb','damage','retaliate','damage']);
  prepare('spring'); state.foe.hp=3;
  const old=state.board.slice();
  const result=castCard(0,[0])!;
  assert.deepEqual(old,state.board);
  assert.equal(result.exchange,undefined);
  prepare('shoot'); state.foe.hp=1;
  assert.ok(castCard(0)); assert.equal(state.player.growth,0);
});

test('寒意先减首段，持有者开手前有效；成长跨回合回血且不突破上限',()=>{
  prepare('embers');
  state.foe.chill=3;
  state.foe.block=1;
  const hits=castCard(0)!.effects;
  assert.deepEqual(hits.map(e=>[e.kind,e.value]),[['reduce',3],['absorb',1],['damage',4]]);
  prepare('return');
  state.player.growth=2;
  state.player.hp=tuning.playerHp-1;
  assert.ok(castCard(0)); assert.equal(state.player.growth,3);
  assert.equal(state.foe.hp,foeAt(state.stageIndex).hp-cardOf('return')!.value-state.player.growth);
  assert.equal(state.player.hp,tuning.playerHp);
  const woundedHp=tuning.playerHp-9;
  state.player.hp=woundedHp;
  state.player.chill=6;
  endTurn();
  assert.equal(state.player.chill,6); assert.equal(state.player.hp,woundedHp);
  endTurn();
  assert.equal(state.player.hp,woundedHp+state.player.growth); assert.equal(state.player.chill,0);
  assert.equal(state.player.growth,3);
  prepare('rampart');
  state.player.block=16; state.player.counter=5;
  assert.ok(castCard(0));
  assert.equal(state.player.block,18); assert.equal(state.player.counter,5);
});

test('水牌支付前选满合法目标，不能跨行、重复、择水或提交半对',()=>{
  prepare('sluice');
  const prior=snapshot();
  for(const cells of [[],[0],[0,0],[0,8],[7,8],[0,3],[-1,0],[0,64],[0.5,1.5],[1,2,3]]){
    assert.equal(validTargets(0,cells),false);
    assert.equal(castCard(0,cells),null);
    assert.deepEqual(snapshot(),prior);
  }
  assert.ok(validTargets(0,[1,0]));
  assert.ok(castCard(0,[1,0])); assert.equal(state.player.chill,6);
  prepare('sluice'); state.board=Array.from({length:64},(_,i)=>i%2===0?3:1);
  assert.deepEqual(targetOptions(0),[]); assert.equal(canPlay(0),false);
  prepare('spring'); assert.equal(castCard(0),null); assert.equal(castCard(0,[3]),null);
});

test('引泉不占交换次数，水珠连线同批归自己；含掉临牌与保证新盘可走',()=>{
  prepare('spring');
  const options=targetOptions(0);
  const targets=options.find(c=>{
    const next=state.board.slice(); next[c[0]]=3;
    return !!findMatches(next).length;
  })!;
  state.player.dropPips=5;
  const swaps=state.player.swapsLeft;
  const result=castCard(0,targets)!;
  assert.ok(result.exchange!.waves.length>0);
  assert.equal(result.exchange!.waves[0].drops![0],'shoal');
  assert.equal(state.player.swapsLeft,swaps);
  assert.equal(state.player.dropPips,(state.playerCleared+5)%6);
  assert.deepEqual(findMatches(state.board),[]); assert.ok(legalMoves(state.board).length);
  assert.equal(state.foe.dropPips,0);
});

test('封渡同时改两格才结算；无连线的水牌保留新色且不取补珠随机数',()=>{
  prepare('sluice');
  const fixture=targetOptions(0).find(([a,b])=>{
    const left=state.board.slice(),right=state.board.slice(),both=state.board.slice();
    left[a]=3; right[b]=3; both[a]=3; both[b]=3;
    return !findMatches(left).length && !findMatches(right).length && findMatches(both).length>0;
  })!;
  assert.ok(fixture);
  const old=state.board.slice();
  for(const cell of fixture) old[cell]=3;
  const result=castCard(0,fixture)!;
  assert.deepEqual(result.exchange!.waves[0].before,old);
  assert.deepEqual(result.exchange!.waves[0].cleared,findMatches(old));
  assert.equal(result.effects.at(-1)?.kind,'chill');
  prepare('spring');
  const single=targetOptions(0).find(([cell])=>{
    const board=state.board.slice(); board[cell]=3;
    return !findMatches(board).length && legalMoves(board).length>0;
  })!;
  const rng=state.rng.board;
  const shift=castCard(0,single)!;
  assert.deepEqual(shift.exchange,{waves:[],reshuffled:false});
  assert.equal(state.board[single[0]],3);
  assert.equal(state.rng.board,rng);
  assert.equal(state.player.dropPips,0);
});
