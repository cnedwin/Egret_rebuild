// SPDX-License-Identifier: Apache-2.0
// Prebuilt desktop hosts: a release served from 127.0.0.1 the way GitHub
// serves one, and what a PC build takes from it, keeps, reuses and refuses.
// The hosts are stand-in bytes that are never run.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test, { after } from 'node:test';
import { pathToFileURL } from 'node:url';
import { buildMobile } from '../server/mobile-build.mjs';
import { pcDoctor, pcPlatform } from '../server/pc-build.mjs';
import { hostsRoot, hostTarget, keptHost, prebuiltHost, prebuiltPossible } from '../server/pc-host.mjs';
import { bundler } from '../server/rsdk-build.mjs';
import { isolateWingHome } from './wing-home.mjs';

const wing = path.resolve(import.meta.dirname, '..');
const kit = path.resolve(wing, '..');
const home = isolateWingHome();
// The engine stays offline; each case names the releases its build may read.
const offline = process.env.EGRET_WING_ENGINE_OFFLINE;
process.env.EGRET_WING_ENGINE_OFFLINE = '1';
after(() => {
  if (offline === undefined) delete process.env.EGRET_WING_ENGINE_OFFLINE;
  else process.env.EGRET_WING_ENGINE_OFFLINE = offline;
});
const release = await import(pathToFileURL(path.join(kit, 'runtime-sdk/desktop/release.mjs')).href);
const { version, source } = release.hostRelease(kit);
const target = hostTarget();
const skip = !target && 'no prebuilt host target for this system';
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const HOST = Buffer.from('stand-in host, never run\n');
const NOTICES = Buffer.from('Third-party notices\nStatus: complete\n');

/** The files of a release of the kit's host for this system: its manifest, host and notices. */
function releaseFiles({ host = HOST, served = host, digest = source, files } = {}) {
  const names = release.assetNames(target);
  const manifest = {
    schemaVersion: 1,
    version,
    tag: release.releaseTag(version),
    source: { digest, files: 100 },
    commit: 'c'.repeat(40),
    targets: {
      [target]: {
        rust: '1.100.0',
        files: files ?? [
          { role: 'host', name: names.host, bytes: host.length, sha256: sha256(host) },
          { role: 'notices', name: names.notices, bytes: NOTICES.length, sha256: sha256(NOTICES), status: 'complete' }
        ]
      }
    }
  };
  return { [release.MANIFEST]: Buffer.from(JSON.stringify(manifest)), [names.host]: served, [names.notices]: NOTICES };
}

/**
 * Serve `files` as the assets of the release of `tag`, as the GitHub API lists them with their digests; `digests`
 * replaces a digest, or with null leaves it out.
 */
async function serve(t, files, { tag = release.releaseTag(version), digests = {} } = {}) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push(req.url);
    const url = new URL(req.url, 'http://127.0.0.1');
    const base = `http://127.0.0.1:${server.address().port}`;
    if (url.pathname === `/releases/tags/${tag}`) {
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          tag_name: tag,
          draft: false,
          prerelease: true,
          html_url: `${base}/release`,
          assets: Object.entries(files).map(([name, bytes]) => ({
            name,
            size: bytes.length,
            browser_download_url: `${base}/download/${encodeURIComponent(name)}`,
            ...(digests[name] !== null && { digest: digests[name] ?? 'sha256:' + sha256(bytes) })
          }))
        })
      );
      return;
    }
    const name = url.pathname.startsWith('/download/') && decodeURIComponent(url.pathname.slice('/download/'.length));
    if (name && Object.hasOwn(files, name)) {
      res.end(files[name]);
      return;
    }
    res.statusCode = 404;
    res.end('{"message":"Not Found"}');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  return { env: { EGRET_WING_ENGINE_RELEASES: `http://127.0.0.1:${server.address().port}/releases/` }, requests };
}

