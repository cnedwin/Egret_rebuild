import {campaign as tables} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, initialBoard, solve, trace } from '../src/rules.ts';
import type { Level } from '../src/rules.ts';


const levels: Level[] = tables.levels.rows;

function solvePlate(id: string) {
  const level = levels.find(row => row.id === id)!;
  let board = initialBoard(level);
  const initial = trace(level, board);
  const path = solve(level, board);
  assert.ok(path);
  assert.equal(level.par, path.length);
  for (const action of path) {
    const next = applyAction(level, board, action);
    assert.ok(next);
    board = next;
  }
  const light = trace(level, board);
  assert.equal(light.won, true);
  return { level, initial, light, path };
}

test('双桅和空桅分别教转一次、装一次，原来的直射晶体都保持点亮', () => {
  for (const [id, kind] of [['16', 'rotate'], ['18', 'move']]) {
    const { initial, light, path } = solvePlate(id);
    assert.equal(initial.lit.length, 1);
    assert.equal(path.length, 1);
    assert.equal(path[0].kind, kind);
    assert.equal(light.lit.length, 2);
    assert.ok(light.lit.includes(initial.lit[0]));
  }
});

test('并线把两原色送入同一出边，混色从棱镜一路保持到金晶', () => {
  const { initial, light } = solvePlate('19');
  assert.equal(initial.received[23], 1);
  assert.equal(light.received[23], 3);
  assert.deepEqual(light.winningSegments.filter(s => s.from === 21 && s.to === 22).map(s => s.color), [3]);
  assert.deepEqual(light.winningSegments.filter(s => s.from === 22 && s.to === 23).map(s => s.color), [3]);
});

test('双舷仅在晶体内合紫，来自不同入侧的红蓝两束各自保持原色', () => {
  const { light } = solvePlate('20');
  const faces = light.winningSegments.filter(s => s.to === 21).map(s => [s.dir, s.color]);
  assert.deepEqual(faces.sort((a, b) => a[0] - b[0]), [[0, 4], [1, 1]]);
  assert.equal(light.received[21], 5);
  assert.equal(light.received[30], 4);
  assert.ok(light.segments.every(s => s.color === 1 || s.color === 4));
});

test('十字索红北蓝西交叉，穿出交点后仍然是两束单色光', () => {
  const { light } = solvePlate('21');
  const crossing = light.winningSegments.filter(s => s.from === 8).map(s => [s.dir, s.color]);
  assert.deepEqual(crossing.sort((a, b) => a[0] - b[0]), [[0, 1], [3, 4]]);
  assert.deepEqual(light.lit.length, 3);
  assert.ok(light.segments.every(s => s.color === 1 || s.color === 4));
});

test('双帆耳由一座海青灯依次送光进两枚棱镜，三支都通到晶体', () => {
  const { level, light } = solvePlate('22');
  assert.equal(level.sources.length, 1);
  assert.equal(light.lit.length, 3);
  for (const fork of [37, 16]) {
    const dirs = light.winningSegments.filter(s => s.from === fork).map(s => s.dir);
    assert.deepEqual(dirs.sort(), [0, 1]);
  }
  assert.ok(light.winningSegments.every(s => s.color === 6));
});

test('桅脚和船肋保住原有直支，分别清石、补镜把另一支接到目标', () => {
  for (const id of ['23', '26']) {
    const { initial, light, path } = solvePlate(id);
    assert.equal(initial.lit.length, 1);
    assert.ok(light.lit.includes(initial.lit[0]));
    assert.equal(light.lit.length, 2);
    assert.equal(path.filter(a => a.kind === 'push').length, id === '23' ? 2 : 1);
    if (id === '26') assert.ok(path.some(a => a.kind === 'move' && a.to === 8));
  }
});

test('剪影的两盏红灯共同送光过同一条边，同色叠加仍亮红晶', () => {
  const { light } = solvePlate('24');
  const shared = light.winningSegments.find(edge => edge.from === 17 && edge.to === 18);
  assert.deepEqual(shared?.components, [1, 1]);
  assert.equal(shared?.color, 1);
  assert.equal(light.mixedReceivers, 0);
  assert.equal(light.lit.length, 3);
});

test('船影的红光绕过四格礁石，经三个转角与绿光并成金光', () => {
  const { light } = solvePlate('25');
  for (const corner of [22, 8, 11]) {
    assert.ok(light.winningSegments.some(edge => edge.from === corner && edge.components[0] === 1));
  }
  const shared = light.winningSegments.find(edge => edge.from === 32 && edge.to === 33);
  assert.deepEqual(shared?.components, [1, 2]);
  assert.equal(shared?.color, 3);
});

test('帆角的固定桅杆既收到上行的直支，又收到折返的横支', () => {
  const { light } = solvePlate('27');
  const entering = light.winningSegments.filter(edge => edge.to === 15);
  assert.ok(entering.some(edge => edge.dir === 0));
  assert.ok(entering.some(edge => edge.dir === 3));
  assert.ok(light.winningSegments.some(edge => edge.from === 15 && edge.to === 14));
});

test('三股索先合金再合白，两个白晶都需要三座灯', () => {
  const { light, level } = solvePlate('28');
  assert.equal(light.mixedReceivers, 2);
  assert.ok(light.winningSegments.some(edge => edge.color === 3 && edge.components.join() === '1,2,0'));
  for (const target of level.targets) {
    const arriving = light.winningSegments.find(edge => edge.to === target.cell);
    assert.equal(arriving?.color, 7);
    assert.deepEqual(arriving?.components, [1, 2, 4]);
  }
});

test('逆风的棱镜必须移到下风口，直支仍照亮原晶体', () => {
  const { initial, light, level, path } = solvePlate('29');
  assert.equal(level.mirrors[0].kind, 'prism');
  assert.ok(level.mirrors[0].cell >= 0);
  assert.ok(path.some(action => action.kind === 'move' && action.piece === 0 && action.to === 25));
  assert.equal(initial.lit.length, 1);
  assert.ok(light.lit.includes(initial.lit[0]));
});

test('开帆七步经三处棱镜、绕行银镜和让路石，将红、金、白三种晶体同时点亮', () => {
  const { light, level, path } = solvePlate('30');
  assert.equal(path.length, 7);
  assert.ok(path.some(action => action.kind === 'move' && action.to === 40));
  assert.ok(path.some(action => action.kind === 'push'));
  assert.deepEqual(level.targets.map(crystal => light.received[crystal.cell]), [1, 3, 7]);
  assert.equal(light.activeForks, 3);
  assert.equal(light.mixedReceivers, 2);
  const gold = light.winningSegments.find(edge => edge.from === 24 && edge.to === 23);
  const white = light.winningSegments.find(edge => edge.from === 45 && edge.to === 44);
  assert.deepEqual(gold?.components, [1, 2, 0]);
  assert.deepEqual(white?.components, [1, 2, 4]);
});
