// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { iosProject, iosTools, buildIos } from '../server/mobile/ios.mjs';

const game = {
  name: '星海 & <Islands>',
  appId: 'com.example.islands',
  version: '3.4.5',
  versionCode: 678,
  orientation: 'landscape',
  html: '<!doctype html><title>岛</title><canvas id="game"></canvas>'
};

test('the iOS application builds the actual offline page and uses its own metadata', () => {
  const files = iosProject(game);
  assert.deepEqual(files, iosProject(game));
  assert.equal(files['index.html'], game.html);
  const project = files['WingGame.xcodeproj/project.pbxproj'];
  for (const file of ['index.html', 'Game.swift', 'Info.plist', 'Assets.xcassets']) {
    assert.ok(project.includes(file));
  }
  assert.match(project, /PRODUCT_BUNDLE_IDENTIFIER = "com.example.islands"/);
  assert.doesNotMatch(project, /DEVELOPMENT_TEAM = |PROVISIONING_PROFILE = |<canvas|星海/);
  const info = files['Info.plist'];
  assert.match(info, /星海 &amp; &lt;Islands&gt;/);
  assert.match(info, /CFBundleShortVersionString<\/key><string>3\.4\.5</);
  assert.match(info, /CFBundleVersion<\/key><string>678</);
  assert.match(info, /UIInterfaceOrientationLandscapeLeft/);
  assert.match(info, /UIInterfaceOrientationLandscapeRight/);
  assert.doesNotMatch(info, /UIInterfaceOrientationPortrait|NSAllowsArbitraryLoads/);
  const port = iosProject({ ...game, orientation: 'portrait' });
  assert.match(port['Info.plist'], /UIInterfaceOrientationPortrait/);
  assert.doesNotMatch(port['Info.plist'], /UIInterfaceOrientationLandscape/);
});

test('the iOS WebView keeps game saves and limits file access and navigation', () => {
  const source = iosProject(game)['Game.swift'];
  assert.match(source, /websiteDataStore = \.default\(\)/);
  assert.match(source, /loadFileURL\(entry, allowingReadAccessTo: entry\)/);
  assert.match(source, /targetFrame\?\.isMainFrame == true/);
  assert.match(source, /request\.url == entry/);
  assert.match(source, /webViewWebContentProcessDidTerminate/);
  assert.match(source, /sceneWillResignActive/);
  assert.match(source, /sceneDidBecomeActive/);
  assert.doesNotMatch(source, /addScriptMessageHandler|evaluateJavaScript|allowUniversalAccessFromFileURLs/);
});

test('the Xcode template keeps build settings out of untrusted application metadata', () => {
  for (const malformed of [
    { appId: 'com.example.test"; DEVELOPMENT_TEAM = A;' },
    { version: '2.3.4\n' },
    { versionCode: -2 },
    { orientation: 'random' },
    { name: '$(HOME)' }
  ]) {
    assert.throws(() => iosProject({ ...game, ...malformed }), TypeError);
  }
  const files = iosProject({ ...game, iconPng: new Uint8Array(24) });
  assert.equal(files['Assets.xcassets/AppIcon.appiconset/Icon.png'], undefined);
  assert.match(files['README.md'], /1024/);
});

function prepared(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'Wing game '));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, body] of Object.entries(iosProject(game))) {
    const file = path.join(dir, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, body);
  }
  return dir;
}

test('iOS builds stop for missing signing input, invalid formats and tool errors without disclosing them', async t => {
  const cwd = prepared(t);
  const env = { APPLE_TEAM_ID: 'not-an-identifier' };
  assert.equal(iosTools({ format: 'ipa', env }).ready, false);
  const run = async () => {
    throw new Error('sensitive signing details');
  };
  await assert.rejects(buildIos({ format: 'ipa', cwd, env, run }), /APPLE_TEAM_ID/);
  await assert.rejects(buildIos({ format: 'unknown', cwd, env, run }), /产物/);
  await assert.rejects(
    buildIos({ format: 'simulator', cwd, env, run }),
    error => error.message.includes('Xcode') && !error.message.includes('sensitive')
  );
});

test('simulator output must match the platform, identifier and original game', async t => {
  const cwd = prepared(t);
  let content = game.html;
  const run = async (command, args) => {
    if (command === '/usr/bin/xcodebuild') {
      const derived = args[args.indexOf('-derivedDataPath') + 1];
      const app = path.join(derived, 'Build/Products/Debug-iphonesimulator/WingGame.app');
      fs.mkdirSync(app, { recursive: true });
      fs.writeFileSync(path.join(app, 'index.html'), content);
    }
    if (command === '/usr/bin/plutil') return args[1] === 'CFBundleIdentifier' ? game.appId : 'iPhoneSimulator';
    return '';
  };
  const build = () => buildIos({ cwd, format: 'simulator', env: {}, run });
  assert.equal(path.basename(await build()), 'WingGame.app');
  content += 'changed';
  await assert.rejects(build(), /校验失败/);
});

test('local IPA export requests no provisioning changes and rejects expired or mismatched profiles', async t => {
  const cwd = prepared(t);
  const env = { APPLE_TEAM_ID: 'ABCDEFGHIJ' };
  const fields = {
    CFBundleIdentifier: game.appId,
    'CFBundleSupportedPlatforms.0': 'iPhoneOS',
    'TeamIdentifier.0': env.APPLE_TEAM_ID,
    'Entitlements.get-task-allow': 'true',
    'ProvisionedDevices.0': 'test',
    ExpirationDate: '2099-12-31T00:00:00Z',
    'get-task-allow': 'true',
    'ApplicationIdentifierPrefix.0': 'PREFIX',
    'application-identifier': 'PREFIX.' + game.appId,
    'Entitlements.application-identifier': 'PREFIX.com.example.*'
  };
  const calls = [];
  const run = async (command, args) => {
    calls.push([command, ...args]);
    if (command === '/usr/bin/xcodebuild' && args[0] === '-exportArchive') {
      const destination = args[args.indexOf('-exportPath') + 1];
      fs.mkdirSync(destination);
      fs.writeFileSync(path.join(destination, 'Game.ipa'), '');
    }
    if (command === '/usr/bin/ditto') {
      const app = path.join(args.at(-1), 'Payload', 'WingGame.app');
      fs.mkdirSync(app, { recursive: true });
      fs.writeFileSync(path.join(app, 'index.html'), game.html);
    }
    if (command === '/usr/bin/plutil') return fields[args[1]];
    return command === '/usr/bin/lipo' ? 'arm64' : '';
  };
  const build = () => buildIos({ cwd, format: 'ipa', env, run });
  const file = await build();
  assert.equal(path.basename(file), 'Game.ipa');
  assert.ok(calls.some(call => call.includes('--strict')));
  assert.ok(!calls.flat().some(arg => arg.startsWith('-allowProvisioning')));
  const root = path.dirname(path.dirname(file));
  assert.ok(!fs.existsSync(path.join(root, 'verify')));
  assert.match(fs.readFileSync(path.join(root, 'ExportOptions.plist'), 'utf8'), /<string>debugging<\/string>/);
  fields['Entitlements.application-identifier'] = 'PREFIX.com.another.*';
  await assert.rejects(build(), /校验失败/);
  fields['Entitlements.application-identifier'] = fields['application-identifier'];
  fields.ExpirationDate = '2000-01-01T00:00:00Z';
  await assert.rejects(build(), /校验失败/);
});
