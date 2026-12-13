// SPDX-License-Identifier: Apache-2.0
// Exercise local import, measurement gaps and invalid reports without sending frame data to the server.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { readFrameReport, telemetryValue, qualityLines } from '../src/frameReport.ts';

test('3D quality readings keep missing GPU time distinct from zero and ignore untrusted text', () => {
  assert.deepEqual(qualityLines(undefined), []);
  const app = { tier: 'high', scale: 1 };
  assert.deepEqual(qualityLines(app), ['画质 高 · 绘制比例 100%']);
  const stats = {
    effects: 'medium',
    reason: 'post',
    frameMs: 23,
    updateMs: 0,
    submitMs: 1.34,
    gpuMs: null,
    outcome: 'reverted',
    beforeMs: 26.22,
    afterMs: 26.07
  };
  const lines = qualityLines({ ...app, stats });
  assert.deepEqual(lines, [
    '画质 高 · 绘制比例 100% · 后处理 中',
    '后处理耗时过高 · 帧间隔 23.0 ms',
    '更新 0.0 · 提交 1.3 · GPU — ms',
    '上次试调已撤回 · 26.2 → 26.1 ms'
  ]);
  assert.deepEqual(qualityLines({ tier: 'constructor', scale: 1 }), []);
  assert.deepEqual(qualityLines({ ...app, stats: { reason: '<b>bad</b>', effects: 'high' } }), qualityLines(app));
  assert.deepEqual(qualityLines({ ...app, scale: Infinity }), []);
});

const old = {
  frames: [0, 40, 32].map((frameMs, index) => ({
    sequence: index + 2,
    frameMs,
    gpuMs: null,
    gpuStatus: 'not-measured'
  })),
  dropped: 2,
  slowMs: 32,
  slowFrames: 1,
  consecutiveSlow: 1,
  p95Ms: 40,
  p99Ms: 40,
  maxMs: 40,
  exceeded: [],
  pass: true
};
const report = {
  ...old,
  frames: [
    { ...old.frames[0], geometryBytes: 0, regionResidentBytes: 8192 },
    { ...old.frames[1], regionLoadingBytes: 4096 },
    { ...old.frames[2], regionResidentBytes: 512, regionLoadingBytes: 512 }
  ],
  peakGeometryBytes: 0,
  peakRegionBytes: 1024,
  exceeded: ['p95Ms', 'peakRegionBytes'],
  pass: false
};
const read = json => readFrameReport(new Blob([JSON.stringify(json)]));

test('the frame viewer retains only aggregates, respects legacy reports and keeps measured zeroes', async () => {
  const legacy = await read(old);
  assert.equal(legacy.peakGeometryBytes, null);
  assert.equal(legacy.peakRegionBytes, null);
  assert.deepEqual(await read({ ...report, privateField: 'discard' }), {
    count: 3,
    dropped: 2,
    slowMs: 32,
    slowFrames: 1,
    consecutiveSlow: 1,
    p95Ms: 40,
    p99Ms: 40,
    maxMs: 40,
    peakGeometryBytes: 0,
    peakRegionBytes: 1024,
    exceeded: ['p95Ms', 'peakRegionBytes']
  });
  const empty = await read({
    ...old,
    frames: [],
    dropped: 0,
    slowFrames: 0,
    consecutiveSlow: 0,
    p95Ms: null,
    p99Ms: null,
    maxMs: null,
    pass: false
  });
  assert.equal(empty.p95Ms, null);
  assert.equal(empty.count, 0);
  assert.equal(telemetryValue(0), 0);
  for (const value of [undefined, null, NaN, -1, Infinity, '0', {}]) assert.equal(telemetryValue(value), '—');
});

test('the viewer uses nearest-rank percentiles and checks only paired region samples', async () => {
  const frames = Array.from({ length: 100 }, (_, sequence) => ({
    sequence,
    frameMs: 100 - sequence,
    regionResidentBytes: sequence
  }));
  const measured = {
    frames,
    dropped: 0,
    slowMs: 90,
    slowFrames: 10,
    consecutiveSlow: 10,
    p95Ms: 95,
    p99Ms: 99,
    maxMs: 100,
    peakGeometryBytes: null,
    peakRegionBytes: null,
    pass: false,
    exceeded: ['peakRegionBytes']
  };
  const summary = await read(measured);
  assert.equal(summary.peakRegionBytes, null);
  assert.equal(summary.p95Ms, 95);
  assert.equal(summary.p99Ms, 99);
  assert.deepEqual(summary.exceeded, ['peakRegionBytes']);
  await assert.rejects(read({ ...measured, p99Ms: 100 }), /帧报告/);
  frames[2].regionLoadingBytes = Number.MAX_SAFE_INTEGER;
  await assert.rejects(read(measured), /帧报告/);
});

