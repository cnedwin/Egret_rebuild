// SPDX-License-Identifier: Apache-2.0
// The production UI and loopback API, with a temporary profile and a receiver that cannot send over the network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';
import { lockOf, takeFileLock } from '../server/durable-file.mjs';

const executablePath = process.env.WING_TEST_BROWSER_EXE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE to run the built Wing privacy settings in Chromium';
const target = 'http://127.0.0.1:4790/api/wing/usage/v2';

async function workbench(t, { desktop = false, blocked = false } = {}) {
  const { chromium } = await import('playwright-core');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-privacy-'));
  const homeDir = path.join(root, 'home');
  const gamesRoot = path.join(root, 'games');
  const channel = desktop ? 'desktop' : 'npm';
  const setting = path.join(homeDir, 'usage-v2-' + channel + '.json');
  const legacy = path.join(homeDir, 'telemetry.json');
  const legacyBytes = '{"enabled":true,"id":"legacy-never-reuse"}';
  const original = process.env;
  let browser, app;
  t.after(async () => {
    try {
      await browser?.close();
      await app?.close();
      assert.equal(fs.readFileSync(legacy, 'utf8'), legacyBytes);
    } finally {
      process.env = original;
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  fs.mkdirSync(homeDir);
  fs.writeFileSync(legacy, legacyBytes);
  if (blocked) fs.writeFileSync(setting, JSON.stringify({ v: 2, enabled: true, id: crypto.randomUUID() }));
  fs.cpSync(path.join(ROOT_DIR, 'games/five-lanterns'), path.join(gamesRoot, 'five-lanterns'), { recursive: true });
  browser = await chromium.launch({ executablePath, headless: true });
  process.env = {
    ...original,
    HOME: root,
    USERPROFILE: root,
    EGRET_WING_HOME: homeDir,
    EGRET_WING_TELEMETRY: blocked ? '0' : ''
  };
  const received = [];
  const local = [];
  app = await createWingServer({
    port: 0,
    gamesRoot,
    homeDir,
    protectTemplates: true,
    isDesktopShell: desktop,
    mobileEnv: {},
    telemetryUrl: target,
    telemetryFetch: async (url, options) => {
      received.push({ url, data: JSON.parse(options.body) });
      return new Response(null, { status: 204 });
    }
  });
  const page = await browser.newPage({ viewport: { width: 1240, height: 800 } });
  const by = id => page.getByTestId(id);
  const open = async () => {
    const menu = by('open-more-menu');
    await menu.click();
    try {
      await by('open-privacy').click();
    } catch (error) {
      t.diagnostic(
        'More menu: ' +
          JSON.stringify(
            await page
              .evaluate(() => ({
                expanded: document.querySelector('[data-testid="open-more-menu"]')?.getAttribute('aria-expanded'),
                items: document.querySelectorAll('[role="menuitem"]').length,
                focus: document.activeElement?.closest('[data-testid]')?.getAttribute('data-testid'),
                hub: !!document.querySelector('[data-testid="project-hub"]'),
                visibility: document.visibilityState
              }))
              .catch(() => null)
          ) +
          ', page errors: ' +
          errors.length
      );
      throw error;
    }
    await by('wing-privacy').waitFor();
    if (desktop) await by('wing-privacy').getByRole('button', { name: 'English' }).click();
  };
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().includes('/api/insights/')) local.push(request.postDataJSON());
  });
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin !== new URL(app.url).origin && url.origin !== app.orchestrator.previewOrigin) return route.abort();
    if (desktop && url.pathname === '/stage.html')
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    return route.continue();
  });
  const status = async value => by('privacy-status').filter({ hasText: value }).waitFor({ timeout: 5000 });
  const events = () => received.map(row => row.data.event);
  const observed = async event => {
    for (let i = 0; i < 100 && !events().includes(event); i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.ok(events().includes(event), 'missing event ' + event + ' from ' + events().join(', '));
  };
  await page.goto(app.url);
  await by('project-hub').waitFor();
  return { page, by, open, status, setting, errors, received, local, observed, events };
}

