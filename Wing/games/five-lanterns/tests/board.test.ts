import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { adjacent, findMatches, legalMoves, playableBoard, validBoard } from '../src/board.ts';
import { startRun, swap, snapshot } from '../src/rules.ts';
import { state,random } from '../src/state.ts';

test('炉桥第六行火珠上推，横向三火首消，依色入账且只用一步',()=>{
  startRun(1);
  const foeEnergy=state.foe.energy.slice();
  const result=swap(45,37)!;
  assert.deepEqual(result.waves[0].cleared,[35,36,37]);
  assert.ok(result.waves[0].cleared.every(i=>result.waves[0].before[i]===0));
  assert.equal(state.player.energy[0],4);
  assert.equal(state.player.swapsLeft,1);
  assert.deepEqual(state.foe.energy,foeEnergy);
  assert.ok(result.waves.length>1);
  for(let i=1;i<result.waves.length;i++) assert.deepEqual(result.waves[i].before,result.waves[i-1].after);
});

test('非法交换无副作用，列边界不能串行且两手之后不能继续换',()=>{
  startRun(8);
  assert.equal(adjacent(7,8),false);
  const old=snapshot();
  for(const [a,b] of [[0,0],[-1,0],[7,8],[0,63],[1,2],[1.5,2.5]]) assert.equal(swap(a,b),null);
  assert.deepEqual(snapshot(),old);
  for(let i=0;i<2;i++){
    const move=legalMoves(state.board)[0];
    assert.ok(swap(move.a,move.b));
  }
  const move=legalMoves(state.board)[0];
  assert.equal(swap(move.a,move.b),null);
});

test('横竖交叉五格仅结算一次，按行列顺序',()=>{
  const board=Array.from({length:64},(_,i)=>(i%8+2*(i>>3))%4);
  [19,26,27,28,35].forEach(i=>board[i]=4);
  assert.deepEqual(findMatches(board),[19,26,27,28,35]);
});

test('100个种子无解时重排，交换并下落后64格均有色、没有现成消除且有下一手',()=>{
  const dead=Array.from({length:64},(_,i)=>(i%8+(i>>3))%5);
  assert.equal(legalMoves(dead).length,0);
  for(let seed=1;seed<=100;seed++){
    startRun(seed);
    const turns=state.player.swapsLeft;
    state.board=playableBoard(dead,()=>random('board'));
    assert.equal(state.player.swapsLeft,turns);
    assert.equal(state.energyGained,0);
    assert.deepEqual(findMatches(state.board),[]);
    const [move]=legalMoves(state.board);
    assert.ok(swap(move.a,move.b));
    assert.ok(validBoard(state.board));
    assert.equal(findMatches(state.board).length,0);
    assert.ok(legalMoves(state.board).length);
  }
});
