// SPDX-License-Identifier: Apache-2.0
// Run against an npm installation in an isolated consumer, from outside the source checkout.
import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { verifyInstalledLanguage } from './verify-desktop-engine.mjs';

const [directory, name, version, payloadSha256, integrity, registry] = process.argv.slice(2);
assert.ok(['@egret/wing', '@cnedwin/egret-wing'].includes(name));
assert.match(payloadSha256, /^[0-9a-f]{64}$/);
assert.match(integrity, /^sha512-[A-Za-z0-9+/=]+$/);
const cwd = fs.realpathSync(directory);
const installed = path.join(cwd, 'node_modules', name);
const read = relative => JSON.parse(fs.readFileSync(path.join(cwd, relative), 'utf8'));
const manifest = read('node_modules/' + name + '/package.json');
const lock = read('package-lock.json').packages['node_modules/' + name];
assert.equal(lock.integrity, integrity);
assert.equal(lock.version, version);
if (registry) assert.equal(new URL(lock.resolved).origin, registry);
assert.equal(manifest.name, name);
assert.equal(manifest.version, version);
assert.deepEqual(manifest.wingRelease, { tag: 'wing-v' + version, payloadSha256 });
assert.equal('v' + manifest.engines.node, process.version);
const resolve = createRequire(path.join(installed, 'package.json'));
const noticeNames = ['LICENSE', 'NOTICE', 'robust-predicates.LICENSE'];
const originalNotices = new Map();
const studioEngine = read('node_modules/' + name + '/vendor/studio-engine.json');
for (const file of noticeNames) {
  const bytes = fs.readFileSync(path.join(installed, 'dist/vendor/egret', file));
  assert.equal(createHash('sha256').update(bytes).digest('hex'), studioEngine.sha256[file], file);
  for (const prefix of ['public/vendor/egret', 'vendor/egret2d', 'vendor/egret3d']) {
    assert.ok(fs.readFileSync(path.join(installed, prefix, file)).equals(bytes), prefix + '/' + file);
  }
  originalNotices.set('vendor/egret/' + file, bytes);
}
const spine = await import(pathToFileURL(path.join(installed, 'server/spine-runtime.mjs')).href);
const spineNotice = spine.spineLicense();
for (const dir of ['public', 'dist']) {
  assert.ok(fs.readFileSync(path.join(installed, dir, spine.SPINE_LICENSE_FILE)).equals(spineNotice));
}
assert.match(resolve('esbuild').transformSync('const n: number = 1', { loader: 'ts' }).code, /const n = 1/);
const checker = await import(pathToFileURL(path.join(installed, 'server/engine-check.mjs')).href);
assert.equal(checker.engineCheckAvailable(), true);
const compiler = path.join(path.dirname(resolve.resolve('typescript/package.json')), 'bin/tsc');
assert.match(execFileSync(process.execPath, [compiler, '--version'], { cwd, encoding: 'utf8' }), /Version /);

const names = ['egret-wing', 'egret-wing-mcp', 'wing-wechat', 'wing-douyin'];
const windows = process.platform === 'win32';
const bin = path.join(cwd, 'node_modules/.bin');
for (const command of names) assert.ok(fs.existsSync(path.join(bin, command + (windows ? '.cmd' : ''))), command);
const profile = fs.mkdtempSync(path.join(cwd, 'wing-home-'));
const env = {
  ...process.env,
  HOME: profile,
  USERPROFILE: profile,
  EGRET_WING_HOME: profile,
  EGRET_WING_ENGINE_OFFLINE: '1',
  PATH: path.dirname(process.execPath) + path.delimiter + process.env.PATH
};
for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'NODE_AUTH_TOKEN', 'NPM_TOKEN', 'NODE_PATH']) delete env[key];
const opts = { cwd, env, windowsHide: true };
function entry(command, args) {
  // Launch the Node child directly on Windows so the verifier always owns its lifetime.
  return windows
    ? [process.execPath, [path.join(installed, manifest.bin[command]), ...args]]
    : [path.join(bin, command), args];
}
const rpc = method => JSON.stringify({ jsonrpc: '2.0', id: method, method, params: {} });
const mcp = spawn(...entry('egret-wing-mcp', []), { ...opts, stdio: ['pipe', 'pipe', 'inherit'] });
const answers = [];
const lines = createInterface({ input: mcp.stdout });
lines.on('line', line => answers.push(JSON.parse(line)));
const mcpClosed = once(mcp, 'close');
const timer = setTimeout(() => mcp.kill(), 30000);
try {
  mcp.stdin.end(rpc('initialize') + '\n' + rpc('tools/list') + '\n');
  assert.equal((await mcpClosed)[0], 0);
  assert.equal(answers.find(row => row.id === 'initialize')?.result.serverInfo.name, 'egret-wing-mcp');
  const tools = answers.find(row => row.id === 'tools/list').result.tools.map(tool => tool.name);
  for (const tool of ['wing_prepare_wechat', 'wing_prepare_douyin']) assert.ok(tools.includes(tool));
} finally {
  clearTimeout(timer);
}

