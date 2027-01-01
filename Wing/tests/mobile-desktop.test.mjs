// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { unzipSync } from 'fflate';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

const id = 'catch-the-moon';
const mobile = '/api/desktop/mobile/' + id + '/';
const exportRoute = '/api/projects/' + id + '/export/';
const marker = 'private-test-setting';
const packs = {
  schemaVersion: 1,
  baseURL: 'https://cdn.example.org/game',
  budgetBytes: 67108864,
  packs: [{ id: 'chapter2', assets: ['assets/full-moon-emblem-anim-1796306638315-f0.baked.png'] }]
};

// The real workbench sees a private game, an offline engine and no usable signing profile.
async function workbench(
  t,
  desktop,
  inputs = {},
  { missingKit = false, template, legacy = false, pin, installation } = {}
) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-mobile-desktop-'));
  const gamesRoot = path.join(home, 'games');
  const previous = new Map();
  const installed = path.join(home, marker);
  if (installation) {
    fs.mkdirSync(path.join(installed, 'bin'), { recursive: true });
    fs.mkdirSync(path.join(installed, 'server'));
    const manifest = path.join(installed, 'package.json');
    if (installation === 'missing') fs.copyFileSync(path.join(ROOT_DIR, 'package.json'), manifest);
    else {
      fs.writeFileSync(manifest, JSON.stringify({ version: '1.9.0' }));
      fs.writeFileSync(path.join(installed, 'bin', 'egret-wing.mjs'), '');
    }
    fs.writeFileSync(path.join(installed, 'server', 'mobile-cli.mjs'), '');
  }
  for (const [key, value] of Object.entries({
    ...(installation && { EGRET_WING_BASE_DIR: installed }),
    EGRET_WING_HOME: home,
    EGRET_RSDK_ROOT: missingKit ? path.join(home, 'no-kit') : path.resolve(ROOT_DIR, '..'),
    EGRET_WING_DESKTOP_SHELL: desktop ? '1' : '0',
    EGRET_WING_ENGINE_OFFLINE: '1'
  })) {
    previous.set(key, process.env[key]);
    process.env[key] = value;
  }
  let app;
  let verifyMeta;
  t.after(async () => {
    try {
      await app?.close();
      verifyMeta?.();
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
      fs.rmSync(home, { recursive: true, force: true, maxRetries: 3 });
    }
  });
  const source = template ? path.join(ROOT_DIR, 'games', template) : path.join(ROOT_DIR, 'tests/fixtures/games', id);
  fs.cpSync(source, path.join(gamesRoot, template || id), { recursive: true });
  if (legacy || pin) {
    const file = path.join(gamesRoot, template || id, 'wing.project.json');
    const meta = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (legacy) delete meta.mode;
    if (pin) meta.engine = pin;
    const original = JSON.stringify(meta);
    fs.writeFileSync(file, original);
    verifyMeta = () => assert.equal(fs.readFileSync(file, 'utf8'), original);
  }
  for (const [filename, bytes] of Object.entries(inputs)) {
    const folder = path.join(gamesRoot, template || id, 'native', 'ios');
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, filename), bytes);
  }
  app = await createWingServer({
    gamesRoot,
    homeDir: home,
    port: 0,
    getLanHosts: () => [],
    mobileEnv: {
      EGRET_RSDK_ROOT: process.env.EGRET_RSDK_ROOT,
      HOME: home,
      PATH: '',
      APPLE_TEAM_ID: marker,
      DEVECO_STUDIO_HOME: path.join(home, 'no-studio')
    }
  });
  return app.url;
}

test('a browser session can export mobile projects but cannot probe or invoke the signing tools', async t => {
  const url = await workbench(t, false);
  assert.equal((await fetch(url + exportRoute + 'mobile')).status, 200);
  const project = await fetch(url + exportRoute + 'ios.zip');
  assert.equal(project.status, 200);
  const files = unzipSync(new Uint8Array(await project.arrayBuffer()));
  assert.equal(JSON.parse(Buffer.from(files['wing-mobile.json'])).runtime, 'native');
  assert.ok(files['game/game.mjs']);
  assert.ok(!files['index.html']);
  assert.equal((await fetch(url + exportRoute + 'ios.zip?runtime=auto')).status, 400);
  assert.equal((await fetch(url + mobile + 'ios/app-store')).status, 403);
  const endpoint = url + mobile + 'ios/ipa';
  assert.equal((await fetch(endpoint)).status, 403);
  const res = await fetch(endpoint, { method: 'POST', headers: { origin: url, 'x-wing-mobile': 'build' } });
  assert.equal(res.status, 403);
});

