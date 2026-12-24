// SPDX-License-Identifier: Apache-2.0
// The PC build: what it checks before building, the routes and commands that
// reach it, and, where esbuild 0.28.2 and the built workspace are present, a
// package made with a stand-in host that is never run, with the game's icon.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test, { after } from 'node:test';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';
import { buildMobile, exportMobile, mobileDoctor } from '../server/mobile-build.mjs';
import { mobileCli } from '../server/mobile-cli.mjs';
import { encodePng } from '../server/motionforge/lib/png.mjs';
import { needPcKit, pcDoctor, pcPlatform } from '../server/pc-build.mjs';
import { writeRelease } from '../server/release-kit.mjs';
import { bundler } from '../server/rsdk-build.mjs';
import { isolateWingHome } from './wing-home.mjs';

const kit = path.resolve(ROOT_DIR, '..');
const home = isolateWingHome();
const offline = process.env.EGRET_WING_ENGINE_OFFLINE;
process.env.EGRET_WING_ENGINE_OFFLINE = '1';
after(() => {
  if (offline === undefined) delete process.env.EGRET_WING_ENGINE_OFFLINE;
  else process.env.EGRET_WING_ENGINE_OFFLINE = offline;
});
const id = 'catch-the-moon';
const MAGIC = {
  windows: Buffer.from('MZ\x90\x00', 'latin1'),
  linux: Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  macos: Buffer.from([0xcf, 0xfa, 0xed, 0xfe])
};

/**
 * A stand-in Windows host: the headers of a 64-bit program of the console
 * subsystem with one section, which packaging gives an icon and the windows
 * subsystem.
 */
function windowsHost() {
  const bytes = Buffer.alloc(0x600);
  bytes.write('MZ\x90\x00', 0, 'latin1');
  bytes.writeUInt32LE(0x80, 0x3c);
  bytes.write('PE\0\0', 0x80, 'latin1');
  bytes.writeUInt16LE(0x8664, 0x84);
  bytes.writeUInt16LE(1, 0x86);
  bytes.writeUInt16LE(240, 0x94);
  const optional = 0x98;
  bytes.writeUInt16LE(0x20b, optional);
  bytes.writeUInt32LE(0x1000, optional + 32);
  bytes.writeUInt32LE(0x200, optional + 36);
  bytes.writeUInt32LE(0x2000, optional + 56);
  bytes.writeUInt32LE(0x400, optional + 60);
  bytes.writeUInt16LE(3, optional + 68);
  bytes.writeUInt32LE(16, optional + 108);
  const section = optional + 240;
  bytes.write('.text', section, 'latin1');
  bytes.writeUInt32LE(0x200, section + 8);
  bytes.writeUInt32LE(0x1000, section + 12);
  bytes.writeUInt32LE(0x200, section + 16);
  bytes.writeUInt32LE(0x400, section + 20);
  return bytes;
}

