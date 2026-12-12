// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { chromium } from '../../../Wing/node_modules/playwright-core/index.mjs';
import { binary } from '../../tests/support.mjs';
import { createWingPreview } from '../preview.mjs';

test('Wing live stage preserves three Egret views when changing focus and reconnecting', { timeout: 40000 }, async t => {
  const project = fileURLToPath(new URL('../../', import.meta.url));
  const preview = await createWingPreview({ binary, project });
  t.after(() => preview.dispose());
  const browser = await chromium.launch({ executablePath: process.env.EGS_BROWSER, headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 980 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.name));
  page.on('console', msg => { if (msg.type() === 'error') errors.push('console error'); });
  // Do not include the invitation in an assertion failure or a diagnostic.
  try { await page.goto(preview.url); } catch { throw new Error('Wing navigation failed'); }
  const [one, two, viewer] = await Promise.all(['p1', 'p2', 'spectator'].map(async seat => {
    const frame = page.frameLocator('iframe[data-seat="' + seat + '"]');
    await frame.locator('body[data-state="ready"][data-seat="' + seat + '"] #scene.egret').waitFor();
    return frame;
  }));
  assert.ok(page.frames().every(frame => !new URL(frame.url()).hash));
  assert.ok(!/ticket=/.test(await page.content()));
  await one.locator('#start').click();
  await viewer.locator('body[data-phase="playing"]').waitFor();
  await one.locator('#buzz').click();
  if (process.env.EGS_EVIDENCE) await page.screenshot({ path: join(process.env.EGS_EVIDENCE, 'wing.png') });
  await page.getByRole('button', { name: '2 号玩家' }).click();
  await two.locator('#connection').click();
  await two.locator('body[data-state="disconnected"]').waitFor();
  await two.locator('#connection').click();
  await two.locator('body[data-state="ready"]').waitFor();
  await page.getByRole('button', { name: '全部视角' }).click();
  for (const frame of [one, two, viewer]) await frame.locator('#scene.egret').waitFor();
  assert.ok(await viewer.locator('#buzz').isHidden());
  assert.deepEqual(errors, []);
});
