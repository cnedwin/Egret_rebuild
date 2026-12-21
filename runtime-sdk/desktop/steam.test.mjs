// SPDX-License-Identifier: Apache-2.0
// What staging a game for Steam makes of the packages package.mjs makes: the
// content of each depot, the app build script steamcmd runs and the record of
// the build; which packages it refuses; and how it reads executables and runs
// steamcmd. The executables are stand-ins of the three systems' formats.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {
  chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync,
  writeFileSync
} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {fileURLToPath} from 'node:url';
import {packageGame} from './package.mjs';
import {importsOf, isSigned} from './pe.mjs';
import {
  appBuildScript, architecturesOf, cloudSettings, elfNeeds, readPackage, stageForSteam, steamcmdArguments, steamId, upload
} from './steam.mjs';

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'steam.mjs');
const ARM64 = 0x0100000c, X64 = 0x01000007;

/**
 * A 64-bit Windows executable with a code section and a data section, whose
 * import directory names `imports` and whose delay-load directory names
 * `delayed`, each [name, attributes].
 */
function windowsHost(imports = ['KERNEL32.dll', 'VCRUNTIME140.dll'], delayed = []) {
  const bytes = Buffer.alloc(0x800), optional = 0x98, directories = optional + 112, table = optional + 240;
  bytes.write('MZ', 0, 'latin1');
  bytes.writeUInt32LE(0x80, 0x3c);
  bytes.write('PE\0\0', 0x80, 'latin1');
  bytes.writeUInt16LE(0x8664, 0x84);
  bytes.writeUInt16LE(2, 0x86);
  bytes.writeUInt16LE(240, 0x94);
  bytes.writeUInt16LE(0x22, 0x96);
  bytes.writeUInt16LE(0x20b, optional);
  bytes.writeUInt32LE(0x1000, optional + 32);
  bytes.writeUInt32LE(0x200, optional + 36);
  bytes.writeUInt32LE(0x3000, optional + 56);
  bytes.writeUInt32LE(0x400, optional + 60);
  bytes.writeUInt16LE(3, optional + 68);
  bytes.writeUInt32LE(16, optional + 108);
  [['.text', 0x1000, 0x400], ['.rdata', 0x2000, 0x600]].forEach(([name, address, raw], index) => {
    const at = table + index * 40;
    bytes.write(name, at, 'latin1');
    bytes.writeUInt32LE(0x200, at + 8);
    bytes.writeUInt32LE(address, at + 12);
    bytes.writeUInt32LE(0x200, at + 16);
    bytes.writeUInt32LE(raw, at + 20);
  });
  // The data section is at relative address 0x2000 and file offset 0x600.
  const list = (entries, at, size, nameAt, index) => {
    if (!entries.length) return;
    bytes.writeUInt32LE(0x2000 + at - 0x600, directories + index * 8);
    bytes.writeUInt32LE(size * (entries.length + 1), directories + index * 8 + 4);
    let name = at + size * (entries.length + 1);
    entries.forEach(([library, attributes], entry) => {
      if (attributes !== undefined) bytes.writeUInt32LE(attributes, at + size * entry);
      bytes.writeUInt32LE(0x2000 + name - 0x600, at + size * entry + nameAt);
      bytes.write(`${library}\0`, name, 'latin1');
      name += library.length + 1;
    });
  };
  list(imports.map(name => [name]), 0x600, 20, 12, 1);
  list(delayed, 0x700, 32, 4, 13);
  return bytes;
}

/** A Mach-O file for the processors given: thin for one, universal for more. */
function macHost(cpus = [ARM64]) {
  const bytes = Buffer.alloc(0x100);
  if (cpus.length === 1) {
    bytes.writeUInt32LE(0xfeedfacf, 0);
    bytes.writeUInt32LE(cpus[0], 4);
  } else {
    bytes.writeUInt32BE(0xcafebabe, 0);
    bytes.writeUInt32BE(cpus.length, 4);
    cpus.forEach((cpu, index) => bytes.writeUInt32BE(cpu, 8 + index * 20));
  }
  return bytes;
}

/**
 * A 64-bit x86-64 ELF executable whose dynamic section needs libc, libasound
 * and libm, and whose version needs ask for glibc 2.2.5, 2.34 and 2.17 and for
 * ALSA 0.9.
 */
