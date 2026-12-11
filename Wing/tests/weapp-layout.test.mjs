// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

test('WeChat layout test uses the selected game, separate saves, real stage messages and the local archive', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to test the built workbench'
}, async t => {
  const { chromium } = await import('playwright-core');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-wechat-ui-'));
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
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  const failures = [];
  page.on('pageerror', e => failures.push(e.message));
  page.setDefaultTimeout(30000);
  await page.goto(app.url);
  const stage = page.frameLocator('[data-testid="main-stage-iframe"]');
  await stage.locator('canvas').first().waitFor();
  await stage.locator('body').evaluate(() => localStorage.setItem('sample', 'studio'));
  await page.getByTestId('open-publish-modal').click();
  const panel = page.getByRole('region', { name: '微信小游戏调试' });
  await panel.getByTestId('wechat-play').click();
  const phone = page.frameLocator('[data-testid="wechat-frame"]');
  const state = () =>
    phone.locator('body').evaluate(() => ({
      width: innerWidth,
      height: innerHeight,
      name: localStorage.getItem('sample'),
      top: globalThis.__WING_SAFE_INSETS__.top
    }));
  const guide = phone.locator('#safe-area-guide');
  await guide.waitFor();
  assert.deepEqual(await state(), { width: 844, height: 390, name: null, top: 0 });
  await phone.locator('body').evaluate(() => localStorage.setItem('sample', 'test'));
  await panel.getByRole('button', { name: '暂停试玩' }).click();
  const phoneFrame = await (await page.getByTestId('wechat-frame').elementHandle()).contentFrame();
  await phoneFrame.waitForFunction(() => window.__wingController?.runtime?.pausedByStudio);
  await panel.getByRole('button', { name: '继续试玩' }).click();
  await phoneFrame.waitForFunction(() => window.__wingController?.runtime?.pausedByStudio === false);
  await panel.getByRole('button', { name: '安全区', exact: true }).click();
  await guide.waitFor({ state: 'hidden' });
  await panel.getByRole('button', { name: '转为竖屏' }).click();
  await panel.getByLabel('预览尺寸').selectOption('1');
  await panel.getByRole('button', { name: '安全区', exact: true }).click();
  await guide.waitFor();
  await phone.locator('canvas').first().waitFor();
  assert.deepEqual(await state(), { width: 360, height: 640, name: 'test', top: 44 });
  assert.equal(await stage.locator('body').evaluate(() => localStorage.getItem('sample')), 'studio');
  await panel.getByTestId('wechat-play').click();
  assert.equal(await page.getByTestId('wechat-frame').count(), 0);
  // The two live layouts have finished their checks. Release the background
  // SwiftShader stage before starting the independent JSVM acceptance run.
  await stage.locator('body').evaluate(() => window.__wingController.setPaused(true));
  await page.getByTestId('main-stage-iframe').evaluate(frame => {
    frame.src = 'about:blank';
  });
  await stage.locator('canvas').first().waitFor({ state: 'detached' });
  await panel.getByTestId('btn-verify-weapp').click();
  const report = panel.getByTestId('weapp-jsvm-report');
  // Allow both bounded worker stages and HTTP delivery on a software-rendering runner.
  await report.waitFor({ timeout: 75000 });
  assert.match(await report.innerText(), /预检通过/);
  assert.match(await panel.getByTestId('wechat-loading-plan').innerText(), /预计首载/);
  const downloaded = page.waitForEvent('download');
  await panel.getByTestId('wechat-cdn-download').click();
  const plan = JSON.parse(fs.readFileSync(await (await downloaded).path(), 'utf8'));
  assert.equal(plan.mode, 'plan-only');
  assert.ok(Array.isArray(plan.files));
  await panel.getByTestId('wechat-build').click();
  const dir = panel.getByLabel('微信工程目录');
  const build = await dir.inputValue({ timeout: 75000 });
  assert.ok(fs.existsSync(path.join(build, 'game.js')));
  assert.equal(JSON.parse(fs.readFileSync(path.join(build, 'project.config.json'))).compileType, 'game');
  assert.match(await panel.innerText(), /游客 AppID/);
  assert.deepEqual(failures, []);
});
