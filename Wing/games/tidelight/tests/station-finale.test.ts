import {campaign as tables} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, initialBoard, solve, trace } from '../src/rules.ts';
import type { Level } from '../src/rules.ts';


const levels: Level[] = tables.levels.rows;

function solvedPlate(id: string) {
  const level = levels.find(row => row.id === id)!;
  const start = initialBoard(level);
  const initial = trace(level, start);
  const path = solve(level, start);
  assert.ok(path);
  let board = start;
  for (const action of path) {
    const next = applyAction(level, board, action);
    assert.ok(next);
    board = next;
  }
  const light = trace(level, board);
  assert.ok(light.won);
  assert.equal(level.par, path.length);
  return { level, start, board, path, initial, light };
}

test('回声初盘中的光在同一条经门有向回路中循环，通关支路由出门后的回程实际供光', () => {
  const { initial, light, path } = solvedPlate('54');
  assert.deepEqual(initial.lit, []);
  for (const cell of [18,19,20,21,22]) {
    assert.ok(initial.segments.some(edge => edge.from === cell && edge.to === cell+1 && edge.dir === 1));
  }
  assert.ok(initial.segments.some(edge => edge.kind === 'portal' && edge.from === 23 && edge.to === 18 && edge.dir === 1));
  assert.ok(path.some(action => action.kind === 'move' && action.to === 19));
  assert.ok(light.winningSegments.some(edge => edge.kind === 'portal' && edge.from === 23 && edge.to === 18));
  assert.ok(light.winningSegments.some(edge => edge.from === 19 && edge.dir === 0));
});

test('同泊只有绿灯穿门，随后与岸上红光同向汇流，两颗金晶都需要两座灯', () => {
  const { light, level } = solvedPlate('55');
  const transported = light.winningSegments.filter(edge => edge.kind === 'portal');
  assert.deepEqual(transported.map(edge => edge.components), [[2,0]]);
  assert.equal(light.mixedReceivers, 2);
  for (const target of level.targets) {
    const incoming = light.winningSegments.find(edge => edge.to === target.cell)!;
    assert.deepEqual(incoming.components, [2,1]);
    assert.equal(incoming.color, 3);
  }
});

test('借门的最短摆法先腾出入口镜位，再把另一面活动镜装进去，保留两镜斜向', () => {
  const { start, board, path } = solvedPlate('56');
  const moving = path.filter(action => action.kind === 'move');
  assert.deepEqual(moving, [{kind:'move',piece:1,to:10},{kind:'move',piece:0,to:start[1].cell}]);
  assert.equal(board[0].slash, start[0].slash);
  assert.equal(board[1].slash, start[1].slash);
  assert.equal(path.length, 4);
});

test('连跳第一对门的出口与第二对门的入口相邻，回流按相反的门序传回', () => {
  const { light } = solvedPlate('57');
  const jumps = light.winningSegments.filter(edge => edge.kind === 'portal');
  const first = jumps.find(edge => edge.portalIndex === 0)!;
  const second = jumps.find(edge => edge.portalIndex === 1)!;
  assert.equal(jumps.length, 2);
  const bridge = light.winningSegments.find(edge => edge.from === first.to && edge.to === second.from)!;
  assert.equal(bridge.kind, undefined);
  assert.deepEqual([first.dir,bridge.dir,second.dir], [0,0,0]);
  assert.ok(first.sourceDepth < bridge.sourceDepth && bridge.sourceDepth < second.sourceDepth);
  assert.ok(first.returnDepth! > bridge.returnDepth! && bridge.returnDepth! > second.returnDepth!);
  assert.deepEqual(jumps.map(edge => edge.returnColor), [4,4]);
});

test('留灯推石入主光路会熄灭近晶，正确路线始终照住近晶并跨门补亮远晶', () => {
  const { level, start, initial, path, light } = solvedPlate('58');
  assert.deepEqual(initial.received, {1:1,33:1});
  const blocked = applyAction(level, start, {kind:'push',piece:2,to:30})!;
  assert.equal(trace(level, blocked).received[33], 0);
  let board = start;
  for (const action of path) {
    board = applyAction(level, board, action)!;
    assert.ok(trace(level, board).lit.includes(33));
  }
  assert.equal(light.received[1], 5);
  assert.equal(light.winningSegments.find(edge => edge.kind === 'portal')?.returnColor, 4);
});

test('双岸对照在门前留青、门后留绿，青色穿门而回流只携带绿色', () => {
  const { light } = solvedPlate('59');
  assert.deepEqual([light.filterInput[30], light.filterOutput[30]], [7,6]);
  assert.deepEqual([light.filterInput[33], light.filterOutput[33]], [6,2]);
  const jump = light.winningSegments.find(edge => edge.kind === 'portal')!;
  assert.deepEqual([jump.color, jump.returnColor], [6,2]);
  assert.deepEqual(Object.values(light.received), [2,2]);
});

test('第一班潮船八步点亮两岸四种精确复色，任一原色灯缺失都会留下未亮晶体', () => {
  const { level, light, path, board } = solvedPlate('60');
  assert.equal(level.size, 7);
  assert.equal(path.length, 8);
  assert.deepEqual(level.sources.map(source => source.color), [1,2,4]);
  assert.equal(light.activeForks, 3);
  assert.equal(light.litPortalPairs, 2);
  assert.equal(light.mixedReceivers, 4);
  const mixtures = [[1,2,0],[0,2,4],[1,0,4],[1,2,4]];
  level.targets.forEach((crystal, i) => {
    const edge = light.winningSegments.find(segment => segment.to === crystal.cell)!;
    assert.deepEqual(edge.components, mixtures[i]);
    assert.equal(light.received[crystal.cell], [3,6,5,7][i]);
  });
  for (const source of level.sources) {
    // An unlit housing still stops any light returning to its cell.
    const dark = {...level, sources:level.sources.filter(lamp => lamp !== source), walls:[...level.walls, source.cell]};
    assert.equal(trace(dark, board).won, false);
  }
});