test('a desktop build requires the workbench origin and header and refuses missing credentials before confirmation', async t => {
  const url = await workbench(t, true);
  const endpoint = url + mobile + 'ios/ipa';
  const post = headers => fetch(endpoint, { method: 'POST', headers });
  const header = { 'X-Wing-Mobile': 'build' };
  for (const fields of [
    header,
    { origin: url },
    { origin: 'null', ...header },
    { origin: 'https://example.invalid', ...header },
    { origin: url, 'X-Wing-Mobile': 'other' }
  ]) {
    assert.equal((await post(fields)).status, 403);
  }
  const result = await post({ origin: url, ...header });
  assert.equal(result.status, 400);
  const reason = await result.text();
  assert.match(reason, /APPLE_TEAM_ID/);
  assert.ok(!reason.includes(marker));
  const status = await (await fetch(endpoint)).json();
  assert.equal(status.ready, false);
  assert.equal(status.cli.shell, process.platform === 'win32' ? 'PowerShell' : '终端');
  assert.ok(status.cli.prefix.includes('egret-wing.mjs'));
  assert.ok(status.cli.prefix.includes(path.basename(process.execPath)));
  assert.equal(status.busy, false);
  assert.equal(status.job, undefined);
  assert.ok(!JSON.stringify(status).includes(marker));
});

test('store preflight stays local, unavailable to H5 and independent from template availability', async t => {
  const url = await workbench(t, true);
  const endpoint = url + mobile + 'ios/app-store';
  assert.equal((await fetch(endpoint + '?runtime=h5')).status, 400);
  const check = await (await fetch(endpoint + '?runtime=native')).json();
  assert.equal(check.ready, false);
  assert.ok(check.missing.some(text => text.includes('APPLE_TEAM_ID')));
  const info = await (await fetch(url + '/api/projects/' + id + '/release/originality')).json();
  assert.equal(info.status, 'incomplete');
  assert.equal(info.checked, 0);
  assert.deepEqual(info.ios, { privacyManifest: false, iosPlugins: [] });
  assert.ok(!JSON.stringify([info, check]).includes(marker));
  assert.equal((await fetch(url + exportRoute + 'ios.zip?runtime=native')).status, 200);
});

test('the review returns configuration presence without disclosure or a signing operation', async t => {
  const url = await workbench(t, true, {
    'PrivacyInfo.xcprivacy': marker,
    'plugins.json': JSON.stringify({ schemaVersion: 1, gameCenter: { leaderboardIDs: [marker], achievementIDs: [] } })
  });
  const response = await fetch(url + '/api/projects/' + id + '/release/originality');
  const info = await response.json();
  assert.deepEqual(info.ios, { privacyManifest: true, iosPlugins: ['gameCenter'] });
  assert.ok(!JSON.stringify(info).includes(marker));
});

test('an updated desktop does not offer the older installation CLI for mobile builds', async t => {
  const url = await workbench(t, true, {}, { installation: 'older' });
  for (const runtime of ['native', 'h5']) {
    const response = await fetch(url + mobile + 'android/apk?runtime=' + runtime);
    assert.equal(response.status, 200);
    const status = await response.json();
    assert.equal(status.cli, undefined);
    assert.match(status.cliIssue, /命令行.*引擎.*本机构建/);
    assert.ok(!status.missing.includes(status.cliIssue));
    assert.equal(status.ready, !status.missing.length);
    assert.ok(!JSON.stringify(status).includes(marker));
  }
});

test('a missing desktop CLI never directs a build to a program on PATH', async t => {
  const url = await workbench(t, true, {}, { installation: 'missing' });
  const response = await fetch(url + mobile + 'ios/simulator?runtime=h5');
  assert.equal(response.status, 200);
  const status = await response.json();
  assert.equal(status.cli, undefined);
  assert.match(status.cliIssue, /命令行.*本机构建/);
  assert.ok(!status.missing.includes(status.cliIssue));
});

test('desktop native preflight and export reject the same unavailable engine pin', async t => {
  const url = await workbench(t, true, {}, { pin: '7.6.0' });
  const info = await fetch(url + exportRoute + 'mobile?target=android&runtime=native');
  assert.equal(info.status, 409);
  const { error } = await info.json();
  assert.match(error, /7\.6\.0/);
  const endpoint = url + mobile + 'android/apk?runtime=native';
  const status = await fetch(endpoint);
  assert.equal(status.status, 409);
  assert.equal((await status.json()).error, error);
  const build = await fetch(endpoint, { method: 'POST', headers: { origin: url, 'x-wing-mobile': 'build' } });
  assert.equal(build.status, 400);
  assert.equal((await build.json()).error, error);
});

