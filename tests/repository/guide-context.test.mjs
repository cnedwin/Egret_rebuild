// SPDX-License-Identifier: Apache-2.0
// Keep the game requests separate from the answers so the same cases can run against an older guide.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { answer, estimateTokens, inspectProject, loadCards, run } from '../../tools/egret-guide.mjs';

const cards = loadCards();
const cases = JSON.parse(fs.readFileSync(new URL('./guide-requests.json', import.meta.url), 'utf8'));

test('recommend a task before a generic product or rendering card', () => {
  for (const [game, query, expected] of cases) {
    const result = answer(cards, query, 800);
    assert.deepEqual(result.ids, [expected], game + ' / ' + query);
    assert.ok(estimateTokens(result.text) <= 800);
  }
  for (const query of ['MIGRATE_UNKNOWN Wing Android APK', '微信或抖音，重开后按钮触发两次'])
    assert.equal(answer(cards, query).ok, false);
  assert.equal(answer(cards, '撤销之后新的提示走不到终局了').ids[0], 'polish-hint-after-undo');
  assert.equal(answer(cards, '标题画面不动时能不能让渲染停一下？').ids[0], 'idle-menu');
  assert.equal(answer(cards, 'app.qualityReport').ok, false);
  assert.equal(answer(cards, 'Wing iOS APP').ids[0], 'wing-mobile-runtime');
  assert.equal(answer(cards, 'Wing 升级引擎后兼容性').ids[0], 'wing-engine-selection');
  assert.equal(answer(cards, '手机上的 game.look 怎么切换雾？').ids[0], 'scene-look');
  assert.equal(run(['--area', 'perf', 'game.look'], cards).text.includes('=== scene-look'), false);
});

function fixture(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'egret-guide-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return {
    root,
    put(file, data) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, typeof data === 'string' ? data : JSON.stringify(data));
    }
  };
}

test('a Wing selection can differ from the installed build and the CLI can differ at the same version', t => {
  const { root, put } = fixture(t);
  put('wing.project.json', { engine: '7.2.5' });
  put('node_modules/@egret/wing/package.json', { name: '@egret/wing', version: '1.0.6' });
  put('node_modules/@egret/wing/server/mobile-cli.mjs', 'throw new Error("never run this")');
  assert.equal(inspectProject(root).engine, undefined);
  const find = () => run(['--project', root, 'app.qualityStats'], cards).text;
  assert.match(find(), /Wing selection=7\.2\.5.*@egret\/wing=1\.0\.6.*selector=unconfirmed.*engine unconfirmed/);
  put('node_modules/@egret/wing/server/mobile-cli.mjs', 'usage [--runtime native|h5]');
  put('node_modules/@egret/3d/package.json', { name: '@egret/3d', version: '7.2.5' });
  assert.equal(inspectProject(root).engine, '7.2.5');
  assert.match(find(), /selector=listed/);
  assert.doesNotMatch(find(), /differs or is unresolved/);
  put('node_modules/@egret/engine/package.json', { name: '@egret/engine', version: '7.2.1' });
  assert.match(find(), /CONFLICT.*Check the selected build/);
  assert.equal(inspectProject(root).engine, undefined);
});

test('unknown releases, malformed manifests and source pins cannot impersonate an installed engine', t => {
  const { root, put } = fixture(t);
  put('package.json', { dependencies: { '@egret/engine': '^7.2.5' } });
  put('wing.project.json', '{broken');
  put('engine.json', { version: 'untrusted-text' });
  put(
    'vendor/SOURCE.md',
    'Egret Engine community rebuild, commit `' + 'a'.repeat(40) + '`, copied by the vendoring tool.'
  );
  const args = ['--project', root];
  const result = run([...args, '--card', 'texture-residency'], cards);
  assert.equal(result.code, 0);
  assert.match(result.text, /invalid wing.project.json.*vendor commit=a{40}.*declared only.*engine unconfirmed/);
  assert.doesNotMatch(result.text, /untrusted-text/);
  for (const options of [['--list'], ['--phase', 'content'], ['--full'], args])
    assert.equal(run([...args, ...options], cards).code, 2);
  assert.equal(run(['--project', path.join(root, 'missing'), 'quality'], cards).code, 2);
});

test('resolve both registries and keep Wing mobile questions distinct from API names', t => {
  const { root, put } = fixture(t);
  for (const [name, version] of [
    ['@cnedwin/egret-browser', '7.2.2'],
    ['@egret/engine', '7.2.5']
  ])
    put('node_modules/' + name + '/package.json', { name, version });
  const result = run(['--project', root, 'app.qualityStats'], cards);
  assert.match(result.text, /@cnedwin\/egret-browser=7\.2\.2.*CONFLICT.*engine unconfirmed.*Check the selected build/);
  for (const query of ['Wing Android app.qualityStats', 'Wing iOS app.qualityStats'])
    assert.equal(answer(cards, query).ids[0], 'automatic-quality');
  for (const query of ['Wing 同步 Android 工程', 'Wing Android 同步导出工程并保留签名'])
    assert.equal(answer(cards, query).ids[0], 'wing-mobile-sync');
  assert.equal(answer(cards, 'wing.scenes.scope').ids[0], 'wing-scene');
  for (const query of [
    'app.qualityStat',
    'game.restar',
    'renderer.info.textureResidenc',
    'wing.scenes.scop',
    'wing.scenes.scopeExtra'
  ])
    assert.equal(answer(cards, query).ok, false, query);
});