test('the project hub never requires consent and only actions after consent reach the receiver', { skip }, async t => {
  const { page, by, open, status, setting, errors, received, local, observed, events } = await workbench(t);
  const notice = by('privacy-notice');
  await notice.getByText('了解与选择').click();
  await status('npm 版 · 已关闭');
  const dialog = by('wing-privacy');
  const copy = await dialog.innerText();
  for (const phrase of [
    '随机安装标识',
    '提示词',
    '原始 IP',
    '35 天',
    '导出平台',
    '操作系统类别',
    '启动渠道',
    '桌面版和 npm 版分别设置'
  ])
    assert.ok(copy.includes(phrase));
  assert.equal(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  if (process.env.WING_PRIVACY_CAPTURE)
    await page.screenshot({ path: path.join(process.env.WING_PRIVACY_CAPTURE, 'privacy-zh.png') });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  assert.equal(fs.existsSync(setting), false);
  await by('hub-back').click();
  const stage = await (await by('main-stage-iframe').elementHandle()).contentFrame();
  await stage.waitForFunction(
    () => !!window.__wingController?.runtime.stepOne && !document.getElementById('egret-boot-splash')
  );
  const play = async () => {
    const box = await by('main-stage-iframe').boundingBox();
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    // The browser sends the pointer by the picture on the screen, which may still show what covered the stage until now.
    // A person waits to see the game: so does this, for the stage to feel the pointer.
    await stage.evaluate(() => {
      window.pointed = false;
      window.addEventListener('pointermove', () => (window.pointed = true), { once: true, capture: true });
    });
    for (let n = 0; !(await stage.evaluate(() => window.pointed)); n++) {
      assert.ok(n < 200, 'the stage never felt the pointer');
      await page.mouse.move(x, y + (n % 2));
      await page.waitForTimeout(25);
    }
    await page.mouse.click(x, y);
  };
  await play();
  await by('dock-tab-shader').click();
  await by('dock-tab-chat').click();
  assert.deepEqual(local, []);
  assert.deepEqual(received, []);
  await by('open-project-hub').click();
  await notice.getByText('保持关闭').click();
  await notice.waitFor({ state: 'hidden' });
  assert.deepEqual(JSON.parse(fs.readFileSync(setting, 'utf8')), { v: 2, enabled: false, generation: 1 });
  await open();
  await by('privacy-enable').click();
  await status('npm 版 · 已开启');
  await observed('first_open');
  await page.keyboard.press('Escape');
  await by('hub-back').click();
  assert.deepEqual(events(), ['first_open'], 'no replay of actions before consent');
  await play();
  await observed('play');
  await play();
  await by('dock-tab-shader').click();
  await observed('feature');
  await by('dock-tab-chat').click();
  await by('open-more-menu').click();
  await by('open-code-modal').click();
  const source = by('module-editor-textarea');
  await source.fill((await source.inputValue()) + '\n// private editing fixture\n');
  await by('btn-save-module').click();
  await observed('edit');
  await observed('project_open');
  await by('modular-code-modal').locator('.modal-header button').click();
  assert.equal(events().filter(event => event === 'play').length, 1);
  assert.ok(received.every(row => row.url === target && row.data.channel === 'npm'));
  assert.doesNotMatch(JSON.stringify(received), /private editing fixture|five-lanterns|legacy-never-reuse/);
  assert.deepEqual(local.slice(0, 4), [
    { enabled: false },
    { enabled: true },
    { event: 'play' },
    { event: 'feature', dimension: 'shader' }
  ]);
  await open();
  await by('privacy-disable').click();
  await status('npm 版 · 已关闭');
  assert.deepEqual(JSON.parse(fs.readFileSync(setting, 'utf8')), { v: 2, enabled: false, generation: 3 });
  const sent = received.length;
  const posts = local.length;
  await page.keyboard.press('Escape');
  await by('dock-tab-shader').click();
  await page.reload();
  await by('dock-tab-chat').waitFor();
  await open();
  await status('npm 版 · 已关闭');
  assert.equal(local.length, posts);
  assert.equal(received.length, sent);
  assert.deepEqual(errors, []);
});

test('an earlier opt-in cannot overwrite another window turning sharing off', { skip }, async t => {
  const { page, by, open, status, setting, received } = await workbench(t, { desktop: true });
  const api = new URL('/api/insights/consent', page.url());
  await open();
  await status('Desktop · Off');
  const held = page.waitForRequest(req => req.url() === api.href && req.method() === 'POST');
  const result = page.waitForResponse(res => res.url() === api.href && res.request().method() === 'POST');
  const release = Promise.withResolvers();
  await page.route(
    api.href,
    async route => {
      await release.promise;
      await route.continue();
    },
    { times: 1 }
  );
  try {
    await by('privacy-enable').click();
    await held;
    const refusal = await page.request.post(api.href, {
      headers: { origin: api.origin },
      data: { enabled: false }
    });
    assert.equal(refusal.status(), 200);
    assert.equal((await refusal.json()).enabled, false);
  } finally {
    release.resolve();
  }
  const response = await result;
  assert.equal(
    JSON.parse(fs.readFileSync(setting, 'utf8')).enabled,
    false,
    'the last refusal must survive a late opt-in'
  );
  assert.equal(response.status(), 409);
  await status('Could not confirm');
  assert.equal(await by('privacy-enable').count(), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(setting, 'utf8')), { v: 2, enabled: false, generation: 1 });
  assert.deepEqual(received, []);
  await by('wing-privacy').getByText('Reload setting').click();
  await status('Desktop · Off');
  await by('privacy-enable').click();
  await status('Desktop · On');
});

