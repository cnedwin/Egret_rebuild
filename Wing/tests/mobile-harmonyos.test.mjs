// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { harmonyosProject, harmonyosTools, buildHarmonyos } from '../server/mobile/harmonyos.mjs';

const input = {
  appId: 'com.egret.meadow',
  name: '花灯 & 风 <Night>',
  version: '1.2.3',
  versionCode: 15,
  orientation: 'landscape',
  html: '<!doctype html>\n<script type="module">localStorage.setItem("灯", "亮");</script>'
};
const entry = 'entry/src/main/';
const base = 'AppScope/resources/base/';

test('HarmonyOS exports one Stage entry module with the exact game and no credentials', () => {
  const files = harmonyosProject(input);
  const app = JSON.parse(files['AppScope/app.json5']).app;
  assert.equal(app.bundleName, input.appId);
  assert.equal(app.versionName, input.version);
  assert.equal(app.versionCode, input.versionCode);
  assert.equal(JSON.parse(files[base + 'element/string.json']).string[0].value, input.name);
  assert.ok(files[base + 'media/app_icon.svg']);
  assert.equal(files[entry + 'resources/rawfile/index.html'], input.html);
  const module = JSON.parse(files[entry + 'module.json5']).module;
  assert.equal(module.abilities[0].orientation, 'landscape');
  assert.equal(module.requestPermissions, undefined);
  assert.ok(files[entry + module.abilities[0].srcEntry.slice(2)]);
  assert.ok(
    files[entry + 'ets/' + JSON.parse(files[entry + 'resources/base/profile/main_pages.json']).src[0] + '.ets']
  );
  assert.deepEqual(JSON.parse(files['build-profile.json5']).app.signingConfigs, []);
  assert.match(files['hvigorfile.ts'], /appTasks/);
  assert.match(files['entry/hvigorfile.ts'], /hapTasks/);
  assert.match(files['README.md'], /assembleHap/);
  assert.doesNotMatch(Object.keys(files).join('\n'), /\.(hap|p12|p7b|cer|jks)\b|local\.properties|\.sign\//i);
});

test('HarmonyOS supports portrait and replaces the default image with the supplied PNG', () => {
  const iconPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64'
  );
  const files = harmonyosProject({ ...input, orientation: 'portrait', iconPng });
  assert.equal(JSON.parse(files[entry + 'module.json5']).module.abilities[0].orientation, 'portrait');
  assert.deepEqual(files[base + 'media/app_icon.png'], iconPng);
  assert.equal(files[base + 'media/app_icon.svg'], undefined);
});

test('ArkWeb stays offline with DOM saves, pauses background work and never exposes a native bridge', () => {
  const files = harmonyosProject(input);
  const page = files[entry + 'ets/pages/Index.ets'];
  assert.match(page, /\$rawfile\('index.html'\)/);
  for (const option of [
    'blockNetwork(true)',
    'domStorageAccess(true)',
    'javaScriptAccess(true)',
    'fileAccess(false)',
    'geolocationAccess(false)',
    'allowWindowOpenMethod(false)',
    'multiWindowAccess(false)',
    'zoomAccess(false)',
    'onOverrideUrlLoading'
  ])
    assert.ok(page.includes(option), option);
  assert.doesNotMatch(page, /javaScriptProxy|registerJavaScriptProxy|setWebDebuggingAccess|loadUrl\(/);
  for (const method of [
    'onActive',
    'onInactive',
    'pauseAllMedia',
    'resumeAllMedia',
    'pauseAllTimers',
    'resumeAllTimers'
  ]) {
    assert.ok(page.includes(method + '()'), method);
  }
  const ability = files[entry + 'ets/entryability/EntryAbility.ets'];
  assert.match(ability, /onForeground\([\s\S]*true/);
  assert.match(ability, /onBackground\([\s\S]*false/);
  assert.match(ability, /setWindowLayoutFullScreen\(true\)/);
});

function fixture(t, signed = true) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-harmony-'));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const cwd = path.join(base, 'game');
  const home = path.join(base, 'DevEco Studio');
  const sign = path.join(base, 'external', '.sign');
  const env = { DEVECO_STUDIO_HOME: home, PATH: '' };
  const create = (file, value = 'sdk') => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, value, { mode: 0o700 });
  };
  for (const file of [
    process.platform === 'win32' ? 'tools/node/node.exe' : 'tools/node/bin/node',
    'tools/hvigor/bin/hvigorw.js',
    'tools/ohpm/bin/pm-cli.js',
    process.platform === 'win32' ? 'jbr/bin/java.exe' : 'jbr/bin/java',
    'sdk/default/sdk-pkg.json',
    'sdk/default/openharmony/toolchains/lib/hap-sign-tool.jar'
  ])
    create(path.join(home, file));
  for (const [file, value] of Object.entries(harmonyosProject(input))) create(path.join(cwd, file), value);
  if (signed) {
    env.WING_HARMONY_SIGN_DIR = sign;
    env.WING_HARMONY_SIGN_NAME = 'release_1';
    create(path.join(sign, 'sign-config.json5'), 'external-token');
  }
  const profile = path.join(cwd, 'build-profile.json5');
  const link = path.join(cwd, '.sign');
  const artifact = path.join(
    cwd,
    'entry/build/default/outputs/default',
    signed ? 'entry-default-signed.hap' : 'entry-default-unsigned.hap'
  );
  return { cwd, env, link, profile, artifact, create };
}