function linuxHost() {
  const bytes = Buffer.alloc(0x500);
  bytes.writeUInt32BE(0x7f454c46, 0);
  bytes.set([2, 1, 1], 4);
  bytes.writeUInt16LE(3, 0x10);
  bytes.writeUInt16LE(62, 0x12);
  bytes.writeUInt32LE(1, 0x14);
  bytes.writeBigUInt64LE(0x400n, 0x28);
  bytes.writeUInt16LE(64, 0x34);
  bytes.writeUInt16LE(64, 0x3a);
  bytes.writeUInt16LE(4, 0x3c);
  const at = {};
  let size = 0;
  for (const name of ['', 'libc.so.6', 'libasound.so.2', 'libm.so.6', 'GLIBC_2.2.5', 'GLIBC_2.34', 'GLIBC_2.17', 'ALSA_0.9']) {
    at[name] = size;
    bytes.write(`${name}\0`, 0x100 + size, 'latin1');
    size += name.length + 1;
  }
  ['libc.so.6', 'libasound.so.2', 'libm.so.6'].forEach((name, index) => {
    bytes.writeBigUInt64LE(1n, 0x200 + index * 16);
    bytes.writeBigUInt64LE(BigInt(at[name]), 0x200 + index * 16 + 8);
  });
  const need = (where, file, versions, next) => {
    bytes.writeUInt16LE(1, where);
    bytes.writeUInt16LE(versions.length, where + 2);
    bytes.writeUInt32LE(at[file], where + 4);
    bytes.writeUInt32LE(16, where + 8);
    bytes.writeUInt32LE(next, where + 12);
    versions.forEach((version, index) => {
      bytes.writeUInt32LE(at[version], where + 16 + index * 16 + 8);
      bytes.writeUInt32LE(index < versions.length - 1 ? 16 : 0, where + 16 + index * 16 + 12);
    });
  };
  need(0x300, 'libc.so.6', ['GLIBC_2.2.5', 'GLIBC_2.34', 'GLIBC_2.17'], 64);
  need(0x340, 'libasound.so.2', ['ALSA_0.9'], 0);
  [[1, 3, 0x100, size], [2, 6, 0x200, 64, 1], [3, 0x6ffffffe, 0x300, 0x60, 1, 2]].forEach(
    ([index, type, offset, length, link = 0, info = 0]) => {
      const where = 0x400 + index * 64;
      bytes.writeUInt32LE(type, where + 4);
      bytes.writeBigUInt64LE(BigInt(offset), where + 0x18);
      bytes.writeBigUInt64LE(BigInt(length), where + 0x20);
      bytes.writeUInt32LE(link, where + 0x28);
      bytes.writeUInt32LE(info, where + 0x2c);
    });
  return bytes;
}

const HOSTS = {windows: windowsHost, macos: macHost, linux: linuxHost};

/**
 * Packages of one game in `root`, one for each platform named, as
 * package.mjs makes them, with notices of the status given.
 */
function packages(root, {platforms = ['windows', 'macos', 'linux'], id = 'com.example.kite', version = '1.2.0',
  notices = 'complete', suffix = ''} = {}) {
  const scene = path.join(root, `scene${suffix}`);
  mkdirSync(path.join(scene, 'assets'), {recursive: true});
  writeFileSync(path.join(scene, 'desktop-scene.json'), JSON.stringify({...(id && {id}), title: 'Kite'}));
  writeFileSync(path.join(scene, 'scene.js'), 'globalThis.kite = 1;\n');
  writeFileSync(path.join(scene, 'assets', 'sky.txt'), 'blue\n');
  const noticesFile = notices && path.join(root, `notices${suffix}.txt`);
  if (noticesFile) writeFileSync(noticesFile, `Third-party notices\nStatus: ${notices}\n`);
  const made = {};
  for (const platform of platforms) {
    const host = path.join(root, `host-${platform}${suffix}`);
    writeFileSync(host, HOSTS[platform]());
    made[platform] = path.join(root, `Kite-${platform}${suffix}`);
    packageGame({scene, host, out: made[platform], name: 'Kite', notices: noticesFile, version, platform});
  }
  return made;
}

