// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fingerprintFile } from '../../tools/lib/file-identity.mjs';

const root = realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const hash = (bytes, algorithm = 'sha256', format = 'hex') => createHash(algorithm).update(bytes).digest(format);
const run = (command, args, cwd, options = {}) => execFileSync(command, args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024, ...options
});
const read = (dir, name) => readFileSync(join(dir, name));
const json = (dir, name) => JSON.parse(read(dir, name));
const producer = 'GameServer/release/pack.mjs';

// Use a separate Git database so refusal tests can change a single committed input.
function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'egs release ')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'repository');
  mkdirSync(repo);
  // Match the source repository's byte policy when this fixture archives committed files on Windows.
  const source = run('git', ['archive', 'HEAD', 'GameServer', '.gitattributes', '.cargo/config.toml', 'LICENSE', 'NOTICE',
    'third-party/robust-predicates-3.0.3.LICENSE', 'third-party/jsonc-parser-3.3.1.LICENSE',
    'tools/lib/file-identity.mjs'], root, { encoding: null });
  run('tar', ['-xf', '-'], repo, { input: source, stdio: ['pipe', 'pipe', 'pipe'] });
  mkdirSync(join(repo, 'GameServer/vendor'), { recursive: true });
  for (const file of ['GameServer/release/kit.mjs', 'GameServer/src/project.rs',
    'GameServer/client/GameClient.mjs', 'GameServer/client/scene.mjs', 'GameServer/client/scene.d.mts',
    producer, 'GameServer/release/launcher.mjs', 'GameServer/release/README.md',
    'GameServer/release/README.zh-CN.md', 'GameServer/Cargo.toml', 'GameServer/Cargo.lock',
    'GameServer/vendor/package.json', 'GameServer/vendor/egret2d.mjs', 'GameServer/vendor/studio-engine.json']) {
    copyFileSync(join(root, file), join(repo, file));
  }
  const git = (...args) => run('git', args, repo).trim();
  git('init', '-q');
  function snapshot() {
    git('-c', 'core.autocrlf=false', 'add', '-f', '.');
    const commit = git('-c', 'user.name=Fixture', '-c', 'user.email=egs@example.invalid',
      'commit-tree', git('write-tree'), '-m', 'EGS release fixture');
    git('update-ref', 'HEAD', commit);
    return commit;
  }
  const version = /^version = "([^"]+)"/m.exec(read(repo, 'GameServer/Cargo.toml'))[1];
  const pack = (out, value = version) => run(process.execPath, [producer, '--version', value, '--out', join(dir, out)], repo);
  return { dir, repo, version, pack, snapshot, commit: snapshot() };
}

test('the EGS release refuses mismatched versions, an altered producer and an existing output', t => {
  const { dir, repo, pack, snapshot, version } = fixture(t);
  for (const other of ['01.2.3', '1.2.3-next', '999.999.999']) {
    assert.throws(() => pack('invalid', other), /version/i);
    assert.equal(existsSync(join(dir, 'invalid')), false);
  }
  mkdirSync(join(dir, 'existing'));
  assert.throws(() => pack('existing'), /exist/i);
  assert.deepEqual(readdirSync(join(dir, 'existing')), []);
  const engineFile = 'GameServer/vendor/package.json';
  const original = read(repo, engineFile);
  const engine = json(repo, engineFile);
  for (const change of [{ name: '@egret/3d' }, { version: 'latest' }, { version: '^' + engine.version }]) {
    writeFileSync(join(repo, engineFile), JSON.stringify({ ...engine, ...change }));
    snapshot();
    assert.throws(() => pack('wrong-engine'), /engine package/i);
    assert.equal(existsSync(join(dir, 'wrong-engine')), false);
  }
  writeFileSync(join(repo, engineFile), original);
  const lock = 'GameServer/Cargo.lock';
  writeFileSync(join(repo, lock), read(repo, lock).toString().replace(
    'name = "egret-game-server"\nversion = "' + version + '"', 'name = "egret-game-server"\nversion = "9.9.9"'));
  snapshot();
  assert.throws(() => pack('invalid'), /Cargo.lock/);
  writeFileSync(join(repo, producer), read(repo, producer) + '\n');
  assert.throws(() => pack('invalid'), /producer/i);
  assert.equal(existsSync(join(dir, 'invalid')), false);
});

