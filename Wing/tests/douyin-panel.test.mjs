// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

test('Douyin uses the selected Web game, local package APIs and IDE-only QR guidance', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to test the built workbench'
}, async t => {
  const { chromium } = await import('playwright-core');
  const { createWingServer, ROOT_DIR } = await import('../server/index.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-douyin-ui-'));
  const home = process.env.EGRET_WING_HOME;
  process.env.EGRET_WING_HOME = path.join(tmp, 'home');
  let app, browser;
  t.after(async () => {
    await browser?.close();
    await app?.close();
    if (home === undefined) delete process.env.EGRET_WING_HOME;
    else process.env.EGRET_WING_HOME = home;
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  const gamesRoot = path.join(tmp, 'games');
  const id = 'catch-the-moon';
  fs.cpSync(path.join(ROOT_DIR, 'tests/fixtures/games', id), path.join(gamesRoot, id), { recursive: true });
  app = await createWingServer({ gamesRoot, port: 0, getLanHosts: () => [] });
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  for (const route of ['verify-weapp', 'launch-devtools']) {
    const res = await fetch(new URL('/api/projects/' + id + '/' + route, app.url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'douyin ' })
    });
    assert.equal(res.status, 400);
  }
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  page.setDefaultTimeout(30000);
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  const project = '/api/projects/' + id;
  const cliPath = 'C:\\Program Files\\bytedanceide\\bytedanceide.exe';
  const buildDir = path.join(tmp, id + '-douyin-build');
  let conflict = false;
  const calls = [];
  const loading = {
    startup: { packages: ['start'], bytes: 200 },
    early: { packages: ['bonus'], bytes: 20 },
    stages: [{ id: 'lake', packages: ['bonus', 'lake-art'], bytes: 120 }],
    parts: [
      { name: 'start', root: 'base/', bytes: 200 },
      { name: 'lake-art', root: 'lake/', bytes: 100 }
    ],
    cdn: { mode: 'plan-only', origin: null, bytes: 0, files: [], hints: { whitelist: '抖音 downloadFile 域名' } }
  };
  const inspection = {
    mainBytes: 300,
    archiveBytes: 400,
    assetBytes: 320,
    fileCount: 4,
    tourist: true,
    loading,
    limits: { main: 800, total: 1200 },
    totalBytes: 620,
    canRequestPreview: true,
    contentSha256: 'stub'
  };
  // Exercise the real browser stage. Intercept all tool calls, including any unintended preview request.
  await page.route('**/api/**', async route => {
    const request = route.request();
    const url = new URL(request.url()).pathname;
    if (url === '/api/devtools/status') {
      return route.fulfill({ json: { wechat: { cliPath: 'wechat-only' }, douyin: { cliPath } } });
    }
    if (!/\/(?:verify-weapp|launch-devtools|doctor|wechat-preview)$/.test(url)) return route.continue();
    calls.push([url, request.method(), request.postDataJSON()]);
    if (url.endsWith('/doctor')) return route.fulfill({ json: { ok: true, message: 'IDE 已连接' } });
    const report = { ok: true, drawnFrames: 4, drawCalls: 10 };
    if (conflict)
      return route.fulfill({
        json: { ok: false, buildDir, launched: false, code: 'PROJECT_TYPE_CONFLICT', message: 'app.json 冲突' }
      });
    const json = url.endsWith('/verify-weapp')
      ? { ok: true, report, inspection, platform: { hints: [] } }
      : { ok: true, sandboxReport: report, inspection, buildDir, launched: false, qrDataUrl: 'data:image/png;base64,' };
    return route.fulfill({ json });
  });

  await page.goto(app.url);
  // The marks canvas can be visible before the game module loads.
  const stage = page.getByTestId('main-stage-iframe');
  const mainFrame = await (await stage.elementHandle()).contentFrame();
  await mainFrame.waitForFunction(() => {
    if (window.__stageBootError) throw new Error(window.__stageBootError);
    return Boolean(window.__wingController?.runtime?.rawGame);
  });
  await mainFrame.locator('canvas').first().waitFor();
  await page.getByTestId('open-publish-modal').click();
  await page.getByTestId('wechat-play').waitFor();
  // Release the background software renderer before the two phone previews.
  await mainFrame.evaluate(() => window.__wingController.setPaused(true));
  await stage.evaluate(frame => {
    frame.src = 'about:blank';
  });
  await stage.contentFrame().locator('canvas').first().waitFor({ state: 'detached' });
  await page.getByTestId('douyin-tab').click();
  const panel = page.getByRole('region', { name: '抖音小游戏调试' });
  const phoneStart = performance.now();
  await panel.getByTestId('douyin-play').click();
  const frame = panel.getByTestId('douyin-frame');
  const phone = frame.contentFrame();
  assert.equal(new URL(await frame.getAttribute('src'), app.url).searchParams.get('project'), id);
  assert.equal(new URL(await frame.getAttribute('src'), app.url).searchParams.get('preview'), 'douyin');
  assert.equal(
    await phone
      .locator('canvas')
      .filter({ visible: true })
      .first()
      .evaluate(() => {
        localStorage.setItem('isolated', 'test-douyin');
        return localStorage.getItem('isolated');
      }),
    'test-douyin'
  );
  t.diagnostic(`Douyin preview storage verified after ${Math.round(performance.now() - phoneStart)} ms.`);
  assert.match(await panel.innerText(), /网页模拟/);
  await panel.getByTestId('douyin-pause').click();
  await panel.getByRole('button', { name: '继续试玩' }).waitFor();
  await panel.getByTestId('douyin-play').click();
  assert.equal(await frame.count(), 0);

  await panel.getByTestId('douyin-settings').click();
  const cli = panel.getByTestId('douyin-cli');
  await panel.getByPlaceholder(cliPath).waitFor();
  await panel.getByTestId('douyin-doctor').click();
  await panel.getByText('IDE 已连接').waitFor();
  await panel.getByTestId('btn-verify-douyin').click();
  await panel.getByTestId('douyin-jsvm-report').waitFor();
  assert.match(await panel.getByTestId('douyin-loading-plan').innerText(), /预计首载\s*520 B/);
  assert.match(await panel.getByTestId('douyin-cdn-plan').innerText(), /抖音 downloadFile/);
  await panel.getByTestId('douyin-stages').click();
  assert.match(await panel.innerText(), /关卡 lake/);
  const downloaded = page.waitForEvent('download');
  await panel.getByTestId('douyin-cdn-download').click();
  const plan = await downloaded;
  assert.equal(plan.suggestedFilename(), 'douyin-cdn-plan.json');
  assert.deepEqual(JSON.parse(fs.readFileSync(await plan.path(), 'utf8')), loading.cdn);
  const zip = new URL(await panel.getByTestId('btn-export-douyin').getAttribute('href'), app.url);
  assert.equal(zip.pathname, project + '/export/douyin-minigame.zip');
  assert.equal(zip.searchParams.get('projectKey'), (await (await fetch(app.url + project)).json()).project.projectKey);
  assert.equal(await panel.getByTestId('wechat-preview').count(), 0);
  await panel.getByTestId('douyin-build').click();
  assert.equal(await panel.getByLabel('抖音工程目录').inputValue(), buildDir);
  await cli.fill('  ' + cliPath + '  ');
  await panel.getByTestId('btn-launch-douyin-devtools').click();
  await panel.getByTestId('douyin-launch-result').waitFor();
  assert.match(await panel.innerText(), /手动导入/);
  assert.match(await panel.innerText(), /抖音 IDE.*扫码/);
  assert.doesNotMatch(await panel.innerText(), /微信|上传开发版本/);
  assert.equal(await panel.locator('img, a[href*="weixin.qq.com"]').count(), 0);
  assert.deepEqual(calls, [
    ['/api/devtools/douyin/doctor', 'POST', {}],
    [project + '/douyin/verify-weapp', 'POST', { platform: 'douyin' }],
    [project + '/douyin/launch-devtools', 'POST', { platform: 'douyin', launch: false }],
    [project + '/douyin/launch-devtools', 'POST', { platform: 'douyin', launch: true, customCliPath: cliPath }]
  ]);
  conflict = true;
  await panel.getByTestId('douyin-build').click();
  await panel.getByText('app.json 冲突').waitFor();
  assert.equal(await panel.getByTestId('douyin-manual').count(), 0);
  await page.getByTestId('wechat-tab').click();
  await page.getByTestId('btn-verify-weapp').waitFor();
  assert.equal(await page.getByTestId('douyin-launch-result').count(), 0);
  assert.equal(await page.getByTestId('wechat-cli').inputValue(), '');
  const wechatStart = performance.now();
  await page.getByTestId('wechat-play').click();
  const wechat = page.getByTestId('wechat-frame').contentFrame();
  assert.equal(
    await wechat
      .locator('canvas')
      .filter({ visible: true })
      .first()
      .evaluate(() => localStorage.getItem('isolated')),
    null
  );
  t.diagnostic(`WeChat preview storage verified after ${Math.round(performance.now() - wechatStart)} ms.`);
  assert.deepEqual(failures, []);
});