const studio = spawn(...entry('egret-wing', ['--no-open', '--port=0']), {
  ...opts,
  stdio: ['ignore', 'pipe', 'inherit']
});
const closed = once(studio, 'close');
try {
  const url = await new Promise((accept, reject) => {
    let banner = '';
    const timeout = setTimeout(() => reject(Error('Wing CLI startup timed out')), 30000);
    studio.stdout.on('data', chunk => {
      banner += chunk;
      const found = banner.match(/http:\/\/127\.0\.0\.1:\d+/);
      if (found) {
        clearTimeout(timeout);
        accept(found[0]);
      }
    });
    closed.then(([code]) => {
      clearTimeout(timeout);
      reject(Error('Wing CLI exited: ' + code));
    }, reject);
  });
  async function get(route) {
    const response = await fetch(url + route, { signal: AbortSignal.timeout(90000) });
    assert.equal(response.status, 200, route);
    return response;
  }
  const page = await (await get('/')).text();
  assert.match(page, /<div id="root">/);
  const js = page.match(/src="(\/assets\/[^"]+\.js)"/)[1];
  assert.match((await get(js)).headers.get('content-type'), /javascript/);
  assert.equal((await (await get('/api/health')).json()).appVersion, version);
  const { workspace } = await (await get('/api/bootstrap')).json();
  assert.equal(workspace.templates.length, 12);
  const ids = workspace.templates.map(project => project.id).sort();
  assert.equal(new Set(ids).size, 12);
  for (const id of ids) {
    const { geneLab } = await (await get('/api/projects/' + id)).json();
    assert.equal(geneLab.sourceId, id);
    assert.ok(
      geneLab.suggestions.some(item => item.action && item.check && item.tradeoff),
      id
    );
  }
  await verifyInstalledLanguage(installed, url);
  const port = new URL(url).port;
  for (const host of ['wechat', 'douyin']) {
    const command = 'wing-' + host;
    const args = ['--list', '--port=' + port];
    // This also executes npm's generated Windows command file with ordinary fixed CLI arguments.
    const run = windows ? ['cmd.exe', ['/d', '/c', command + '.cmd', ...args]] : entry(command, args);
    const result = await promisify(execFile)(...run, {
      ...opts,
      env: { ...env, PATH: bin + path.delimiter + env.PATH },
      timeout: 60000
    });
    assert.deepEqual(
      JSON.parse(result.stdout)
        .projects.map(p => p.id)
        .sort(),
      ids
    );
    const response = await get('/api/projects/five-lanterns/export/' + host + '-minigame.zip');
    const zip = resolve('fflate').unzipSync(new Uint8Array(await response.arrayBuffer()));
    assert.ok(zip['game.js']?.length && zip['vendor/egret.js']?.length);
    for (const [file, bytes] of originalNotices) assert.ok(bytes.equals(zip[file]), host + '/' + file);
    const project = JSON.parse(new TextDecoder().decode(zip['project.config.json']));
    assert.equal(project.appid, host === 'wechat' ? 'touristappid' : 'testappid');
  }
  console.log(name, version, 'verified installed CLI, MCP, 12 template gene labs, WeChat and Douyin archives');
} finally {
  studio.kill();
  await closed;
}
