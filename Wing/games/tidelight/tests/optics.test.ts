import test from 'node:test';
import assert from 'node:assert/strict';
import {campaign} from './studio-data.ts';
import * as rules from '../src/rules.ts';
import type { Level } from '../src/rules.ts';

const harbor: Level = campaign.levels.rows[0];

test('交叉处两束光的波头与回流各沿自己的行向计距', () => {
  const level:Level={...harbor,mirrors:[],sources:[{cell:10,dir:1,color:1},{cell:7,dir:2,color:2}],
    targets:[{cell:13,color:1},{cell:22,color:2}]};
  const path=rules.trace(level,[]);
  assert.equal(path.won,true);
  const east=path.segments.find(e=>e.from===12 && e.dir===1)!;
  const south=path.segments.find(e=>e.from===12 && e.dir===2)!;
  assert.deepEqual([east.sourceDepth,east.returnDepth],[2,0]);
  assert.deepEqual([south.sourceDepth,south.returnDepth],[1,1]);
});

test('银镜把金光向北折进晶体，回波从晶体逐格返回灯座', () => {
  assert.equal(typeof rules.trace, 'function');
  const start = rules.initialBoard(harbor);
  assert.equal(rules.trace(harbor,start).won,false);
  const board = rules.applyAction(harbor,start,{kind:'rotate',piece:0});
  assert.ok(board);
  const light = rules.trace(harbor,board);
  assert.deepEqual(light.lit,[7]);
  assert.equal(light.won,true);
  assert.deepEqual(light.winningSegments.map(s=>[s.to,s.from]),[[7,12],[12,17],[17,16],[16,15]]);
  assert.equal(start[0].slash,false);
});

test('晶体合并四面入色并要求精确匹配，墙和灯座会截光', () => {
  const level = {...harbor,mirrors:[],sources:[{cell:10,dir:1,color:1},{cell:2,dir:2,color:2}],targets:[{cell:12,color:3}]};
  assert.equal(rules.trace(level,[]).received[12],3);
  assert.equal(rules.trace(level,[]).won,true);
  assert.equal(rules.trace({...level,targets:[{cell:12,color:1}]},[]).won,false);
  assert.equal(rules.trace({...level,walls:[11]},[]).received[12],2);
  assert.equal(rules.trace({...level,sources:[...level.sources,{cell:11,dir:2,color:4}]},[]).received[12],2);
  assert.equal(rules.trace({...level,targets:[{cell:12,color:3},{cell:24,color:4}]},[]).won,false);
});

test('短路在边界终止，水平和垂直穿越各自保色，不给无关光线画回波', () => {
  const level = {...harbor,mirrors:[],sources:[{cell:10,dir:1,color:1},{cell:2,dir:2,color:2}],targets:[{cell:14,color:1}]};
  const light = rules.trace(level,[]);
  assert.equal(light.won,true);
  assert.equal(light.segments.find(s=>s.from===12 && s.dir===1)?.color,1);
  assert.equal(light.segments.find(s=>s.from===12 && s.dir===2)?.color,2);
  assert.ok(light.segments.some(s=>s.from===22 && s.to===-1));
  assert.ok(light.winningSegments.every(s=>s.dir===1));
});

test('装镜、换位、收回保留朝向；空投、同位、越界及货盘内旋转无效', () => {
  const level={...harbor,sockets:[12,13],mirrors:[{cell:-1,slash:true,portable:true}]};
  const initial=rules.initialBoard(level);
  for(const action of [{kind:'rotate',piece:0},{kind:'move',piece:0,to:2},{kind:'move',piece:0,to:-1},{kind:'move',piece:2,to:13}] as const)
    assert.equal(rules.applyAction(level,initial,action),null);
  const installed=rules.applyAction(level,initial,{kind:'move',piece:0,to:12})!;
  const shifted=rules.applyAction(level,installed,{kind:'move',piece:0,to:13})!;
  assert.equal(shifted[0].slash,true);
  assert.deepEqual(rules.applyAction(level,shifted,{kind:'move',piece:0,to:-1}),initial);
  assert.equal(rules.applyAction(harbor,harbor.mirrors,{kind:'move',piece:0,to:-1}),null);
});

test('评级分界为 P、P+1、P+2、P+3', () => {
  assert.deepEqual([4,5,6,7,8].map(m=>rules.starsFor(m,4)),[3,2,2,1,1]);
});

test('四个折角构成的闭合灯路只描一次，到灯背后停止', () => {
  const level = {...harbor, sources:[{cell:1,dir:1,color:3}], targets:[{cell:24,color:3}],
    mirrors:[{cell:2,slash:false,portable:false},{cell:12,slash:true,portable:false},
      {cell:10,slash:false,portable:false},{cell:0,slash:true,portable:false}]};
  const result = rules.trace(level,level.mirrors);
  assert.deepEqual(result.segments.map(s=>s.to),[2,7,12,11,10,5,0,1]);
  assert.equal(result.won,false);
  assert.deepEqual(result.winningSegments,[]);
});

test('两个活动镜不能占用同一镜位，拒绝动作不改变任何器件', () => {
  const level = {...harbor, sockets:[12,13],
    mirrors:[{cell:12,slash:true,portable:true},{cell:-1,slash:false,portable:true}]};
  const board=rules.initialBoard(level);
  assert.equal(rules.applyAction(level,board,{kind:'move',piece:1,to:12}),null);
  assert.deepEqual(board,level.mirrors);
});