test('HarmonyOS doctor checks the actual SDK and reserves external signing for signed builds', t => {
  const { env, cwd, artifact, create, link } = fixture(t, false);
  assert.equal(harmonyosTools({ format: 'hap', env }).ready, true);
  assert.match(harmonyosTools({ format: 'signed-hap', env }).missing.join(' '), /WING_HARMONY_SIGN_DIR/);
  assert.equal(harmonyosTools({ format: 'bad', env }).ready, false);
  assert.equal(harmonyosTools({ format: 'hap', env: { DEVECO_STUDIO_HOME: 'relative', PATH: '' } }).ready, false);
  const calls = [];
  return buildHarmonyos({
    cwd,
    format: 'hap',
    env,
    run: async (cmd, args, extra) => {
      calls.push(args.join(' '));
      assert.ok(path.isAbsolute(cmd) && path.isAbsolute(extra.JAVA_HOME) && path.isAbsolute(extra.DEVECO_SDK_HOME));
      assert.equal(fs.existsSync(link), false);
      if (args.includes('assembleHap')) create(artifact);
    }
  }).then(result => {
    assert.equal(result, artifact);
    assert.equal(calls.length, 2);
    assert.match(calls[0], /pm-cli.js install --all/);
    assert.match(calls[1], /hvigorw.js assembleHap .*buildMode=debug .*--no-daemon/);
  });
});

test('signed HAP uses an external DevEco selection and verifies the artifact before delivery', async t => {
  const { cwd, env, link, profile, artifact, create } = fixture(t);
  const original = fs.readFileSync(profile);
  const calls = [];
  const result = await buildHarmonyos({
    cwd,
    env,
    format: 'signed-hap',
    run: async (cmd, args, extra) => {
      calls.push(args);
      assert.doesNotMatch(JSON.stringify([cmd, args, extra]), /external-token/);
      if (args.includes('assembleHap')) {
        assert.ok(args.includes('buildMode=release'));
        assert.equal(fs.realpathSync(link), fs.realpathSync(env.WING_HARMONY_SIGN_DIR));
        assert.equal(JSON.parse(fs.readFileSync(profile)).app.products[0].signingConfig, 'release_1');
        create(artifact);
      }
      if (args.includes('verify-app')) {
        assert.equal(args[args.indexOf('-inFile') + 1], artifact);
        for (const key of ['-outCertChain', '-outProfile']) create(args[args.indexOf(key) + 1]);
      }
    }
  });
  assert.equal(result, artifact);
  assert.equal(calls.length, 3);
  assert.ok(calls[2].includes('verify-app'));
  assert.deepEqual(fs.readFileSync(profile), original);
  assert.equal(fs.existsSync(link), false);
  assert.equal(fs.existsSync(calls[2][calls[2].indexOf('-outProfile') + 1]), false);
  assert.equal(fs.readFileSync(path.join(env.WING_HARMONY_SIGN_DIR, 'sign-config.json5'), 'utf8'), 'external-token');
});

test('failed HarmonyOS builds and signature checks leave no link or diagnostics containing private material', async t => {
  for (const fail of ['assembleHap', 'verify-app']) {
    const { cwd, env, link, profile, artifact, create } = fixture(t);
    const original = fs.readFileSync(profile);
    await assert.rejects(
      buildHarmonyos({
        cwd,
        env,
        format: 'signed-hap',
        run: async (cmd, args) => {
          if (args.includes(fail)) throw Error('external-token');
          if (args.includes('assembleHap')) create(artifact);
        }
      }),
      error => !error.message.includes('external-token') && error.message.includes('签名')
    );
    assert.equal(fs.existsSync(link), false);
    assert.deepEqual(fs.readFileSync(profile), original);
  }
});

test('Hvigor can succeed with a missing signing selection, but Wing refuses the unsigned result', async t => {
  const { cwd, env, link, profile, artifact, create } = fixture(t);
  const original = fs.readFileSync(profile);
  await assert.rejects(
    buildHarmonyos({
      cwd,
      env,
      format: 'signed-hap',
      run: async (_cmd, args) => {
        if (args.includes('assembleHap')) create(path.join(path.dirname(artifact), 'entry-default-unsigned.hap'));
      }
    }),
    /未生成签名 HAP/
  );
  assert.equal(fs.existsSync(link), false);
  assert.deepEqual(fs.readFileSync(profile), original);
});

