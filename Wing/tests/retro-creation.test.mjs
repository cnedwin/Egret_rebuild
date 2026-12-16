// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { startWorkbenchServer } from './workbench-server.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';

const skip =
  !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to test the character creator in Chromium';
test('Retro shows the actual design before saving and never substitutes a person for a creature', {
  skip,
  timeout: 120000
}, async t => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-design-'));
  const gamesRoot = path.join(home, 'games');
  const project = 'five-lanterns';
  const dir = path.join(gamesRoot, project);
  let server, browser;
  t.after(async () => {
    try {
      await browser?.close();
    } finally {
      try {
        await server?.close();
      } finally {
        fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  });
  fs.cpSync(path.join(import.meta.dirname, '../games', project), dir, { recursive: true });
  const original = fs.readFileSync(path.join(dir, 'slots.json'));
  server = await startWorkbenchServer({ home, gamesRoot, slotFixtures: true });
  const { chromium } = await import('playwright-core');
  browser = await chromium.launch({ executablePath: process.env.WING_TEST_BROWSER_EXE, headless: true });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, locale: 'zh-CN' });
  const id = name => page.getByTestId('retro-' + name);
  const description = id('rig-description'),
    submit = id('create-rig');
  let writes = 0,
    models = 0;
  page.on('request', req => {
    if (req.method() !== 'POST') return;
    if (req.url().endsWith('/retro-rig')) writes++;
    if (req.url().endsWith('/retro-rig-design')) models++;
  });
  await page.goto(server.url);
  await page.getByTestId('project-select').selectOption(project);
  await page.getByTestId('mode-retro').click();
  await id('tab-rig').click();
  await id('new-rig').click();
  await description.fill('一只水母');
  assert.ok(await submit.isDisabled());
  await id('design-ai').click();
  await id('design-retry').waitFor();
  assert.match(await id('design-status').textContent(), /AI 模型中心/);
  assert.ok(await submit.isDisabled());
  await id('design-local').click();
  assert.equal(writes, 0);
  const ready = async () => {
    await id('design-preview').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-testid=retro-create-rig]')?.disabled === false);
  };
  const save = async () => {
    const returned = page.waitForResponse(r => r.url().endsWith('/retro-rig') && r.request().method() === 'POST');
    await submit.click();
    const response = await returned,
      data = await response.json();
    assert.equal(response.status(), 200, data.error);
    await id('rig-clip').waitFor();
    return data;
  };
  const images = new Set();
  for (const [i, [prompt, expected]] of [
    ['一只西方的火龙', ['wing', 'wing_far', 'neck', 'tail_end', 'jaw', 'flame']],
    ['一只灰狼', ['fore_paw', 'far_fore_paw', 'hind_paw', 'far_hind_paw', 'tail']],
    ['一名红衣骑士', ['arm_front', 'arm_back', 'held']]
  ].entries()) {
    if (i) await id('new-rig').click();
    await description.fill(prompt);
    await ready();
    assert.equal(models, 1);
    assert.equal(writes, i);
    const preview = await id('design-preview').getAttribute('src');
    assert.ok(preview?.startsWith('data:image/png;base64,'));
    images.add(preview);
    const { document: doc, atlasText } = await save();
    for (const bone of expected)
      assert.ok(
        doc.bones.some(b => b.name === bone),
        bone
      );
    if (i !== 2) assert.ok(!doc.bones.some(b => b.name === 'arm_front'));
    const rig = createBonesRig(doc, atlasText);
    for (const animation of ['idle', 'move', 'attack', 'hit']) {
      assert.ok(doc.animations[animation]);
      const pose = rig.pose({ animation, time: 0.25 });
      assert.ok(pose.draws.length > 2);
    }
    if (i === 0) {
      const breath = time => rig.pose({ animation: 'attack', time }).draws.some(d => d.slot === 'flame');
      assert.deepEqual([0, 0.9, 1.8].map(breath), [false, true, false]);
    }
  }
  assert.equal(images.size, 3);
  await id('new-rig').click();
  await description.fill('龙骑士');
  assert.ok(await submit.isDisabled());
  await id('rig-kind').selectOption('dragon');
  await description.fill('身边有一位骑士');
  await ready();
  assert.equal(await id('rig-kind').inputValue(), 'dragon');
  await id('rig-kind').selectOption('auto');
  await description.fill('一只水母');
  assert.ok(await submit.isDisabled());
  assert.equal(await id('design-preview').count(), 0);
  // A cancelled response cannot promote a stale draft or fall back to the human.
  const pending = Promise.withResolvers();
  const late = Promise.withResolvers();
  await page.route(
    '**/retro-rig-design',
    async route => {
      pending.resolve();
      await late.promise;
      await route.fulfill({ status: 502, json: { error: 'Stale provider result' } }).catch(() => {});
    },
    { times: 1 }
  );
  await id('design-ai').click();
  await pending.promise;
  try {
    await id('design-cancel').click();
    assert.ok(await submit.isDisabled());
  } finally {
    late.resolve();
  }
  await page.route('**/retro-rig-design', route =>
    route.fulfill({
      json: {
        title: '水母',
        width: 800,
        height: 600,
        parts: [
          {
            name: 'bell',
            parent: null,
            pivot: [400, 250],
            paths: [{ d: 'M280 280 Q400 40 520 280 Z', fill: '#40bbcc' }]
          },
          {
            name: 'tentacle',
            parent: 'bell',
            pivot: [400, 260],
            paths: [{ d: 'M375 240 L425 240 L400 460 Z', fill: '#02bbbb' }]
          }
        ],
        clips: [{ name: 'idle', duration: 2, loop: true, keys: [{ at: 0.5, pose: { tentacle: { rotate: 8 } } }] }]
      }
    })
  );
  await id('design-ai').click();
  await ready();
  assert.equal(writes, 3);
  const saved = await save();
  assert.deepEqual(
    saved.document.bones.map(b => b.name),
    ['root', 'bell', 'tentacle']
  );
  assert.equal(writes, 4);
  assert.deepEqual(fs.readFileSync(path.join(dir, 'slots.json')), original);
});
