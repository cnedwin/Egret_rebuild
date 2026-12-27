// SPDX-License-Identifier: Apache-2.0
// The prebuilt hosts of a release: the digest of the sources a host is built
// from, a built host staged for its target, the staged targets joined into
// desktop-host.json and SHA256SUMS, and what Wing takes from that manifest.
// The executables are stand-ins of the three systems' formats.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {
  assetNames, hostRelease, hostSource, hostVersion, MANIFEST, mergeHosts, releaseFiles, releaseTag, stageHost, targetOf
} from './release.mjs';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'release.mjs');

/** A 64-bit Windows executable for the processor `machine`, with one section. */
function windowsHost(machine = 0x8664) {
  const bytes = Buffer.alloc(0x600), optional = 0x98;
  bytes.write('MZ', 0, 'latin1');
  bytes.writeUInt32LE(0x80, 0x3c);
  bytes.write('PE\0\0', 0x80, 'latin1');
  bytes.writeUInt16LE(machine, 0x84);
  bytes.writeUInt16LE(1, 0x86);
  bytes.writeUInt16LE(240, 0x94);
  bytes.writeUInt16LE(0x20b, optional);
  bytes.writeUInt32LE(0x1000, optional + 32);
  bytes.writeUInt32LE(0x200, optional + 36);
  bytes.writeUInt32LE(0x2000, optional + 56);
  bytes.writeUInt32LE(0x400, optional + 60);
  bytes.writeUInt16LE(2, optional + 68);
  bytes.writeUInt32LE(16, optional + 108);
  bytes.write('.text', optional + 240, 'latin1');
  bytes.writeUInt32LE(0x200, optional + 248);
  bytes.writeUInt32LE(0x1000, optional + 252);
  bytes.writeUInt32LE(0x200, optional + 256);
  bytes.writeUInt32LE(0x400, optional + 260);
  return bytes;
}

function linuxHost(machine = 62) {
  const bytes = Buffer.alloc(0x40);
  bytes.writeUInt32BE(0x7f454c46, 0);
  bytes.set([2, 1, 1], 4);
  bytes.writeUInt16LE(machine, 18);
  return bytes;
}

function macHost(cpu = 0x0100000c) {
  const bytes = Buffer.alloc(0x40);
  bytes.writeUInt32LE(0xfeedfacf, 0);
  bytes.writeUInt32LE(cpu, 4);
  return bytes;
}

const HOSTS = {'windows-x64': windowsHost, 'linux-x64': linuxHost, 'macos-arm64': macHost};

/** A root holding the two crates the host is built from, with a few sources. */
function sources(root) {
  const host = path.join(root, 'runtime-sdk/desktop/host'), native = path.join(root, 'runtime-sdk/native');
  for (const dir of [path.join(host, 'src/shaders'), path.join(host, '.cargo'), path.join(native, 'src'), path.join(native, 'include')])
    mkdirSync(dir, {recursive: true});
  writeFileSync(path.join(host, '../fixed-step.js'), '// simulation clock\n');
  writeFileSync(path.join(host, 'Cargo.toml'), '[package]\nname = "egret-desktop-host"\nversion = "0.4.2"\nedition = "2021"\n\n[dependencies]\nv8 = "=158.1.0"\n');
  writeFileSync(path.join(host, 'Cargo.lock'), '# lock\n');
  writeFileSync(path.join(host, 'build.rs'), 'fn main() {}\n');
  writeFileSync(path.join(host, '.cargo/config.toml'), '[target.\'cfg(windows)\']\n');
  writeFileSync(path.join(host, 'src/main.rs'), 'fn main() {}\n');
  writeFileSync(path.join(host, 'src/shaders/quad.wgsl'), '// quad\n');
  writeFileSync(path.join(native, 'Cargo.toml'), '[package]\nname = "egret-runtime-native"\nversion = "9.9.9"\n');
  writeFileSync(path.join(native, 'src/lib.rs'), '// lib\n');
  writeFileSync(path.join(native, 'include/egret_runtime.h'), '/* runtime */\n');
  return root;
}