/** Every file under `dir`, by its path relative to it with forward slashes, sorted. */
function list(dir, prefix = '') {
  return readdirSync(dir, {withFileTypes: true}).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap(entry => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? list(path.join(dir, entry.name), relative) : [relative];
  });
}

function withRoot(body) {
  const root = mkdtempSync(path.join(tmpdir(), 'egret-steam-'));
  try {
    return body(root);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}

test('each package becomes the content of its depot, with the script steamcmd runs and a record of the build', () =>
  withRoot(root => {
    const made = packages(root);
    writeFileSync(path.join(made.windows, '.DS_Store'), 'view settings');
    writeFileSync(path.join(made.linux, 'README.txt'), 'notes');
    if (process.platform !== 'win32') chmodSync(path.join(made.linux, 'Kite'), 0o644);
    const out = path.join(root, 'kite-steam');
    const record = stageForSteam({app: 1000, out, depots: [{depot: 1001, folder: made.windows},
      {depot: '1002', folder: made.macos}, {depot: 1003, folder: made.linux}]});
    assert.deepEqual(readdirSync(out).sort(), ['content', 'output', 'scripts', 'steam-build.json']);
    assert.deepEqual(readdirSync(path.join(out, 'output')), []);
    assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'steam-build.json'), 'utf8')), record);
    assert.equal(record.script, 'scripts/app_build_1000.vdf');
    assert.equal(readFileSync(path.join(out, record.script), 'utf8'), appBuildScript({app: '1000', desc: record.desc,
      preview: false, branch: null, depots: ['1001', '1002', '1003'], system: process.platform}));
    assert.equal(record.desc, 'Kite 1.2.0 (windows, macos, linux)');
    assert.deepEqual(record.game, {id: 'com.example.kite', name: 'Kite', title: 'Kite', version: '1.2.0'});
    assert.deepEqual(record.cloud, cloudSettings('com.example.kite'));
    assert.deepEqual(record.depots.map(depot => [depot.depot, depot.platform, depot.launch, depot.content]),
      [['1001', 'windows', 'Kite.exe', 'content/1001'], ['1002', 'macos', 'Kite.app', 'content/1002'],
        ['1003', 'linux', 'Kite', 'content/1003']]);
    // A depot holds its package as it is, without the files a file manager leaves.
    for (const depot of record.depots) {
      const from = made[depot.platform], into = path.join(out, depot.content);
      assert.deepEqual(list(into), list(from).filter(file => !file.endsWith('.DS_Store')));
      for (const file of list(into)) assert.deepEqual(readFileSync(path.join(into, file)), readFileSync(path.join(from, file)));
      assert.equal(depot.files, list(into).length);
      assert.equal(depot.bytes, list(into).reduce((sum, file) => sum + statSync(path.join(into, file)).size, 0));
      assert.equal(depot.package.notices, 'complete');
      assert.equal(depot.package.signedAfterPackaging, false);
    }
    const [windows, mac, linux] = record.depots;
    assert.deepEqual(windows.skippedFiles, ['.DS_Store']);
    assert.deepEqual(windows.architectures, ['x64']);
    assert.equal(windows.subsystem, 'windows');
    assert.deepEqual(windows.imports, ['KERNEL32.dll', 'VCRUNTIME140.dll']);
    assert.deepEqual(windows.visualCppRuntime, ['VCRUNTIME140.dll']);
    assert.match(windows.notes.join('\n'), /needs the Visual C\+\+ runtime \(VCRUNTIME140\.dll\)/);
    assert.deepEqual(mac.architectures, ['arm64']);
    assert.equal(mac.bundleSigned, false);
    assert.match(mac.notes.join('\n'), /Only Macs with Apple silicon/);
    assert.equal(linux.glibc, '2.34');
    assert.deepEqual(linux.libraries, ['libc.so.6', 'libasound.so.2', 'libm.so.6']);
    assert.deepEqual(linux.extraFiles, ['README.txt']);
    assert.match(linux.notes.join('\n'), /glibc 2\.34 or later[\s\S]*packaging did not make go into the depot too: README\.txt/);
    if (process.platform !== 'win32') {
      // The executables run, even where the package's copy lost its executable bit.
      assert.equal(statSync(path.join(out, 'content/1003/Kite')).mode & 0o777, 0o755);
      assert.equal(statSync(path.join(out, 'content/1002/Kite.app/Contents/MacOS/Kite')).mode & 0o777, 0o755);
      assert.equal(statSync(path.join(out, 'content/1003/egret-package.json')).mode & 0o111, 0);
    }
  }));

