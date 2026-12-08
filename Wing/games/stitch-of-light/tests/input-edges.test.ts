import test from 'node:test';
import assert from 'node:assert/strict';
import { actionEdges } from '../src/action-edges.ts';

test('短按与松开可跨越显示帧；同一次捏住两个跳键只出一跳',()=>{
  const key=actionEdges();
  key.sample(true,true);
  assert.equal(key.read(true),true);
  key.sample(true,true);
  assert.equal(key.read(),false);
  key.sample(false,false);
  key.sample(true,true);
  assert.deepEqual([key.read(true),key.read(true)],[false,true]);
});

test('两个规则步之间的触屏快点先按后松，轻重键长按不重发',()=>{
  const tap=actionEdges();
  tap.sample(false,true);
  assert.deepEqual([tap.read(),tap.read(true)],[true,false]);
  tap.sample(true,true);
  assert.deepEqual([tap.read(),tap.read(),tap.read()],[true,false,false]);
});
