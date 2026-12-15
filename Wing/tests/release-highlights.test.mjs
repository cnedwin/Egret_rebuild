// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkHighlights,
  nextHighlights,
  readHighlights,
  verifyBuiltHighlights
} from '../scripts/release-highlights.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const wing = path.resolve(import.meta.dirname, '..');
const release = version => ({
  version,
  points: [
    { en: 'Edit the live game.', zh: '编辑运行中的游戏。' },
    { en: 'Import a picture.', zh: '导入图片。' },
    { en: 'Add a sound.', zh: '添加音效。' }
  ]
});
const entries = ['2.1.10', '2.1.9', '2.0.1', '1.9.2', '1.9.0'].map(release);
test('a stable build needs the current release and four distinct earlier releases in numeric order', () => {
  assert.equal(readHighlights(wing).length, 5);
  assert.equal(checkHighlights(entries, '2.1.10'), entries);
  for (const list of [
    entries.slice(1),
    entries.concat(release('1.0.0')),
    entries.toReversed(),
    [entries[0], ...entries.slice(0, 4)]
  ])
    assert.throws(() => checkHighlights(list, '2.1.10'));
  const points = entries[0].points;
  for (const invalid of [{ zh: '' }, { zh: '更新\n日志' }, { en: ' ' }, { en: 'x'.repeat(201) }])
    assert.throws(() =>
      checkHighlights(
        [{ ...entries[0], points: [{ ...points[0], ...invalid }, ...points.slice(1)] }, ...entries.slice(1)],
        '2.1.10'
      )
    );
  for (const invalid of [points.slice(0, 2), [...points, ...points], [...points, points[0]], [], null])
    assert.throws(() => checkHighlights([{ ...entries[0], points: invalid }, ...entries.slice(1)], '2.1.10'));
  assert.throws(() =>
    checkHighlights([{ ...entries[0], version: '2.1.10-beta.1' }, ...entries.slice(1)], '2.1.10-beta.1')
  );
  assert.throws(() => checkHighlights(entries, '2.1.11'));
  const tags = entries.slice(1).map(item => 'wing-v' + item.version);
  checkHighlights(entries, '2.1.10', [...tags, 'wing-v1.0.0', 'wing-v2.1.10', 'wing-v2.1.11-beta.1']);
  assert.throws(() => checkHighlights(entries, '2.1.10', [...tags, 'wing-v2.1.8']));
});
test('adding one release evicts only the oldest and cannot bump twice', () => {
  const next = nextHighlights(entries, release('2.2.0'));
  assert.deepEqual(next, [release('2.2.0'), ...entries.slice(0, 4)]);
  assert.throws(() => nextHighlights(next, release('2.2.0')));
});
test('desktop and OTA packages cannot reuse an old frontend after a highlight changes', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-releases-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'dist'));
  fs.writeFileSync(path.join(dir, 'dist', 'index.html'), '<html></html>');
  assert.throws(() => verifyBuiltHighlights(dir, entries), /npm run build/);
});

test('the offline About dialog shows just the five release highlights and returns focus to More', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to run the built workbench'
}, async () => {
  const { chromium } = await import('playwright-core');
  const { createWingServer } = await import('../server/index.mjs');
  const previous = process.env.EGRET_WING_HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-about-'));
  process.env.EGRET_WING_HOME = path.join(home, 'home');
  let app, browser;
  try {
    const gamesRoot = path.join(home, 'games');
    const projectId = 'five-lanterns';
    fs.cpSync(path.join(wing, 'games', projectId), path.join(gamesRoot, projectId), { recursive: true });
    app = await createWingServer({ gamesRoot, port: 0, protectTemplates: true });
    browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
    const page = await browser.newPage({ viewport: { width: 1120, height: 740 } });
    const response = await page.request.post(app.url + '/api/workspace/opened', { data: { projectId } });
    assert.equal(response.status(), 200);
    await page.route(
      url => url.origin === app.orchestrator.previewOrigin && url.pathname === '/stage.html',
      route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Editor fixture</title>' })
    );
    await page.goto(app.url);
    const more = page.getByTestId('open-more-menu');
    const dialog = page.getByRole('dialog', { name: '关于 Egret Wing' });
    await more.waitFor();
    for (const narrow of [false, true]) {
      if (narrow) {
        await more.click();
        await page.getByTestId('toggle-egret-theme').click();
        await page.setViewportSize({ width: 390, height: 560 });
      }
      await more.click();
      await page.getByTestId('open-about').click();
      await dialog.waitFor();
      const text = await dialog.innerText();
      assert.match(text, /白鹭引擎.*开发者 Edwin Chen/);
      assert.match(text, /基于 Codex \/ Claude Code \/ Antigravity/);
      const history = readHighlights(wing);
      assert.deepEqual(
        await dialog.locator('summary strong').allTextContents(),
        history.map(row => 'v' + row.version)
      );
      const groups = dialog.locator('details');
      assert.equal(await groups.count(), 5);
      for (const [index, row] of history.entries()) {
        const group = groups.nth(index);
        assert.equal(await group.evaluate(node => node.open), index === 0);
        if (index) await group.locator('summary').click();
        assert.deepEqual(
          await group.locator('li').allTextContents(),
          row.points.map(point => point.zh)
        );
        if (index) await group.locator('summary').click();
      }
      await dialog.evaluate(node => (node.scrollTop = 0));
      await page.mouse.move(0, 0);
      assert.equal(
        await dialog.evaluate(
          node => node.scrollWidth <= node.clientWidth && node.getBoundingClientRect().bottom <= innerHeight
        ),
        true
      );
      if (process.env.WING_ABOUT_CAPTURE)
        await page.screenshot({
          path: path.join(process.env.WING_ABOUT_CAPTURE, narrow ? 'about-narrow.png' : 'about-wide.png')
        });
      if (narrow) await dialog.getByRole('button', { name: '关闭关于' }).click();
      else await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.ok(await more.evaluate(node => node === document.activeElement));
    }
  } finally {
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        if (previous === undefined) delete process.env.EGRET_WING_HOME;
        else process.env.EGRET_WING_HOME = previous;
        fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  }
});
