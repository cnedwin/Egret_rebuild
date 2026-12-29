// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { createWingServer, ROOT_DIR } from '../server/index.mjs';
import { isolateWingHome } from './wing-home.mjs';
import { decodePngToRgba } from '../server/atlas-baker.mjs';

const home = isolateWingHome();
const executablePath = process.env.WING_TEST_BROWSER_EXE;
const display = process.env.WING_TEST_DISPLAY_BUNDLE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE for the complete editor';
test('Retro keeps nested widgets, multi-selection edits and optional display settings across a real save', {
  skip
}, async t => {
  const gamesRoot = path.join(home, 'games');
  const id = 'lantern-bay-market';
  const dir = path.join(gamesRoot, id);
  fs.cpSync(path.join(ROOT_DIR, 'games', id), dir, { recursive: true });
  // The lanterns of this market shine by the time. Engine 7.6.0 goes on drawing such a picture while the game rests.
  // Without a graphics card the processor draws it, on Windows with a higher priority than this process and the page
  // have, and a save waited seconds for its turn. A later engine rests, and the lanterns shine in this test again.
  const { version } = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'vendor', 'studio-engine.json'), 'utf8'));
  if (version === '7.6.0') {
    const main = path.join(dir, 'src', 'main.ts');
    const lit = fs.readFileSync(main, 'utf8');
    const plain = lit.replace('void prepareMarketShaders(game);', '');
    assert.notEqual(plain, lit);
    fs.writeFileSync(main, plain);
  }
  const app = await createWingServer({ port: 0, gamesRoot, protectTemplates: false, engineSources: null });
  t.after(() => app.close());
  const browser = await chromium.launch({ executablePath, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(12000);
  if (display)
    await page.route(/\/vendor\/egret\/egret2d\.mjs(?:[?#].*)?$/, route =>
      route.fulfill({ path: path.resolve(display), contentType: 'text/javascript' })
    );
  const shot = async name => {
    const root = process.env.WING_SCREENSHOT_DIR;
    if (!root) return;
    fs.mkdirSync(root, { recursive: true });
    await page.screenshot({ path: path.join(root, name + '.png'), fullPage: true });
  };
  const by = key => page.getByTestId('retro-' + key);
  const input = async (key, value) => {
    await by(key).fill(String(value));
    await by(key).press('Tab');
  };
  const layer = key => by('layer-' + key);
  const pulse = monitorEventLoopDelay({ resolution: 20 });
  pulse.enable();
  t.after(() => pulse.disable());
  await page.addInitScript(() => {
    if (window !== window.top) return;
    window.addEventListener('message', e => {
      if (e.data?.type === 'retro-frame' && e.data.boxes) window.__answered = e.data.boxes;
    });
    let longest = {};
    let beat = performance.now();
    let asked;
    const note = (what, since) => {
      if (since) longest[what] = Math.max(longest[what] ?? 0, Math.round(performance.now() - since));
    };
    setInterval(() => {
      note('page', beat);
      beat = performance.now();
    }, 50);
    const ask = () => {
      asked = performance.now();
      requestAnimationFrame(() => {
        note('frame', asked);
        asked = 0;
        setTimeout(ask, 250);
      });
    };
    ask();
    window.__stops = () => {
      note('page', beat);
      note('frame', asked);
      const stops = longest;
      longest = {};
      return stops;
    };
  });
  // A step can run out of time because this process, the page or its frames stood still, or because the editor stayed
  // locked. The log tells them apart: the longest stop of each in milliseconds since it was asked last, one that still
  // goes on included, and what the editor shows.
  const standing = async () => {
    const stop = Math.round(pulse.max / 1e6);
    pulse.reset();
    const shown = await Promise.race([
      page.evaluate(() => ({
        ...window.__stops(),
        unsaved: !!document.querySelector('[aria-label="尚未保存"]'),
        save: document.querySelector('[data-testid=retro-save]')?.textContent
      })),
      delay(3000, { page: 'no answer' }, { ref: false })
    ]).catch(error => ({ page: error.message }));
    return { process: stop, ...shown };
  };
  // The workbench takes an edit at once; the stage answers when it gets to it, which is later on a slow computer.
  // Until then the box around a control stands where the control was.
  const placed = (keys, y) =>
    page.waitForFunction(
      ([keys, y]) =>
        keys.every(key => {
          const answer = window.__answered?.find(b => b.id === key);
          const box = document.querySelector(`[data-testid="retro-box-${key}"]`);
          return answer?.uiSpec.y === y && Math.abs(Number.parseFloat(box?.style.top) - answer.top) < 0.01;
        }),
      [keys, y]
    );
  const add = async kind => {
    await by('add-' + kind).click();
    const selected = page.locator('.rw-layer[aria-pressed=true]');
    const key = (await selected.getAttribute('data-testid')).slice('retro-layer-'.length);
    await by('box-' + key).waitFor({ state: 'attached' });
    return key;
  };
  const open = async () => {
    if (!(await by('layout').isVisible())) await page.getByTestId('mode-retro').click();
    await by('layout').waitFor();
    await page.locator('[data-testid^="retro-layer-wing_ui_"]').first().waitFor();
  };
  await page.request.post(app.url + '/api/workspace/opened', { data: { projectId: id } });
  await page.goto(app.url);
  await open();
  try {
    const skin = await add('skin');
    await input('width', 326);
    await input('height', 390);
    await by('insert-parent').selectOption(skin);
    const scroll = await add('scroll');
    await input('contentHeight', 520);
    await input('y', 50);
    await input('scrollY', 80);
    await by('insert-parent').selectOption(scroll);
    const list = await add('list');
    await input('items', '取灯\n点亮\n赠给旅人\n归港\n重新出发');
    await input('rowHeight', 39);
    await input('scrollY', 14);
    assert.equal(await by('parentId').inputValue(), scroll);
    await by('insert-parent').selectOption(skin);
    const labels = [];
    for (const [i, x] of [-80, 30, 80].entries()) {
      labels.push(await add('label'));
      await input('text', ['拾灯', '点亮', '归港'][i]);
      await input('width', 72);
      await input('x', x);
      await input('y', -110 - i * 10);
    }
    await input('strokeWidth', 2);
    await input('shadowBlur', 4);
    await input('shadowY', 3);
    for (const key of labels.slice(0, 2)) await layer(key).click({ modifiers: ['Shift'] });
    assert.equal(await page.locator('.rw-layer[aria-pressed=true]').count(), 3);
    await by('batch-top').click();
    await by('batch-space-x').click();
    await by('undo').click();
    await by('redo').click();
    await page.keyboard.press('ArrowDown');
    await by('batch-locked').click();
    assert.ok(await by('batch-left').isDisabled());
    await by('batch-locked').click();
    await by('batch-hidden').click();
    await by('box-' + labels[0]).waitFor({ state: 'detached' });
    await by('batch-hidden').click();
    await by('box-' + labels[0]).waitFor({ state: 'visible' });
    await placed(labels, -129);
    await shot('selection');
    const bounds = await by('box-' + labels[1]).boundingBox();
    const cx = bounds.x + bounds.width / 2;
    const cy = bounds.y + bounds.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 16, cy + 20, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(
      start =>
        Array.from(document.querySelectorAll('.rw-box.active')).filter(
          el => el.getBoundingClientRect().top > start + 12
        ).length === 3,
      bounds.y
    );
    await by('undo').click();
    await page.waitForFunction(
      start =>
        Array.from(document.querySelectorAll('.rw-box.active')).filter(
          el => Math.abs(el.getBoundingClientRect().top - start) < 1
        ).length === 3,
      bounds.y
    );
    await layer(labels[1]).click();
    assert.equal(await by('x').inputValue(), '0');
    assert.equal(await by('y').inputValue(), '-129');
    await by('parentId').selectOption('');
    assert.equal(await by('parentId').inputValue(), '');
    await by('undo').click();
    assert.equal(await by('parentId').inputValue(), skin);
    const button = await add('scale9-btn');
    await input('text', '继续探索');
    await input('y', 164);
    await input('zIndex', 3);
    for (const key of ['observeDisplay', 'cacheAsBitmap', 'pixelHit', 'renderTexture']) await by(key).check();
    if (display) {
      await by('status-renderTexture').locator('img').waitFor();
      await by('status-observeDisplay').locator('[data-state="active"]').waitFor();
      await by('status-zIndex').locator('[data-state="active"]').waitFor();
      await by('status-pixelHit').locator('[data-state="ready"]').waitFor();
    } else {
      await by('display-fallback').waitFor();
      await by('status-zIndex').locator('[data-state="fallback"]').waitFor();
    }
    await by('status-renderTexture').scrollIntoViewIfNeeded();
    await shot('display');
    if (display) {
      // A read-only refresh sees only visible game nodes, but the layer tree must
      // retain a way to unhide a source-owned control without editing anything.
      const native = page.locator('[data-testid^="retro-layer-wing_ui_"]').first();
      const key = (await native.getAttribute('data-testid')).slice('retro-layer-'.length);
      await by('hidden-' + key).click();
      await page.evaluate(
        key =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(Error('no inspector refresh')), 6000);
            const listen = e => {
              if (e.data?.type !== 'retro-frame' || !e.data.boxes || e.data.boxes.some(b => b.id === key)) return;
              clearTimeout(timer);
              window.removeEventListener('message', listen);
              requestAnimationFrame(() => requestAnimationFrame(resolve));
            };
            window.addEventListener('message', listen);
          }),
        key
      );
      assert.equal(await by('hidden-' + key).getAttribute('aria-pressed'), 'true');
      await by('hidden-' + key).click();
    }
    // Hosted Windows computers ran out of time in several steps from here to the save. The stops are counted anew.
    await standing();
    await by('play').click();
    await page.locator('.rw-overlay').waitFor({ state: 'detached' });
    await by('play').click();
    await by('box-' + button).waitFor();
    // A visible box can still belong to the last play frame. Finish leaving play mode before timing the write.
    const save = by('save');
    const endpoint = '/api/projects/' + id + '/layout';
    const file = path.join(dir, 'layout.json');
    const started = Date.now();
    const events = [];
    const mark = phase => events.push([Date.now() - started, phase]);
    const matches = r => r.method() === 'POST' && new URL(r.url()).pathname === endpoint;
    const sent = r => {
      if (matches(r)) mark('request observed by Playwright');
    };
    const failed = r => {
      if (matches(r)) mark('request failed: ' + r.failure()?.errorText);
    };
    const received = (req, res) => {
      if (req.method !== 'POST' || req.url !== endpoint) return;
      mark('server request');
      res.once('finish', () => mark('server ' + res.statusCode));
    };
    page.on('request', sent);
    page.on('requestfailed', failed);
    app.server.prependListener('request', received);
    let saved, click, observed;
    const readClick = ms => Promise.race([click.jsonValue().catch(() => null), delay(ms, null, { ref: false })]);
    try {
      await page.locator('[data-testid=retro-play][aria-pressed=false]:enabled').waitFor();
      await by('tab-layout').locator('[aria-label="尚未保存"]').waitFor({ state: 'attached' });
      await save.click({ trial: true });
      mark('actionable');
      click = await save.evaluateHandle(el => {
        const event = {};
        el.addEventListener('click', e => Object.assign(event, { trusted: e.isTrusted, at: Date.now() }), {
          once: true,
          capture: true
        });
        return event;
      });
      const [response] = await Promise.all([
        page.waitForResponse(r => matches(r.request())),
        save.click().then(() => mark('click completed'))
      ]);
      mark('browser ' + response.status());
      if (response.status() !== 200)
        assert.fail(`Layout HTTP ${response.status()} ${(await response.text()).slice(0, 300)}`);
      observed = await readClick(12000);
      assert.ok(observed?.trusted, 'the save button received the click');
      const sentLayout = response.request().postDataJSON();
      assert.ok(Object.hasOwn(sentLayout, 'baseLayout'));
      assert.ok(sentLayout.layout.uiWidgets.some(w => w.id === button));
      const result = await response.json();
      assert.equal(result.projectId, id);
      assert.equal(result.autoForked, false);
      const layout = JSON.parse(fs.readFileSync(file, 'utf8'));
      assert.deepEqual(layout, result.layout);
      saved = layout.uiWidgets;
      mark('verified on disk');
      // While saving, Save is disabled too. The workspace must also be unlocked and clean before reload.
      await page.locator('[data-testid=retro-discuss]:enabled').waitFor();
      assert.ok(await save.isDisabled());
      assert.equal(await page.locator('.rw-inspector [role=alert]').count(), 0);
      mark('editor clean');
    } catch (error) {
      // A missing acknowledgement must not be mistaken for a failed write or retried over the draft.
      try {
        const widgets = JSON.parse(fs.readFileSync(file, 'utf8')).uiWidgets;
        mark(widgets?.some(w => w.id === button) ? 'new button on disk' : 'new button absent');
      } catch (readError) {
        mark('disk check: ' + readError.name);
      }
      throw error;
    } finally {
      app.server.off('request', received);
      page.off('request', sent);
      page.off('requestfailed', failed);
      if (click && !observed) observed = await readClick(1000);
      const clickMs = observed?.at && observed.at - started;
      t.diagnostic('Layout save ' + JSON.stringify({ clickMs, events, errors, standing: await standing() }));
    }
    assert.equal(saved.find(w => w.id === list).parentId, scroll);
    assert.equal(saved.find(w => w.id === scroll).parentId, skin);
    assert.equal(saved.find(w => w.id === button).pixelHit, true);
    assert.deepEqual(
      saved.filter(w => labels.includes(w.id)).map(w => [w.x, w.y]),
      [
        [-80, -129],
        [0, -129],
        [80, -129]
      ]
    );
    await page.reload();
    await open();
    await layer(list).click();
    assert.equal(await by('rowHeight').inputValue(), '39');
    await by('locked-' + skin).click();
    assert.ok(await by('rowHeight').isDisabled());
    await by('locked-' + skin).click();
    assert.ok(await by('rowHeight').isEnabled());
    assert.equal(await by('items').inputValue(), '取灯\n点亮\n赠给旅人\n归港\n重新出发');
    await layer(labels[2]).click();
    assert.equal(await by('strokeWidth').inputValue(), '2');
    await layer(button).click();
    assert.equal(await by('zIndex').inputValue(), '3');
    assert.ok(await by('observeDisplay').isChecked());
    await page.setViewportSize({ width: 390, height: 844 });
    await by('renderTexture').scrollIntoViewIfNeeded();
    await by('stage').scrollIntoViewIfNeeded();
    // A resized WebGL canvas can briefly clear before the next paint. Wait for the actual artwork.
    let painted = false;
    for (let attempt = 0; attempt < 12 && !painted; attempt++) {
      const { rgba } = decodePngToRgba(await by('stage').screenshot());
      let gold = 0;
      for (let n = 0; n < rgba.length; n += 4) {
        if (rgba[n] > 220 && rgba[n + 1] > 105 && rgba[n + 2] < 160) gold++;
      }
      painted = gold > 150;
    }
    await shot('narrow');
    assert.ok(painted, 'the resized stage should paint the game behind the selection');
    assert.ok(await page.locator('.rw-work').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await by('insert-parent').selectOption('');
    const modal = await add('popup-panel');
    const opener = await add('scale9-btn');
    await by('action').selectOption('open-popup');
    await by('popup-id').selectOption(modal);
    await by('locked-' + opener).click();
    await layer(modal).click();
    page.once('dialog', dialog => dialog.accept());
    await page.keyboard.press('Delete');
    await page.getByRole('alert').filter({ hasText: '关联按钮' }).waitFor();
    assert.equal(await layer(modal).count(), 1);
    await by('locked-' + opener).click();
    await layer(opener).click();
    assert.equal(await by('action').inputValue(), 'open-popup');
    assert.deepEqual(errors, []);
  } catch (error) {
    t.diagnostic('Stopped at ' + JSON.stringify(await standing()));
    await shot('failure');
    throw error;
  }
});
