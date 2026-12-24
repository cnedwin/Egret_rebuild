// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { AGENT_PACKAGES, stageAgentTool } from '../../tools/agent-kit/stage.mjs';
import { estimateTokens, loadCards, ROOT } from '../../tools/egret-guide.mjs';
import { singleFileGuide } from '../../tools/pack-single-file.mjs';

const checkout = fs.existsSync(new URL('../../.git', import.meta.url));
const release = singleFileGuide(undefined, checkout ? undefined : 'ba'.repeat(20));
const version = '7.2.5';
const read = file => fs.readFileSync(file, 'utf8');
const run = (cwd, file, ...args) => spawnSync(process.execPath, [file, ...args], { cwd, encoding: 'utf8' });
function ok(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout;
}

function fixture(t, name) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-kit-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const stage = path.join(root, 'package');
  const manifest = stageAgentTool(stage, name, version, release);
  const cli = path.join(stage, Object.values(manifest.bin)[0]);
  assert.equal(manifest.scripts, undefined);
  assert.equal(manifest.dependencies, undefined);
  assert.equal(ok(run(root, cli, '--version')).trim(), version);
  assert.deepEqual(loadCards(path.join(stage, 'guide')), loadCards());
  assert.equal(fs.existsSync(path.join(stage, 'guide/studies')), false);
  assert.equal(read(path.join(stage, 'llms.txt')), release.bytes.toString());
  return { root, cli, stage };
}

test('create both playable projects, pin the reference and search locally after moving the kit out of reach', t => {
  const { root, cli, stage } = fixture(t, 'create-egret');
  for (const [kind, source] of [
    ['2d', 'breakout'],
    ['3d', 'roll3d']
  ]) {
    const game = path.join(root, '游戏 ' + kind);
    ok(run(root, cli, game, ...(kind === '3d' ? ['--3d'] : [])));
    const config = JSON.parse(read(path.join(game, 'package.json')));
    assert.equal(config.dependencies['@egret/engine'], version);
    assert.equal(config.scripts.guide, 'node .egret/tools/guide-cli.mjs');
    assert.equal(read(path.join(game, 'main.mjs')), read(path.join(ROOT, 'examples/play/' + source + '.mjs')));
    assert.equal(read(path.join(game, 'llms.txt')), release.bytes.toString());
    for (const name of ['AGENTS.md', 'CLAUDE.md'])
      assert.match(read(path.join(game, name)), /node .egret\/tools\/guide-cli.mjs --card first-playable-world/);
    assert.notEqual(run(root, cli, game).status, 0);
    assert.equal(fs.existsSync(path.join(game, 'node_modules')), false);
  }
  fs.renameSync(stage, path.join(root, 'moved'));
  const game = path.join(root, '游戏 3d');
  const local = (...args) => ok(run(game, '.egret/tools/guide-cli.mjs', ...args));
  assert.match(local('模型质量差', '--budget', '800'), /model-in-code/);
  assert.match(local('game.touchButton'), /play-touch-button/);
  assert.match(local('屏幕外的几何预算'), /geometry-budget-2d/);
  assert.match(local('--cases'), /cloudlight-watch.*云灯守望/);
  assert.match(local('--case', '云灯守望'), /Cloudlight Watch/);
  assert.match(local('--area', 'genre', 'side scroller'), /genre-side-scroller/);
  assert.match(local('--card', 'first-playable-world'), /declared only/);
  assert.match(local('--list'), /node .egret\/tools\/guide-cli.mjs/);

  // The shader tool, its skill and the effects came along, and check a shader of the game against the game's engine.
  assert.match(read(path.join(game, 'AGENTS.md')), /\.egret\/tools\/shader-2d\/skill\/SKILL\.md/);
  for (const file of ['tools/shader-2d/skill/SKILL.md', 'examples/shader-effects/effects.json'])
    assert.equal(read(path.join(game, '.egret', file)), read(path.join(ROOT, file)));
  const engine = path.join(ROOT, 'packages/engine');
  assert.match(
    ok(
      run(
        game,
        '.egret/tools/shader-2d/check.mjs',
        '.egret/examples/shader-effects/effects/dissolve.mjs',
        '--engine',
        engine
      )
    ),
    /dissolve  OK: WebGL2, WebGPU, Metal/
  );
  // Before the packages are installed the command says what is missing.
  const early = run(game, '.egret/tools/shader-2d/check.mjs', '.egret/examples/shader-effects/effects/dissolve.mjs');
  assert.equal(early.status, 2);
  assert.match(early.stderr, /Install the packages of the game first/);
});