test('an unreadable saved choice offers withdrawal without requiring another opt-in', { skip }, async t => {
  const { page, by, open, status, setting, observed, received } = await workbench(t, { desktop: true });
  await open();
  await by('privacy-enable').click();
  await status('Desktop · On');
  await observed('first_open');
  await page.keyboard.press('Escape');
  fs.writeFileSync(setting, '{"v":2,"enabled":true,');
  await open();
  await status('Could not confirm');
  assert.equal(await by('privacy-enable').count(), 0);
  await by('privacy-disable').click();
  await status('Desktop · Off');
  assert.deepEqual(JSON.parse(fs.readFileSync(setting, 'utf8')), { v: 2, enabled: false, generation: 1 });
  assert.deepEqual(
    received.map(row => row.data.event),
    ['first_open']
  );
});

test('a disabled desktop keeps withdrawal available in the English narrow workbench', { skip }, async t => {
  const { page, by, open, status, setting, errors, received, local } = await workbench(t, {
    desktop: true,
    blocked: true
  });
  await by('open-more-menu').click();
  await by('toggle-egret-theme').click();
  await page.setViewportSize({ width: 390, height: 560 });
  await open();
  await status('Desktop · The environment or local settings disable sharing.');
  assert.equal(await by('privacy-notice').count(), 0);
  assert.equal(await by('privacy-enable').count(), 0);
  assert.equal(await by('privacy-disable').evaluate(el => el.getBoundingClientRect().bottom < innerHeight), true);
  const dialog = by('wing-privacy');
  assert.match(await dialog.innerText(), /up to 35 days/);
  assert.match(await dialog.innerText(), /launch channel/);
  assert.equal(await dialog.getAttribute('lang'), 'en');
  assert.equal(await page.locator('html').getAttribute('lang'), 'zh-CN');
  assert.equal(
    await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().bottom <= innerHeight),
    true
  );
  if (process.env.WING_PRIVACY_CAPTURE)
    await page.screenshot({ path: path.join(process.env.WING_PRIVACY_CAPTURE, 'privacy-en.png') });
  await dialog.getByRole('button', { name: '中文' }).click();
  await status('桌面版 · 环境或本机设置已禁用统计。');
  assert.equal(await dialog.getAttribute('lang'), 'zh');
  await by('privacy-disable').click();
  await by('privacy-disable').waitFor({ state: 'hidden' });
  assert.deepEqual(JSON.parse(fs.readFileSync(setting, 'utf8')), { v: 2, enabled: false, generation: 1 });
  assert.deepEqual(local, [{ enabled: false }]);
  assert.deepEqual(received, []);
  assert.deepEqual(errors, []);
});

test('the desktop does not assume consent after a malformed read or failed save', { skip }, async t => {
  const { page, by, open, status, setting, errors, received, observed } = await workbench(t, { desktop: true });
  const api = '**/api/insights/consent';
  await by('privacy-notice').waitFor();
  await page.route(api, route => route.fulfill({ json: { enabled: true } }), { times: 1 });
  await open();
  await status('Could not confirm');
  assert.equal(await by('privacy-enable').count(), 0);
  await by('wing-privacy').getByText('Reload setting').click();
  await status('Desktop · Off');
  await page.route(api, route => route.fulfill({ status: 503, json: { ok: false } }), { times: 1 });
  await by('privacy-enable').click();
  await status('Could not confirm');
  assert.equal(fs.existsSync(setting), false);
  assert.deepEqual(received, []);
  await by('wing-privacy').getByText('Reload setting').click();
  await status('Desktop · Off');
  await by('privacy-enable').click();
  await status('Desktop · On');
  await observed('first_open');
  assert.equal(received[0].data.channel, 'desktop');
  await page.keyboard.press('Escape');
  assert.equal(await by('open-more-menu').evaluate(button => document.activeElement === button), true);
  await page.reload();
  await open();
  await status('Desktop · On');
  await by('privacy-disable').click();
  await status('Desktop · Off');
  assert.equal('id' in JSON.parse(fs.readFileSync(setting, 'utf8')), false);
  assert.deepEqual(errors, []);
});