test('rejects oversized reports before reading and never includes file contents in parser errors', async () => {
  let opened = false;
  await assert.rejects(
    readFrameReport({
      size: 4 * 1024 * 1024 + 1,
      text() {
        opened = true;
      }
    }),
    /4 MiB/
  );
  assert.equal(opened, false);
  await assert.rejects(readFrameReport(new Blob(['private-text'])), {
    message: '无法解析 JSON，请检查文件是否完整。'
  });
  for (const invalid of [
    null,
    {},
    { ...report, frames: Array(16385).fill({}) },
    { ...report, exceeded: ['constructor'] },
    { ...report, pass: true },
    { ...report, slowMs: 0 },
    { ...report, p95Ms: 1 },
    { ...report, dropped: -1 },
    { ...report, peakGeometryBytes: -1 },
    { ...report, peakRegionBytes: 12288 },
    { ...report, consecutiveSlow: 2 },
    { ...report, frames: [{ ...report.frames[0], regionResidentBytes: -1 }, ...report.frames.slice(1)] }
  ])
    await assert.rejects(read(invalid), /帧报告/);
});

test('Wing imports the local report, clears failed replacements and distinguishes no stage data from zero', {
  skip: !process.env.WING_TEST_BROWSER_EXE && 'Set WING_TEST_BROWSER_EXE to test the built workbench'
}, async t => {
  const { chromium } = await import('playwright-core');
  const { createWingServer, ROOT_DIR } = await import('../server/index.mjs');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-frame-report-'));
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
  const page = await browser.newPage({ viewport: { width: 1360, height: 740 } });
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  page.on('request', request => {
    if (request.url().includes('local-sentinel') || request.postData()?.includes('local-sentinel'))
      failures.push('upload');
  });
  await page.route('**/stage.html?**', route =>
    route.fulfill({ contentType: 'text/html', body: '<body>test stage</body>' })
  );
  await page.goto(app.url);
  const stage = page.frameLocator('[data-testid="main-stage-iframe"]').getByText('test stage');
  await stage.waitFor();
  const pill = page.getByTestId('open-profiler-popover');
  assert.match(await pill.innerText(), /— FPS/);
  await pill.click();
  await stage.evaluate(() =>
    parent.postMessage(
      {
        source: 'egret-wing-stage',
        type: 'telemetry',
        fps: 0,
        drawCalls: 0,
        vramMb: 0,
        entityCount: 0,
        worldQuality: {
          tier: 'high',
          scale: 1,
          stats: { reason: 'update', effects: 'high', updateMs: 38, submitMs: 1, gpuMs: null, frameMs: 40 }
        }
      },
      '*'
    )
  );
  await page.getByText('0 MB', { exact: true }).waitFor();
  assert.match(await pill.innerText(), /^0 FPS/);
  const quality = page.getByRole('region', { name: '3D 画质' });
  assert.match(await quality.innerText(), /画质 高 · 绘制比例 100%/);
  assert.match(await quality.innerText(), /更新耗时过高/);
  assert.match(await quality.innerText(), /GPU — ms/);
  const panel = page.getByRole('region', { name: '本地 3D 帧报告' });
  const input = panel.locator('input');
  const select = async text => {
    const choose = page.waitForEvent('filechooser');
    await panel.getByRole('button').click();
    await (await choose).setFiles({
      name: 'local-sentinel.json',
      mimeType: 'application/json',
      buffer: Buffer.from(text)
    });
  };
  await select(JSON.stringify({ ...report, extra: 'local-sentinel' }));
  const summary = panel.getByRole('status');
  await summary.waitFor();
  assert.match(await summary.innerText(), /预算未通过/);
  assert.match(await summary.innerText(), /0 B/);
  assert.match(await summary.innerText(), /1 KiB/);
  assert.equal(await input.inputValue(), '');
  await select('local-sentinel');
  await panel.getByRole('alert').waitFor();
  assert.equal(await summary.count(), 0);
  assert.doesNotMatch(await panel.innerText(), /local-sentinel/);
  await select(JSON.stringify(old));
  await summary.waitFor();
  assert.match(await summary.innerText(), /无超限项/);
  assert.match(await summary.innerText(), /—/);
  assert.deepEqual(failures, []);
});
