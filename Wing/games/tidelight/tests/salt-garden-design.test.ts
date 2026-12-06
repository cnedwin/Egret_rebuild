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
  for (const action of path) {
    const next = applyAction(level, board, action);
    assert.ok(next);
    board = next;
  }
  const light = trace(level, board);
  assert.ok(light.won);
  return { level, initial, light, path };
}

test('红瓣一次转镜让白光过红窗；留青换位将错误的红入色改成青色', () => {
  const petal = solvePlate('31');
  assert.equal(petal.path.length, 1);
  assert.deepEqual([petal.light.filterInput[12], petal.light.filterOutput[12]], [7,1]);
  assert.equal(petal.light.received[2], 1);
  const cyan = solvePlate('32');
  assert.equal(cyan.path[0].kind, 'move');
  assert.equal(cyan.initial.received[3], 1);
  assert.equal(cyan.light.received[3], 6);
  assert.deepEqual([cyan.light.filterInput[13], cyan.light.filterOutput[13]], [7,6]);
});

test('空窗初盘确实在红片内熄灭，通关蓝光确实从窗外绕过', () => {
  const { initial, light } = solvePlate('33');
  assert.deepEqual([initial.filterInput[14], initial.filterOutput[14]], [4,0]);
  assert.equal(light.received[17], 4);
  assert.equal(light.filterInput[14], 0);
  assert.ok(light.winningSegments.every(edge => edge.from !== 14 && edge.to !== 14));
});

test('枝剪的两支分别滤色，次序的白灯先滤红再与蓝灯会合', () => {
  const split = solvePlate('34').light;
  assert.equal(split.filterOutput[28], 1);
  assert.equal(split.filterOutput[15], 4);
  assert.ok(split.activeForks > 0);
  const order = solvePlate('35').light;
  assert.deepEqual([order.filterInput[19], order.filterOutput[19]], [7,1]);
  const shared = order.winningSegments.find(edge => edge.to === 17);
  assert.deepEqual(shared?.components, [1,4]);
});

test('回廊白过青后再过金只剩绿；回流不把已滤掉的分量带回灯座', () => {
  const { light } = solvePlate('36');
  assert.deepEqual([light.filterInput[22], light.filterOutput[22]], [7,6]);
  assert.deepEqual([light.filterInput[8], light.filterOutput[8]], [6,2]);
  assert.ok(light.winningSegments.every(edge => edge.returnColor === 2));
});

test('黄花单灯双色从两面合成金色，紫花必须去掉多余绿光', () => {
  const yellow = solvePlate('37');
  assert.equal(yellow.level.sources.length, 1);
  const faces = yellow.light.segments.filter(edge => edge.to === 11).map(edge => edge.color);
  assert.deepEqual(faces.sort(), [1,2]);
  const rose = solvePlate('38');
  assert.equal(rose.initial.received[23], 7);
  assert.equal(rose.initial.lit.length, 0);
  assert.deepEqual([rose.light.filterInput[9], rose.light.filterOutput[9], rose.light.received[23]], [7,5,5]);
});

test('透叶移棱镜保住海青晶；水道的两次推石发生在蓝窗之后', () => {
  const leaf = solvePlate('39');
  assert.ok(leaf.path.some(action => action.kind === 'move' && leaf.level.mirrors[action.piece].kind === 'prism'));
  assert.deepEqual([leaf.light.filterInput[21], leaf.light.filterOutput[21]], [6,2]);
  assert.equal(leaf.light.received[6], 6);
  const channel = solvePlate('40');
  assert.equal(channel.path.filter(action => action.kind === 'push').length, 2);
  assert.equal(channel.initial.filterOutput[22], 4);
  assert.equal(channel.initial.received[10], 0);
  assert.equal(channel.light.received[10], 4);
});

test('背光从缺红的第二晶恢复；存读后撤销逐步恢复每颗晶体和每扇窗的真实光谱', () => {
  const { level, initial, light, path } = solvePlate('41');
  assert.deepEqual(initial.received, { 11:4, 29:2 });
  assert.deepEqual(light.received, { 11:5, 29:2 });
  initialize([level]);
  const before = [];
  for (const action of path) {
    before.push({ received:state.trace.received, input:state.trace.filterInput, output:state.trace.filterOutput });
    assert.ok(perform(action));
  }
  initialize([level], JSON.parse(JSON.stringify(snapshot())));
  for (const prior of before.reverse()) {
    assert.ok(undo());
    assert.deepEqual(state.trace.received, prior.received);
    assert.deepEqual(state.trace.filterInput, prior.input);
    assert.deepEqual(state.trace.filterOutput, prior.output);
  }
});

test('盐晶簇先汇后分，花影让滤过的蓝绿两束在同一空格保持行向', () => {
  const cluster = solvePlate('42').light;
  assert.deepEqual(cluster.received, { 3:5, 13:4, 26:1 });
  assert.equal(cluster.activeForks, 2);
  assert.ok(cluster.winningSegments.some(edge => edge.color === 5));
  const crossing = solvePlate('43').light.winningSegments.filter(edge => edge.from === 18);
  assert.deepEqual(crossing.map(edge => [edge.dir,edge.color]).sort((a,b) => a[0]-b[0]), [[0,4],[3,2]]);
});

test('切面的一盏白灯经三扇不同的窗后，三颗晶体分别只照入一种原色', () => {
  const { level, light } = solvePlate('44');
  assert.equal(level.sources.length, 1);
  assert.equal(level.sources[0].color, 7);
  assert.equal(light.activeForks, 2);
  assert.deepEqual(Object.values(light.filterOutput).sort(), [1,2,4]);
  assert.deepEqual(Object.values(light.received).sort(), [1,2,4]);
});

test('花房亮窗七步修好四晶；玫紫分支到最后一扇蓝窗时只让蓝分量回流', () => {
  const { level, light, path } = solvePlate('45');
  assert.equal(path.length, 7);
  assert.equal(light.activeForks, 3);
  assert.ok(path.some(action => action.kind === 'move'));
  assert.equal(path.filter(action => action.kind === 'push').length, 2);
  assert.deepEqual(level.targets.map(t => light.received[t.cell]), [2,1,5,4]);
  const blueTerminal = light.winningSegments.find(edge => edge.from === 19 && edge.to === 12);
  assert.deepEqual([blueTerminal?.color, blueTerminal?.returnColor], [5,4]);
  const roseTerminal = light.winningSegments.find(edge => edge.from === 19 && edge.to === 20);
  assert.deepEqual([roseTerminal?.color, roseTerminal?.returnColor], [5,5]);
});