test('the build script maps each depot folder to the root of the install folder, as the Steamworks samples write it', () => {
  assert.equal(appBuildScript({app: '1000', desc: 'Kite 1.2.0', preview: false, branch: null, depots: ['1001'],
    system: 'linux'}), [
    '"AppBuild"', '{', '\t"AppID" "1000"', '\t"Desc" "Kite 1.2.0"', '\t"ContentRoot" "../content/"',
    '\t"BuildOutput" "../output/"', '\t"Depots"', '\t{', '\t\t"1001"', '\t\t{', '\t\t\t"FileMapping"', '\t\t\t{',
    '\t\t\t\t"LocalPath" "1001/*"', '\t\t\t\t"DepotPath" "."', '\t\t\t\t"Recursive" "1"', '\t\t\t}', '\t\t}', '\t}', '}', ''
  ].join('\n'));
  const windows = appBuildScript({app: '1000', desc: 'Kite', preview: true, branch: null, depots: ['1001', '1003'],
    system: 'win32'});
  assert.match(windows, /\t"ContentRoot" "\.\.\\content\\"\n\t"BuildOutput" "\.\.\\output\\"\n\t"Preview" "1"\n/);
  assert.match(windows, /"LocalPath" "1001\\\*"[\s\S]*"LocalPath" "1003\\\*"/);
  assert.match(appBuildScript({app: '7', desc: 'Kite', preview: false, branch: 'beta', depots: ['8'], system: 'darwin'}),
    /\t"BuildOutput" "\.\.\/output\/"\n\t"SetLive" "beta"\n\t"Depots"/);
});

test('a signature added after packaging is taken, and any other change to a package is refused', () =>
  withRoot(root => {
    const made = packages(root);
    const stage = (name, folder, platformDepot = '1001') =>
      stageForSteam({app: 1000, out: path.join(root, name), depots: [{depot: platformDepot, folder}]});
    // Windows: a certificate table after the image, as a signing tool appends it.
    const exe = path.join(made.windows, 'Kite.exe');
    const unsigned = readFileSync(exe);
    const signed = Buffer.concat([unsigned, Buffer.alloc(16, 0x30)]);
    signed.writeUInt32LE(unsigned.length, 0x98 + 112 + 4 * 8);
    signed.writeUInt32LE(16, 0x98 + 112 + 4 * 8 + 4);
    assert.equal(isSigned(signed), true);
    writeFileSync(exe, signed);
    assert.equal(stage('signed-windows', made.windows).depots[0].package.signedAfterPackaging, true);
    const changed = Buffer.from(unsigned);
    changed[0x500] ^= 1;
    writeFileSync(exe, changed);
    assert.throws(() => stage('changed-windows', made.windows),
      /The windows package of Kite has an executable that changed after packaging and carries no signature/);
    // macOS: codesign seals the bundle in _CodeSignature, and stapling adds Contents/CodeResources.
    const bundle = path.join(made.macos, 'Kite.app', 'Contents');
    writeFileSync(path.join(bundle, 'MacOS', 'Kite'), Buffer.concat([macHost(), Buffer.from('signature')]));
    assert.throws(() => stage('changed-macos', made.macos), /macos package of Kite has an executable that changed/);
    mkdirSync(path.join(bundle, '_CodeSignature'));
    writeFileSync(path.join(bundle, '_CodeSignature', 'CodeResources'), 'seal');
    writeFileSync(path.join(bundle, 'CodeResources'), 'ticket');
    const mac = stage('signed-macos', made.macos).depots[0];
    assert.equal(mac.package.signedAfterPackaging, true);
    assert.equal(mac.bundleSigned, true);
    assert.deepEqual(mac.extraFiles, []);
    // The scene.
    writeFileSync(path.join(made.linux, 'scene', 'assets', 'sky.txt'), 'grey\n');
    assert.throws(() => stage('changed-scene', made.linux), /linux package of Kite has a scene that changed after packaging/);
    // Notices that are incomplete or missing, and a package without an identifier.
    const incomplete = packages(root, {platforms: ['linux'], notices: 'incomplete', suffix: '-a'});
    assert.throws(() => stage('incomplete', incomplete.linux), /must carry complete third-party notices, and its notices are incomplete/);
    const none = packages(root, {platforms: ['linux'], notices: null, suffix: '-b'});
    assert.throws(() => stage('no-notices', none.linux), /notices are missing/);
    const anonymous = packages(root, {platforms: ['linux'], id: null, suffix: '-c'});
    assert.throws(() => stage('no-id', anonymous.linux), /has no identifier: prepare its scene with --id/);
    if (process.platform !== 'win32') {
      const linked = packages(root, {platforms: ['linux'], suffix: '-d'});
      symlinkSync('egret-package.json', path.join(linked.linux, 'link.json'));
      assert.throws(() => stage('linked', linked.linux), /may hold only files and folders, and link\.json is neither/);
    }
    assert.deepEqual(readdirSync(root).filter(name => name.startsWith('.egret-steam-') ||
      /^(changed|incomplete|no-|linked)/.test(name)), []);
  }));

