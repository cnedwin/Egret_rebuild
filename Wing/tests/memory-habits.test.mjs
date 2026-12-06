// SPDX-License-Identifier: Apache-2.0
// The creator's lasting habits, read from what they say. A request to read a game's 手感默认值 from its tables had
// been kept as a preference for every game, because 默认 stood inside it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MemoryEngine } from '../server/memory-engine.mjs';

test('a habit is a clause that begins as one, not a word inside a request', t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-habits-'));
  const previousHome = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previousHome === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previousHome;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const memory = new MemoryEngine(home, id => path.join(home, id));
  assert.deepEqual(memory.learnFromUserPrompt('以后所有游戏都不要开场弹窗'), ['所有游戏都不要开场弹窗']);
  assert.deepEqual(memory.learnFromUserPrompt('默认用竖屏，按钮大一点'), ['用竖屏，按钮大一点']);
  assert.deepEqual(memory.learnFromUserPrompt('我喜欢暖色的画面和慢节奏'), ['暖色的画面和慢节奏']);
  assert.deepEqual(memory.learnFromUserPrompt('记住：结算画面先给星星'), ['结算画面先给星星']);
  assert.deepEqual(
    memory.learnFromUserPrompt('把这款游戏整理好：src/data.ts 不再手抄数据表和手感默认值，改为用 wing.table 读取'),
    []
  );
  assert.deepEqual(memory.learnFromUserPrompt('别让战斗默认太难，给新手留余地'), []);
});