function wingHome(t) {
  const dir = fs.mkdtempSync(path.join(home, 'hosts-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

/** What is left under the folder of kept hosts: version folders and unfinished work. */
const left = dir => (fs.existsSync(hostsRoot(dir)) ? fs.readdirSync(hostsRoot(dir)).sort() : []);

test('a build takes the host a release names for the kit sources, checks it, keeps it and reuses it', {
  skip
}, async t => {
  const dir = wingHome(t);
  const { env, requests } = await serve(t, releaseFiles());
  const found = await prebuiltHost({ kit, env, home: dir });
  assert.equal(found.from, 'download', found.reason);
  assert.deepEqual(fs.readFileSync(found.host), HOST);
  assert.deepEqual(fs.readFileSync(found.notices), NOTICES);
  assert.equal(path.dirname(found.host), path.join(hostsRoot(dir), version, target));
  assert.equal(path.basename(found.notices), 'egret-desktop-third-party.txt');
  assert.equal(path.basename(found.host), process.platform === 'win32' ? 'egret-desktop.exe' : 'egret-desktop');
  if (process.platform !== 'win32') assert.equal(fs.statSync(found.host).mode & 0o111, 0o111);
  const { record } = found;
  assert.deepEqual(
    [record.version, record.target, record.source, record.tag, record.commit, record.verified],
    [version, target, source, `desktop-host-v${version}`, 'c'.repeat(40), true]
  );
  assert.deepEqual(
    record.files.map(file => [file.role, file.kept, file.sha256]),
    [
      ['host', path.basename(found.host), sha256(HOST)],
      ['notices', 'egret-desktop-third-party.txt', sha256(NOTICES)]
    ]
  );
  assert.deepEqual(left(dir), [version]);
  assert.equal(requests.length, 4);
  // Kept, it is taken again without asking, offline too.
  assert.equal((await prebuiltHost({ kit, env, home: dir })).from, 'kept');
  assert.equal((await prebuiltHost({ kit, env: { EGRET_WING_ENGINE_OFFLINE: '1' }, home: dir })).from, 'kept');
  assert.equal(requests.length, 4);
  // A kept host that changed is not taken: offline there is none, online it is downloaded again.
  fs.appendFileSync(found.host, 'changed');
  assert.equal(keptHost(dir, { version, source, target }), null);
  assert.match((await prebuiltHost({ kit, env: { EGRET_WING_ENGINE_OFFLINE: '1' }, home: dir })).reason, /已设为离线/);
  assert.equal((await prebuiltHost({ kit, env, home: dir })).from, 'download');
  assert.deepEqual(fs.readFileSync(found.host), HOST);
  assert.deepEqual(left(dir), [version]);
});

test('a release built from other sources, or none at all, leaves the build to Cargo', { skip }, async t => {
  const dir = wingHome(t);
  const other = await serve(t, releaseFiles({ digest: 'd'.repeat(64) }));
  assert.match((await prebuiltHost({ kit, env: other.env, home: dir })).reason, /由与本套件不同的源码构建/);
  assert.equal(other.requests.length, 2);
  const none = await serve(t, releaseFiles(), { tag: 'desktop-host-v0.0.1' });
  assert.match(
    (await prebuiltHost({ kit, env: none.env, home: dir })).reason,
    new RegExp(`GitHub 上没有宿主 ${version} 的发布 desktop-host-v${version}`)
  );
  const elsewhere = await serve(t, releaseFiles({ files: [] }));
  assert.match((await prebuiltHost({ kit, env: elsewhere.env, home: dir })).reason, new RegExp(`没有 ${target} 版`));
  assert.deepEqual(left(dir), []);
});

test('files that differ from the release are refused, and nothing is kept', { skip }, async t => {
  const dir = wingHome(t);
  const names = release.assetNames(target);
  const changed = Buffer.from('another host');
  // GitHub's digest of the file served disagrees with the release's record.
  const listed = await serve(t, releaseFiles({ served: changed }));
  assert.match(
    (await prebuiltHost({ kit, env: listed.env, home: dir })).reason,
    new RegExp(`GitHub 给出的 ${names.host} 校验值与发布记录不符`)
  );
  // Without a digest from GitHub, the bytes themselves are checked.
  const unlisted = await serve(t, releaseFiles({ served: changed }), { digests: { [names.host]: null } });
  assert.match(
    (await prebuiltHost({ kit, env: unlisted.env, home: dir })).reason,
    new RegExp(`${names.host} 下载的内容与发布记录的 SHA-256 不符`)
  );
  const manifest = await serve(t, releaseFiles(), { digests: { [release.MANIFEST]: 'sha256:' + 'e'.repeat(64) } });
  assert.match(
    (await prebuiltHost({ kit, env: manifest.env, home: dir })).reason,
    /desktop-host\.json 下载的内容与 GitHub 给出的校验值不符/
  );
  assert.deepEqual(left(dir), []);
});

test('the doctor needs Cargo only when no prebuilt host can be had', { skip }, async t => {
  const dir = wingHome(t);
  const bare = fs.mkdtempSync(path.join(home, 'kit-'));
  t.after(() => fs.rmSync(bare, { recursive: true, force: true }));
  assert.match((await prebuiltHost({ kit: bare, env: {}, home: dir })).reason, /所用 RSDK 还没有预构建宿主/);
  assert.match(
    (await prebuiltHost({ kit, env: { EGRET_WING_ENGINE_OFFLINE: '1' }, home: dir })).reason,
    new RegExp(`已设为离线，本机也没有保存宿主 ${version.replaceAll('.', '\\.')}`)
  );
  assert.equal(prebuiltPossible(bare, {}, dir), false);
  assert.equal(prebuiltPossible(kit, {}, dir), true);
  assert.equal(prebuiltPossible(kit, { EGRET_WING_ENGINE_OFFLINE: '1' }, dir), false);
  const cargo = line => line.includes('cargo 和 rustc');
  const online = pcDoctor('folder', { EGRET_RSDK_ROOT: kit, PATH: '', EGRET_WING_HOME: dir });
  assert.equal(online.host, 'release');
  assert.ok(!online.missing.some(cargo), online.missing.join(' '));
  const offline = pcDoctor('folder', {
    EGRET_RSDK_ROOT: kit,
    PATH: '',
    EGRET_WING_HOME: dir,
    EGRET_WING_ENGINE_OFFLINE: '1'
  });
  // Whether Cargo is found depends on the machine: rustup puts it in the home folder.
  assert.equal(offline.host, 'cargo');
  // A host kept for this system serves an offline build.
  const { env } = await serve(t, releaseFiles());
  assert.equal((await prebuiltHost({ kit, env, home: dir })).from, 'download');
  assert.equal(prebuiltPossible(kit, { EGRET_WING_ENGINE_OFFLINE: '1' }, dir), true);
  assert.equal(
    pcDoctor('folder', { EGRET_RSDK_ROOT: kit, PATH: '', EGRET_WING_HOME: dir, EGRET_WING_ENGINE_OFFLINE: '1' }).host,
    'release'
  );
});

/** A stand-in Windows host: a 64-bit program of the console subsystem with one section, as packaging edits one. */
function windowsHost() {
  const bytes = Buffer.alloc(0x600);
  const optional = 0x98;
  bytes.write('MZ', 0, 'latin1');
  bytes.writeUInt32LE(0x80, 0x3c);
  bytes.write('PE\0\0', 0x80, 'latin1');
  bytes.writeUInt16LE(0x8664, 0x84);
  bytes.writeUInt16LE(1, 0x86);
  bytes.writeUInt16LE(240, 0x94);
  bytes.writeUInt16LE(0x20b, optional);
  bytes.writeUInt32LE(0x1000, optional + 32);
  bytes.writeUInt32LE(0x200, optional + 36);
  bytes.writeUInt32LE(0x2000, optional + 56);
  bytes.writeUInt32LE(0x400, optional + 60);
  bytes.writeUInt16LE(3, optional + 68);
  bytes.writeUInt32LE(16, optional + 108);
  bytes.write('.text', optional + 240, 'latin1');
  bytes.writeUInt32LE(0x200, optional + 248);
  bytes.writeUInt32LE(0x1000, optional + 252);
  bytes.writeUInt32LE(0x200, optional + 256);
  bytes.writeUInt32LE(0x400, optional + 260);
  return bytes;
}

const esbuild = bundler(process.env, kit);
const built = fs.existsSync(path.join(kit, 'packages/engine/dist/index.js'));
test('a PC build given no host packages the one the release names, and needs no Cargo', {
  skip: skip || (!(esbuild && built && pcPlatform()) && 'needs esbuild 0.28.2 and the built workspace')
}, async t => {
  const dir = wingHome(t);
  const games = fs.mkdtempSync(path.join(home, 'game-'));
  t.after(() => fs.rmSync(games, { recursive: true, force: true, maxRetries: 3 }));
  const projectDir = path.join(games, 'catch-the-moon');
  fs.cpSync(path.join(wing, 'tests/fixtures/games/catch-the-moon'), projectDir, { recursive: true });
  const magic = { linux: [0x7f, 0x45, 0x4c, 0x46], macos: [0xcf, 0xfa, 0xed, 0xfe] }[pcPlatform()];
  const host = pcPlatform() === 'windows' ? windowsHost() : Buffer.concat([Buffer.from(magic), Buffer.alloc(64)]);
  const { env } = await serve(t, releaseFiles({ host }));
  const out = path.join(dir, 'pc-package');
  const stages = [];
  const result = await buildMobile(
    {
      projectDir,
      vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
    },
    {
      target: 'pc',
      format: 'folder',
      out,
      env: { ...env, EGRET_RSDK_ROOT: kit, EGRET_RSDK_ESBUILD: esbuild, EGRET_WING_HOME: dir, PATH: '' },
      onStage: stage => stages.push(stage)
    }
  );
  assert.deepEqual(stages, ['scene', 'host', 'package']);
  assert.equal(result.hostSource, 'release');
  assert.deepEqual(result.hostRelease, {
    version,
    target,
    tag: `desktop-host-v${version}`,
    source,
    commit: 'c'.repeat(40)
  });
  assert.equal(result.hostReleaseSkipped, undefined);
  // The package holds the host as released, before packaging edits it, and the release's notices.
  assert.equal(result.package.host.sha256, sha256(host));
  assert.equal(result.package.notices.status, 'complete');
  const data =
    pcPlatform() === 'macos'
      ? path.join(out, result.file, result.file + '.app', 'Contents', 'Resources')
      : path.join(out, result.file);
  assert.deepEqual(fs.readFileSync(path.join(data, 'licenses', 'egret-desktop-third-party.txt')), NOTICES);
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(out, 'wing-build.json'), 'utf8')).hostRelease,
    result.hostRelease
  );
});
