import {campaign as tables} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {initialBoard,trace,solve,applyAction} from '../src/rules.ts';
import {startsReturn,returnFront} from '../src/reveal.ts';

const levels=tables.levels.rows;
test('每关只有最后一手全亮触发回流，停留或恢复胜盘不会再显影',()=>{
  for(const level of levels) {
    let board=initialBoard(level),before=trace(level,board);
    const path=solve(level,board)!;
    assert.equal(startsReturn(null,before),false);
    for(const [i,action] of path.entries()) {
      board=applyAction(level,board,action)!;
      const after=trace(level,board);
      assert.equal(startsReturn(before,after),i===path.length-1,level.id);
      if(after.won) assert.equal(after.lit.length,level.targets.length);
      before=after;
    }
    assert.equal(startsReturn(before,before),false);
    assert.equal(startsReturn(null,before),false);
  }
});

test('普通模式光头沿供光边回走，减弱动态时同一深度的边同时原地点亮',()=>{
  const level=levels.find(level=>level.demo==='portal');
  const board=solve(level,initialBoard(level)).reduce((board,action)=>applyAction(level,board,action),initialBoard(level));
  for(const edge of trace(level,board).winningSegments) {
    const d=edge.returnDepth;
    assert.deepEqual(returnFront(d,d-.1,true),{length:0,crest:false});
    assert.deepEqual(returnFront(d,d+.25,true),{length:1,crest:false});
    assert.deepEqual(returnFront(d,d+.25,false),{length:.25,crest:true});
    assert.deepEqual(returnFront(d,d+2,false),{length:1,crest:false});
  }
});