function localFixture(t) {
  const fixtureState = fixture(t);
  const { env, create, artifact } = fixtureState;
  env.WING_HARMONY_SIGN_MODE = 'local';
  env.WING_HARMONY_KEY_ALIAS = 'private-test-key';
  env.WING_HARMONY_KEY_PASSWORD = 'external-key-token';
  env.WING_HARMONY_STORE_PASSWORD = 'external-store-token';
  const signDir = env.WING_HARMONY_SIGN_DIR;
  fs.unlinkSync(path.join(signDir, 'sign-config.json5'));
  for (const file of ['app.p12', 'app.p7b', 'app.cer']) create(path.join(signDir, file), 'external-fixture');
  const unsigned = path.join(path.dirname(artifact), 'entry-default-unsigned.hap');
  const now = Math.floor(Date.now() / 1000);
  const content = {
    type: 'release',
    validity: { 'not-before': now - 300, 'not-after': now + 300 },
    'bundle-info': { 'bundle-name': input.appId }
  };
  return { ...fixtureState, unsigned, content };
}

test('local signing is opt-in and doctor requires all files, secrets and a non-demo key', t => {
  const { env } = localFixture(t);
  const check = patch => harmonyosTools({ format: 'signed-hap', env: { ...env, ...patch } });
  assert.equal(check({}).ready, true);
  for (const value of ['deveco', undefined, 'bad']) assert.equal(check({ WING_HARMONY_SIGN_MODE: value }).ready, false);
  for (const key of ['WING_HARMONY_KEY_ALIAS', 'WING_HARMONY_KEY_PASSWORD', 'WING_HARMONY_STORE_PASSWORD']) {
    const result = check({ [key]: '' });
    assert.equal(result.ready, false);
    assert.match(result.missing.join(' '), new RegExp(key));
    assert.doesNotMatch(result.missing.join(' '), /external-|private-test-key/);
  }
  assert.equal(check({ WING_HARMONY_KEY_ALIAS: 'OpenHarmony Application Release' }).ready, false);
  fs.unlinkSync(path.join(env.WING_HARMONY_SIGN_DIR, 'app.p12'));
  assert.match(check({}).missing.join(' '), /app\.p12/);
});

test('local HAP signing isolates the Java signer, then verifies the artifact and its release profile', async t => {
  for (const scenario of ['ok', 'wrong-bundle', 'expired', 'debug', 'unverified', 'sign-failure']) {
    const { cwd, env, link, artifact, unsigned, create, content } = localFixture(t);
    if (scenario === 'wrong-bundle') content['bundle-info']['bundle-name'] = 'com.other.game';
    if (scenario === 'expired') content.validity['not-after'] = 1;
    if (scenario === 'debug') content.type = 'debug';
    let source;
    const calls = [];
    const promise = buildHarmonyos({
      cwd,
      format: 'signed-hap',
      env,
      run: async (cmd, args, extra) => {
        calls.push(args);
        const child = { ...env, ...extra };
        assert.equal(fs.existsSync(link), false);
        assert.doesNotMatch([cmd, ...args].join(' '), /external-|private-test-key/);
        if (args.includes('-cp')) {
          assert.ok(args[1].endsWith('hap-sign-tool.jar'));
          source = args[2];
          const bridge = fs.readFileSync(source, 'utf8');
          assert.match(bridge, /HapSignTool\.main/);
          assert.doesNotMatch(bridge, /external-|private-test-key/);
          assert.ok(args.includes(unsigned) && args.includes(artifact));
          assert.equal(child.WING_HARMONY_KEY_PASSWORD, env.WING_HARMONY_KEY_PASSWORD);
          if (scenario === 'sign-failure') throw Error('external-key-token');
          create(artifact);
        } else {
          assert.doesNotMatch(JSON.stringify(child), /external-|private-test-key/);
          if (args.includes('assembleHap')) {
            assert.ok(args.includes('buildMode=release'));
            create(unsigned);
          }
          if (args.includes('verify-app')) {
            assert.equal(args[args.indexOf('-inFile') + 1], artifact);
            for (const key of ['-outCertChain', '-outProfile']) create(args[args.indexOf(key) + 1]);
          }
          if (args.includes('verify-profile'))
            create(
              args[args.indexOf('-outFile') + 1],
              JSON.stringify({ verifiedPassed: scenario !== 'unverified', content })
            );
        }
      }
    });
    if (scenario === 'ok') {
      assert.equal(await promise, artifact);
      assert.ok(calls.at(-1).includes('verify-profile'));
    } else
      await assert.rejects(
        promise,
        error => !error.message.includes('external-') && /签名|描述文件/.test(error.message)
      );
    assert.equal(typeof source, 'string');
    assert.equal(fs.existsSync(source), false);
    assert.equal(fs.readFileSync(path.join(env.WING_HARMONY_SIGN_DIR, 'app.p12'), 'utf8'), 'external-fixture');
  }
});