test('a failed withdrawal pauses only this process and can be retried after reopening', { skip }, async t => {
  const { page, by, open, status, setting, errors, received, local, observed } = await workbench(t, { desktop: true });
  await open();
  await by('privacy-enable').click();
  await status('Desktop · On');
  await observed('first_open');
  const before = fs.readFileSync(setting, 'utf8');
  const release = takeFileLock(lockOf(setting));
  try {
    const response = page.waitForResponse(
      r => r.url().endsWith('/api/insights/consent') && r.request().method() === 'POST'
    );
    await by('privacy-disable').click();
    assert.equal((await response).status(), 503);
    await status('Could not confirm that sharing stopped');
    assert.equal(await by('privacy-enable').count(), 0);
    await by('wing-privacy').getByText('Reload setting').click();
    await status('Only this process has paused sharing');
    assert.match(await by('privacy-status').innerText(), /Other workbenches.*after a restart/);
    assert.match(await by('privacy-disable').innerText(), /Retry turning off/);
    assert.equal(fs.readFileSync(setting, 'utf8'), before);
    await page.reload();
    await page.setViewportSize({ width: 390, height: 560 });
    await open();
    await status('Only this process has paused sharing');
    assert.equal(await by('privacy-enable').count(), 0);
    assert.equal(await by('privacy-disable').evaluate(el => el.getBoundingClientRect().bottom < innerHeight), true);
    assert.equal(await by('wing-privacy').evaluate(el => el.scrollWidth <= el.clientWidth), true);
    if (process.env.WING_PRIVACY_CAPTURE)
      await page.screenshot({ path: path.join(process.env.WING_PRIVACY_CAPTURE, 'privacy-retry.png') });
    await by('wing-privacy').getByRole('button', { name: '中文' }).click();
    await status('仅当前进程已暂停发送');
    assert.match(await by('privacy-status').innerText(), /其他工作台或重启后/);
    assert.doesNotMatch(await by('privacy-status').innerText(), /已关闭/);
  } finally {
    release();
  }
  await by('privacy-disable').click();
  await status('桌面版 · 已关闭');
  assert.deepEqual(JSON.parse(fs.readFileSync(setting, 'utf8')), { v: 2, enabled: false, generation: 2 });
  assert.deepEqual(local, [{ enabled: true }, { enabled: false }, { enabled: false }]);
  assert.deepEqual(
    received.map(item => item.data.event),
    ['first_open']
  );
  assert.deepEqual(errors, []);
});

test('a lost withdrawal request cannot silently restore the old consent on a fresh read', { skip }, async t => {
  const { page, by, open, status, setting, local, observed } = await workbench(t, { desktop: true });
  await open();
  await by('privacy-enable').click();
  await status('Desktop · On');
  await observed('first_open');
  await page.route('**/api/insights/consent', route => route.abort('timedout'), { times: 1 });
  await by('privacy-disable').click();
  await status('Could not confirm that sharing stopped');
  assert.equal(JSON.parse(fs.readFileSync(setting, 'utf8')).enabled, true);
  const read = page.waitForResponse(r => r.url().endsWith('/api/insights/consent') && r.request().method() === 'GET');
  await by('wing-privacy').getByText('Reload setting').click();
  assert.equal((await (await read).json()).enabled, true);
  await status('Wing may still send data');
  assert.equal(await by('privacy-enable').count(), 0);
  await by('privacy-disable').click();
  await status('Desktop · Off');
  assert.deepEqual(local, [{ enabled: true }, { enabled: false }, { enabled: false }]);
  assert.deepEqual(JSON.parse(fs.readFileSync(setting, 'utf8')), { v: 2, enabled: false, generation: 2 });
});