test('the EGS packer rejects a mismatched Studio receipt and changed 2D bytes under the same version', t => {
  const { dir, repo, pack, snapshot } = fixture(t);
  const receipt = 'GameServer/vendor/studio-engine.json';
  const studio = json(repo, receipt);
  const module = 'GameServer/vendor/egret2d.mjs';
  const original = read(repo, module);
  for (const change of [
    { version: '7.999.999' }, { profile: 'other' }, { sourceCommit: 'unknown' },
    { releaseJsonSha256: undefined }, { browserZipSha256: 'invalid' }, { packages: {} }
  ]) {
    writeFileSync(join(repo, receipt), JSON.stringify({ ...studio, ...change }));
    snapshot();
    assert.throws(() => pack('mismatch'), /Studio receipt/);
    assert.equal(existsSync(join(dir, 'mismatch')), false);
  }
  writeFileSync(join(repo, receipt), JSON.stringify(studio));
  writeFileSync(join(repo, module), original + '\n');
  snapshot();
  assert.throws(() => pack('changed'), /Studio module digest/);
  assert.equal(existsSync(join(dir, 'changed')), false);
  // A fresh digest cannot make an old bundle match a new package version.
  const wrong = original.toString().replace('Egret engine ' + studio.version + ',', 'Egret engine 7.999.999,');
  writeFileSync(join(repo, module), wrong);
  studio.sha256['egret2d.mjs'] = hash(wrong);
  writeFileSync(join(repo, receipt), JSON.stringify(studio));
  snapshot();
  assert.throws(() => pack('wrong-banner'), /Studio module version/);
  assert.equal(existsSync(join(dir, 'wrong-banner')), false);
});

