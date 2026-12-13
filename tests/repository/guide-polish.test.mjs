// SPDX-License-Identifier: Apache-2.0
// The on-demand checks must be usable in a game with only the agent kit and its cards.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { logicalPath } from '../../tools/lib/file-identity.mjs';
import { answer, estimateTokens, GUIDE, loadCards, recommendPolish, run } from '../../tools/egret-guide.mjs';
const cards = loadCards();
const checks = cards.filter(c => c.file.startsWith('cards/polish/'));
test('keep the target host and the actual failure in a long request', () => {
  for (const [words, id] of [
    ['move from WeChat to Douyin', 'douyin-export'],
    ['不要导出微信小游戏，要抖音小游戏分包', 'douyin-export'],
    ['switch from Douyin to WeChat', 'ship-wechat-minigame'],
    ['抖音转到微信小游戏', 'ship-wechat-minigame'],
    ['保存失败后不要退出', 'save-update-callbacks'],
    ['跑步的时候脚底打滑', 'polish-foot-plant'],
    ['手柄连接后触屏按钮消失了', 'polish-touch-switch'],
    ['我的游戏只靠颜色来区分', 'polish-color-signals']
  ])
    assert.equal(answer(cards, words).ids[0], id, words);
  assert.equal(answer(cards, 'WeChat or Douyin').ok, false);
});
const phases = ['prototype', 'content', 'delivery'];

test('each quality check has a real source, a replay, limits and searchable cues in both languages', () => {
  assert.ok(checks.length >= 40);
  const ids = new Set(cards.map(c => c.id));
  for (const c of checks) {
    assert.ok(phases.includes(c.meta.phase), c.id);
    assert.ok(c.meta.genres.length > 0 && c.meta.genres.every(g => ids.has('genre-' + g)), c.id);
    assert.ok(c.evidence.length > 0);
    for (const paragraph of ['Observed', 'Design', 'Replay', 'Limits'])
      assert.ok(c.body.includes('**' + paragraph + '.** '), c.id);
    for (const pattern of [/\p{Script=Han}/u, /^[a-z ]+$/i]) {
      assert.ok(
        c.triggers.some(t => pattern.test(t)),
        c.id
      );
    }
    for (const trigger of c.triggers) assert.equal(answer(cards, trigger).ids[0], c.id, trigger);
  }
});
test('the recipe selects bounded, phase-specific checks, without imposing unrelated game structure', () => {
  const recipes = cards.filter(c => c.id.startsWith('genre-'));
  for (const c of recipes) {
    const genre = c.id.slice(6);
    for (const phase of phases) {
      const result = recommendPolish(cards, { genre, phase });
      assert.ok(result.length >= 1 && result.length <= 2, genre + ' ' + phase);
      for (const check of result) {
        assert.equal(check.meta.phase, phase);
        assert.ok(check.meta.genres.includes(genre));
      }
      const output = run(['--phase', phase, '--genre', genre, '--budget', '800'], cards);
      assert.equal(output.code, 0);
      assert.ok(estimateTokens(output.text) <= 800);
      assert.ok(output.text.startsWith('=== ' + result[0].id + ' '));
    }
  }
  assert.deepEqual(recommendPolish(cards, { query: 'a game', phase: 'prototype' }), []);
  assert.deepEqual(recommendPolish(cards, { query: 'title screen', genre: 'unknown', phase: 'content' }), []);
  assert.equal(run(['--phase', 'invented', '--genre', 'rhythm'], cards).code, 2);
  assert.equal(run(['--phase', 'content', '--card', 'game-screens'], cards).code, 2);
  assert.equal(run(['--area', 'polish', 'xyzzy'], cards).code, 1);
});
test('look up complete game titles without treating ordinary performance questions as project names', () => {
  const { projects } = JSON.parse(fs.readFileSync(path.join(GUIDE, 'cases.json'), 'utf8'));
  assert.equal(projects.filter(p => p.repo === 'cnedwin/Egret_rebuild').length, 12);
  assert.equal(projects.filter(p => p.repo === 'cnedwin/PortedGamesEgret').length, 26);
  for (const p of projects) {
    assert.match(p.commit, /^[a-f0-9]{40}$/);
    for (const q of [p.id, p.title, p.en]) {
      const result = run(['--case', q], cards);
      assert.equal(result.code, 0, q);
      assert.ok(result.text.includes(p.title));
      for (const file of p.files) {
        assert.equal(logicalPath(file.path), file.path);
        assert.ok(
          result.text.includes('https://github.com/' + p.repo + '/blob/' + p.commit + '/' + file.path),
          file.path
        );
        if (file.line) assert.ok(result.text.includes(file.path + '#L' + file.line));
      }
    }
  }
  assert.equal(run(['--case', '《山海夺天》'], cards).code, 0);
  for (const q of ['increase FPS', '../', 'unknown sample']) assert.equal(run(['--case', q], cards).code, 1);
});