function game(t) {
  const dir = fs.mkdtempSync(path.join(home, 'game-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  fs.cpSync(path.join(ROOT_DIR, 'tests/fixtures/games', id), path.join(dir, id), { recursive: true });
  return path.join(dir, id);
}

const options = projectDir => ({
  projectDir,
  vendorDir: path.join(ROOT_DIR, 'vendor'),
  sdkPath: path.join(ROOT_DIR, 'public/runtime/wing-sdk.mjs')
});

test('the PC doctor names what a build lacks and takes only the folder format', () => {
  assert.throws(() => pcDoctor('apk', {}), /folder/);
  const env = { EGRET_RSDK_ROOT: kit, PATH: '', EGRET_DESKTOP_HOST: 'relative/egret-desktop' };
  const status = pcDoctor('folder', env);
  assert.equal(status.target, 'pc');
  assert.equal(status.platform, pcPlatform());
  assert.equal(status.host, 'prebuilt');
  assert.equal(status.ready, false);
  assert.ok(status.missing.some(line => line.startsWith('EGRET_DESKTOP_HOST')));
  // The mobile doctor and the CLI answer with the same status.
  assert.deepEqual(mobileDoctor('pc', 'folder', env), status);
  const noKit = pcDoctor('folder', { EGRET_RSDK_ROOT: path.join(home, 'no-kit'), PATH: '' });
  assert.ok(noKit.missing.includes(needPcKit));
  const dxc = pcDoctor('folder', { ...env, EGRET_DESKTOP_DXC_DIR: 'dxc' });
  assert.ok(
    dxc.missing.some(line =>
      process.platform === 'win32' ? line.includes('DXC 组件目录') : line.includes('只用于 Windows 包')
    )
  );
});

test('the CLI reaches the PC build and its doctor, and refuses to export a PC project', async t => {
  const env = { EGRET_RSDK_ROOT: kit, PATH: '', EGRET_DESKTOP_HOST: 'relative/egret-desktop' };
  const status = await mobileCli(['doctor', 'pc', '--format', 'folder'], env);
  assert.equal(status.target, 'pc');
  assert.match((await mobileCli(['--help'])).usage, /harmonyos\|pc/);
  const projectDir = game(t);
  await assert.rejects(
    exportMobile(options(projectDir), { target: 'pc', action: 'export', out: path.join(home, 'pc-export'), env }),
    /只能本机构建/
  );
  await assert.rejects(
    buildMobile(options(projectDir), { target: 'pc', format: 'folder', out: path.join(home, 'pc-build'), env }),
    /EGRET_DESKTOP_HOST/
  );
  assert.equal(fs.existsSync(path.join(home, 'pc-build')), false);
});

test('only the desktop workbench reports or starts a PC build', async t => {
  const gamesRoot = fs.mkdtempSync(path.join(home, 'games-'));
  fs.cpSync(path.join(ROOT_DIR, 'tests/fixtures/games', id), path.join(gamesRoot, id), { recursive: true });
  const servers = [];
  t.after(async () => {
    for (const app of servers) await app.close();
    fs.rmSync(gamesRoot, { recursive: true, force: true, maxRetries: 3 });
  });
  const homes = {};
  const open = async desktop => {
    // Each workbench keeps its own home, as each keeps its own preview port.
    const homeDir = (homes[desktop] = fs.mkdtempSync(path.join(home, 'wing-')));
    const app = await createWingServer({
      gamesRoot,
      homeDir,
      port: 0,
      getLanHosts: () => [],
      isDesktopShell: desktop,
      mobileEnv: { EGRET_RSDK_ROOT: kit, PATH: '', EGRET_DESKTOP_HOST: path.join(home, 'no-host') }
    });
    servers.push(app);
    return app.url + '/api/desktop/mobile/' + id + '/pc/folder';
  };
  const browser = await open(false);
  assert.equal((await fetch(browser)).status, 403);
  const endpoint = await open(true);
  const status = await (await fetch(endpoint)).json();
  assert.equal(status.target, 'pc');
  assert.equal(status.ready, false);
  assert.equal(status.busy, false);
  const origin = new URL(endpoint).origin;
  assert.equal((await fetch(endpoint, { method: 'POST', headers: { origin } })).status, 403);
  const refused = await fetch(endpoint, { method: 'POST', headers: { origin, 'X-Wing-Mobile': 'build' } });
  assert.equal(refused.status, 400);
  assert.match((await refused.json()).error, /EGRET_DESKTOP_HOST/);
  assert.equal(fs.existsSync(path.join(homes[true], 'packages')), false);
});

const esbuild = bundler(process.env, kit);
const built = fs.existsSync(path.join(kit, 'packages/engine/dist/index.js'));
test('a PC build packages the game with the host it is given', {
  skip: !(esbuild && built && pcPlatform()) && 'needs esbuild 0.28.2 and the built workspace'
}, async t => {
  const projectDir = game(t);
  // A drawn icon of 128 pixels, a disc with transparent corners.
  const disc = new Uint8Array(128 * 128 * 4);
  for (let at = 0; at < disc.length; at += 4) {
    const x = (at / 4) % 128;
    const y = Math.floor(at / 4 / 128);
    disc.set([240, 200, 60, (x - 63.5) ** 2 + (y - 63.5) ** 2 < 64 ** 2 ? 255 : 0], at);
  }
  fs.writeFileSync(path.join(projectDir, 'assets', 'icon.png'), encodePng({ width: 128, height: 128, data: disc }));
  writeRelease(projectDir, { pc: { post: false } });
  const hostDir = fs.mkdtempSync(path.join(home, 'host-'));
  t.after(() => fs.rmSync(hostDir, { recursive: true, force: true }));
  const host = path.join(hostDir, process.platform === 'win32' ? 'egret-desktop.exe' : 'egret-desktop');
  fs.writeFileSync(
    host,
    pcPlatform() === 'windows' ? windowsHost() : Buffer.concat([MAGIC[pcPlatform()], Buffer.alloc(64)])
  );
  fs.writeFileSync(path.join(hostDir, 'egret-desktop-third-party.txt'), 'Notices\n\nTarget: t\nStatus: complete\n');
  const out = path.join(home, 'pc-package');
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const stages = [];
  const env = { EGRET_RSDK_ROOT: kit, EGRET_RSDK_ESBUILD: esbuild, EGRET_DESKTOP_HOST: host, PATH: '' };
  const result = await buildMobile(options(projectDir), {
    target: 'pc',
    format: 'folder',
    out,
    env,
    onStage: stage => stages.push(stage)
  });
  assert.deepEqual(stages, ['scene', 'package']);
  assert.equal(result.target, 'pc');
  assert.equal(result.platform, pcPlatform());
  assert.equal(result.hostSource, 'prebuilt');
  assert.deepEqual(result.package.notices, {
    file: 'licenses/egret-desktop-third-party.txt',
    complete: true,
    status: 'complete'
  });
  const { out: _out, ...info } = result;
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(out, 'wing-build.json'), 'utf8')),
    JSON.parse(JSON.stringify(info))
  );
  const root = path.join(out, result.file);
  assert.ok(fs.existsSync(path.join(out, result.executable)));
  const data = pcPlatform() === 'macos' ? path.join(root, result.file + '.app', 'Contents', 'Resources') : root;
  const scene = JSON.parse(fs.readFileSync(path.join(data, 'scene', 'desktop-scene.json'), 'utf8'));
  assert.equal(scene.id, result.appId);
  assert.equal(scene.title, result.name);
  assert.ok(fs.statSync(path.join(data, 'scene', 'scene.js')).size > 1000);
  // The game asks for the look of the page.
  assert.equal(scene.post, false);
  assert.equal(result.postSkipped, undefined);
  // The drawn icon is the package's: the window's on every system, and the bundle's or the executable's.
  assert.equal(scene.icon, 'desktop-icon.png');
  assert.equal(result.package.icon.edge, 128);
  assert.equal(result.iconSkipped, undefined);
  if (pcPlatform() === 'macos')
    assert.ok(fs.existsSync(path.join(root, result.file + '.app', 'Contents', 'Resources', 'AppIcon.icns')));
  if (pcPlatform() === 'windows') {
    assert.deepEqual(result.package.icon.executable, [16, 20, 24, 32, 40, 48, 64, 256]);
    assert.equal(result.package.executableFile.subsystem, 'windows');
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'egret-package.json'), 'utf8')), result.package);
  await assert.rejects(buildMobile(options(projectDir), { target: 'pc', format: 'folder', out, env }), /已存在/);
});