function withRoot(body) {
  const root = mkdtempSync(path.join(tmpdir(), 'egret-host-release-'));
  try {
    return body(root);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}

/** Stage the stand-in host of each target named from the sources under `root` into `out`. */
function stageAll(root, out, targets = Object.keys(HOSTS), commit = 'a'.repeat(40)) {
  const notices = path.join(root, 'notices.txt');
  writeFileSync(notices, 'Third-party notices\nStatus: complete\n');
  return targets.map(target => {
    const host = path.join(root, `host-${target}`);
    writeFileSync(host, HOSTS[target]());
    return stageHost({host, notices, target, out, root, commit, rust: '1.100.0'});
  });
}

test('the digest of the host sources covers both crates and the embedded fixed-step script', () =>
  withRoot(root => {
    sources(root);
    const first = hostSource(root);
    assert.equal(first.files, 10);
    assert.match(first.digest, /^[0-9a-f]{64}$/);
    assert.deepEqual(hostRelease(root), {version: '0.4.2', source: first.digest});
    // Build output, notes and the files file managers leave change nothing.
    mkdirSync(path.join(root, 'runtime-sdk/desktop/host/target/release'), {recursive: true});
    writeFileSync(path.join(root, 'runtime-sdk/desktop/host/target/release/egret-desktop'), 'built');
    writeFileSync(path.join(root, 'runtime-sdk/native/README.md'), 'notes');
    writeFileSync(path.join(root, 'runtime-sdk/desktop/host/src/.DS_Store'), 'view');
    writeFileSync(path.join(root, 'runtime-sdk/desktop/README.md'), 'readme');
    assert.deepEqual(hostSource(root), first);
    // A changed source, header or lock file changes it.
    for (const file of ['runtime-sdk/desktop/fixed-step.js', 'runtime-sdk/desktop/host/src/shaders/quad.wgsl', 'runtime-sdk/native/include/egret_runtime.h',
      'runtime-sdk/desktop/host/Cargo.lock', 'runtime-sdk/desktop/host/.cargo/config.toml']) {
      const before = readFileSync(path.join(root, file));
      writeFileSync(path.join(root, file), Buffer.concat([before, Buffer.from(' ')]));
      assert.notEqual(hostSource(root).digest, first.digest, file);
      writeFileSync(path.join(root, file), before);
    }
    writeFileSync(path.join(root, 'runtime-sdk/native/src/new.rs'), '');
    assert.notEqual(hostSource(root).digest, first.digest);
    if (process.platform !== 'win32') {
      symlinkSync('lib.rs', path.join(root, 'runtime-sdk/native/src/link.rs'));
      assert.throws(() => hostSource(root), /may hold only files and folders, and runtime-sdk\/native\/src\/link\.rs is neither/);
    }
    writeFileSync(path.join(root, 'runtime-sdk/desktop/host/Cargo.toml'), '[package]\nname = "x"\nversion = "0.4"\n');
    assert.throws(() => hostVersion(root), /names no version of three numbers/);
  }));

test('a kit without the embedded clock cannot match a prebuilt host', () =>
  withRoot(root => {
    sources(root);
    const clock = path.join(root, 'runtime-sdk/desktop/fixed-step.js');
    rmSync(clock);
    assert.throws(() => hostRelease(root), /fixed-step[.]js/);
    mkdirSync(clock);
    assert.throws(() => hostRelease(root), /fixed-step[.]js/);
  }));

test('the repository names its host version and sources', () => {
  assert.match(hostVersion(), /^\d+\.\d+\.\d+$/);
  const {digest, files} = hostSource();
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.ok(files > 50, `${files} files`);
  const cli = spawnSync(process.execPath, [script, 'source'], {encoding: 'utf8'});
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), {version: hostVersion(), digest, files});
});

test('targets and file names follow the system and processor', () => {
  assert.equal(targetOf('win32', 'x64'), 'windows-x64');
  assert.equal(targetOf('darwin', 'arm64'), 'macos-arm64');
  assert.equal(targetOf('linux', 'x64'), 'linux-x64');
  assert.equal(targetOf('linux', 'ia32'), null);
  assert.equal(targetOf('freebsd', 'x64'), null);
  assert.deepEqual(assetNames('windows-x64'), {host: 'egret-desktop-windows-x64.exe', notices: 'egret-desktop-third-party-windows-x64.txt'});
  assert.deepEqual(assetNames('macos-arm64'), {host: 'egret-desktop-macos-arm64', notices: 'egret-desktop-third-party-macos-arm64.txt'});
  assert.throws(() => assetNames('windows-x86'), /Not a host target/);
  assert.equal(releaseTag('0.4.2'), 'desktop-host-v0.4.2');
});

