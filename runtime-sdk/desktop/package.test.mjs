// SPDX-License-Identifier: Apache-2.0
// What package.mjs puts in a player's folder and refuses, and what
// notices.mjs lists, on synthetic hosts, scenes and packages.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {checkName, infoPlist, moveFolder, noticesStatus, packageGame, platformOf} from './package.mjs';
import {linkedPackages, MIT_TEXT, offers, renderNotices} from './notices.mjs';

const MAGIC = {
  windows: Buffer.from('MZ\x90\x00', 'latin1'),
  linux: Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  macos: Buffer.from([0xcf, 0xfa, 0xed, 0xfe])
};

function fixture(t, {platform = 'linux', id = 'com.example.kite', title = 'Kite 风筝'} = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'egret-package-test-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const scene = path.join(dir, 'scene');
  mkdirSync(path.join(scene, 'assets'), {recursive: true});
  writeFileSync(path.join(scene, 'scene.js'), 'globalThis.started = true;\n');
  writeFileSync(path.join(scene, 'assets', 'a.png'), Buffer.alloc(32, 1));
  writeFileSync(path.join(scene, 'desktop-scene.json'),
    JSON.stringify({schemaVersion: 1, ...(id && {id}), ...(title && {title})}) + '\n');
  const host = path.join(dir, 'egret-desktop');
  writeFileSync(host, Buffer.concat([MAGIC[platform], Buffer.alloc(64)]));
  return {dir, scene, host};
}

test('an executable says which system it was built for by its first bytes', () => {
  assert.equal(platformOf(MAGIC.windows), 'windows');
  assert.equal(platformOf(MAGIC.linux), 'linux');
  assert.equal(platformOf(MAGIC.macos), 'macos');
  assert.equal(platformOf(Buffer.from([0xca, 0xfe, 0xba, 0xbe])), 'macos');
  assert.equal(platformOf(Buffer.from('#!/b')), null);
  assert.equal(platformOf(Buffer.from('MZ')), null);
});

test("a game's file name is one every system allows", () => {
  for (const name of ['Kitewake', '风筝 Kite', 'Kite-2_final']) assert.equal(checkName(name), name);
  for (const name of ['', 'a/b', 'a\\b', 'a:b', 'CON', 'nul.txt', ' Kite', 'Kite.', 'x'.repeat(65), 'a\nb'])
    assert.throws(() => checkName(name), /file name/, JSON.stringify(name));
});

test('a Linux or Windows package puts the host under the game name beside its scene and notices', t => {
  const {dir, scene, host} = fixture(t);
  const notices = path.join(dir, 'notices.txt');
  writeFileSync(notices, 'Third-party notices\n\nTarget: x\nStatus: complete\n');
  const out = path.join(dir, 'out', 'Kite');
  const record = packageGame({scene, host, out, name: 'Kite', notices, version: '1.2.3'});
  assert.equal(record.platform, 'linux');
  assert.equal(record.executable, 'Kite');
  assert.equal(record.id, 'com.example.kite');
  assert.equal(record.title, 'Kite 风筝');
  assert.deepEqual(record.notices, {file: 'licenses/egret-desktop-third-party.txt', complete: true, status: 'complete'});
  assert.equal(record.scene.files, 3);
  // Windows keeps no execute bits; the host of a Linux package is executable elsewhere.
  if (process.platform !== 'win32') assert.equal(statSync(path.join(out, 'Kite')).mode & 0o111, 0o111);
  assert.equal(readFileSync(path.join(out, 'scene', 'scene.js'), 'utf8'), 'globalThis.started = true;\n');
  assert.deepEqual(JSON.parse(readFileSync(path.join(out, 'egret-package.json'), 'utf8')), record);
  // The destination is never reused, and nothing is left beside it.
  assert.throws(() => packageGame({scene, host, out, name: 'Kite'}), /already exists/);
  assert.deepEqual(readdirSync(path.dirname(out)), ['Kite']);

  const exe = fixture(t, {platform: 'windows'});
  const windows = packageGame({scene: exe.scene, host: exe.host, out: path.join(exe.dir, 'Kite'), name: 'Kite'});
  assert.equal(windows.executable, 'Kite.exe');
  assert.equal(windows.notices, null);
  assert.ok(existsSync(path.join(exe.dir, 'Kite', 'Kite.exe')));
});

