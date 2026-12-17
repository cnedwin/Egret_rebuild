import './project-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { startRun, swap, snapshot } from '../src/rules.ts';
import { state } from '../src/state.ts';
import { readClear } from '../src/battle-preview.ts';
import { burstPlan, flight, handSlot, paidAt, turnHand } from '../src/scenes/relay.ts';

test('首消从落点向左点火，三个灯芯都在结算时刻前抵达，不改掉落顺序或战局',()=>{
  startRun(3);
  const row={energy:state.player.energy.slice(),dropPips:state.player.dropPips};
  const wave=swap(45,37)!.waves[0], copy=snapshot();
  const {gains}=readClear(wave.before,wave.cleared,row);
  const plan=burstPlan(wave.cleared,wave.before,[37,45],gains);
  assert.deepEqual(wave.cleared,[35,36,37]);
  assert.deepEqual(plan.hits,[37,36,35]);
  assert.deepEqual(plan.flying,plan.hits);
  assert.deepEqual(plan.lines,[[37,36],[36,35]]);
  for(let j=0;j<3;j++){
    assert.equal(flight(0,j),0);
    assert.equal(flight(.284,j),1);
    assert.ok(flight(.158,j)>flight(.158,j+1));
  }
  assert.deepEqual(snapshot(),copy);
});

test('交叉中心只点一次，不串行尾、异色与溢出，满盘只保留十条飞线',()=>{
  const board=Array(64).fill(0);
  board[15]=board[14]=board[16]=1;
  const plan=burstPlan([7,8,15,16,14,9,8,0],board,[8],new Map([[0,2],[1,0]]));
  assert.deepEqual(plan.hits.slice(0,3),[8,0,9]);
  assert.deepEqual(plan.lines,[[8,0],[8,9],[14,15]]);
  assert.equal(plan.hits.length,7);
  assert.deepEqual(plan.flying,[8,0]);
  const big=burstPlan(board.map((_,i)=>i),board,[],new Map([[0,64],[1,3]]));
  assert.equal(big.flying.length,10);
  assert.ok(big.flying.includes(14));
  assert.equal(big.hits.length,64);
  assert.ok(big.flying.every((_,i)=>flight(.284,i)===1));
});

test('出牌取支付前牌列的费用图案中心',()=>{
  assert.deepEqual(paidAt(4,0),{x:67,y:183});
  assert.deepEqual(paidAt(6,0),{x:32,y:183});
  assert.deepEqual(paidAt(6,5),{x:382,y:183});
});

test('出牌只折实付那一张，费用角留在原位，火离手后其余牌才合拢',()=>{
  for(let count=1;count<=6;count++) for(let index=0;index<count;index++){
    for(const after of count===6?[5,6]:[count-1]){
      const tiles=Array.from({length:count},(_,i)=>({
        x:handSlot(count,i).x,y:0,scaleX:1,scaleY:1,alpha:1
      }));
      const paint=turnHand(tiles,index,after);
      const paid=tiles[index], fee=paidAt(count,index);
      const remaining=tiles.filter(tile=>tile!==paid);
      const old=remaining.map(tile=>tile.x);
      paint(.28);
      assert.ok(paid.scaleY<1 && paid.scaleY>0 && paid.alpha>0);
      const offset=14-handSlot(count,index).width/2;
      assert.ok(Math.abs(paid.x+offset*paid.scaleX-fee.x)<1e-6);
      assert.ok(Math.abs(168+paid.y+15*paid.scaleY-fee.y)<1e-6);
      assert.deepEqual(remaining.map(tile=>tile.x),old);
      paint(.5);
      assert.equal(paid.alpha,0);
      paint(1);
      remaining.forEach((tile,i)=>{
        const slot=handSlot(after,i);
        assert.equal(tile.x,slot.x);
        assert.equal(tile.scaleX*handSlot(count,0).width,slot.width);
        assert.equal(tile.alpha,1);
      });
    }
  }
});