test('staged hosts join into a manifest of one version and source, with SHA256SUMS', () =>
  withRoot(root => {
    sources(root);
    const out = path.join(root, 'release');
    const parts = stageAll(root, out);
    assert.deepEqual(parts.map(part => [part.target, part.platform, part.arch, part.version]),
      [['windows-x64', 'windows', 'x64', '0.4.2'], ['linux-x64', 'linux', 'x64', '0.4.2'], ['macos-arm64', 'macos', 'arm64', '0.4.2']]);
    const files = mergeHosts({dir: out, version: '0.4.2'});
    assert.deepEqual(files.slice(0, 2), [MANIFEST, 'SHA256SUMS']);
    assert.deepEqual(files.slice(2).sort(), Object.keys(HOSTS).flatMap(target => Object.values(assetNames(target))).sort());
    const manifest = JSON.parse(readFileSync(path.join(out, MANIFEST), 'utf8'));
    assert.equal(manifest.tag, 'desktop-host-v0.4.2');
    assert.equal(manifest.commit, 'a'.repeat(40));
    assert.deepEqual(manifest.source, hostSource(root));
    assert.deepEqual(Object.keys(manifest.targets), ['linux-x64', 'macos-arm64', 'windows-x64']);
    const sums = readFileSync(path.join(out, 'SHA256SUMS'), 'utf8').trim().split('\n');
    assert.equal(sums.length, 7);
    for (const line of sums) {
      const [, digest, name] = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line);
      const bytes = readFileSync(path.join(out, name));
      assert.equal(digest, createHash('sha256').update(bytes).digest('hex'), name);
    }
    // What Wing takes from it.
    const wanted = {version: '0.4.2', source: manifest.source.digest, target: 'linux-x64'};
    const taken = releaseFiles(manifest, wanted);
    assert.equal(taken.host.name, 'egret-desktop-linux-x64');
    assert.equal(taken.notices.status, 'complete');
    assert.match(releaseFiles(manifest, {...wanted, version: '0.4.3'}).reason, /不是宿主 0\.4\.3 的/);
    assert.match(releaseFiles(manifest, {...wanted, source: 'b'.repeat(64)}).reason, /由与本套件不同的源码构建/);
    assert.match(releaseFiles(manifest, {...wanted, target: 'linux-arm64'}).reason, /没有 linux-arm64 版/);
    const broken = structuredClone(manifest);
    broken.targets['linux-x64'].files[0].sha256 = 'x';
    assert.match(releaseFiles(broken, wanted).reason, /没有给出 egret-desktop-linux-x64 的大小和 SHA-256/);
    assert.match(releaseFiles(null, wanted).reason, /不是宿主/);
    // A release is published once: the manifest is not written over.
    assert.throws(() => mergeHosts({dir: out, version: '0.4.2'}), /EEXIST/);
  }));

test('a host is staged only for its own target, with complete notices, and joined only with its own kind', () =>
  withRoot(root => {
    sources(root);
    const notices = path.join(root, 'notices.txt');
    writeFileSync(notices, 'Status: complete\n');
    const host = path.join(root, 'host');
    const stage = (target, bytes, extra = {}) => {
      writeFileSync(host, bytes);
      return stageHost({host, notices, target, out: path.join(root, `out-${target}`), root, ...extra});
    };
    assert.throws(() => stage('windows-x64', linuxHost()), /is not a windows x64 executable/);
    assert.throws(() => stage('windows-arm64', windowsHost()), /is not a windows arm64 executable/);
    assert.throws(() => stage('macos-x64', macHost()), /is not a macos x64 executable/);
    assert.throws(() => stage('linux-x64', linuxHost(), {commit: 'abc'}), /full SHA-1/);
    writeFileSync(notices, 'Third-party notices\nStatus: incomplete\n');
    assert.throws(() => stage('linux-x64', linuxHost()), /notices of the host are incomplete/);
    writeFileSync(notices, 'Third-party notices\n');
    assert.throws(() => stage('linux-x64', linuxHost()), /notices of the host are without a status/);
    writeFileSync(notices, 'Status: complete\n');
    stage('linux-x64', linuxHost());
    assert.throws(() => stage('linux-x64', linuxHost()), /already holds the host of linux-x64/);

    const out = path.join(root, 'mixed');
    stageAll(root, out, ['windows-x64'], 'a'.repeat(40));
    stageAll(root, out, ['linux-x64'], 'b'.repeat(40));
    assert.throws(() => mergeHosts({dir: out, version: '0.4.2'}), /were built from different sources/);
    const later = path.join(root, 'later');
    stageAll(root, later, ['macos-arm64']);
    assert.throws(() => mergeHosts({dir: later, version: '0.4.3'}), /is version 0\.4\.2, and the release is 0\.4\.3/);
    assert.throws(() => mergeHosts({dir: later, version: 'v0.4.2'}), /Not a release version/);
    writeFileSync(path.join(later, 'egret-desktop-macos-arm64'), macHost(0x01000007));
    assert.throws(() => mergeHosts({dir: later, version: '0.4.2'}), /egret-desktop-macos-arm64 is not the file staged/);
    mkdirSync(path.join(root, 'empty'));
    assert.throws(() => mergeHosts({dir: path.join(root, 'empty'), version: '0.4.2'}), /holds no staged host/);
    assert.deepEqual(readdirSync(path.join(root, 'empty')), []);
  }));
