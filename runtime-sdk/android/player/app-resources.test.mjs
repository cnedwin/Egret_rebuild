// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { PNG } from 'pngjs';
import { writeAppResources } from './app-resources.mjs';

const run = promisify(execFile);

async function workspace(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'egret-release-resources-'));
  t.after(() => rm(dir, {recursive: true, force: true}));
  return dir;
}

test('Android branding preserves app labels as literal strings and versions as data', async t => {
  const dir = await workspace(t);
  const icon = path.join(dir, 'brand.png');
  const pixels = PNG.sync.write(new PNG({width: 64, height: 64}));
  await writeFile(icon, pixels);
  const versionName = "1.0-测试+'preview'";
  await writeAppResources(dir, {id: 'org.example.demo', name: '@灯  塔 & "友" \'路\'\\50%',
    icon, 'version-code': '2', 'version-name': versionName});
  assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'egret-app.json'), 'utf8')),
    {applicationId: 'org.example.demo', versionCode: 2, versionName});
  const label = await readFile(path.join(dir, 'src/main/res/values/strings.xml'), 'utf8');
  assert.ok(label.includes(String.raw`"@灯  塔 &amp; \"友\" \'路\'\\50%"`));
  assert.deepEqual(await readFile(path.join(dir, 'src/main/res/mipmap-nodpi/egret_launcher.png')), pixels);
});

test('default Android metadata keeps both existing debug layouts usable', async t => {
  for (const [layout, name] of [['standalone', 'Egret Game'], ['embedded', 'Egret Game Library']]) {
    const dir = await workspace(t);
    await writeAppResources(dir, {id: 'org.example.game', layout});
    assert.deepEqual(JSON.parse(await readFile(path.join(dir, 'egret-app.json'), 'utf8')),
      {applicationId: 'org.example.game', versionCode: 1, versionName: '1.0'});
    assert.ok((await readFile(path.join(dir, 'src/main/res/values/strings.xml'), 'utf8')).includes('"' + name + '"'));
  }
});

test('Android export rejects invalid version codes, XML text and malformed launcher images', async t => {
  const dir = await workspace(t);
  for (const code of ['0', '-1', '1.2', '10x', '2147483648']) {
    await assert.rejects(writeAppResources(dir, {id: 'org.example.game', 'version-code': code}), /version-code/);
  }
  await assert.rejects(writeAppResources(dir, {id: 'org.example.game', name: 'Game\0'}), /name/);
  const icon = path.join(dir, 'broken.png');
  const writeIcon = () => writeAppResources(dir, {id: 'org.example.game', icon});
  await writeFile(icon, PNG.sync.write(new PNG({width: 2, height: 3})));
  await assert.rejects(writeIcon(), /square PNG/);
  await writeFile(icon, PNG.sync.write(new PNG({width: 4, height: 4})).subarray(0, 30));
  await assert.rejects(writeIcon());
});

// create-app stages the actual consumer layouts without needing an installed Android SDK.
test('Android app generation respects explicit project orientation and keeps the system default', {
  skip: !process.env.EGRET_PLAYER_ESBUILD
}, async t => {
  const dir = await workspace(t);
  const project = path.join(dir, 'game');
  const aar = path.join(dir, 'stub.aar');
  await mkdir(project);
  await writeFile(aar, '');
  await writeFile(path.join(project, 'main.mjs'), 'globalThis.started = true;\n');
  await writeFile(path.join(project, 'index.html'), '<script src="./game.js"></script>\n');
  const create = (layout, out) => run(process.execPath, [fileURLToPath(new URL('./create-app.mjs', import.meta.url)),
    '--project', project, '--aar', aar, '--esbuild', process.env.EGRET_PLAYER_ESBUILD,
    '--id', 'org.example.game', '--layout', layout, '--out', out]);
  const describe = (orientation, more) => writeFile(path.join(project, 'project.json'), JSON.stringify({
    width: 864, height: 540, entry: 'index.html', pages: [], orientation, ...more
  }));
  for (const [layout, orientation, expected] of [
    ['standalone', 'landscape', 'sensorLandscape'],
    ['embedded', 'portrait', 'portrait'],
    ['standalone', undefined, undefined]
  ]) {
    const output = path.join(dir, 'app-' + orientation);
    await describe(orientation);
    await create(layout, output);
    const manifest = await readFile(path.join(output, 'src/main/AndroidManifest.xml'), 'utf8');
    assert.equal(manifest.match(/android:screenOrientation="([^"]+)"/)?.[1], expected);
    assert.equal(manifest.includes('android:appCategory="game"'), expected !== undefined);
    // An unfolded phone or a split screen resizes the window. Without these, Android would start the game again.
    const kept = manifest.match(/android:configChanges="([^"]+)"/)[1].split('|');
    for (const change of ['orientation', 'screenSize', 'smallestScreenSize', 'screenLayout', 'density', 'uiMode', 'keyboard', 'navigation'])
      assert(kept.includes(change), change);
    if (layout === 'standalone') {
      const activity = await readFile(path.join(output, 'src/main/java/org/egret/example/GameActivity.java'), 'utf8');
      assert.match(activity, /Loading game/);
      assert.match(activity, /onReady\(\)\s*\{[\s\S]*?loading\.setVisibility\(View\.GONE\)/);
      assert.match(activity, /loading\.setClickable\(false\)/);
    }
  }
  // The app asks the system for what the game uses of the phone, and for no more. The motion needs no permission.
  for (const [nativeSenses, permissions, features] of [
    [undefined, [], []], [['motion'], [], []], [['vibrate', 'motion'], ['VIBRATE'], []],
    [['location'], ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION'], ['location', 'location.gps']]
  ]) {
    const output = path.join(dir, 'app-' + (nativeSenses?.join('-') ?? 'none'));
    await describe('portrait', {nativeSenses});
    await create('standalone', output);
    const manifest = await readFile(path.join(output, 'src/main/AndroidManifest.xml'), 'utf8');
    assert.deepEqual(Array.from(manifest.matchAll(/<uses-permission android:name="android\.permission\.([A-Z_]+)"\/>/g), match => match[1]), permissions);
    assert.deepEqual(Array.from(manifest.matchAll(/<uses-feature android:name="android\.hardware\.([a-z.]+)" android:required="false"\/>/g), match => match[1]), features);
    assert.equal((manifest.match(/<uses-/g) ?? []).length, permissions.length + features.length);
  }
  await describe('portrait', {nativeSenses: ['camera']});
  await assert.rejects(create('standalone', path.join(dir, 'app-camera')), /vibrate, motion and location/);
  await describe('horizontal');
  const rejected = path.join(dir, 'unpublished-app');
  await assert.rejects(create('standalone', rejected), /Project orientation must be landscape or portrait/);
  await assert.rejects(access(rejected), {code: 'ENOENT'});
});
