// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { releaseOriginality } from '../server/release-kit.mjs';
import { OFFICIAL_TEMPLATE_IDS } from '../server/workspace-manager.mjs';

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-check-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const dir = path.join(root, 'mine');
  const write = (rel, body) => {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, typeof body === 'string' ? body : JSON.stringify(body));
  };
  write('wing.project.json', { id: 'mine', title: '潮汐' });
  write('game.mjs', "import './src/main.ts';");
  write('src/kit/model3d.ts', 'shared library');
  write('src/stage.ts', 'shared dimensions');
  write('vendor/engine.js', 'same engine');
  write('src/rules.ts', 'export const reward = turns => turns * 5;');
  write('src/scenes/screens.ts', 'export const screens = ["bay", "tide"];');
  write('assets/light.jpg', 'game art');
  write('assets/icon.png', 'game icon');
  write('tables.json', {
    levels: {
      rows: [
        { id: 'dawn', waves: 4 },
        { id: 'dusk', waves: 8 }
      ]
    }
  });
  write('layout.json', { overrides: {}, props: [] });
  fs.cpSync(dir, path.join(root, 'bay'), { recursive: true });
  return { dir, root, write, inspect: () => releaseOriginality(dir, root, ['bay']) };
}

test('reports authored rules, UI, level rows, renamed art and identity separately from the shared player', async t => {
  const { dir, write, inspect } = fixture(t);
  fs.renameSync(path.join(dir, 'assets/light.jpg'), path.join(dir, 'assets/moon.jpg'));
  write('tables.json', {
    levels: [
      { waves: 4, id: 'dawn' },
      { id: 'dusk', waves: 11 }
    ]
  });
  const result = await inspect();
  assert.equal(result.status, 'review');
  const groups = Object.fromEntries(result.matches[0].groups.map(g => [g.kind, [g.same, g.total]]));
  assert.deepEqual(groups, { gameplay: [1, 1], levels: [1, 2], interface: [1, 1], assets: [1, 1], identity: [2, 2] });
  assert.ok(result.defaults.includes('应用标识'));
  assert.ok(!JSON.stringify(result).includes(dir));
  assert.ok(!JSON.stringify(result).includes('turns'));
  assert.ok(!JSON.stringify(result).includes('score'));
  write('src/rules.ts', 'export const reward = moves => 7 - moves;');
  const again = await inspect();
  assert.ok(!again.matches[0].groups.some(g => g.kind === 'gameplay'));
});

test('no match does not certify originality, and a changed game can keep shared dependencies', async t => {
  const { dir, write, inspect } = fixture(t);
  write('release.json', { name: { zh: '星夜' }, mobile: { appId: 'studio.sky.game' } });
  write('src/rules.ts', 'new game');
  write('src/scenes/screens.ts', 'new stage');
  write('tables.json', { levels: [] });
  write('assets/light.jpg', 'new art!');
  write('assets/icon.png', 'new icon!');
  const report = await inspect();
  assert.equal(report.status, 'no-match');
  assert.equal(report.checked, 1);
  assert.deepEqual(report.matches, []);
  assert.equal(fs.existsSync(path.join(dir, '.wing')), false);
});

test('missing catalog, unreadable tables and bounded inputs stay inconclusive', async t => {
  const { dir, root, write, inspect } = fixture(t);
  assert.equal((await releaseOriginality(dir, root, ['absent'])).status, 'incomplete');
  write('tables.json', '[');
  assert.equal((await inspect()).status, 'incomplete');
  write('tables.json', {});
  fs.truncateSync(path.join(dir, 'assets/light.jpg'), 128 * 1024 * 1024);
  assert.equal((await inspect()).status, 'incomplete');
});

test('linked asset folders are never read', { skip: process.platform === 'win32' }, async t => {
  const { root, dir, inspect } = fixture(t);
  fs.renameSync(path.join(dir, 'assets'), path.join(root, 'outside'));
  fs.symlinkSync(path.join(root, 'outside'), path.join(dir, 'assets'));
  const report = await inspect();
  assert.equal(report.status, 'incomplete');
  assert.ok(!report.matches[0].groups.some(g => g.kind === 'assets'));
});

test('real built-in games yield actionable comparisons even without a source-template hint', async () => {
  const games = path.resolve(import.meta.dirname, '../games');
  for (const id of OFFICIAL_TEMPLATE_IDS) {
    const result = await releaseOriginality(path.join(games, id), games, OFFICIAL_TEMPLATE_IDS);
    assert.equal(result.checked, OFFICIAL_TEMPLATE_IDS.length);
    assert.equal(result.status, 'review');
    assert.equal(result.matches[0].id, id);
    for (const kind of ['gameplay', 'levels', 'interface', 'assets', 'identity']) {
      const evidence = result.matches[0].groups.find(group => group.kind === kind);
      assert.ok(evidence.same && evidence.same === evidence.total, id + ' ' + kind);
      assert.ok(evidence.examples.length);
    }
  }
});