test('guide init keeps the game, lockfile and existing instructions, and refuses a second installation', t => {
  const { root, cli } = fixture(t, '@egret/guide');
  const old = ['AGENTS.md', 'CLAUDE.md', 'llms.txt', 'package-lock.json', 'main.mjs'];
  for (const file of old) fs.writeFileSync(path.join(root, file), 'Keep ' + file + '\r\n');
  const pkg = path.join(root, 'node_modules/@egret/engine');
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"@egret/engine","version":"7.2.2"}');
  fs.writeFileSync(path.join(root, 'package.json'), '{"scripts":{"prepare":"exit 1"}}');
  assert.match(run(root, cli, 'game.touchButton').stderr, /Guide 7.2.5.*7.2.2/);
  assert.equal(fs.existsSync(path.join(root, '.egret')), false);
  assert.notEqual(run(root, cli, 'init', 'other').status, 0);
  assert.notEqual(run(root, cli, '--full', '--out', 'AGENTS.md').status, 0);
  assert.match(ok(run(root, cli, '模型质量差', '--budget', '800')), /model-in-code/);
  assert.notEqual(run(root, cli, '--full', '--out', 'new.txt', '--out', 'AGENTS.md').status, 0);
  assert.equal(fs.existsSync(path.join(root, 'new.txt')), false);
  assert.notEqual(run(root, cli, '--full', '--out').status, 0);
  ok(run(root, cli, '--full', '--out', 'new.txt'));
  assert.match(read(path.join(root, 'new.txt')), /play-touch-button/);
  assert.notEqual(run(root, cli, '--full', '--out', 'new.txt').status, 0);
  assert.match(ok(run(root, cli, 'init')), /7.2.2/);
  assert.notEqual(run(root, cli, 'init').status, 0);
  for (const file of old) assert.equal(read(path.join(root, file)), 'Keep ' + file + '\r\n');
  assert.equal(read(path.join(root, '.egret/llms.txt')), release.bytes.toString());
  assert.match(ok(run(root, '.egret/tools/guide-cli.mjs', '--card', 'play-touch-button')), /7.2.2/);
});

test('all packed cards fit the smallest budget with declared or installed engine context', async t => {
  const { root, stage } = fixture(t, '@egret/guide');
  const guide = await import(pathToFileURL(path.join(stage, 'tools/egret-guide.mjs')).href);
  const cards = guide.loadCards();
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { '@egret/engine': version } }));
  for (const installed of [false, true]) {
    if (installed) {
      const pkg = path.join(root, 'node_modules/@egret/engine');
      fs.mkdirSync(pkg, { recursive: true });
      fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@egret/engine', version }));
    }
    for (const card of cards) {
      const result = guide.run(['--project', root, '--card', card.id, '--budget', '800'], cards);
      assert.equal(result.code, 0, card.id);
      assert.match(result.text, installed ? /@egret\/engine=7\.2\.5/ : /declared only/);
      assert.ok(estimateTokens(result.text) <= 800, card.id);
    }
  }
});

test('a reserved guide directory stops initialization before writing root instructions', t => {
  const { root, cli } = fixture(t, '@egret/guide');
  const blocked = path.join(root, '.egret');
  fs.mkdirSync(blocked);
  assert.notEqual(run(root, cli, 'init').status, 0);
  assert.deepEqual(fs.readdirSync(blocked), []);
  assert.equal(fs.existsSync(path.join(root, 'AGENTS.md')), false);
  assert.deepEqual(AGENT_PACKAGES, ['@egret/guide', 'create-egret']);
  assert.throws(() => stageAgentTool(root, 'other', version, release), /Unknown/);
});