test('a build refuses IDs, branches and descriptions that Steamworks would not take, and leaves nothing behind', () =>
  withRoot(root => {
    const made = packages(root);
    for (const id of ['0', '01', 'abc', '4294967296', '-1', '1.5', ''])
      assert.throws(() => steamId(id, 'app'), /The app ID must be a number from 1 to 4294967295/);
    assert.equal(steamId(4294967295, 'depot'), '4294967295');
    const out = path.join(root, 'build');
    const refuse = (options, pattern) => assert.throws(() => stageForSteam({app: 1000, out,
      depots: [{depot: 1001, folder: made.windows}], ...options}), pattern);
    refuse({depots: []}, /Give each depot/);
    refuse({depots: [{depot: 1000, folder: made.windows}]}, /Depot 1000 has the ID of the app/);
    refuse({depots: [{depot: 1001, folder: made.windows}, {depot: 1001, folder: made.linux}]}, /Depot 1001 is given twice/);
    refuse({depots: [{depot: 1001, folder: made.linux}, {depot: 1002, folder: path.join(made.linux, '.')}]},
      /One package is given to two depots/);
    const again = packages(root, {platforms: ['linux'], suffix: '-again'});
    refuse({depots: [{depot: 1001, folder: made.linux}, {depot: 1002, folder: again.linux}]},
      /Two depots ship linux packages/);
    const later = packages(root, {platforms: ['linux'], version: '1.3.0', suffix: '-later'});
    refuse({depots: [{depot: 1001, folder: made.windows}, {depot: 1002, folder: later.linux}]},
      /one game and version: the linux package is com\.example\.kite 1\.3\.0, the windows package com\.example\.kite 1\.2\.0/);
    for (const branch of ['default', 'Public', 'beta test', 'a"b', ''])
      refuse({branch}, /SetLive takes a beta branch/);
    refuse({branch: 'beta', preview: true}, /A preview build uploads nothing/);
    refuse({desc: 'Kite "final"'}, /The description must be 1 to 200 characters without quotes/);
    refuse({desc: 'C:\\Kite'}, /without quotes, backslashes/);
    refuse({depots: [{depot: 1001, folder: root}]}, /holds no egret-package\.json/);
    mkdirSync(out);
    refuse({}, /The destination of the build already exists/);
    assert.deepEqual(readdirSync(out), []);
    assert.deepEqual(readdirSync(root).filter(name => name.startsWith('.egret-steam-')), []);
  }));

test('the folder Wing writes leads to the package in it', () =>
  withRoot(root => {
    const made = packages(root, {platforms: ['linux']});
    const wing = path.join(root, 'pc-42');
    mkdirSync(wing);
    cpSync(made.linux, path.join(wing, 'Kite'), {recursive: true});
    writeFileSync(path.join(wing, 'wing-build.json'), JSON.stringify({file: 'Kite', executable: 'Kite/Kite'}));
    assert.equal(readPackage(wing).dir, path.join(wing, 'Kite'));
    assert.equal(readPackage(wing).launch, 'Kite');
  }));

