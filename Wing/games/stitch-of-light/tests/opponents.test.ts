import test from 'node:test';
import assert from 'node:assert/strict';
import { fresh } from './fixture.ts';
import { step } from '../src/rules.ts';
test('剪尾犬在 220 内追人，压尾预兆约 0.35 秒后扑击，造成 11 实伤', () => {
  const s = fresh(), f = s.foes[1];
  s.foes = [f];
  s.player.x = f.x - 160;
  step(s, { move: 0 });
  assert.equal(f.intent, 'chase');
  assert.ok(f.vx < 0);
  s.player.x = f.x - 50;
  step(s, { move: 0 });
  assert.equal(f.intent, 'windup');
  for (let i = 0; i < 20; i++)
    step(s, { move: 0 });
  assert.equal(s.damageTaken, 0);
  for (let i = 0; i < 4; i++)
    step(s, { move: 0 });
  assert.equal(s.damageTaken, 11);
});
test('签卒独自巡走，收到攻击时只按实际剩余血量记损，失血到零终止规则时钟', () => {
  const s = fresh(), f = s.foes[0];
  s.foes = [f];
  step(s, { move: 0 });
  assert.equal(f.intent, 'patrol');
  assert.ok(f.vx !== 0);
  s.player.hp = 4;
  s.player.x = f.x - 25;
  for (let i = 0; i < 60; i++)
    step(s, { move: 0 });
  assert.equal(s.outcome, 'lost');
  assert.equal(s.damageTaken, 4);
  const ticks = s.ticks;
  step(s, { move: 1 });
  assert.equal(s.ticks, ticks);
});
