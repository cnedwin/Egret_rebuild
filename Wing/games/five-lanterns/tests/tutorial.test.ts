import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectSwap, legalMoves } from '../src/board.ts';
import { canPlay, castCard, endTurn, playCard, snapshot, startRun, swap } from '../src/rules.ts';
import { state } from '../src/state.ts';
import { openingGuide } from '../src/tutorial.ts';

test('炉桥试玩首回合消珠付费，灯花生垒石并保留原有六点护盾',()=>{
  startRun(3);
  assert.ok(swap(45,37));
  assert.equal(castCard(state.player.hand.indexOf('spark'))!.generationFrom,null);
  const ward=castCard(state.player.hand.indexOf('rampart'))!;
  assert.equal(ward.generationFrom,0);
  assert.equal(ward.preview.damage,0);
  assert.equal(state.player.block,6);
  assert.equal(state.player.castsLeft,0);
});

test('首手上推火珠，火由1到4后指明灯花与实付3火；提示不改变对局',()=>{
  startRun(1);
  const before=snapshot();
  assert.deepEqual(openingGuide(),{type:'swap',a:45,b:37,elem:0,opening:true});
  assert.deepEqual(snapshot(),before);
  assert.ok(swap(45,37));
  assert.equal(state.player.energy[0],4);
  const index=state.player.hand.indexOf('spark');
  assert.deepEqual(openingGuide(),{type:'play',index,cost:3,elem:0});
  assert.ok(playCard(index));
  assert.equal(state.player.energy[0],1);
  assert.equal(openingGuide(),null);
});

test('任走其他一步后，同回合只引导可付的手牌或合法换珠',()=>{
  startRun(5);
  const moves=legalMoves(state.board);
  for(const move of moves){
    startRun(5);
    swap(move.a,move.b);
    const plan=openingGuide();
    assert.ok(plan);
    if(plan.type==='play') {
      assert.ok(canPlay(plan.index));
      assert.ok(state.player.energy[plan.elem]>=plan.cost);
    } else if(plan.type==='swap'){
      assert.ok(inspectSwap(state.board,plan.a,plan.b).length);
      assert.equal(plan.opening,false);
    } else assert.fail('仍有换珠机会');
  }
});

test('换色盘面不再讲解三火；换尽时检查羁绊实价，无牌可付才提示收手',()=>{
  startRun(2);
  state.board=state.board.map(color=>(color+1)%5);
  const move=openingGuide();
  assert.ok(move?.type==='swap' && !move.opening);
  assert.ok(inspectSwap(state.board,move.a,move.b).length);
  state.player.swapsLeft=0;
  assert.deepEqual(openingGuide(),{type:'end'});
  state.player.energy[2]=2;
  state.player.turnTag='shield';
  assert.deepEqual(openingGuide(),{type:'play',index:state.player.hand.indexOf('shear'),cost:2,elem:2});
  state.player.castsLeft=0;
  assert.deepEqual(openingGuide(),{type:'end'});
});

test('先收手不销毁教学；敌方行动时隐藏，敌改盘后按新手牌、盘面、余额继续',()=>{
  startRun(4);
  endTurn();
  assert.equal(openingGuide(),null);
  const enemyMove=legalMoves(state.board).find(move=>move.a===37 && move.b===45)!;
  assert.ok(swap(enemyMove.a,enemyMove.b));
  endTurn();
  const next=openingGuide();
  assert.ok(next?.type==='swap' && !next.opening);
  assert.ok(inspectSwap(state.board,next.a,next.b).length);
  assert.equal(state.board[next.a],next.elem);
  state.player.energy.fill(9);
  const affordable=openingGuide();
  assert.ok(affordable?.type==='play' && canPlay(affordable.index));
});