test('a macOS package is a bundle named by the scene identifier', t => {
  const {dir, scene, host} = fixture(t, {platform: 'macos', title: 'Kite & <Sky>'});
  const out = path.join(dir, 'Kite');
  const record = packageGame({scene, host, out, name: 'Kite', version: '2.0'});
  assert.equal(record.executable, 'Kite.app/Contents/MacOS/Kite');
  assert.ok(existsSync(path.join(out, 'Kite.app', 'Contents', 'Resources', 'scene', 'scene.js')));
  const plist = readFileSync(path.join(out, 'Kite.app', 'Contents', 'Info.plist'), 'utf8');
  assert.match(plist, /<key>CFBundleIdentifier<\/key>\n {2}<string>com\.example\.kite<\/string>/);
  assert.match(plist, /<string>Kite &amp; &lt;Sky&gt;<\/string>/);
  assert.match(plist, /<key>CFBundleShortVersionString<\/key>\n {2}<string>2\.0<\/string>/);
  const bare = fixture(t, {platform: 'macos', id: null});
  assert.throws(() => packageGame({scene: bare.scene, host: bare.host, out: path.join(bare.dir, 'Kite'), name: 'Kite'}),
    /--id/);
  assert.equal(infoPlist({name: 'K', title: 'K', bundleId: 'a.b', version: '1'}).split('<key>').length - 1, 12);
});

test('a scene, a host and a version must be what a package needs', t => {
  const {dir, scene, host} = fixture(t);
  rmSync(path.join(scene, 'scene.js'));
  assert.throws(() => packageGame({scene, host, out: path.join(dir, 'a'), name: 'Kite'}), /scene\.js/);
  const other = fixture(t);
  writeFileSync(other.host, 'not a program');
  assert.throws(() => packageGame({scene: other.scene, host: other.host, out: path.join(other.dir, 'a'), name: 'Kite'}),
    /not a Windows, macOS or Linux executable/);
  const linux = fixture(t);
  assert.throws(() => packageGame({scene: linux.scene, host: linux.host, out: path.join(linux.dir, 'a'), name: 'Kite',
    platform: 'windows'}), /built for linux, not windows/);
  assert.throws(() => packageGame({scene: linux.scene, host: linux.host, out: path.join(linux.dir, 'a'), name: 'Kite',
    version: '1.x'}), /version/);
  assert.equal(existsSync(path.join(linux.dir, 'a')), false);
});

test('a folder a scanner holds on Windows is moved once it is let go, and other failures are given at once', () => {
  const failure = code => Object.assign(new Error(code), {code});
  let calls = 0;
  const pauses = [];
  const held = () => {
    if (++calls < 3) throw failure('EPERM');
  };
  moveFolder('a', 'b', {rename: held, platform: 'win32', pause: ms => pauses.push(ms)});
  assert.equal(calls, 3);
  assert.deepEqual(pauses, [20, 40]);
  calls = 0;
  assert.throws(() => moveFolder('a', 'b', {rename: held, platform: 'linux', pause: () => assert.fail('paused')}), /EPERM/);
  const missing = () => {
    throw failure('ENOENT');
  };
  assert.throws(() => moveFolder('a', 'b', {rename: missing, platform: 'win32', pause: () => assert.fail('paused')}), /ENOENT/);
  let attempts = 0;
  const stuck = () => {
    attempts++;
    throw failure('EBUSY');
  };
  assert.throws(() => moveFolder('a', 'b', {rename: stuck, platform: 'win32', pause() {}}), /EBUSY/);
  assert.equal(attempts, 10);
});

test('a Windows component ships whole, with the license files of its folder', t => {
  const {dir, scene, host} = fixture(t, {platform: 'windows'});
  const dxc = path.join(dir, 'dxc');
  mkdirSync(dxc);
  writeFileSync(path.join(dxc, 'dxcompiler.dll'), 'dxc');
  writeFileSync(path.join(dxc, 'dxil.dll'), 'dxil');
  const angle = path.join(dir, 'angle');
  mkdirSync(angle);
  writeFileSync(path.join(angle, 'libEGL.dll'), 'egl');
  // Without a license file the component is refused.
  assert.throws(() => packageGame({scene, host, out: path.join(dir, 'a'), name: 'Kite', components: {dxc}}),
    /license files/);
  writeFileSync(path.join(dxc, 'LICENSE-MS.txt'), 'ms');
  writeFileSync(path.join(dxc, 'LICENSE-LLVM.txt'), 'llvm');
  writeFileSync(path.join(angle, 'LICENSE'), 'bsd');
  assert.throws(() => packageGame({scene, host, out: path.join(dir, 'a'), name: 'Kite', components: {dxc, angle}}),
    /libGLESv2\.dll/);
  writeFileSync(path.join(angle, 'libGLESv2.dll'), 'gles');
  const record = packageGame({scene, host, out: path.join(dir, 'Kite'), name: 'Kite', components: {dxc, angle}});
  assert.deepEqual(record.components.map(item => [item.name, item.files.map(file => file.name), item.licenses]), [
    ['dxc', ['dxcompiler.dll', 'dxil.dll'], ['licenses/dxc/LICENSE-LLVM.txt', 'licenses/dxc/LICENSE-MS.txt']],
    ['angle', ['libEGL.dll', 'libGLESv2.dll'], ['licenses/angle/LICENSE']]
  ]);
  for (const file of ['dxcompiler.dll', 'dxil.dll', 'libEGL.dll', 'libGLESv2.dll', 'licenses/angle/LICENSE'])
    assert.ok(existsSync(path.join(dir, 'Kite', file)), file);
  const linux = fixture(t);
  assert.throws(() => packageGame({scene: linux.scene, host: linux.host, out: path.join(linux.dir, 'a'), name: 'Kite',
    components: {dxc}}), /Only a Windows package/);
});

