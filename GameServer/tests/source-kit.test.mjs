// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { acceptsSource, createSourceKit } from '../release/kit.mjs';

const repository = realpathSync(execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: fileURLToPath(new URL('../../', import.meta.url)), encoding: 'utf8' }).trim());
test('the image and the source kit include the embedded world schema, stateless runner and Studio module', () => {
  const rules = readFileSync(join(repository, 'GameServer/deploy/Dockerfile.dockerignore'), 'utf8').split(/\r?\n/);
  for (const source of ['GameServer/src/gateway/world/world.sql', 'GameServer/src/runtime/stateless.mjs',
    'GameServer/vendor/egret2d.mjs']) {
    assert.ok(rules.includes('!' + source), source);
    assert.ok(acceptsSource(source), source);
  }
});

test('private study reports and unexpected data cannot enter a kit', () => {
  for (const file of ['examples/tiles/session.egs', 'examples/tiles/private.mjs', 'release/study.json', 'deploy/secret.yaml', 'release/people.md', 'vendor/unreviewed.mjs', 'generation/manifest.json',
    'release/generation/3/rules/index.ts', 'tests/.env.mjs', 'dist/play.mjs', 'src/target/file.rs']) {
    assert.equal(acceptsSource('GameServer/' + file), false);
  }
  assert.equal(acceptsSource('GameServer/release/study.md'), true);
  for (const name of ['world', 'world-evaluation']) {
    for (const suffix of ['.md', '.zh-CN.md']) {
      assert.equal(acceptsSource('GameServer/docs/' + name + suffix), true);
    }
  }
  assert.equal(acceptsSource('GameServer/docs/world-credentials.md'), false);
});

test('the CLI source kit carries exact committed sources and does not replace artifacts', t => {
  const dir = mkdtempSync(join(tmpdir(), 'egs-release-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const output = join(dir, 'source.tar.gz');
  const result = createSourceKit(repository, output);
  assert.equal(result.files > 50, true);
  assert.match(result.sha256, /^[0-9a-f]{64}$/);
  assert.equal(result.sha256, createSourceKit(repository, join(dir, 'copy.tar.gz')).sha256);
  const names = execFileSync('tar', ['-tzf', output], { encoding: 'utf8' })
    .trim().split(/\r?\n/);
  for (const name of ['GameServer/Cargo.lock', 'GameServer/game.json', 'GameServer/authoring/AGENTS.md',
    'GameServer/client/cloud-native.mjs', 'GameServer/client/cloud-native.d.mts',
    'GameServer/client/cloud.mjs', 'GameServer/client/cloud.d.mts', 'GameServer/examples/lobby/saves.rs',
    'GameServer/examples/lobby/saves/devices.rs', 'GameServer/tests/devices.test.mjs',
    'GameServer/docs/live-lobby.md', 'GameServer/docs/live-lobby.zh-CN.md',
    'GameServer/examples/lobby/live.rs', 'GameServer/examples/lobby/oauth.rs',
    'GameServer/examples/lobby/registry.rs', 'GameServer/examples/lobby/saves/shared.rs',
    'GameServer/tests/oauth-browser.test.mjs', 'GameServer/tests/distributed.test.mjs', 'GameServer/tests/live.test.mjs', 'GameServer/client/tests/live.test.mjs',
    'GameServer/docs/quest.md', 'GameServer/docs/quest.zh-CN.md', 'GameServer/src/quest.rs',
    'GameServer/rules/quest.ts', 'GameServer/rules/questDesign.ts', 'GameServer/rules/agents/quest.ts',
    'GameServer/docs/multiplayer.md', 'GameServer/docs/multiplayer.zh-CN.md',
    'GameServer/tests/multiplayer.test.mjs', 'GameServer/tests/lobby-multi.test.mjs',
    'GameServer/docs/player-services.md', 'GameServer/docs/player-services.zh-CN.md',
    'GameServer/examples/lobby/parties.rs', 'GameServer/examples/lobby/identity.rs',
    'GameServer/examples/tiles/check-turn.mjs', 'GameServer/examples/tiles/index.html',
    'GameServer/examples/tiles/install.mjs', 'GameServer/examples/tiles/main.mjs',
    'GameServer/examples/tiles/quest.ts', 'GameServer/examples/tiles/style.css',
    'GameServer/examples/lobby/saves/social.rs', 'GameServer/examples/lobby/saves/ranks.rs',
    'GameServer/tests/lobby-fixture.mjs', 'GameServer/tests/identity.test.mjs',
    'GameServer/tests/social.test.mjs', 'GameServer/tests/parties.test.mjs', 'GameServer/tests/ranks.test.mjs',
    'GameServer/src/services.rs', 'GameServer/src/layout.rs', 'GameServer/src/seats.rs', 'GameServer/src/gateway/layouts.rs',
    'GameServer/src/main.rs', 'GameServer/release/kit.mjs', 'GameServer/release/study.mjs',
    'GameServer/rules/agents/firefly.ts', 'GameServer/storage/schema.sql', 'GameServer/src/gateway/world/world.sql', 'GameServer/deploy/compose.yaml',
    'LICENSE', 'NOTICE', 'GameServer/vendor/egret2d.mjs', 'third-party/robust-predicates-3.0.3.LICENSE']) {
    assert.ok(names.includes(name), name);
    const bytes = execFileSync('tar', ['-xOzf', output, name], { maxBuffer: 4 * 1024 * 1024 });
    assert.deepEqual(bytes, execFileSync('git', ['show', result.commit + ':' + name],
      { cwd: repository, maxBuffer: 4 * 1024 * 1024 }));
  }
  assert.ok(!names.some(name => /(^|\/)(node_modules|target|\.git|\.env|work|dist)(\/|$)|\.(ipa|apk|wasm|exe|egs)$/.test(name)));
  assert.throws(() => createSourceKit(repository, output), { code: 'EEXIST' });
});
