import {campaign as tables} from './studio-data.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAction, initialBoard, solve, trace } from '../src/rules.ts';
import type { Level } from '../src/rules.ts';


const harbor: Level[] = tables.levels.rows.filter((level: Level) => level.chapter === 'harbor');
const plate = (id: string) => harbor.find(level => level.id === id)!;

test('换泊位要求移动已经装好的镜子，单纯转镜无法过关', () => {
  const level = plate('05');
  const start = initialBoard(level);
  assert.equal(start.length, 1);
  assert.ok(start[0].cell >= 0 && start[0].portable);
  const otherAngle = applyAction(level, start, { kind: 'rotate', piece: 0 })!;
  assert.equal(trace(level, otherAngle).won, false);
  assert.ok(solve(level, start)?.some(action => action.kind === 'move' && action.to! >= 0));
});

test('岸线的两次推石必须沿同一石槽转过直角', () => {
  const level = plate('07');
  const start = initialBoard(level);
  const route = solve(level, start)!;
  assert.equal(route.length, 2);
  assert.ok(route.every(action => action.kind === 'push' && action.piece === route[0].piece));
  const cells = [start[route[0].piece].cell, route[0].to!, route[1].to!];
  const spans = cells.slice(1).map((cell, i) => Math.abs(cell - cells[i]));
  assert.deepEqual(spans.sort((a, b) => a - b), [1, level.size]);
});

test('满月引航的正确盘面保留两道交叉光路，共同点亮两岸晶体', () => {
  const level = plate('15');
  let board = initialBoard(level);
  assert.equal(level.sources.length, 2);
  const route = solve(level, board)!;
  for (const action of route) board = applyAction(level, board, action)!;
  const final = trace(level, board);
  assert.equal(final.lit.length, 2);
  const axes = new Map<number, Set<number>>();
  for (const edge of final.winningSegments) {
    const set = axes.get(edge.from) ?? new Set<number>();
    set.add(edge.dir % 2);
    axes.set(edge.from, set);
  }
  // A straight crossing has two outgoing axes in one empty cell.
  const occupied = new Set(board.map(piece => piece.cell));
  const cross = [...axes].filter(([cell, dirs]) => dirs.size === 2 && !occupied.has(cell));
  assert.equal(cross.length, 2);
});