test('notices list each text once and say what is missing', () => {
  const pkg = (name, license, extra = {}) => ({name, version: '1.0.0', license, ...extra});
  const files = {
    alpha: [{name: 'LICENSE-MIT', text: 'MIT text\r\n'}, {name: 'LICENSE-APACHE', text: 'Apache text'}],
    beta: [{name: 'LICENSE', text: 'MIT text'}]
  };
  const packages = [pkg('alpha', 'MIT OR Apache-2.0'), pkg('beta', 'MIT'), pkg('gamma', 'Apache-2.0/MIT'),
    pkg('delta', 'MIT', {authors: ['Ann <ann@example.invalid>']}), pkg('omega', 'BSD-3-Clause')];
  const filesOf = item => files[item.name] ?? [];
  const partial = renderNotices({target: 't', packages, filesOf, apacheText: 'APACHE 2.0'});
  assert.equal(partial.complete, false);
  assert.deepEqual(partial.missing, ['license texts for omega']);
  assert.match(partial.text, /^Status: incomplete: missing license texts for omega$/m);
  // The same text from two packages is printed once.
  assert.equal(partial.text.split('--- text ').length - 1, partial.texts);
  assert.equal(partial.text.match(/^MIT text$/gm).length, 1);
  assert.match(partial.text, /gamma 1\.0\.0\n {2}License: Apache-2\.0\/MIT\n {2}The package publishes no license file\. It is used under Apache-2\.0: text \d+/);
  assert.match(partial.text, /Copyright \(c\) Ann <ann@example\.invalid>/);
  assert.ok(partial.text.includes(MIT_TEXT));
  const v8 = [pkg('v8', 'MIT', {authors: ['the Deno authors']})];
  const without = renderNotices({target: 't', packages: v8, filesOf, apacheText: 'A'});
  assert.deepEqual(without.missing, ["the license texts of the projects in V8's static library"]);
  const withTexts = renderNotices({target: 't', packages: v8, filesOf, apacheText: 'A', v8Notices: 'V8 BSD text'});
  assert.equal(withTexts.complete, true);
  assert.equal(noticesStatus(withTexts.text), 'complete');
  assert.match(withTexts.text, /- ICU: Unicode-3\.0/);
});

test('a license choice is read from the expression, never from a combined one', () => {
  assert.equal(offers('MIT OR Apache-2.0', 'Apache-2.0'), true);
  assert.equal(offers('Apache-2.0 / MIT', 'MIT'), true);
  assert.equal(offers('(MIT OR Apache-2.0) AND Unicode-3.0', 'MIT'), false);
  assert.equal(offers('Apache-2.0 WITH LLVM-exception', 'Apache-2.0'), false);
  assert.equal(offers('MIT-0', 'MIT'), false);
  assert.equal(offers(null, 'MIT'), false);
});

test('the linked packages leave out build, development and first-party ones', () => {
  const node = (id, deps) => ({id, deps: deps.map(([pkg, kind]) => ({pkg, dep_kinds: [{kind}]}))});
  const pkg = (id, source = 'registry') => ({id, name: id, version: '1.0.0', source, manifest_path: '/x/Cargo.toml'});
  const metadata = {
    packages: [pkg('root', null), pkg('a'), pkg('b'), pkg('builder'), pkg('tester'), pkg('native', null), pkg('deep')],
    resolve: {
      root: 'root',
      nodes: [node('root', [['a', null], ['builder', 'build'], ['tester', 'dev'], ['native', null]]),
        node('a', [['b', null]]), node('b', []), node('builder', [['deep', null]]), node('tester', []),
        node('native', [['deep', null]]), node('deep', [])]
    }
  };
  assert.deepEqual(linkedPackages(metadata).map(item => item.name), ['a', 'b', 'deep']);
});
