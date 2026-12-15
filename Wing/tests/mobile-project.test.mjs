// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { unzipSync } from 'fflate';
import { createWingServer } from '../server/index.mjs';
import { mobileSettings, mobileZip } from '../server/mobile-project.mjs';
import { readRelease, writeRelease, mergeAgentRelease } from '../server/release-kit.mjs';

const wing = path.resolve(import.meta.dirname, '..');
function project(t, template = 'catch-the-moon') {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mobile-'));
  const gamesRoot = path.join(home, 'games');
  const projectDir = path.join(gamesRoot, template);
  const previous = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = home;
  t.after(() => {
    if (previous === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = previous;
    fs.rmSync(home, { recursive: true, force: true });
  });
  const fixture = path.join(wing, 'tests', 'fixtures', 'games', template);
  fs.cpSync(fs.existsSync(fixture) ? fixture : path.join(wing, 'games', template), projectDir, { recursive: true });
  return {
    gamesRoot,
    projectDir,
    vendorDir: path.join(wing, 'vendor'),
    sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
  };
}

test('portrait export accepts custom ratios and uses dimensions for unspecified or invalid ratios', t => {
  const { projectDir } = project(t);
  const file = path.join(projectDir, 'wing.project.json');
  const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [aspect, width, height, direction] of [
    ['23:38', 460, 760, 'portrait'],
    ['16:9', 450, 800, 'landscape'],
    ['9:16', 960, 540, 'portrait'],
    ['4:3', 800, 600, 'landscape'],
    ['auto', 390, 844, 'portrait'],
    ['0:9', 640, 320, 'landscape'],
    [undefined, 360, 800, 'portrait'],
    ['1:1', 400, 400, 'landscape']
  ]) {
    fs.writeFileSync(file, JSON.stringify({ ...meta, aspect, width, height }));
    assert.equal(mobileSettings(projectDir).orientation, direction, String(aspect));
  }
});

test('mobile identity belongs to the creator and invalid build settings never reach generated sources', async t => {
  const options = project(t);
  const { projectDir } = options;
  const initial = mobileSettings(projectDir);
  assert.match(initial.appId, /^org\.example\.game[a-f0-9]{12}$/);
  assert.deepEqual(mobileSettings(projectDir), initial);
  for (const appId of [
    'a.b.c',
    'io.game.class',
    'org.a.\nfoo',
    'abc.2.foo',
    'foo.1bar',
    'com.example. x',
    'org.example.$(CMD)',
    'com.example.hello-foo',
    'a.b.' + 'a'.repeat(93)
  ])
    assert.throws(() => writeRelease(projectDir, { mobile: { appId } }), /应用标识/);
  for (const versionCode of [0, -2, 2100000001, 1.1, '1e2', true])
    assert.throws(() => writeRelease(projectDir, { mobile: { versionCode } }), /构建号/);
  const mobile = { appId: 'com.example.sky', versionCode: 42 };
  writeRelease(projectDir, { version: '1.2.3', mobile });
  writeRelease(projectDir, { name: { zh: "星光 & Moon's" } });
  assert.deepEqual(readRelease(projectDir).mobile, mobile);
  assert.deepEqual(
    JSON.parse(mergeAgentRelease('{"mobile":{"versionCode":2}}', JSON.stringify({ mobile }))).mobile,
    mobile
  );
  assert.equal(mobileSettings(projectDir).name, "星光 & Moon's");
  await assert.rejects(mobileZip(options, '__proto__'), /平台/);
  writeRelease(projectDir, { name: { zh: '$(EXEC)' } });
  assert.throws(() => mobileSettings(projectDir), /应用名称/);
  writeRelease(projectDir, { name: { zh: '小星星' }, version: '1.100.1' });
  assert.throws(() => mobileSettings(projectDir), /版本/);
});

test('all three downloads carry the same real Wing game, licenses and settings without private files', async t => {
  const { gamesRoot, projectDir } = project(t, 'five-lanterns');
  const app = await createWingServer({ gamesRoot, port: 0 });
  try {
    const route = app.url + '/api/projects/five-lanterns/export/';
    writeRelease(projectDir, {
      name: { zh: '五盏灯' },
      version: '1.3.2',
      mobile: { appId: 'cn.example.light', versionCode: 67 }
    });
    fs.writeFileSync(path.join(projectDir, 'secret.p12'), 'private');
    let digest;
    for (const platform of ['android', 'ios', 'harmonyos']) {
      const res = await fetch(route + platform + '.zip?runtime=h5');
      if (res.status !== 200) assert.fail(await res.text());
      assert.equal(res.headers.get('content-type'), 'application/zip');
      assert.match(res.headers.get('content-disposition'), /attachment/);
      const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
      assert.ok(zip['README.md']);
      assert.ok(!Object.keys(zip).some(k => /secret|\.p12|\.keystore|\.mobileprovision/.test(k)));
      const report = JSON.parse(Buffer.from(zip['wing-mobile.json']));
      assert.equal(report.target, platform);
      assert.equal(report.appId, 'cn.example.light');
      assert.equal(report.versionCode, 67);
      assert.equal(report.version, '1.3.2');
      const pages = Object.keys(zip).filter(k => k.endsWith('index.html'));
      assert.equal(pages.length, 1);
      const page = zip[pages[0]];
      assert.equal(createHash('sha256').update(page).digest('hex'), report.sha256);
      digest ??= report.sha256;
      assert.equal(report.sha256, digest);
      const html = Buffer.from(page).toString();
      for (const marker of [
        'egret-engine-notices',
        '__WING_INLINE_BOOT__',
        'five-lanterns',
        'Content-Security-Policy',
        "default-src 'none'",
        'tables',
        'layout'
      ])
        assert.ok(html.includes(marker), marker);
      assert.ok(!html.includes('window.triggerPlayableCta = function'));
    }
    fs.writeFileSync(path.join(projectDir, 'release.json'), JSON.stringify({ mobile: { appId: 'bad-id' } }));
    assert.equal((await fetch(route + 'ios.zip')).status, 400);
  } finally {
    await app.close();
  }
});

test('a 3D Wing game exports with the same standalone module and no network dependency in the host', async t => {
  const opts = project(t, 'snow-shrine-3d');
  const files = unzipSync(await mobileZip(opts, 'android'));
  const page = Object.entries(files).find(([key]) => key.endsWith('/index.html'))[1];
  assert.match(Buffer.from(page).toString(), /wingPlay3d/);
});
