import {campaign as tables} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, initialBoard, solve, trace } from '../src/rules.ts';
import type { Level } from '../src/rules.ts';
import { initialize, perform, snapshot, state, undo } from '../src/state.ts';


const levels: Level[] = tables.levels.rows;

function solvePlate(id: string) {
  const level = levels.find(row => row.id === id)!;
  let board = initialBoard(level);
  const initial = trace(level, board);
  const path = solve(level, board);
  assert.ok(path);
  assert.equal(path.length, level.par);
  for (const action of path) {
    const next = applyAction(level, board, action);
    assert.ok(next);
    board = next;
  }
  const light = trace(level, board);
  assert.ok(light.won);
  const jumps = light.winningSegments.filter(edge => edge.kind === 'portal');
  return { level, initial, light, jumps, path };
}

test('隔堤一步点亮门对，金光从远端向北延续；门后折从另一扇门向西出光', () => {
  const first = solvePlate('46');
  assert.equal(first.initial.litPortalPairs, 0);
  assert.equal(first.path.length, 1);
  assert.deepEqual(first.jumps.map(edge => [edge.from,edge.to,edge.dir,edge.color]), [[12,14,0,3]]);
  assert.ok(first.light.winningSegments.some(edge => edge.from === 14 && edge.to === 9 && edge.dir === 0));
  const next = solvePlate('47');
  assert.equal(next.initial.litPortalPairs, 1);
  assert.deepEqual(next.jumps.map(edge => [edge.from,edge.to,edge.dir]), [[23,9,3]]);
  assert.ok(next.light.winningSegments.some(edge => edge.from === 9 && edge.to === 8 && edge.dir === 3));
  assert.deepEqual(next.path.map(action => action.kind), ['rotate','rotate']);
});

test('贝号两种贝纹独立配对：单圈将红光送往北端，双圈将蓝光送往南端', () => {
  const { initial, light, jumps } = solvePlate('48');
  assert.equal(initial.litPortalPairs, 0);
  assert.deepEqual(light.activePortalPairs, [0,1]);
  const signals = jumps.map(edge => [edge.portalIndex,edge.from,edge.to,edge.dir,edge.color]);
  assert.deepEqual(signals.sort((a,b) => a[0]! - b[0]!), [[0,2,28,0,1],[1,15,19,2,4]]);
  assert.deepEqual(light.received, {16:1,31:4});
});

test('隔海窗的白光先过门再过滤，回流穿门只带真正照到金晶的红绿分量', () => {
  const { light, jumps } = solvePlate('49');
  assert.deepEqual(jumps.map(edge => [edge.from,edge.to,edge.color,edge.returnColor]), [[20,28,7,3]]);
  const exit = light.winningSegments.find(edge => edge.from === 28 && edge.to === 22);
  assert.deepEqual([exit?.color,exit?.returnColor], [7,3]);
  assert.deepEqual([light.filterInput[22],light.filterOutput[22]], [7,3]);
});

test('无形弯必须把盘中镜子装到出口相邻格，再把海青光转向远晶', () => {
  const { light, jumps, path } = solvePlate('50');
  assert.ok(path.some(action => action.kind === 'move' && action.to === 13));
  assert.deepEqual(jumps.map(edge => [edge.to,edge.dir,edge.color]), [[19,0,6]]);
  assert.ok(light.winningSegments.some(edge => edge.from === 19 && edge.to === 13 && edge.dir === 0));
  assert.ok(light.winningSegments.some(edge => edge.from === 13 && edge.dir === 1));
});

test('跨礁索的直支跨门，折支留岸，两支各自回传红或蓝', () => {
  const { light, jumps } = solvePlate('51');
  assert.equal(light.activeForks, 1);
  assert.deepEqual(jumps.map(edge => [edge.from,edge.to,edge.dir,edge.returnColor]), [[32,10,1,4]]);
  const local = light.winningSegments.find(edge => edge.from === 30 && edge.to === 23);
  assert.deepEqual([local?.dir,local?.color,local?.returnColor], [0,7,1]);
  assert.deepEqual(light.received, {2:1,26:4});
});

test('石闸口初盘的出口下一格截光，移石后存读、撤销能恢复受阻路径', () => {
  const { level, initial, path } = solvePlate('52');
  assert.equal(initial.litPortalPairs, 1);
  assert.ok(initial.segments.some(edge => edge.from === 10 && edge.to === 9 && edge.color === 2));
  assert.ok(initial.segments.every(edge => edge.from !== 9));
  assert.equal(path.filter(action => action.kind === 'push').length, 2);
  initialize([level]);
  for (const action of path) assert.ok(perform(action));
  initialize([level], JSON.parse(JSON.stringify(snapshot())));
  assert.equal(state.trace.received[25], 2);
  while (state.moves) assert.ok(undo());
  assert.deepEqual(state.trace.segments, initial.segments);
  assert.deepEqual(state.trace.received, initial.received);
});

test('双埠让红蓝从同一对门的两端同时进入，两岸晶体分别收到原色', () => {
  const { initial, light, jumps } = solvePlate('53');
  assert.equal(initial.litPortalPairs, 0);
  assert.equal(light.litPortalPairs, 1);
  const signals = jumps.map(edge => [edge.from,edge.to,edge.dir,edge.color,edge.returnColor]);
  assert.deepEqual(signals.sort((a,b) => a[0]! - b[0]!), [[16,33,0,1,1],[33,16,3,4,4]]);
  assert.equal(light.mixedReceivers, 0);
  assert.deepEqual(light.received, {10:1,14:4});
});