test('a missing RSDK blocks native export in the project summary, without affecting H5', async t => {
  const url = await workbench(t, true, {}, { missingKit: true });
  const get = async target => (await fetch(url + exportRoute + 'mobile' + target)).json();
  for (const target of ['ios', 'android', 'harmonyos']) {
    assert.match((await get('?target=' + target + '&runtime=native')).exportIssue, /RSDK/);
    assert.equal((await get('?target=' + target + '&runtime=h5')).exportIssue, undefined);
  }
  assert.equal((await fetch(url + exportRoute + 'ios.zip?runtime=native')).status, 400);
  assert.equal((await fetch(url + exportRoute + 'ios.zip?runtime=h5')).status, 200);
});

test('only the native iOS mobile summary reports the CDN without disclosing the asset list', async t => {
  const url = await workbench(t, true, { 'asset-packs.json': JSON.stringify(packs) });
  const get = async target => (await fetch(url + exportRoute + 'mobile' + target)).json();
  assert.deepEqual((await get('?target=ios&runtime=native')).iosAssetPlan, {
    baseURL: packs.baseURL,
    budgetBytes: packs.budgetBytes,
    packCount: 1
  });
  for (const target of ['', '?target=ios&runtime=h5', '?target=android&runtime=native'])
    assert.equal((await get(target)).iosAssetPlan, undefined);
});

const skip = !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to test the built workbench';
for (const desktop of [false, true]) {
  const surface = desktop ? 'desktop app' : 'browser';
  test('PC export describes the unsigned prototype and World3D limits in the ' + surface, { skip }, async t => {
    const url = await workbench(t, desktop, {}, { template: 'kitewake', missingKit: true, legacy: desktop });
    const { chromium } = await import('playwright-core');
    const browser = await chromium.launch({ headless: true, executablePath: process.env.WING_TEST_BROWSER_EXE });
    try {
      const page = await browser.newPage({ viewport: { width: 960, height: 720 } });
      const calls = [];
      page.on('request', req => {
        if (new URL(req.url()).pathname.endsWith('/pc/folder')) calls.push(req.method());
      });
      await page.goto(url);
      await page.getByTestId('open-publish-modal').click();
      const panel = page.getByTestId('pc-export');
      await panel.getByText(/World3D.*E3DB/).waitFor();
      if (desktop) await panel.locator('.mobile-prereq').waitFor();
      const copy = await panel.innerText();
      assert.match(copy, /原型/);
      assert.match(copy, /未签名/);
      assert.match(copy, /可组合.*World3D.*E3DB/);
      assert.match(copy, /Steam.*本地暂存/);
      assert.doesNotMatch(copy, /可上传 Steam|GL 兼容档/);
      assert.equal(await panel.getByTestId('btn-build-pc').count(), Number(desktop));
      if (desktop) {
        assert.match(copy, /Direct3D 12|Vulkan|Metal/);
        assert.ok(calls.length > 0 && calls.every(method => method === 'GET'));
      } else {
        assert.deepEqual(calls, []);
      }
    } finally {
      await browser.close();
    }
  });
}

test('native export explains a missing kit without promising a project or switching runtime', { skip }, async t => {
  const url = await workbench(t, true, {}, { missingKit: true, installation: 'older' });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.WING_TEST_BROWSER_EXE });
  try {
    const page = await browser.newPage();
    await page.goto(url);
    await page.frameLocator('[data-testid="main-stage-iframe"]').locator('canvas').first().waitFor();
    await page.getByTestId('open-publish-modal').click();
    const pc = page.getByTestId('pc-export');
    await pc.locator('.mobile-prereq').waitFor();
    assert.ok(await pc.getByTestId('btn-build-pc').isDisabled());
    const copy = await pc.innerText();
    assert.match(copy, /未签名/);
    assert.match(copy, /Steam.*本地暂存/);
    assert.doesNotMatch(copy, /World3D|可上传 Steam/);
    assert.equal(copy.includes('GL 兼容档'), process.platform !== 'darwin');
    const panel = page.getByTestId('mobile-export');
    const button = name => panel.getByRole('button', { name, exact: true });
    await button('iOS').click();
    const pending = page.waitForResponse(url + mobile + 'ios/app-store?runtime=native');
    await panel.getByRole('combobox', { name: '构建格式' }).selectOption('app-store');
    await pending;
    await button('重新检测').waitFor();
    assert.equal(await button('原生发行').getAttribute('aria-pressed'), 'true');
    assert.ok(await button('导出工程').isDisabled());
    assert.doesNotMatch(await panel.textContent(), /仍可导出工程/);
    assert.match(await panel.textContent(), /找不到适用于 Wing 的 RSDK/);
    const guide = panel.locator('.mobile-guide');
    await guide.locator('summary').click();
    async function checkUpdatedGuide() {
      await guide.getByText(/命令行.*引擎.*本机构建/).waitFor();
      assert.equal(await guide.locator('code, button').count(), 0);
      assert.doesNotMatch(await guide.textContent(), /egret-wing|加入 PATH/);
    }
    await checkUpdatedGuide();
    const h5 = page.waitForResponse(url + mobile + 'ios/simulator?runtime=h5');
    await button('H5 快速打包').click();
    await h5;
    await checkUpdatedGuide();
    assert.ok(await button('导出工程').isEnabled());
  } finally {
    await browser.close();
  }
});

