// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';

const executablePath = process.env.WING_TEST_BROWSER_EXE;
const skip = !executablePath && 'Set WING_TEST_BROWSER_EXE to exercise motion inspection in Chromium';

// Controlled server results isolate the decision UI from the model and from
// visual rendering. The inspection suite separately checks the actual rig.
test(
  'optional intent reaches confirmation and protected beats remain inspectable alongside edits',
  { skip },
  async t => {
    const { outputFiles } = await build({
      stdin: {
        resolveDir: path.resolve(import.meta.dirname, '../src'),
        loader: 'jsx',
        contents: `
      import { createRoot } from 'react-dom/client';
      import { MotionPanel } from './retro-rig-motion';
      const source = {projectId:'game',slotId:'hero',version:'v1',document:{animations:{charge:{}}}};
      createRoot(document.body).render(<MotionPanel source={source} projectKey="test" bone="arm" clip="charge"
        seconds={1} skin="default" attached apply={d => window.applied=d.animation} close={() => {}}/>);
    `
      },
      bundle: true,
      write: false,
      jsx: 'automatic'
    });
    const browser = await chromium.launch({ executablePath, headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const frames = Array.from({ length: 8 }, (_, i) => ({ time: i / 7, degrees: 0 }));
    const review = { peakDegreesPerSecond: 200, issues: [] };
    const sheet =
      'data:image/png;base64,' + encodeRgbaToPng(1000, 720, Buffer.alloc(1000 * 720 * 4, 255)).toString('base64');
    const saved = {
      kind: 'timing',
      bone: 'head',
      frame: 2,
      time: 1 / 7,
      reason: '转头回摆',
      protectedBeat: '保留蓄力时转头',
      edits: []
    };
    const edit = {
      ...saved,
      bone: 'arm',
      frame: 5,
      time: 4 / 7,
      reason: '腕部修正',
      protectedBeat: '保留收势',
      edits: [{ key: 1, channel: 'rotate', delta: 3, shift: 0 }]
    };
    const animation = { bones: { arm: { rotate: [{}, { time: 4 / 7, value: 3 }, { time: 1 }] } } };
    const requests = [];
    let mixed = false;
    await page.route('**/*', route => {
      if (route.request().isNavigationRequest())
        return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body class="rr-shell"></body>' });
      if (!route.request().url().endsWith('/api/projects/game/retro-motion')) return route.abort();
      const input = route.request().postDataJSON();
      requests.push(input);
      const draft = { version: input.version, name: input.name, reference: input.reference };
      const diagnosis = { observation: '举手蓄力', findings: mixed ? [saved, edit] : [saved] };
      return route.fulfill({
        json:
          input.visual === 'preview'
            ? { ...draft, sheet, frames, review, digest: 'a'.repeat(64), provider: 'fixture' }
            : mixed
              ? { ...draft, diagnosis, animation, review, comparison: { frames, sheet, clipped: false } }
              : { ...draft, diagnosis, unchanged: '保留原版' }
      });
    });
    await page.goto('https://wing.invalid/');
    await page.addStyleTag({ path: path.resolve(import.meta.dirname, '../src/retro-rig.css') });
    await page.addScriptTag({ content: outputFiles[0].text });
    const id = x => page.getByTestId('retro-motion-' + x);
    const submit = id('submit'),
      frame = id('frame'),
      diagnosis = id('diagnosis');
    await id('kind').selectOption('inspect');
    assert.match(await page.getByLabel('动作意图（选填）').getAttribute('placeholder'), /蓄力.*停.*夸张/);
    await submit.click();
    await id('sheet').waitFor();
    assert.equal(requests.length, 1);
    assert.match(requests[0].prompt, /蓄力.*停顿.*夸张/);
    await submit.click();
    await diagnosis.waitFor();
    assert.equal(requests[1].prompt, requests[0].prompt);
    assert.equal(requests[1].visual, 'a'.repeat(64));
    assert.match(await diagnosis.innerText(), /保留蓄力时转头/);
    assert.ok(await submit.isDisabled());
    await frame.selectOption('2');
    await page.getByRole('img', { name: '原版第2帧' }).waitFor();
    assert.equal(await page.getByRole('img', { name: '副本第2帧' }).count(), 0);
    assert.equal(await page.evaluate(() => window.applied), undefined);
    await page.getByRole('button', { name: '返回修改要求' }).click();
    mixed = true;
    const prompt = '蓄力刻意歪头，收势停一拍';
    await id('prompt').fill(prompt);
    await submit.click();
    await id('sheet').waitFor();
    await submit.click();
    await diagnosis.waitFor();
    assert.deepEqual(
      requests.slice(2).map(r => r.prompt),
      [prompt, prompt]
    );
    assert.equal(await frame.inputValue(), '5');
    assert.match(await submit.innerText(), /完整副本/);
    assert.match(await diagnosis.innerText(), /第 2 帧.*保留/);
    assert.match(await diagnosis.innerText(), /保留收势/);
    assert.match(await diagnosis.innerText(), /副本调整.*\+3°/);
    assert.match(await frame.locator('option[value="2"]').innerText(), /保留/);
    await frame.selectOption('2');
    assert.match(await diagnosis.innerText(), /保留蓄力时转头/);
    assert.doesNotMatch(await diagnosis.innerText(), /\+3°/);
    await frame.selectOption('0');
    assert.match(await diagnosis.innerText(), /保留蓄力时转头[\s\S]*保留收势[\s\S]*\+3°/);
    await submit.click();
    assert.equal(requests.length, 4);
    assert.deepEqual(await page.evaluate(() => window.applied), animation);
  }
);