test('executables tell their libraries and processors', () => {
  assert.deepEqual(importsOf(windowsHost(['KERNEL32.dll'], [['dbghelp.dll', 1], ['legacy.dll', 0]])),
    ['KERNEL32.dll', 'dbghelp.dll']);
  assert.deepEqual(importsOf(windowsHost([])), []);
  const outside = windowsHost(['KERNEL32.dll']);
  outside.writeUInt32LE(0x9000, 0x98 + 112 + 8);
  assert.throws(() => importsOf(outside), /The imports of the executable cannot be read/);
  assert.deepEqual(elfNeeds(linuxHost()), {libraries: ['libc.so.6', 'libasound.so.2', 'libm.so.6'], glibc: '2.34'});
  assert.equal(elfNeeds(macHost()), null);
  assert.equal(elfNeeds(linuxHost().subarray(0, 0x480)), null);
  assert.deepEqual(architecturesOf('macos', macHost([X64, ARM64])), ['x64', 'arm64']);
  assert.deepEqual(architecturesOf('macos', macHost([X64])), ['x64']);
  assert.deepEqual(architecturesOf('linux', linuxHost()), ['x64']);
  assert.deepEqual(architecturesOf('windows', windowsHost()), ['x64']);
});

test('steamcmd is given the account name and the build script, and asks for the rest itself', () => {
  const calls = [];
  const status = upload({steamcmd: 'steamcmd-here', account: 'build_bot', script: 'scripts/app_build_1000.vdf',
    cwd: 'scripts', spawn: (command, args, options) => calls.push({command, args, options}) && {status: 3}});
  assert.equal(status, 3);
  assert.deepEqual(calls, [{command: 'steamcmd-here', args: ['+login', 'build_bot', '+run_app_build',
    'scripts/app_build_1000.vdf', '+quit'], options: {stdio: 'inherit', cwd: 'scripts'}}]);
  for (const account of ['ab', 'build bot', 'bot;rm', 'x'.repeat(65)])
    assert.throws(() => steamcmdArguments(account, 'a.vdf'), /A Steam account name is 3 to 64 letters, digits and underscores/);
  assert.throws(() => upload({account: 'build_bot', script: 'a.vdf', spawn: () => ({error: Error('spawn ENOENT')})}),
    /steamcmd could not be started \(spawn ENOENT\): give its path with --steamcmd/);
});

test('the command line stages a build, and checks the account before it stages anything', () =>
  withRoot(root => {
    const made = packages(root, {platforms: ['linux']});
    const out = path.join(root, 'cli');
    const run = args => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'});
    const json = run(['--app', '1000', '--depot', `1003=${made.linux}`, '--out', out, '--branch', 'beta', '--json']);
    assert.equal(json.status, 0, json.stderr);
    const record = JSON.parse(json.stdout);
    assert.equal(record.branch, 'beta');
    assert.deepEqual(record, JSON.parse(readFileSync(path.join(out, 'steam-build.json'), 'utf8')));
    const guide = run(['--app', '1000', '--depot', `1003=${made.linux}`, '--out', path.join(root, 'guide')]);
    assert.equal(guide.status, 0, guide.stderr);
    assert.match(guide.stdout, /Depot 1003: linux x64, \d+ files, [\d.]+ MB; launch option Kite/);
    assert.match(guide.stdout, /root WinAppDataRoaming, subdirectory Egret\/com\.example\.kite\/saves, pattern \*, recursive/);
    assert.match(guide.stdout, /steamcmd \+login <account> \+run_app_build ".+app_build_1000\.vdf" \+quit/);
    const login = run(['--app', '1000', '--depot', `1003=${made.linux}`, '--out', path.join(root, 'login'), '--upload',
      '--login', 'build bot']);
    assert.notEqual(login.status, 0);
    assert.match(login.stderr, /A Steam account name is 3 to 64 letters/);
    assert.equal(existsSync(path.join(root, 'login')), false);
    const missing = run(['--app', '1000', '--depot', `1003=${made.linux}`, '--out', path.join(root, 'upload'), '--upload']);
    assert.match(missing.stderr, /--upload needs --login/);
    assert.match(run(['--app', '1000', '--depot', made.linux, '--out', path.join(root, 'bare')]).stderr,
      /Give each depot as <depot ID>=<package folder>/);
  }));
