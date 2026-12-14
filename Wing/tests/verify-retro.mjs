// SPDX-License-Identifier: Apache-2.0
// Build Wing first. A temporary home keeps template copies, model preferences and edits off the creator's projects.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';

const executablePath = [
  process.env.WING_TEST_BROWSER_EXE,
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/chromium'
].find(file => file && fs.existsSync(file));
if (!executablePath) throw Error('Set WING_TEST_BROWSER_EXE to a Chromium browser.');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'wing-retro-')));
const games = path.join(root, 'games');
const screenshotDir = process.env.WING_SCREENSHOT_DIR;
let app, browser, page;
const shot = async name => {
  if (!screenshotDir) return;
  fs.mkdirSync(screenshotDir, { recursive: true });
  await page.screenshot({ path: path.join(screenshotDir, name + '.png') });
};
const id = name => page.getByTestId(name);
const click = name => id(name).click();
const errors = [];
try {
  process.env.EGRET_WING_HOME = path.join(root, 'home');
  fs.mkdirSync(process.env.EGRET_WING_HOME);
  fs.writeFileSync(
    path.join(process.env.EGRET_WING_HOME, 'providers.local.json'),
    JSON.stringify({ preferredBrain: 'builtin-synth' })
  );
  fs.cpSync(path.join(ROOT_DIR, 'games', 'five-lanterns'), path.join(games, 'five-lanterns'), { recursive: true });
  fs.cpSync(path.join(ROOT_DIR, 'tests', 'fixtures', 'games'), games, { recursive: true });
  const windowsEntry = path.join(games, 'five-lanterns', 'src', 'main.ts');
  fs.writeFileSync(windowsEntry, fs.readFileSync(windowsEntry, 'utf8').replace(/\r?\n/g, '\r\n'));
  app = await createWingServer({ gamesRoot: games, protectTemplates: true, host: '127.0.0.1', port: 0 });
  browser = await chromium.launch({ executablePath, headless: true });
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.setDefaultTimeout(14000);
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(app.url, { waitUntil: 'domcontentloaded' });
  await id('project-select').locator('option[value="five-lanterns"]').waitFor({ state: 'attached' });
  await id('project-select').selectOption('five-lanterns');
  await click('mode-retro');
  await id('retro-layout').waitFor();
  // A delayed frame must never replace a local keystroke or move the caret in a game-authored label.
  await page.locator('[data-testid^="retro-layer-wing_ui_"]').first().click();
  const words = id('retro-text');
  await words.selectText();
  await words.pressSequentially('ABCDEFGHIJKLMN');
  assert.equal(await words.inputValue(), 'ABCDEFGHIJKLMN');
  await words.evaluate(el => el.setSelectionRange(0, 0));
  await words.pressSequentially('9876', { delay: 45 });
  assert.equal(await words.inputValue(), '9876ABCDEFGHIJKLMN');
  await page.getByRole('button', { name: '还原场景设置' }).click();
  const title = page.locator('.rw-box.active');
  const titleBox = await title.boundingBox();
  await page.mouse.move(titleBox.x + titleBox.width / 2, titleBox.y + titleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(6, 6, { steps: 8 });
  await page.mouse.up();
  await page.getByRole('button', { name: '还原场景设置' }).click();
  await click('retro-add-popup-panel');
  await id('retro-text').fill('仲夏游园会');
  await id('retro-popup-body').fill('收集七盏花灯，领取限定头像。');
  await id('retro-popup-button').fill('收下祝福');
  await page.locator('.rw-box.active').waitFor();
  await page.getByRole('button', { name: '朱砂' }).click();
  await page.frameLocator('[data-testid=retro-stage]').locator('#egret-boot-splash').waitFor({ state: 'detached' });
  await shot('01-layout');
  const bounds = await page.locator('.rw-box.active').boundingBox();
  const before = Number(await id('retro-y').inputValue());
  await page.mouse.move(bounds.x + 30, bounds.y + 25);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 30, bounds.y - 20, { steps: 6 });
  await page.mouse.up();
  const after = Number(await id('retro-y').inputValue());
  assert.ok(after < before);
  await click('retro-undo');
  assert.equal(Number(await id('retro-y').inputValue()), before);
  await click('retro-redo');
  assert.equal(Number(await id('retro-y').inputValue()), after);
  await click('retro-tab-source');
  await click('confirm-cancel');
  assert.equal(await id('retro-text').inputValue(), '仲夏游园会');
  await click('retro-hidden');
  await click('retro-add-scale9-btn');
  await id('retro-text').fill('游园会');
  await id('retro-width').fill('86');
  await id('retro-x').fill('390');
  await id('retro-y').fill('441');
  await id('retro-action').selectOption('open-popup');
  await click('retro-play');
  await page.locator('.rw-overlay').waitFor({ state: 'detached' });
  await click('retro-play');
  await click('retro-save');
  await page.waitForFunction(() => document.querySelector('[data-testid=project-select]')?.value !== 'five-lanterns');
  await page.locator('.rw-layer').filter({ hasText: '仲夏游园会' }).first().click();
  await page.locator('.rw-box.active').waitFor();
  const copy = await id('project-select').inputValue();
  const getProject = () => fetch(app.url + '/api/projects/' + encodeURIComponent(copy)).then(r => r.json());
  const saved = await getProject();
  assert.equal(saved.layout.uiWidgets[0].bodyText, '收集七盏花灯，领取限定头像。');
  assert.equal(saved.layout.uiWidgets[1].action, 'open-popup');
  assert.equal(JSON.parse(fs.readFileSync(path.join(games, 'five-lanterns', 'layout.json'))).uiWidgets, undefined);
  console.log('Layout OK', after, browser.version());
  let requests = 0;
  await page.route('**/api/retro-advice', route => {
    requests++;
    const body = route.request().postDataJSON();
    if (body.kind === 'source') {
      if (requests === 2) {
        assert.equal(body.selection.code, 'loadData');
        assert.equal(body.selection.row, 4);
        return route.fulfill({ json: { summary: '仅在选区内', patch: { replacement: 'loadAllData' } } });
      }
      assert.equal(body.selection.code, '21 * 2');
      return route.fulfill({ json: { summary: '数值翻倍', patch: { replacement: '42 * 2' } } });
    }
    assert.ok(!body.selection.code);
    return route.fulfill({ json: { summary: '提高对比度', patch: { color: '#ffe4ae', backgroundColor: '#561934' } } });
  });
  await click('retro-ai-widget');
  await page.getByLabel('调整要求').fill('换成朱砂色');
  await page.getByText('获取建议', { exact: true }).click();
  await page.getByText('应用到草稿', { exact: true }).click();
  assert.equal(await id('retro-backgroundColor').inputValue(), '#561934');
  await click('retro-undo');
  assert.equal(requests, 1);
  await click('retro-tab-source');
  const editor = id('retro-source-editor');
  await editor.waitFor();
  assert.equal(
    await page
      .locator('.rs-tree nav button')
      .filter({ hasText: /\.m?js$/ })
      .count(),
    0
  );
  const initial = await editor.inputValue();
  assert.match(initial, /wingPlay/);
  const status = value =>
    page.waitForFunction(
      expected => document.querySelector('[data-testid=retro-preview-status]')?.textContent === expected,
      value
    );
  await status('运行中');
  const first = await id('retro-source-preview').getAttribute('src');
  await page.locator('.toast-banner').waitFor({ state: 'detached' });
  await page
    .frameLocator('[data-testid=retro-source-preview]')
    .locator('#egret-boot-splash')
    .waitFor({ state: 'detached' });

  assert.ok(await id('retro-source-save').isDisabled());
  await editor.evaluate(el => {
    const at = el.value.indexOf('loadData');
    el.focus();
    el.setSelectionRange(at, at + 'loadData'.length);
  });
  await click('retro-ai-source');
  await page.getByLabel('调整要求').fill('重命名');
  await page.getByText('获取建议', { exact: true }).click();
  await page.getByText('应用到草稿', { exact: true }).waitFor();
  await page.getByText('取消', { exact: true }).filter({ visible: true }).click();
  assert.equal(await editor.inputValue(), initial);
  await editor.fill('  if (ready) {}');
  await editor.press('ArrowLeft');
  await editor.press('Enter');
  assert.equal(await editor.inputValue(), '  if (ready) {\n    \n  }');
  await editor.fill('one\ntwo\nthree');
  await editor.evaluate(el => el.setSelectionRange(0, 8));
  await editor.press('Tab');
  assert.equal(await editor.inputValue(), '  one\n  two\nthree');
  await editor.press('Shift+Tab');
  assert.equal(await editor.inputValue(), 'one\ntwo\nthree');
  await editor.fill('wing.ui.butt');
  await page.locator('.rs-hints button[aria-pressed=true]').waitFor();
  await editor.press('Tab');
  assert.equal(await editor.inputValue(), 'wing.ui.button');
  await editor.fill(initial + '\nconst broken = (((;');
  await status('编译失败');
  assert.equal(await id('retro-source-preview').getAttribute('src'), first);
  await editor.fill(initial + '\nconst testScore:number=21*2;\ndocument.title = String(testScore);');
  await status('运行中');
  assert.notEqual(await id('retro-source-preview').getAttribute('src'), first);
  assert.equal(await (await (await id('retro-source-preview').elementHandle()).contentFrame()).title(), '42');
  assert.equal(
    (await getProject()).sourceFiles.find(f => f.path === 'src/main.ts').content,
    initial.replace(/\n/g, '\r\n')
  );
  const edited = page.waitForResponse(r => r.url().endsWith('/files') && r.request().method() === 'POST');
  await click('retro-source-save');
  assert.equal((await edited).status(), 200);
  await page.waitForFunction(() => document.querySelector('[data-testid=retro-source-save]').disabled);
  assert.match(
    (await getProject()).sourceFiles.find(f => f.path === 'src/main.ts').content,
    /const testScore: number = 21 \* 2;/
  );
  await status('运行中');
  await page.locator('.toast-banner').waitFor({ state: 'detached' });
  await editor.press('ControlOrMeta+Home');
  await page
    .frameLocator('[data-testid=retro-source-preview]')
    .locator('#egret-boot-splash')
    .waitFor({ state: 'detached' });
  await shot('02-source');
  await page.setViewportSize({ width: 1100, height: 730 });
  await status('运行中');
  await page.locator('.toast-banner').waitFor({ state: 'detached' });
  await shot('02-source-narrow');
  await editor.evaluate(el => {
    const n = el.value.indexOf('21 * 2');
    el.focus();
    el.setSelectionRange(n, n + 6);
  });
  await click('retro-ai-source');
  await page.getByLabel('调整要求').fill('翻倍');
  await page.getByText('获取建议', { exact: true }).click();
  await page.getByText('应用到草稿', { exact: true }).click();
  assert.match(await editor.inputValue(), /42 \* 2/);
  await editor.press('ControlOrMeta+z');
  await page.waitForFunction(() =>
    document.querySelector('[data-testid=retro-source-editor]').value.includes('21 * 2')
  );
  assert.equal(requests, 3);
  await page.setViewportSize({ width: 1440, height: 900 });
  console.log('Live TypeScript OK');
  await click('retro-tab-rig');
  await click('retro-create-rig');
  await click('retro-bone-head');
  await id('retro-rig-rotate').fill('21');
  await id('retro-rig-rotate').press('Tab');
  const rigSaved = page.waitForResponse(r => r.url().endsWith('/retro-rig') && r.request().method() === 'POST');
  await click('retro-rig-save');
  assert.equal((await rigSaved).status(), 200);
  await page.locator('.toast-banner').waitFor({ state: 'detached' });
  await shot('03-rig');
  await click('retro-tab-layout');
  await page.locator('.rw-layer').filter({ hasText: '仲夏游园会' }).first().click();
  await page.locator('.rw-box.active').waitFor();
  await click('mode-pro');
  await id('main-stage-iframe').waitFor();
  await click('mode-simple');
  await click('mode-retro');
  await click('retro-tab-source');
  assert.match(await editor.inputValue(), /const testScore: number = 21 \* 2;/);
  console.log('Rig and modes OK');
  await id('project-select').selectOption('catch-the-moon');
  const old = path.join(games, 'catch-the-moon');
  const beforeUpgrade = fs.readFileSync(path.join(old, 'game.mjs'));
  const upgrading = page.waitForResponse(r => r.url().endsWith('/fork'));
  await page.getByRole('button', { name: '转换为 TypeScript', exact: true }).click();
  assert.equal((await upgrading).status(), 200);
  await editor.waitFor();
  await status('运行中');
  assert.equal(fs.existsSync(path.join(old, 'src')), false);
  assert.deepEqual(fs.readFileSync(path.join(old, 'game.mjs')), beforeUpgrade);
  assert.equal(
    await page
      .locator('.rs-tree nav button')
      .filter({ hasText: /\.m?js$/ })
      .count(),
    0
  );
  await click('retro-tab-layout');
  await page.locator('.rw-overlay').waitFor();
  for (const width of [1280, 1024, 900, 768, 390]) {
    await page.setViewportSize({ width, height: 720 });
    assert.ok(await id('mode-retro').isVisible());
    const bounds = await id('mode-retro').boundingBox();
    assert.ok(bounds.x + bounds.width <= width);
    if (width === 900 || width === 390) await shot('04-width-' + width);
  }
  console.log('Legacy template and responsive header OK');
  assert.deepEqual(errors, []);
} catch (error) {
  console.error(error, errors);
  process.exitCode = 1;
  if (page) {
    await shot('failure');
    console.error((await page.locator('body').innerText()).slice(0, 700));
  }
  throw error;
} finally {
  await browser?.close();
  await app?.close();
  fs.rmSync(root, { recursive: true, force: true });
}