test('the EGS kit and both registry pairs are reproducible from the same Git objects', t => {
  const { dir, repo, pack, commit, version } = fixture(t);
  const release = join(dir, 'release');
  const expected = [
    ['npm', '@egret/egs'], ['npm', '@egret/egs-client'],
    ['github', '@cnedwin/egret-egs'], ['github', '@cnedwin/egret-egs-client']
  ];
  const clientFile = 'GameServer/client/cloud-native.mjs';
  const original = read(repo, clientFile);
  pack('release');
  writeFileSync(join(repo, clientFile), 'uncommitted text');
  pack('again');
  const record = json(release, 'egs-release.json');
  assert.equal(record.version, version);
  assert.equal(record.sourceCommit, commit);
  assert.equal(record.source.file, 'egret-egs-' + version + '-source.tar.gz');
  assert.deepEqual(record.packages.map(p => [p.registry, p.name]), expected);
  // The stock game and both clients must share an engine version, even if the package metadata alone looks valid.
  const engineFile = 'GameServer/vendor/egret2d.mjs';
  const engineVersion = json(repo, 'GameServer/vendor/package.json').version;
  const stock = run('tar', ['-xOzf', record.source.file, engineFile], release, { encoding: null });
  assert.equal(hash(stock), hash(read(repo, engineFile)));
  assert.ok(!run('tar', ['-tzf', record.source.file], release).split(/\r?\n/).some(path => path.startsWith('Wing/')));
  assert.deepEqual(record.engine, {
    version: engineVersion,
    sourceCommit: json(repo, 'GameServer/vendor/studio-engine.json').sourceCommit,
    moduleSha256: hash(stock)
  });
  assert.ok(stock.toString('utf8', 0, 80).startsWith('/*! Egret engine ' + engineVersion + ','), 'Stock 2D version mismatch');
  const files = [record.source.file, 'egs-release.json', 'SHA256SUMS'];
  for (const row of [record.source, ...record.packages]) {
    const data = read(release, row.file);
    assert.equal(row.bytes, data.length);
    assert.equal(row.sha256, hash(data));
    if (row === record.source) continue;
    assert.equal(row.integrity, 'sha512-' + hash(data, 'sha512', 'base64'));
    assert.equal(row.file, row.name.slice(1).replace('/', '-') + '-' + version + '.tgz');
    files.push(row.file);
    const directory = join(dir, row.file);
    mkdirSync(directory);
    run('tar', ['-xzf', join(release, row.file)], directory);
    const pkg = join(directory, 'package');
    const manifest = json(pkg, 'package.json');
    assert.equal(manifest.version, version);
    assert.equal(manifest.sourceCommit, commit);
    assert.equal(manifest.name, row.name);
    assert.equal(manifest.license, 'Apache-2.0');
    assert.equal(manifest.scripts, undefined);
    assert.equal(manifest.publishConfig?.registry, row.registry === 'github' ? 'https://npm.pkg.github.com' : undefined);
    for (const file of ['LICENSE', 'NOTICE', 'third-party/robust-predicates-3.0.3.LICENSE',
      'third-party/jsonc-parser-3.3.1.LICENSE']) assert.deepEqual(read(pkg, file), read(repo, file));
    for (const file of ['README.md', 'README.zh-CN.md']) {
      const guide = read(pkg, file).toString();
      assert.ok(guide.includes('egs-v' + version));
      assert.ok(guide.includes(row.name + '@' + version));
      if (row.name.endsWith('-client')) {
        assert.ok(guide.includes('@egret/engine@' + manifest.dependencies['@egret/engine']));
      }
      const source = 'https://github.com/cnedwin/Egret_rebuild/blob/' + commit + '/GameServer/';
      assert.ok(guide.includes(source));
      const section = file === 'README.md' ? 'agent-workflow.md#use-the-rsdk-network'
        : 'agent-workflow.zh-CN.md#使用-rsdk-网络层';
      assert.ok(guide.includes('](' + source + 'docs/' + encodeURI(section) + ')'));
      assert.doesNotMatch(guide, /\]\((?!https?:|#)/);
    }
    if (row.name.endsWith('-client')) {
      assert.deepEqual(manifest.dependencies, { '@egret/engine': engineVersion });
      assert.equal(manifest.bin, undefined);
      assert.deepEqual(Object.keys(manifest.exports), ['.', './native', './scene', './cloud', './cloud-native', './world', './agora']);
      for (const [key, entry] of Object.entries(manifest.exports)) {
        const base = key === '.' ? 'index' : key.slice(2);
        assert.deepEqual(entry, { types: './' + base + '.d.mts', import: './' + base + '.mjs' });
        for (const path of Object.values(entry)) assert.ok(fingerprintFile(pkg, path.slice(2)).bytes);
      }
      for (const [entry, source] of [['world', 'worldClient'], ['agora', 'agoraClient']]) {
        for (const suffix of ['.mjs', '.d.mts']) {
          assert.deepEqual(read(pkg, entry + suffix), read(repo, 'GameServer/extensions/' + source + suffix));
        }
      }
      for (const file of ['agoraIssuer.mjs', 'worldRelay.mjs', 'extensions']) {
        assert.equal(existsSync(join(pkg, file)), false);
      }
      assert.deepEqual(read(pkg, 'cloud-native.mjs'), original);
      assert.deepEqual(read(pkg, 'cloud-native.d.mts'), read(repo, 'GameServer/client/cloud-native.d.mts'));
      assert.match(read(pkg, 'cloud-native.d.mts').toString(), /export declare function createAppleGameCloud\(/);
      assert.equal(existsSync(join(pkg, 'source')), false);
      assert.equal(existsSync(join(pkg, 'tests')), false);
    } else {
      assert.deepEqual(manifest.bin, { egs: 'launcher.mjs' });
      assert.equal(manifest.dependencies, undefined);
      assert.equal(hash(read(pkg, 'source/' + engineFile)), hash(stock), row.name);
      assert.deepEqual(read(pkg, 'source/' + clientFile), original);
      for (const name of ['apple_login', 'apple_tokens', 'storekit', 'storekit_crypto', 'storekit_ledger']) {
        const lobby = 'GameServer/examples/lobby/' + name + '.rs';
        assert.deepEqual(read(pkg, 'source/' + lobby), read(repo, lobby));
      }
      assert.equal(run(process.execPath, ['launcher.mjs', '--version'], pkg, {
        env: { ...process.env, PATH: '' }
      }).trim(), 'egret-game-server ' + version);
    }
  }
  assert.deepEqual(readdirSync(release).sort(), files.sort());
  for (const file of files) assert.deepEqual(read(release, file), read(join(dir, 'again'), file));
  assert.equal(read(release, 'SHA256SUMS').toString(),
    files.filter(file => file !== 'SHA256SUMS').map(file => hash(read(release, file)) + '  ' + file + '\n').join(''));
});

// The wrapper, the Rust child and its local listener must all stop on SIGTERM.
async function play(entry, cwd, env) {
  const child = spawn(entry, ['--project', 'sample game', 'dev', '--port', '0'], { cwd, env, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  const exited = once(child, 'exit');
  const signal = AbortSignal.timeout(15000);
  let socket, base;
  try {
    const [line] = await once(lines, 'line', { signal });
    const { port, tickets, game, roomId } = JSON.parse(line);
    base = 'http://127.0.0.1:' + port;
    assert.equal(game, 'dribble');
    assert.equal((await (await fetch(base + '/healthz', { signal })).json()).version, 1);
    assert.equal((await fetch(base + '/client/engine.mjs', { signal })).status, 200);
    assert.equal((await fetch(base + '/game.json', { signal })).status, 404);
    socket = new WebSocket(base.replace('http:', 'ws:') + '/v1/socket');
    await once(socket, 'open', { signal });
    const next = once(socket, 'message', { signal });
    socket.send(JSON.stringify({ version: 1, type: 'join', roomId, game, ticket: tickets.p1 }));
    const [message] = await next;
    assert.equal(JSON.parse(message.data).view.phase, 'waiting');
  } finally {
    child.kill('SIGTERM');
    lines.close();
    socket?.close();
    await exited;
  }
  await assert.rejects(fetch(base + '/healthz', { signal: AbortSignal.timeout(2000) }), TypeError);
}

async function checkFleet(entry, cwd, env) {
  const admin = { ...env, EGS_SECRET: randomBytes(32).toString('hex'), EGS_ADMIN_KEY: randomBytes(32).toString('hex') };
  const child = spawn(entry, ['fleet', '--port', '0', '--game', 'buzzer', '--players', '12', '--nodes', '1', '--max-nodes', '2'],
    { cwd, env: admin, stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: child.stdout });
  const exited = once(child, 'exit');
  let health;
  try {
    const [line] = await once(lines, 'line', { signal: AbortSignal.timeout(20000) });
    const { port } = JSON.parse(line);
    health = 'http://127.0.0.1:' + port + '/healthz';
    const command = (...args) => JSON.parse(run(entry, [...args, '--port', String(port), '--json'], cwd,
      { env: admin, timeout: 20000 }));
    assert.equal(command('capacity').nodes.length, 1);
    assert.equal(command('scale', '--nodes', '2').nodes.length, 2);
    assert.equal(command('scale', '--nodes', '1').desiredNodes, 1);
    assert.equal((await fetch(health, { signal: AbortSignal.timeout(5000) })).status, 200);
  } finally {
    lines.close();
    child.kill('SIGTERM');
    await exited;
  }
  await assert.rejects(fetch(health, { signal: AbortSignal.timeout(2000) }), TypeError);
}

test('a read-only npm CLI builds in the user cache and runs from an unrelated Rust workspace', {
  skip: process.env.EGS_TEST_RELEASE_CLI !== '1'
}, async t => {
  const { dir, pack, version, commit } = fixture(t);
  pack('release');
  const cwd = join(dir, 'consumer'), cache = join(cwd, 'cache');
  mkdirSync(cwd);
  writeFileSync(join(cwd, 'Cargo.toml'), '[workspace]\n');
  writeFileSync(join(cwd, 'package.json'), '{"private":true}\n');
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--offline',
    '../release/egret-egs-' + version + '.tgz'], cwd, { shell: process.platform === 'win32' });
  const pkg = join(cwd, 'node_modules/@egret/egs');
  const folders = [pkg, ...readdirSync(pkg, { recursive: true, withFileTypes: true })
    .filter(item => item.isDirectory()).map(item => join(item.parentPath, item.name))];
  const before = readdirSync(cwd).sort();
  const entry = process.platform === 'win32'
    ? [process.execPath, join(pkg, 'launcher.mjs')] : [join(cwd, 'node_modules/.bin/egs')];
  const env = { ...process.env, XDG_CACHE_HOME: cache, LOCALAPPDATA: cache };
  for (const key of Object.keys(env)) if (key.startsWith('EGS_')) delete env[key];
  const cli = (directory, ...args) => run(entry[0], [...entry.slice(1), ...args], directory, { env });
  try {
    if (process.platform !== 'win32') for (const folder of folders) chmodSync(folder, 0o555);
    assert.equal(cli(cwd, '-V').trim(), 'egret-game-server ' + version);
    assert.equal(existsSync(cache), false);
    env.EGS_NPM_MODEL_HTTP = 'invalid';
    assert.throws(() => cli(cwd, 'capabilities'), /EGS_NPM_MODEL_HTTP/);
    assert.equal(existsSync(cache), false);
    delete env.EGS_NPM_MODEL_HTTP;
    const withoutCargo = { ...env };
    for (const key of Object.keys(withoutCargo)) if (key.toUpperCase() === 'PATH') delete withoutCargo[key];
    withoutCargo.PATH = cwd;
    const cached = mode => run(process.execPath, [join(pkg, 'launcher.mjs'), 'capabilities', '--template', 'quest'],
      cwd, { env: { ...withoutCargo, EGS_NPM_MODEL_HTTP: mode } });
    assert.throws(() => cached('0'), /Install Rust .* with Cargo/);
    const platform = join(cache, 'egret', 'game-server', process.platform + '-' + process.arch);
    assert.deepEqual(readdirSync(join(cache, 'egret')), ['game-server']);
    assert.deepEqual(readdirSync(join(platform, commit)), []);
    cli(cwd, 'new', 'sample game', '--template', 'dribble');
    assert.equal(JSON.parse(cli(cwd, '--project', 'sample game', 'test', '--games', '2')).wins.team, 2);
    assert.equal(JSON.parse(cli(join(cwd, 'sample game'), 'inspect')).game, 'dribble');
    assert.equal(JSON.parse(cli(cwd, '--project=sample game', 'inspect')).game, 'dribble');
    if (process.platform !== 'win32') {
      await play(entry[0], cwd, env);
      await checkFleet(entry[0], cwd, env);
    }
    assert.deepEqual(readdirSync(cwd).sort(), [...before, 'cache', 'sample game'].sort());
    assert.equal(readdirSync(cache, { recursive: true }).filter(name => /(?:^|[\\/])egs(?:\.exe)?$/.test(name)).length, 1);
    const preflight = () => JSON.parse(cli(cwd, 'capabilities', '--template', 'quest'));
    assert.equal(preflight().modelHttp, false);
    env.EGS_NPM_MODEL_HTTP = '1';
    assert.equal(preflight().author.status, 'unconfigured');
    assert.equal(preflight().modelHttp, true);
    env.EGS_NPM_MODEL_HTTP = '0';
    assert.equal(preflight().author.status, 'featureMissing');
    assert.deepEqual(readdirSync(join(cache, 'egret')), ['game-server']);
    assert.deepEqual(readdirSync(platform).sort(), [commit, commit + '-model-http']);
    assert.equal(JSON.parse(cached('0')).modelHttp, false);
    assert.equal(JSON.parse(cached('1')).modelHttp, true);
    assert.equal(readdirSync(cache, { recursive: true }).filter(name => /(?:^|[\\/])egs(?:\.exe)?$/.test(name)).length, 2);
  } finally {
    if (process.platform !== 'win32') for (const folder of folders) chmodSync(folder, 0o755);
  }
});
