import {campaign} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as progress from '../src/state.ts';
import type { Level } from '../src/rules.ts';
import * as rules from '../src/rules.ts';

const example: Level = {...campaign.levels.rows.find(level=>level.demo==='undo'),id:'one',previousPars:[]};
const levels = [example,{...example,id:'two',order:2,panel:'glass-two'}];
const turn = (piece:number) => ({kind:'rotate' as const,piece});

test('从初盘求出双折两步最短路，断路无解', () => {
  assert.equal(typeof rules.solve,'function');
  assert.equal(rules.solve(example,example.mirrors)?.length,2);
  assert.equal(rules.solve({...example,walls:[21]},example.mirrors),null);
});

test('中盘存读后能逐手撤销，重来与非法动作维持进度', () => {
  assert.equal(typeof progress.initialize,'function');
  progress.initialize(levels);
  assert.equal(progress.openLevel(1),false);
  assert.equal(progress.undo(),false);
  assert.equal(progress.perform(turn(99)),false);
  assert.equal(progress.perform(turn(0)),true);
  const saved=JSON.parse(JSON.stringify(progress.snapshot()));
  progress.restart();
  assert.equal(progress.state.moves,0);
  progress.initialize(levels,saved);
  assert.equal(progress.state.moves,1);
  assert.equal(progress.report().canUndo,1);
  assert.equal(progress.undo(),true);
  assert.deepEqual(progress.state.board,example.mirrors);
  assert.equal(progress.report().canUndo,0);
});

test('首通保存结算、关号和画片，重通仅补星，跨关保留草稿', () => {
  progress.initialize(levels);
  for(const i of [0,0,0,0,0,1]) assert.ok(progress.perform(turn(i)));
  assert.equal(progress.state.won,true);
  assert.deepEqual(progress.state.records.one,{bestByRevision:{1:6},stars:1});
  assert.equal(progress.report().albumTiles,1);
  assert.equal(progress.report().highestOpenLevel,2);
  const saved=progress.snapshot();
  progress.initialize(levels,saved);
  assert.equal(progress.state.won,true);
  assert.equal(progress.report().totalStars,1);
  assert.ok(progress.openLevel(1));
  progress.perform(turn(1));
  assert.ok(progress.openLevel(0,true));
  for(const i of [0,1]) assert.ok(progress.perform(turn(i)));
  assert.equal(progress.report().totalStars,3);
  assert.equal(progress.report().albumTiles,1);
  assert.ok(progress.openLevel(1));
  assert.equal(progress.state.moves,1);
  assert.equal(progress.state.board[1].slash,true);
  progress.perform(turn(0));
  assert.equal(progress.report().totalStars,6);
  assert.equal(progress.report().albumTiles,2);
  progress.openLevel(0,true);
  for(const i of [0,0,0,0,0,1]) assert.ok(progress.perform(turn(i)));
  assert.deepEqual(progress.state.records.one,{bestByRevision:{1:2},stars:3});
  assert.equal(progress.report().totalStars,6);
});
