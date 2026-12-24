// SPDX-License-Identifier: Apache-2.0
// The shader panel in a real page: an effect from the library, a mistake, its repair, values, and an object of the stage
// that wears it. A stand-in for the agent's address counts requests: a mistake alone must never cause one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startWorkbenchServer } from './workbench-server.mjs';

const root = path.dirname(import.meta.dirname);
const engine = fs.readFileSync(path.join(root, 'vendor/egret2d/egret2d.mjs'), 'utf8');
const skip =
  (!process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE for the shader panel') ||
  (!engine.includes('compileShader2D') && 'The engine in this tree has no custom shaders');

async function open(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-shader-'));
  const dir = path.join(home, 'games', 'five-lanterns');
  let server, browser;
  t.after(async () => {
    await browser?.close().catch(() => {});
    await server?.close().catch(() => {});
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  });
  fs.cpSync(path.join(root, 'games', 'five-lanterns'), dir, { recursive: true });
  server = await startWorkbenchServer({
    home,
    gamesRoot: path.join(home, 'games'),
    slotFixtures: true,
    protectTemplates: false
  });
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({
    executablePath: process.env.WING_TEST_BROWSER_EXE,
    headless: true,
    args: process.platform === 'darwin' ? ['--use-mock-keychain'] : []
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'zh-CN' });
  const errors = [];
  const asked = [];
  let stages = 0;
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (request.method() === 'POST' && /\/(?:iterate|heal)/.test(request.url())) asked.push(request.url());
  });
  page.on('framenavigated', frame => {
    if (frame.url().includes('stage.html')) stages++;
  });
  await page.goto(server.url);
  await page.getByTestId('project-select').selectOption('five-lanterns');
  const read = file => fs.readFileSync(path.join(dir, file), 'utf8');
  const until = async (what, ready) => {
    for (let tries = 0; tries < 150; tries++) {
      if (await ready()) return;
      await new Promise(done => setTimeout(done, 100));
    }
    assert.fail('timed out: ' + what);
  };
  return { page, id: name => page.getByTestId(name), errors, asked, stages: () => stages, read, until };
}

test('an effect goes from the library to an object of the stage, through a mistake that asks no agent', {
  skip,
  timeout: 180_000
}, async t => {
  const { page, id, errors, asked, stages, read, until } = await open(t);
  await id('mode-pro').click();
  await id('dock-tab-shader').click();
  await until('the game plays', async () => (await page.locator('[data-effect=dissolve]').count()) > 0);
  await page.waitForTimeout(3000);
  const loaded = stages();
  await page.locator('[data-effect=dissolve]').click();
  const editor = id('shader-editor');
  await editor.waitFor();
  const code = await editor.inputValue();
  assert.equal(read('src/shaders/dissolve.ts'), code);
  await until('every platform', async () => (await page.locator('[data-target][data-state=passed]').count()) === 3);
  assert.ok((await page.locator('.sh-editor .tok-engine').count()) > 0);

  await editor.fill(code.replace('localPosition / grain;', 'localPosition / grian;'));
  const check = page.locator('[data-testid=shader-check][data-state=failed]');
  await check.waitFor();
  const row = id('shader-problems').locator('> button').first();
  const line = code.split('\n').findIndex(text => text.includes('localPosition / grain;')) + 1;
  assert.match(await row.textContent(), new RegExp(`^${line}:\\d+ .*grian`));
  await row.click();
  assert.deepEqual(
    await editor.evaluate(el => [
      el.value.slice(0, el.selectionStart).split('\n').length,
      el.value.slice(el.selectionStart, el.selectionEnd)
    ]),
    [line, 'grian']
  );
  await page.waitForTimeout(800);
  assert.deepEqual(asked, [], 'a mistake is shown and nothing else');

  await editor.fill(code.replace('mix(1.0, 0.25,', 'mix(1.0, 0.35,'));
  await page.locator('[data-testid=shader-live][data-state=ready]').waitFor();
  await id('shader-save').click();
  await until('the file', () => read('src/shaders/dissolve.ts').includes('0.35'));

  await page.locator('[data-param=progress] input[type=number]').fill('0.4');
  await until('the value', () => {
    try {
      return JSON.parse(read('src/shaders/params.json')).shaders['src/shaders/dissolve.ts']?.progress === 0.4;
    } catch {
      return false;
    }
  });

  await id('shader-pick').click();
  const stage = await id('main-stage-iframe').boundingBox();
  await until('an object', async () => {
    await page.mouse.click(stage.x + stage.width / 2, stage.y + stage.height * 0.87);
    await page.waitForTimeout(300);
    return !(await id('shader-put-on').isDisabled());
  });
  await id('shader-put-on').click();
  await id('shader-take-off').waitFor();
  const wearers = () => Object.values(JSON.parse(read('layout.json')).overrides).filter(one => one?.shader);
  await until('the layout', () => wearers().length === 1);
  await id('shader-change').waitFor();
  assert.ok(Number(await page.locator('[data-stat=batches] dd').textContent()) > 0);
  assert.equal(stages(), loaded, 'the game was never started anew');

  await id('mode-simple').click();
  await id('dock-tab-shader').click();
  await page.locator('[data-shader], [data-testid=shader-wear]').first().waitFor();
  assert.equal(await id('shader-editor').count(), 0, 'no code on the simple desk');
  assert.deepEqual([asked, errors], [[], []]);
});

test('the retro page has a stage of its own, and guards a draft', { skip, timeout: 120_000 }, async t => {
  const { page, id, errors, asked, until } = await open(t);
  await id('mode-retro').click();
  await id('retro-tab-shader').click();
  await id('shader-blank').click();
  await id('shader-blank-name').fill('Fire Ring');
  await id('shader-blank-create').click();
  const editor = id('shader-editor');
  await until(
    'the new file',
    async () => (await editor.getAttribute('data-path').catch(() => '')) === 'src/shaders/fire-ring.ts'
  );
  await id('shader-stage').waitFor();
  await editor.fill((await editor.inputValue()) + '\n');
  await until('the draft', () => id('retro-discuss').isDisabled());
  let warned = 0;
  page.on('dialog', dialog => {
    warned++;
    void dialog.accept();
  });
  await id('shader-discard').click();
  await until('no draft', async () => !(await id('retro-discuss').isDisabled()));
  assert.equal(warned, 1);
  assert.deepEqual([asked, errors], [[], []]);
});
