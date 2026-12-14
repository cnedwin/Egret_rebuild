// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { androidProject, androidTools, buildAndroid } from '../server/mobile/android.mjs';

const settings = {
  appId: 'org.example.moon',
  name: "@A & B's <100%> 星",
  version: '1.2.3',
  versionCode: 206,
  orientation: 'landscape',
  html: '<!doctype html><title>星</title><script type="module">localStorage.setItem("x", "1")</script>'
};

test('Android keeps the standalone page verbatim and puts game data outside build scripts', () => {
  const game = androidProject(settings);
  assert.equal(game['src/main/assets/index.html'], settings.html);
  const manifest = game['src/main/AndroidManifest.xml'];
  assert.match(manifest, /android:screenOrientation="landscape"/);
  assert.match(manifest, /android:icon="@drawable\/game_icon"/);
  assert.doesNotMatch(manifest, /uses-permission/);
  assert.ok(game['src/main/res/drawable/game_icon.xml']);
  const label = game['src/main/res/values/strings.xml'];
  assert.match(label, /formatted="false"/);
  assert.ok(label.includes('"@A &amp; B\\\'s &lt;100%&gt; 星"'));
  assert.deepEqual(JSON.parse(game['game.json']), {
    appId: settings.appId,
    version: settings.version,
    versionCode: settings.versionCode
  });
  assert.doesNotMatch(game['build.gradle'], /example.moon|100%/i);
  assert.match(game['build.gradle'], /applicationId game.appId/);
  assert.match(game['settings.gradle'], /dependencyResolutionManagement/);
  assert.match(game['README.md'], /assembleDebug/);
  assert.match(game['README.md'], /bundleRelease/);
  assert.deepEqual(androidProject(settings), game);
});

test('Android includes one chosen icon, keeps a stable offline origin and shuts down its WebView', () => {
  const iconPng = Uint8Array.of(137, 80, 78, 71);
  const game = androidProject({ ...settings, orientation: 'portrait', iconPng });
  assert.deepEqual(game['src/main/res/drawable-nodpi/game_icon.png'], iconPng);
  assert.equal(game['src/main/res/drawable/game_icon.xml'], undefined);
  assert.match(game['src/main/AndroidManifest.xml'], /android:screenOrientation="portrait"/);
  const host = game['src/main/java/org/egret/wing/GameActivity.java'];
  assert.match(host, /https:\/\/appassets\.androidplatform\.net\/index\.html/);
  assert.match(host, /request\.isForMainFrame\(\)/);
  assert.match(host, /"GET"\.equals\(request.getMethod\(\)\)/);
  assert.match(host, /ENTRY\.equals\(request\.getUrl\(\)\.toString\(\)\)/);
  assert.match(host, /getAssets\(\).open\("index.html"\)/);
  assert.match(host, /shouldOverrideUrlLoading[^{]*\{\s*return true;/);
  assert.match(host, /setDomStorageEnabled\(true\)/);
  assert.match(host, /setAllowFileAccess\(false\)/);
  assert.match(host, /setAllowContentAccess\(false\)/);
  assert.doesNotMatch(host, /addJavascriptInterface|file:\/\/|setAllowUniversalAccessFromFileURLs\(true\)/);
  assert.match(host, /game\.onPause\(\)/);
  assert.match(host, /game\.onResume\(\)/);
  assert.match(host, /game\.destroy\(\)/);
});

// These controlled ports exercise planning and error boundaries. Actual Android tools
// independently verify the emitted APK or AAB during a local build.
function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'Wing Android '));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  function touch(name) {
    const target = path.join(cwd, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, 'fixture');
    return target;
  }
  for (const bin of ['javac', 'java', 'jarsigner', 'keytool'])
    touch('bin/' + bin + (process.platform === 'win32' ? '.exe' : ''));
  touch('bin/' + (process.platform === 'win32' ? 'gradle.bat' : 'gradle'));
  touch('lib/gradle-launcher-8.11.1.jar');
  touch('platforms/android-36/android.jar');
  touch('build-tools/35.0.0/lib/apksigner.jar');
  const env = { ANDROID_HOME: cwd, PATH: path.join(cwd, 'bin') };
  const signing = {
    EGRET_ANDROID_KEYSTORE: touch('signing store.p12'),
    EGRET_ANDROID_KEY_ALIAS: 'game',
    EGRET_ANDROID_STORE_PASSWORD: 'test-only-hidden-store',
    EGRET_ANDROID_KEY_PASSWORD: 'test-only-hidden-key'
  };
  return { cwd, env, signing, touch };
}