test('mobile publishing keeps all three project downloads available without signing credentials', { skip }, async t => {
  const url = await workbench(t, true, {
    'asset-packs.json': JSON.stringify(packs),
    'plugins.json': JSON.stringify({ schemaVersion: 1, signInWithApple: {}, storeKit: { productIDs: [marker] } })
  });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ headless: true, executablePath: process.env.WING_TEST_BROWSER_EXE });
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 860 }, acceptDownloads: true });
    const unexpected = [];
    page.on('pageerror', err => unexpected.push(err.message));
    let preview;
    // Never allow this UI test to prompt for a native build.
    await page.route('**/api/desktop/mobile/**', async route => {
      const req = route.request();
      if (req.method() === 'GET') {
        if (!preview || !req.url().includes('/ios/app-store?')) return route.continue();
        // The server lets go of an idle socket after some seconds, and may do so just as this request takes it.
        const response = await route.fetch({ maxRetries: 2 });
        const status = await response.json();
        return route.fulfill({
          response,
          json: { ...status, job: { format: 'app-store', target: 'ios', ...preview } }
        });
      }
      unexpected.push(req.method() + ' ' + req.url());
      return route.abort();
    });
    await page.goto(url);
    await page.frameLocator('[data-testid="main-stage-iframe"]').locator('canvas').first().waitFor();
    await page.getByTestId('open-publish-modal').click();
    const panel = page.getByTestId('mobile-export');
    const button = name => panel.getByRole('button', { name, exact: true });
    await panel.getByText(/^org\.example\.game[a-f0-9]+$/).waitFor();
    assert.equal(await button('原生发行').getAttribute('aria-pressed'), 'true');
    await button('iOS').click();
    const delivery = panel.getByTestId('ios-asset-delivery');
    await delivery.getByText('缓存上限 64 MiB', { exact: false }).waitFor();
    const nativeDownload = page.waitForEvent('download');
    await button('导出工程').click();
    const exported = await nativeDownload;
    const content = unzipSync(fs.readFileSync(await exported.path()));
    assert.equal(JSON.parse(Buffer.from(content['wing-mobile.json'])).runtime, 'native');
    assert.ok(content['game/game.mjs']);
    assert.deepEqual(JSON.parse(Buffer.from(content['game/native/ios/asset-packs.json'])), packs);
    await exported.delete();
    await panel.getByRole('combobox', { name: '构建格式' }).selectOption('archive');
    assert.ok((await panel.locator('.mobile-guide code').textContent()).includes('--format archive --runtime native'));
    const review = panel.getByTestId('store-review');
    await review.getByText('模板对比不完整', { exact: false }).waitFor();
    assert.match(await panel.textContent(), /通过 Apple 登录/);
    assert.match(await panel.textContent(), /StoreKit/);
    assert.doesNotMatch(await panel.textContent(), /未声明可选插件|Game Center/);
    assert.ok(!(await panel.textContent()).includes(marker));
    const checkedStore = page.waitForResponse(url + mobile + 'ios/app-store?runtime=native');
    await panel.getByRole('combobox', { name: '构建格式' }).selectOption('app-store');
    assert.equal((await checkedStore).status(), 200);
    await panel.getByText('不会上传', { exact: false }).first().waitFor();
    assert.ok(
      (await panel.locator('.mobile-guide code').textContent()).includes('--format app-store --runtime native')
    );
    assert.ok(await button('本机构建').isDisabled());
    assert.ok((await panel.textContent()).includes('native/ios/PrivacyInfo.xcprivacy'));
    assert.ok((await panel.textContent()).includes('plugins.json'));
    await review.locator('summary').click();
    await review.getByText('真机复核', { exact: false }).waitFor();
    assert.equal(await panel.getByRole('button', { name: /上传/ }).count(), 0);
    // Controlled receipts exercise the labels only. No certificate or IPA is involved.
    preview = {
      state: 'complete',
      result: {
        version: '1.0.0',
        versionCode: 1,
        appId: 'studio.game.moon',
        out: 'local',
        file: 'export/fixture.ipa',
        signature: 'distribution',
        distributionSigned: true,
        uploaded: false,
        appleValidated: false,
        diagnostics: { status: 'pass', issues: [] },
        releaseCheckFile: 'release-check.json',
        packageReceiptFile: 'package-receipt.json',
        assetPacks: {
          directory: 'asset-packs',
          baseURL: packs.baseURL,
          budgetBytes: packs.budgetBytes,
          bytes: 2097152,
          resourceCount: 2,
          packCount: 1,
          uploaded: false,
          manifestSha256: 'c'.repeat(64)
        },
        symbols: { sourceMap: 'symbols/scene.js.map' }
      }
    };
    await button('重新检测').click();
    await panel.getByText('发行签名已核验', { exact: false }).waitFor();
    assert.ok((await panel.textContent()).includes('未上传 · 未经 Apple 验证'));
    assert.ok((await panel.textContent()).includes('symbols/scene.js.map'));
    assert.match(await delivery.textContent(), /2 个资源文件.*2 MiB.*未上传/);
    assert.match(await delivery.textContent(), /asset-packs\/.*cdn\.example\.org\/game\//);
    assert.equal(await delivery.getByRole('button').count(), 0);
    preview = {
      state: 'failed',
      error: '发行预检失败',
      diagnostics: { status: 'blocked', issues: [{ code: 'privacy', message: '核对清单用途' }] }
    };
    await button('重新检测').click();
    await panel.getByText('核对清单用途', { exact: false }).waitFor();
    assert.equal(await panel.getByText('发行签名已核验', { exact: false }).count(), 0);
    await button('H5 快速打包').click();
    assert.equal(await review.count(), 0);
    assert.equal(await delivery.count(), 0);
    assert.equal(await panel.locator('option[value="app-store"]').count(), 0);
    await button('编辑上架信息').click();
    const appId = 'com.example.moon';
    const input = page.getByTestId('release-app-id');
    await input.fill(appId);
    await page.getByTestId('release-build-number').fill('75');
    await page.getByTestId('btn-save-release').click();
    await panel.getByText(appId, { exact: true }).waitFor();
    // Both the mini-game and mobile sections refresh on save. A shared React key previously left a stale second panel.
    assert.equal(await panel.count(), 1);
    const select = panel.getByRole('combobox', { name: '构建格式' });
    for (const [target, label, format, missing] of [
      ['android', 'Android', 'release-apk', 'EGRET_ANDROID_KEYSTORE'],
      ['ios', 'iOS', 'ipa', 'APPLE_TEAM_ID'],
      ['harmonyos', 'HarmonyOS', 'signed-hap', 'WING_HARMONY_SIGN_DIR']
    ]) {
      await button(label).click();
      const checked = page.waitForResponse(url + mobile + target + '/' + format + '?runtime=h5');
      await select.selectOption(format);
      assert.equal((await checked).status(), 200);
      await panel.getByText(missing, { exact: false }).first().waitFor({ state: 'attached' });
      assert.ok(await button('本机构建').isDisabled());
      const command = await panel.locator('.mobile-guide code').textContent();
      assert.ok(command.includes("egret-wing.mjs' mobile build " + target + ' "." --format ' + format));
      assert.ok(command.includes('--runtime h5'));
      assert.ok(command.endsWith('/' + target + '-' + format + '-75"'));
      assert.ok(!(await panel.textContent()).includes(marker));
      const event = page.waitForEvent('download');
      await button('导出工程').click();
      const file = await event;
      const archive = unzipSync(fs.readFileSync(await file.path()));
      const receipt = JSON.parse(Buffer.from(archive['wing-mobile.json']).toString());
      assert.equal(receipt.target, target);
      assert.equal(receipt.appId, appId);
      assert.equal(receipt.versionCode, 75);
      assert.equal(createHash('sha256').update(archive[receipt.page]).digest('hex'), receipt.sha256);
      await file.delete();
    }
    assert.deepEqual(unexpected, []);
  } finally {
    await browser.close();
  }
});
