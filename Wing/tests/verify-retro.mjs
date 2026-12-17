// SPDX-License-Identifier: Apache-2.0
// Build Wing first. A temporary home keeps template copies, model preferences and edits off the creator's projects.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';
import { encodePng } from '../server/motionforge/lib/png.mjs';
import { proposeMotion } from '../server/retro-motion.mjs';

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
  // The template supplies its own footer, even before the first update.
  const layers = page.locator('.rw-layer');
  for (const caption of ['设置', '制作名单'])
    assert.equal(await layers.filter({ hasText: caption }).count(), 1, caption);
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
  // The bridge is now visible in both trees but can never become an editable TypeScript document.
  await id('tree-file-game.mjs').waitFor();
  assert.equal(await id('tree-file-game.mjs').getAttribute('data-editable'), 'false');
  assert.equal(
    await page
      .locator('.rs-tree nav button[data-editable="true"]')
      .filter({ hasText: /\.m?js\b/ })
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
  // Keep a playable preview on both runtime and compiler failures.
  const previous = await editor.inputValue();
  const playing = async () => (await id('retro-source-preview').elementHandle()).contentFrame();
  const atFile = path =>
    page.waitForFunction(
      expected => document.querySelector('[data-testid=retro-source-editor]')?.dataset.path === expected,
      path
    );
  await editor.fill("const price: number = '限时';\n" + previous);
  assert.equal(await editor.inputValue(), "const price: number = '限时';\n" + previous);
  await id('retro-problems').filter({ hasText: '问题' }).waitFor();
  await click('retro-problems');
  await page.locator('.rs-console button').filter({ hasText: 'TS2322' }).first().click();
  await status('运行中');
  await shot('05-issues');
  await click('retro-problems');
  const stable = await id('retro-source-preview').getAttribute('src');
  await editor.fill("throw Error('deliberate test');\n" + previous);
  await status('运行出错');
  assert.equal(await id('retro-source-preview').getAttribute('src'), stable);
  const failedTick = previous.replace(/update\(dt, game, wing\) \{/, "$& throw Error('first update failed');");
  assert.notEqual(failedTick, previous);
  await editor.fill(failedTick);
  await page.locator('.rs-preview [role="alert"]').filter({ hasText: 'first update failed' }).waitFor();
  await status('运行出错');
  assert.equal(await id('retro-source-preview').getAttribute('src'), stable);
  await editor.fill("import './missing-retro.ts';\n" + previous);
  await status('编译失败');
  assert.equal(await id('retro-source-preview').getAttribute('src'), stable);
  await editor.fill(previous);
  await status('运行中');
  await (await playing()).evaluate(() => window.__wingController.wing.save.set('retroTest', 44));
  await editor.fill(previous + "\ndocument.title = String(window.__wingController.wing.save.get('retroTest',0));");
  await status('运行中');
  assert.equal(await (await playing()).title(), '44');
  console.log('Runtime rollback and save handoff OK');
  const submitName = async text => {
    await id('retro-filename').fill(text);
    await click('retro-file-accept');
    await id('retro-file-accept').waitFor({ state: 'hidden' });
  };
  const openMain = () => page.locator('.rs-tree').getByRole('button', { name: 'src/main.ts', exact: true }).click();
  await click('retro-file-add');
  await submitName('src/ui/retro-price.ts');
  await atFile('src/ui/retro-price.ts');
  await editor.fill('export const bonus:number = 99;');
  await openMain();
  await editor.fill("import {bonus} from './ui/retro-price.ts';\n" + previous + '\ndocument.title = String(bonus);');
  await status('运行中');
  assert.equal(await (await playing()).title(), '99');
  await editor.evaluate(el => {
    const pos = el.value.lastIndexOf('bonus');
    el.focus();
    el.setSelectionRange(pos, pos);
  });
  await editor.press('F12');
  await atFile('src/ui/retro-price.ts');
  await editor.press('F2');
  await submitName('scoreBump');
  assert.match(await editor.inputValue(), /scoreBump/);
  await click('retro-file-move');
  await submitName('src/ui/retro-bonus.ts');
  await atFile('src/ui/retro-bonus.ts');
  await openMain();
  await atFile('src/main.ts');
  assert.match(await editor.inputValue(), /scoreBump.*retro-bonus/);
  await status('运行中');
  assert.equal(await (await playing()).title(), '99');
  await shot('06-studio');
  const batchSaved = page.waitForResponse(r => r.url().endsWith('/ts-files') && r.request().method() === 'POST');
  await click('retro-source-save');
  assert.equal((await batchSaved).status(), 200);
  await page.waitForFunction(() => document.querySelector('[data-testid=retro-source-save]').disabled);
  const afterBatch = (await getProject()).sourceFiles;
  assert.ok(!afterBatch.some(f => f.path === 'src/ui/retro-price.ts'));
  assert.match(afterBatch.find(f => f.path === 'src/ui/retro-bonus.ts').content, /scoreBump: number = 99/);
  assert.match(afterBatch.find(f => f.path === 'src/main.ts').content, /scoreBump.*retro-bonus/);
  console.log('Cross-file navigation, rename, move and save OK');

  await click('retro-tab-rig');
  // The template now opens Azhao first. Check the actual ignition marker before creating another rig.
  await id('retro-rig-clip').selectOption('attack');
  await click('retro-bone-arm');
  await click('retro-motion-review');
  const ignition = id('retro-motion-beats')
    .getByRole('button')
    .filter({ hasText: /事件点.*0\.240/ });
  assert.equal(await ignition.count(), 1);
  const beatButtons = id('retro-motion-beats').getByRole('button');
  assert.ok(await beatButtons.evaluateAll(items => items.every(item => item.scrollWidth <= item.clientWidth)));
  await shot('03-ignite');
  await ignition.click();
  assert.ok(Math.abs(Number(await id('retro-rig-time').inputValue()) - 0.24) < 0.00001);
  // Sample and compare the real keeper in the copied project. Only the
  // provider is controlled, so no artwork or project data leaves this test.
  const selected = encodeURIComponent(await id('project-select').inputValue());
  const rig = await (await fetch(app.url + '/api/projects/' + selected + '/retro-rig?slotId=actor-keeper')).json();
  const sent = [];
  const provider = {
    loadRawConfig: () => ({
      preferredBrain: 'openai',
      openai: { baseUrl: 'https://example.invalid', textModel: 'vision', apiKey: 'fixture' }
    }),
    pickAvailableLlm: () => 'openai',
    generateMultimodalText: async ({ userPrompt }) => {
      sent.push(userPrompt);
      const { focus, tracks } = JSON.parse(userPrompt);
      if (tracks) return { text: JSON.stringify({ observation: '提灯动作清楚。', findings: [] }) };
      const keys = [0.24, 0.44].map(at => ({ at, pose: { [focus]: { rotate: 3 } } }));
      return { text: JSON.stringify({ summary: '挑灯时抬高手臂。', keys }) };
    }
  };
  const refine = async route => {
    const draft = await proposeMotion(route.request().postDataJSON(), rig, provider);
    await route.fulfill({ json: draft });
  };
  await page.route('**/retro-motion', refine);
  try {
    await click('retro-motion');
    await id('retro-motion-name').fill('挑灯副本');
    await id('retro-motion-kind').selectOption('refine');
    await id('retro-motion-prompt').fill('挑灯时手臂再高一点');
    const motion = page.getByRole('dialog', { name: '生成动作' });
    assert.match(await motion.innerText(), /匿名事件时刻/);
    await id('retro-motion-visual').check();
    await click('retro-motion-submit');
    const summary = id('retro-motion-direction');
    await summary.waitFor();
    assert.match(await motion.innerText(), /匿名事件时刻/);
    assert.equal(sent.length, 0);
    await shot('03-confirm');
    await summary.locator('summary').click();
    assert.match(await summary.innerText(), /事件点/);
    assert.match(await summary.innerText(), /跟踪点/);
    await shot('03-sheet');
    await click('retro-motion-submit');
    await id('retro-motion-compare').waitFor();
    assert.equal(sent.length, 1);
    assert.doesNotMatch(sent[0], /ignite|settled|actor-joints/);
    assert.match(await summary.innerText(), /[\d.]+° → [\d.]+°/);
    assert.equal(await summary.evaluate(el => el.open), false);
    assert.equal(await motion.evaluate(el => el.scrollTop), 0);
    assert.ok(
      await id('retro-motion-submit').evaluate(
        el => el.getBoundingClientRect().bottom <= el.closest('dialog').getBoundingClientRect().bottom
      )
    );
    await shot('03-copy');
    await click('retro-motion-compare');
    await page.getByRole('button', { name: '取消生成', exact: true }).click();
    assert.equal(await id('retro-rig-clip').inputValue(), 'attack');
    assert.ok(await id('retro-rig-save').isDisabled());
    // A clean inspection must not cost a second call or create a dummy clip.
    await click('retro-motion');
    await id('retro-motion-kind').selectOption('inspect');
    await click('retro-motion-submit');
    await id('retro-motion-sheet').waitFor();
    assert.equal(sent.length, 1);
    await click('retro-motion-submit');
    await id('retro-motion-diagnosis').waitFor();
    assert.match(await motion.innerText(), /提灯动作清楚/);
    assert.equal(sent.length, 2);
    assert.ok(await id('retro-motion-submit').isDisabled());
    assert.equal(await id('retro-motion-compare').count(), 0);
    await page.getByRole('button', { name: '取消生成', exact: true }).click();
    assert.equal(await id('retro-rig-clip').inputValue(), 'attack');
    assert.ok(await id('retro-rig-save').isDisabled());
  } finally {
    await page.unroute('**/retro-motion', refine);
  }
  await click('retro-new-rig');
  await click('retro-import-single');
  // The preview runs the real cutter. The explicit AI confirmation never leaves this fixture.
  {
    const width = 190,
      height = 302,
      data = new Uint8Array(width * height * 4);
    for (const [left, right, top, bottom] of [
      [71, 119, 10, 60],
      [89, 101, 60, 78],
      [69, 121, 78, 210],
      [72, 92, 210, 285],
      [98, 118, 210, 285],
      [53, 69, 78, 195],
      [121, 137, 78, 195]
    ])
      for (let y = top; y < bottom; y++)
        for (let x = left; x < right; x++) data.set([bottom === 195 ? 100 : 40, 120, 174, 255], 4 * (y * width + x));
    const buffer = Buffer.from(encodePng({ width, height, data }));
    await id('retro-single-file').setInputFiles({ name: 'robe.png', mimeType: 'image/png', buffer });
    await click('retro-add-bend');
    await id('retro-joint-left5').waitFor();
    await click('retro-remove-bend');
    await click('retro-confirm-seams');
    assert.ok(await id('retro-create-rig').isEnabled());
    await click('retro-layer-preview');
    const grid = page.locator('.rr-layer-grid');
    await grid.waitFor();
    assert.equal(await grid.locator('img').count(), 6);
    assert.ok(await id('retro-create-rig').isDisabled());
    await grid.getByRole('button', { name: /右臂/ }).click();
    assert.equal(await grid.locator('img').count(), 1);
    const calls = [];
    const layerAdvice = async route => {
      const { artwork, visual } = route.request().postDataJSON();
      calls.push(visual);
      const { guides } = JSON.parse(Buffer.from(artwork[1].data, 'base64').toString());
      guides.right[2][0] += 1;
      const png = buffer.toString('base64');
      const json =
        visual === 'preview'
          ? { digest: 'checked', sheet: 'data:image/png;base64,' + png, provider: 'Local fixture' }
          : { guides, layers: [{ name: 'torso', width, height, png }], repairedPixels: 30 };
      await route.fulfill({ json });
    };
    await page.route('**/retro-layer-advice', layerAdvice);
    try {
      await click('retro-cut-advice');
      await id('retro-cut-send').waitFor();
      assert.deepEqual(calls, ['preview']);
      await click('retro-cut-send');
      await click('retro-cut-compare');
      assert.ok(await id('retro-cut-apply').isDisabled());
      await click('retro-cut-compare');
      await click('retro-cut-apply');
      assert.deepEqual(calls, ['preview', 'checked']);
      assert.ok(await id('retro-create-rig').isDisabled());
      await click('retro-cut-revert');
      assert.ok(await id('retro-create-rig').isEnabled());
    } finally {
      await page.unroute('**/retro-layer-advice', layerAdvice);
    }
    await page.getByRole('button', { name: '生成角色', exact: true }).click();
  }
  await click('retro-create-rig');
  await click('retro-bone-head');
  await id('retro-rig-rotate').fill('21');
  await id('retro-rig-rotate').press('Tab');
  const rigSaved = page.waitForResponse(r => r.url().endsWith('/retro-rig') && r.request().method() === 'POST');
  await click('retro-rig-save');
  assert.equal((await rigSaved).status(), 200);
  await page.locator('.toast-banner').waitFor({ state: 'detached' });
  await shot('03-rig');
  const keys = page.locator('.rr-rail[data-channel="rotate"] .rr-diamond');
  await keys.first().focus();
  await keys.first().press('ArrowRight');
  assert.ok(await keys.nth(1).evaluate(el => document.activeElement === el));
  await keys.nth(1).press('ArrowLeft');
  assert.ok(await keys.first().evaluate(el => document.activeElement === el));

  const oldAction = await id('retro-rig-clip').inputValue();
  await click('retro-motion');
  await id('retro-motion-name').fill('轻轻点头');
  assert.equal(await id('retro-motion-unbound').count(), 0);
  // A provider refusal keeps the editor draft intact and leaves the local tools available.
  let requestBody;
  const refuse = async route => {
    requestBody = route.request().postDataJSON();
    await route.fulfill({ status: 502, json: { error: '动作服务暂时不可用' } });
  };
  await page.route('**/retro-motion', refuse);
  try {
    await id('retro-motion-kind').selectOption('ai');
    await id('retro-motion-prompt').fill('低头看看脚边，再抬头');
    await click('retro-motion-submit');
    const alert = page.getByRole('dialog', { name: '生成动作' }).getByRole('alert');
    await alert.waitFor();
    assert.equal(await alert.textContent(), '动作服务暂时不可用');
    assert.equal(requestBody.bone, 'head');
    assert.equal(requestBody.mode, 'ai');
    assert.equal(await id('retro-rig-clip').inputValue(), oldAction);
  } finally {
    await page.unroute('**/retro-motion', refuse);
  }
  await id('retro-motion-kind').selectOption('nod');
  await shot('03-motion');
  await click('retro-motion-submit');
  await page.waitForFunction(() => document.querySelector('[data-testid=retro-rig-clip]')?.value === '轻轻点头');
  assert.ok((await keys.count()) >= 5);
  assert.ok(await id('retro-export-bones').isDisabled());
  await click('retro-motion-review');
  const report = page.getByRole('dialog', { name: '动作检查' });
  assert.match(await report.innerText(), /三角形对比/);
  assert.equal(await beatButtons.count(), 8);
  await shot('03-beats');
  const last = beatButtons.getByText('结束', { exact: true });
  await last.click();
  await report.waitFor({ state: 'detached' });
  const playhead = id('retro-rig-time');
  assert.ok(Math.abs(Number(await playhead.inputValue()) - Number(await playhead.getAttribute('max'))) < 0.00001);
  await click('retro-motion-review');
  await report.getByRole('button', { name: '关闭动作检查' }).click();
  await page.locator('.rr-editor button[title^="撤销"]').click();
  assert.equal(await id('retro-rig-clip').inputValue(), oldAction);
  await page.locator('.rr-editor').getByRole('button', { name: '重做', exact: true }).click();
  assert.equal(await id('retro-rig-clip').inputValue(), '轻轻点头');
  const savedMotion = page.waitForResponse(r => r.url().endsWith('/retro-rig') && r.request().method() === 'POST');
  await click('retro-rig-save');
  const response = await savedMotion;
  assert.equal(response.status(), 200);
  assert.ok((await response.json()).document.animations['轻轻点头'].bones.head.rotate.length >= 5);
  await page.waitForFunction(() => document.querySelector('[data-testid=retro-rig-save]')?.disabled);
  await page.getByRole('button', { name: '＋ 子骨骼', exact: true }).click();
  await page.getByLabel('骨骼名称', { exact: true }).fill('helper');
  await page.getByRole('button', { name: '应用到草稿', exact: true }).click();
  const savedBone = page.waitForResponse(r => r.url().endsWith('/retro-rig') && r.request().method() === 'POST');
  await click('retro-rig-save');
  assert.equal((await savedBone).status(), 200);
  await click('retro-bone-helper');
  await click('retro-motion');
  await id('retro-motion-unbound').waitFor();
  assert.ok(await id('retro-motion-submit').isEnabled());
  await page.getByRole('button', { name: '取消生成', exact: true }).click();
  console.log('Motion draft, undo, redo, save and helper bone hint OK');
  await click('retro-bone-root');
  assert.ok(await id('retro-spring').isDisabled());
  await id('retro-rig-clip').selectOption('attack');
  await click('retro-bone-front_hand');
  await click('retro-spring');
  await id('retro-spring-damping').press('ArrowUp');
  await click('retro-spring-apply');
  assert.ok(await id('retro-rig-save').isEnabled());
  await page.locator('.rr-editor button[title^="撤销"]').click();
  assert.ok(await id('retro-rig-save').isDisabled());
  await click('retro-expression');
  await id('retro-expression-close').click();
  assert.ok(await id('retro-rig-save').isDisabled());
  console.log('Spring draft undo and expression panel cancel OK');
  await click('retro-tab-layout');
  await page.locator('.rw-layer').filter({ hasText: '仲夏游园会' }).first().click();
  await page.locator('.rw-box.active').waitFor();
  await click('mode-pro');
  await id('main-stage-iframe').waitFor();
  await click('badge-modular-ts');
  await click('tree-file-src/ui/retro-bonus.ts');
  const professional = id('module-editor-textarea');
  const professionalDraft = (await professional.inputValue()) + '\n// keep active draft';
  await professional.fill(professionalDraft);
  const api = app.url + '/api/projects/' + encodeURIComponent(copy);
  const base = await getProject();
  const main = base.sourceFiles.find(f => f.path === 'src/main.ts');
  const refresh = page.waitForResponse(r => r.url() === api && r.request().method() === 'GET');
  const other = await fetch(api + '/files', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-wing-project-key': base.project.projectKey },
    body: JSON.stringify({
      filePath: main.path,
      baseContent: main.content,
      content: main.content + '\n// external update\n'
    })
  });
  assert.equal(other.status, 200);
  await refresh;
  const proSave = page.waitForResponse(r => r.url() === api + '/files' && r.request().method() === 'POST');
  await professional.press('ControlOrMeta+s');
  assert.equal((await proSave).status(), 200);
  assert.equal(
    (await getProject()).sourceFiles.find(f => f.path === 'src/ui/retro-bonus.ts').content,
    professionalDraft
  );
  await id('modular-code-modal').locator('.modal-header button').click();
  console.log('Professional draft survived background update OK');
  await click('mode-simple');
  await click('mode-retro');
  await click('retro-tab-source');
  assert.match(await editor.inputValue(), /const testScore: number = 21 \* 2;/);
  console.log('Rig and modes OK');
  const diskText = await editor.inputValue();
  const unsaved = diskText + '\n// unsaved local edit';
  await editor.fill(unsaved);
  await page.waitForFunction(() =>
    Object.keys(localStorage).some(
      key => key.startsWith('wing-retro-src:') && localStorage.getItem(key).includes('unsaved local edit')
    )
  );
  page.once('dialog', dialog => dialog.accept());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await id('project-select')
    .locator('option[value="' + copy + '"]')
    .waitFor({ state: 'attached' });
  await id('project-select').selectOption(copy);
  await click('mode-retro');
  await click('retro-tab-source');
  const recover = page.getByRole('button', { name: '恢复草稿', exact: true });
  await recover.waitFor();
  // The formatter must not race with restoring a local buffer.
  await page.evaluate(() => {
    const restore = [...document.querySelectorAll('button')].find(el => el.textContent === '恢复草稿');
    document.querySelector('[data-testid=retro-format]').click();
    restore.click();
  });
  await page.waitForFunction(() => !document.querySelector('[data-testid=retro-format]').disabled);
  if (await recover.isVisible()) await recover.click();
  assert.equal(await editor.inputValue(), unsaved);
  assert.ok(
    !(await getProject()).sourceFiles.find(f => f.path === 'src/main.ts').content.includes('unsaved local edit')
  );
  await editor.fill(diskText);
  await page.waitForFunction(() => document.querySelector('[data-testid=retro-source-save]').disabled);
  console.log('Draft recovery without disk writes OK');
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
  // The bridge is now visible in both trees but can never become an editable TypeScript document.
  await id('tree-file-game.mjs').waitFor();
  assert.equal(await id('tree-file-game.mjs').getAttribute('data-editable'), 'false');
  assert.equal(
    await page
      .locator('.rs-tree nav button[data-editable="true"]')
      .filter({ hasText: /\.m?js\b/ })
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