test('only signed standalone RSDK APKs request compressed native libraries', async t => {
  const { cwd, env, signing } = fixture(t);
  for (const rsdk of [false, true])
    for (const format of ['apk', 'release-apk', 'aab']) {
      let packaging;
      await assert.rejects(
        buildAndroid({
          cwd,
          env: { ...env, ...signing },
          format,
          rsdk,
          run: async (_, args) => {
            packaging = args.filter(arg => arg.startsWith('-PegretApkPackaging='));
            throw new Error('stop at Gradle');
          }
        }),
        /Gradle/
      );
      assert.deepEqual(packaging, rsdk && format === 'release-apk' ? ['-PegretApkPackaging=compact'] : []);
    }
});

test('Android preflight checks local tools and requires all release credentials before launching a process', async t => {
  const { cwd, env, signing } = fixture(t);
  assert.equal(androidTools({ format: 'apk', env: {} }).ready, false);
  assert.deepEqual(androidTools({ format: 'apk', env }), { ready: true, missing: [] });
  assert.equal(androidTools({ format: '../bundleRelease', env }).ready, false);
  for (const key of Object.keys(signing)) {
    const partial = { ...env, ...signing, [key]: '' };
    const report = androidTools({ format: 'release-apk', env: partial });
    assert.equal(report.ready, false);
    assert.match(report.missing.join(), new RegExp(key));
    assert.doesNotMatch(JSON.stringify(report), /test-only-hidden/);
  }
  let commands = 0;
  await assert.rejects(
    buildAndroid({ cwd, format: 'aab', env, run: async () => commands++ }),
    /EGRET_ANDROID_KEYSTORE/
  );
  assert.equal(commands, 0);
});

test('Android tasks keep passwords out of arguments and verify outputs before returning a file', async t => {
  const { cwd, env, signing, touch } = fixture(t);
  const args = [];
  const run = async (executable, argv, extra) => {
    args.push({ executable, argv, extra });
    if (argv.includes('assembleDebug')) touch('build/outputs/apk/debug/WingGame-debug.apk');
    if (argv.includes('bundleRelease')) touch('build/outputs/bundle/release/WingGame-release.aab');
    return '';
  };
  const apk = await buildAndroid({ cwd, format: 'apk', env, run });
  assert.equal(apk, path.join(cwd, 'build/outputs/apk/debug/WingGame-debug.apk'));
  assert.ok(args[0].argv.includes('assembleDebug'));
  assert.ok(!args[0].argv.includes('-PegretSignRelease=true'));
  assert.ok(args[1].argv.includes('verify'));
  const aab = await buildAndroid({ cwd, format: 'aab', env: { ...env, ...signing }, run });
  assert.equal(aab, path.join(cwd, 'build/outputs/bundle/release/WingGame-release.aab'));
  assert.ok(args[2].argv.includes('-PegretSignRelease=true'));
  assert.ok(args[3].argv.includes('-strict'));
  assert.ok(args[3].argv.includes('-storepass:env'));
  assert.doesNotMatch(JSON.stringify(args), /test-only-hidden/);
  await assert.rejects(buildAndroid({ cwd, format: 'release-apk', env: { ...env, ...signing }, run }), /没有找到/);
  touch('build/outputs/apk/release/WingGame-release.apk');
  await assert.rejects(buildAndroid({ cwd, format: 'release-apk', env: { ...env, ...signing }, run }), /签名校验失败/);
  await assert.rejects(
    buildAndroid({
      cwd,
      format: 'aab',
      env: { ...env, ...signing },
      run: async () => {
        throw Error(signing.EGRET_ANDROID_KEY_PASSWORD);
      }
    }),
    error => error.message.includes('Gradle') && !String(error.stack).includes('test-only-hidden')
  );
});
