import test from 'node:test';
import assert from 'node:assert/strict';
import { enemyOf, type TileQuery } from '../src/data.ts';
import { emptyState, restore, snapshot } from '../src/state.ts';
import { step, type FrameEvent, type Input } from '../src/rules.ts';
import { fresh } from './fixture.ts';

const floor: TileQuery = (_col, row) => row >= 14 ? '#' : '.';
function duel(kind: 'seed' | 'fold', distance: number) {
  const s = fresh(), f = s.foes[0], def = enemyOf(kind);
  s.foes = [f];
  Object.assign(f, { id: 'test-' + kind, kind, x: 480, y: 448, facing: 1, homeX: 480, hp: def.hp, maxHp: def.hp });
  Object.assign(s.player, { x: f.x + distance, y: 448, facing: -1 });
  return s;
}
function frames(s: ReturnType<typeof duel>, count: number, query = floor) {
  const events: FrameEvent[] = [];
  for (let i = 0; i < count; i++) events.push(...step(s, { move: 0 }, query));
  return events;
}
function action(s: ReturnType<typeof duel>, input: Input) {
  const events = step(s, input, floor);
  while (s.player.attack) events.push(...step(s, { move: 0 }, floor));
  return events;
}
test('弹籽匠近退远进，射程内仰碗 0.55 秒，籽弹速度 205、实伤 10、间隔 1.35 秒', () => {
  const s = duel('seed', 94), f = s.foes[0];
  frames(s, 1);
  assert.deepEqual([f.intent, f.vx], ['retreat', -54]);
  s.player.x = f.x + 290;
  frames(s, 1);
  assert.deepEqual([f.intent, f.vx], ['approach', 54]);
  s.player.x = f.x + 180;
  assert.ok(frames(s, 1).some(e => e.type === 'warning'));
  assert.equal(f.intent, 'aim');
  assert.equal(frames(s, 32).some(e => e.type === 'shot'), false);
  assert.ok(frames(s, 1).some(e => e.type === 'shot'));
  const x = s.projectiles[0].x;
  frames(s, 1);
  assert.ok(Math.abs(s.projectiles[0].x - x - 205 / 60) < 1e-8);
  const events = frames(s, 79);
  assert.equal(events.some(e => e.type === 'shot'), false);
  assert.equal(s.damageTaken, 10);
  assert.equal(s.projectiles.length, 0);
  assert.ok(frames(s, 1).some(e => e.type === 'shot'));
});

test('籽弹遇实体墙碎，越过单向台；离地的玩家能跳过，未命中飞满 320 像素', () => {
  const blocked = duel('seed', 180);
  const wall: TileQuery = (c, r) => c === 17 && r === 13 ? '#' : floor(c, r);
  const impact = frames(blocked, 90, wall).find(e => e.type === 'shotBreak');
  assert.deepEqual([impact?.kind, impact?.x, blocked.damageTaken], ['wall', 17 * 32 - 4, 0]);
  const s = duel('seed', 180);
  frames(s, 34);
  const startX = s.foes[0].x;
  s.foes[0].hp = 0;
  frames(s, 30);
  step(s, { move: 0, jump: true }, floor);
  const bridge: TileQuery = (c, r) => c === 18 && r === 13 ? '=' : floor(c, r);
  const last = frames(s, 72, bridge).find(e => e.type === 'shotBreak');
  assert.equal(last?.kind, 'range');
  assert.ok(Math.abs(last!.x - startX - 320) < 1e-8);
  assert.equal(s.damageTaken, 0);
});

test('盾兵在 150 内以 52 步进，距 56 预告 0.45 秒后一拍伤 13', () => {
  const s = duel('fold', 161), f = s.foes[0];
  frames(s, 1);
  assert.deepEqual([f.intent, f.vx], ['guard', 0]);
  s.player.x = f.x + 150;
  frames(s, 1);
  assert.equal(f.vx, 52);
  s.player.x = f.x + 56;
  assert.ok(frames(s, 1).some(e => e.type === 'warning'));
  assert.equal(f.intent, 'windup');
  frames(s, 26);
  assert.equal(s.damageTaken, 0);
  frames(s, 1);
  assert.equal(s.damageTaken, 13);
  frames(s, 20);
  assert.equal(f.intent, 'recover');
  assert.equal(s.damageTaken, 13);
});

test('同次轻击只格挡一次，重击造成 22 点伤并破盾满一秒；绕到背面可正常轻击', () => {
  const light = duel('fold', 42);
  const blocked = action(light, { move: 0, light: true });
  assert.equal(blocked.filter(e => e.type === 'block').length, 1);
  assert.equal(blocked.some(e => e.type === 'miss'), false);
  assert.deepEqual([light.foes[0].hp, light.player.energy, light.comboStep], [52, 36, 0]);
  const s = duel('fold', 42), f = s.foes[0];
  step(s, { move: 0, heavy: true }, floor);
  let result: FrameEvent[] = [];
  for (let i = 0; i < 20 && !result.some(e => e.type === 'guardBreak'); i++) result = frames(s, 1);
  assert.ok(result.some(e => e.type === 'guardBreak'));
  assert.deepEqual([f.hp, f.intent, s.player.energy, s.comboStep], [30, 'broken', 50, 1]);
  frames(s, 58);
  assert.equal(f.intent, 'broken');
  frames(s, 1);
  assert.equal(f.guardBroken, 0);
  const rear = duel('fold', 42), guard = rear.foes[0];
  frames(rear, 1); // the arm committed at the right, then the player got behind it
  rear.player.x = guard.x - 40;
  rear.player.facing = 1;
  assert.ok(action(rear, { move: 0, light: true }).some(e => e.type === 'hit'));
  assert.equal(guard.hp, 40);
});

test('灯签快照保存飞行物及盾兵破架，恢复后同一步危险与伤害相同', () => {
  const s = duel('seed', 180);
  frames(s, 34);
  s.foes.push({ ...s.foes[0], id: 'guard', kind: 'fold', x: 1300, homeX: 1300, intent: 'broken', guardBroken: .67 });
  const other = emptyState();
  assert.ok(restore(JSON.parse(JSON.stringify(snapshot(s))), other));
  assert.deepEqual(frames(other, 65), frames(s, 65));
  assert.deepEqual(other, s);
  assert.equal(s.damageTaken, 10);
  assert.equal(s.foes[1].guardBroken, 0);
});

test('一挥同时扫过盾面和无盾敌偶，只按实伤回一次灯能', () => {
  const s = duel('fold', 38), guard = s.foes[0];
  const skewer = { ...guard, id: 'behind-shield', kind: 'peg', x: guard.x - 6,
    hp: 34, maxHp: 34, intent: 'recover' as const, clock: 1 };
  s.foes.push(skewer);
  const events = action(s, { move: 0, light: true });
  assert.deepEqual([guard.hp, skewer.hp, s.player.energy, s.comboStep], [52, 22, 45, 1]);
  assert.deepEqual(events.filter(e => e.type === 'block' || e.type === 'hit').map(e => e.type), ['block', 'hit']);
});
