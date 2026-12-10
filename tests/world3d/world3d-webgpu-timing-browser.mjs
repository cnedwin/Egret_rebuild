// SPDX-License-Identifier: Apache-2.0
// Local-only Edge check. Exercise the public API on the three World3D probe scenes without intercepting GPU calls.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readPlaywright, checkNodeVersion } from '../../tools/lib/tool-versions.mjs';
import { canonicalTextBytes, fingerprintFile } from '../../tools/lib/file-identity.mjs';

const root = fs.realpathSync(fileURLToPath(new URL('../../', import.meta.url)));
const [playwright, output] = process.argv.slice(2);
assert.ok(path.isAbsolute(playwright) && path.isAbsolute(output) && !fs.existsSync(output));
const installed = readPlaywright(playwright);
const { chromium } = await import(pathToFileURL(path.join(installed.root, 'index.mjs')).href);
const vendor = path.dirname(
  createRequire(path.join(root, 'packages/engine/package.json')).resolve('robust-predicates')
);
const map = fs
  .readFileSync(path.join(root, 'tools/world3d/page.html'), 'utf8')
  .match(/<script type="importmap">[\s\S]*?<\/script>/)[0];
const inputs = new Map();
function retain(owner, file) {
  const pin = fingerprintFile(owner, file);
  const id = (owner === root ? 'repository:' : 'robust-predicates:') + file;
  if (inputs.has(id)) assert.deepEqual(inputs.get(id), pin);
  inputs.set(id, pin);
  return fs.readFileSync(path.join(owner, file));
}
for (const file of [
  'tests/world3d/world3d-webgpu-timing-browser.mjs',
  'tools/world3d/page.html',
  ...['WebGPURenderer3D', 'postWebGPU3D', 'webGPUFrameMetrics3D', 'webgpu'].map(
    name => 'packages/engine/web/world3d/' + name + '.ts'
  )
])
  retain(root, file);
const errors = [];
const server = createServer((req, res) => {
  const file = req.url.slice(1);
  if (!file) {
    res.setHeader('Content-Type', 'text/html');
    return res.end(
      '<!doctype html><link rel="icon" href="data:,">' + map + '<canvas width="960" height="600"></canvas>'
    );
  }
  try {
    assert.ok(!file.includes('..') && !file.includes('\\'));
    const prefix = 'packages/engine/node_modules/robust-predicates/';
    const external = file.startsWith(prefix);
    if (external) assert.match(file.slice(prefix.length), /^(index|esm\/[\w-]+)\.js$/);
    else assert.match(file, /^(packages\/(engine|runtime|contracts)\/dist\/[\w/.-]+\.js|tools\/world3d\/cases\.mjs)$/);
    const data = external ? retain(vendor, file.slice(prefix.length)) : retain(root, file);
    res.setHeader('Content-Type', 'text/javascript');
    res.end(data);
  } catch (error) {
    errors.push(String(error));
    res.writeHead(404).end();
  }
});
const environment = { node: checkNodeVersion(), playwright: installed.version };
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
let browser;
try {
  browser = await chromium.launch({ channel: 'msedge', headless: false });
  const page = await browser.newPage();
  const origin = 'http://127.0.0.1:' + server.address().port;
  await page.route('**/*', route =>
    new URL(route.request().url()).origin === origin ? route.continue() : route.abort()
  );
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  const report = await page.evaluate(async () => {
    const W = await import('/packages/engine/dist/rendering/world3d/index.js');
    const backend = await import('/packages/engine/dist/web/world3d/webgpu.js');
    const { buildCases } = await import('/tools/world3d/cases.mjs');
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw Error('No WebGPU adapter');
    const { vendor, architecture, description, isFallbackAdapter } = adapter.info;
    const supported = adapter.features.has('timestamp-query');
    const device = await adapter.requestDevice({ requiredFeatures: supported ? ['timestamp-query'] : [] });
    const result = { vendor, architecture, description, isFallbackAdapter, supported, cases: [], errors: [] };
    device.addEventListener('uncapturederror', e => result.errors.push(e.error.message));
    const canvas = document.querySelector('canvas');
    const tick = () => new Promise(resolve => requestAnimationFrame(resolve));
    const hash = async bytes =>
      Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), x =>
        x.toString(16).padStart(2, '0')
      ).join('');
    try {
      for (const name of ['shadows', 'pointShadows', 'postProcess']) {
        const renderer = await backend.createWebGPURenderer3D({ canvas, device, antialias: false });
        const { scene, camera, setup } = buildCases(W, backend)[name]();
        const target = new W.RenderTarget3D(960, 600);
        const draw = () => {
          if (!renderer.render(scene, camera, target)) throw Error('Device lost');
        };
        const pixels = () => renderer.readRenderTargetPixels(target);
        try {
          setup?.(renderer);
          for (let i = 0; i < 5; i++) {
            await tick();
            draw();
          }
          const before = await pixels();
          const frames = [];
          for (let i = 0; i < 72; i++) {
            await tick();
            const gpuTiming = i % 4 === 1 || i % 4 === 2;
            const frame = renderer.measureFrame(draw, { gpuTiming });
            frames.push({ gpuTiming, initial: frame.gpuTime.status, frame });
          }
          const control = await hash(await pixels());
          const check = renderer.measureFrame(draw, { gpuTiming: true });
          const after = await hash(await pixels());
          const deadline = performance.now() + 5000;
          do {
            renderer.pollFrameTimings();
            if (!check.gpuCoverage.pending && frames.every(f => !f.frame.gpuCoverage.pending)) break;
            if (performance.now() > deadline) throw Error('Timestamp deadline');
            await tick();
          } while (true);
          // Snapshot live accessors only after polling. Disabled frames remain controls.
          result.cases.push({
            name,
            before: await hash(before),
            control,
            after,
            distinct: new Set(before).size,
            frames: JSON.parse(JSON.stringify(frames))
          });
        } finally {
          target.dispose();
          renderer.dispose();
        }
      }
      // Only destroy the device this fixture requested. Verify loss while a sample is outstanding,
      // restore with an explicitly unfeatured device, then let the renderer acquire its own.
      const renderer = await backend.createWebGPURenderer3D({ canvas, device, antialias: false });
      const { scene, camera } = buildCases(W, backend).shadows();
      const target = new W.RenderTarget3D(128, 128);
      const capture = () => renderer.measureFrame(() => renderer.render(scene, camera, target), { gpuTiming: true });
      let plain;
      try {
        if (supported) {
          // This burst never yields to mapAsync. The fifth draw must run without a query slot.
          const empty = new W.Scene3D();
          const overflow = renderer.measureFrame(
            () => {
              for (let i = 0; i < 33; i++) renderer.render(empty, camera, target);
            },
            { gpuTiming: true }
          );
          const queued = [capture(), capture(), capture()];
          const busy = capture();
          for (let i = 0; i < 120 && [overflow, ...queued].some(f => f.gpuCoverage.pending); i++) {
            await tick();
            renderer.pollFrameTimings();
          }
          result.pressure = {
            overflow: overflow.gpuTime.status,
            passes: overflow.passes.length,
            tail: overflow.passes.at(-1).gpuTime.status,
            pending: overflow.gpuCoverage.pending,
            queued: queued.map(f => f.gpuTime.status),
            busy: busy.gpuTime.status,
            draws: busy.drawCalls
          };
        }
        const outstanding = capture();
        device.destroy();
        await device.lost;
        const other = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        plain = await other.requestDevice();
        plain.addEventListener('uncapturederror', e => result.errors.push(e.error.message));
        await renderer.restoreDevice(plain);
        const unsupported = capture();
        const plainHash = await hash(await renderer.readRenderTargetPixels(target));
        plain.destroy();
        await plain.lost;
        await renderer.restoreDevice();
        renderer.device.addEventListener('uncapturederror', e => result.errors.push(e.error.message));
        const owned = capture();
        const ownedHash = await hash(await renderer.readRenderTargetPixels(target));
        for (let i = 0; i < 120 && owned.gpuCoverage.pending; i++) {
          await tick();
          renderer.pollFrameTimings();
        }
        result.restore = {
          lost: outstanding.gpuTime.status,
          plain: unsupported.gpuTime.status,
          ownedFeature: renderer.device.features.has('timestamp-query'),
          owned: owned.gpuTime.status,
          plainHash,
          ownedHash
        };
      } finally {
        target.dispose();
        renderer.dispose();
        plain?.destroy();
      }
    } finally {
      device.destroy();
    }
    return result;
  });
  const coverage = samples => {
    const counts = {};
    for (const sample of samples) {
      counts[sample.status] = (counts[sample.status] ?? 0) + 1;
      assert.ok(sample.status === 'ready' ? sample.milliseconds > 0 : sample.milliseconds === undefined);
    }
    const positive = samples
      .filter(s => s.status === 'ready')
      .map(s => s.milliseconds)
      .sort((a, b) => a - b);
    const quantile = q => (positive.length ? positive[Math.ceil(q * positive.length) - 1] : null);
    return {
      total: samples.length,
      counts,
      validRatio: positive.length / samples.length,
      p50PositiveMs: quantile(0.5),
      p95PositiveMs: quantile(0.95)
    };
  };
  const summary = report.cases.map(({ name, frames }) => {
    const on = frames.filter(f => f.gpuTiming);
    const passes = on.flatMap(f => f.frame.passes);
    const stages = Object.fromEntries(
      [...new Set(passes.map(p => p.stage))].map(stage => [
        stage,
        coverage(passes.filter(p => p.stage === stage).map(p => p.gpuTime))
      ])
    );
    return { name, spans: coverage(on.map(f => f.frame.gpuTime)), stages };
  });
  for (const [id, pin] of inputs)
    assert.deepEqual(fingerprintFile(id.startsWith('repository:') ? root : vendor, pin.path), pin);
  const record = {
    ...environment,
    browser: browser.version(),
    ...report,
    errors: [...errors, ...report.errors],
    summary,
    inputs: Object.fromEntries(inputs)
  };
  fs.writeFileSync(output, canonicalTextBytes(JSON.stringify(record, null, 2)), { flag: 'wx' });
  console.log(JSON.stringify({ browser: record.browser, vendor: report.vendor, supported: report.supported, summary }));
  assert.deepEqual(record.errors, []);
  assert.equal(report.isFallbackAdapter, false);
  if (report.supported) {
    const pressure = report.pressure;
    assert.deepEqual(
      [pressure.overflow, pressure.passes, pressure.tail, pressure.pending, pressure.busy],
      ['overflow', 33, 'overflow', 0, 'busy']
    );
    assert.ok(pressure.draws > 0 && pressure.queued.every(status => ['ready', 'equal'].includes(status)));
  }
  assert.equal(report.restore.lost, report.supported ? 'context-lost' : 'unsupported');
  assert.equal(report.restore.plain, 'unsupported');
  assert.equal(report.restore.plainHash, report.restore.ownedHash);
  if (report.restore.ownedFeature) assert.ok(['ready', 'equal'].includes(report.restore.owned));
  else assert.equal(report.restore.owned, 'unsupported');
  for (const row of report.cases) {
    const expectedStages =
      row.name === 'postProcess'
        ? ['color', ...Array(5).fill('bloom-down'), ...Array(4).fill('bloom-up'), 'composite', 'fxaa']
        : ['shadow', 'color'];
    assert.equal(row.before, row.control);
    assert.equal(row.control, row.after);
    assert.ok(row.distinct > 7);
    for (const { gpuTiming, initial, frame } of row.frames) {
      const expected = !gpuTiming ? 'disabled' : report.supported ? 'pending' : 'unsupported';
      assert.equal(initial, expected);
      assert.deepEqual(
        frame.passes.map(p => p.stage),
        expectedStages
      );
      assert.ok(frame.passes.every(p => p.viewIndex === 0 && p.view === 'offscreen' && p.drawCalls > 0));
      // The shared shadow planner projects a point light onto four faces of a tetrahedron.
      if (row.name === 'pointShadows') assert.equal(frame.passes[0].shadowMapSizes.length, 4);
      assert.equal(
        frame.drawCalls,
        frame.passes.reduce((sum, p) => sum + p.drawCalls, 0)
      );
      assert.equal(frame.gpuCoverage.pending, 0);
      assert.equal(frame.gpuCoverage.ready, frame.passes.filter(p => p.gpuTime.status === 'ready').length);
      assert.equal(frame.gpuCoverage.total, gpuTiming ? frame.passes.length : 0);
      if (expected !== 'pending') assert.equal(frame.gpuTime.status, expected);
      else assert.ok(['equal', 'ready'].includes(frame.gpuTime.status));
      assert.ok(
        frame.passes.every(p =>
          expected === 'pending' ? ['equal', 'ready'].includes(p.gpuTime.status) : p.gpuTime.status === expected
        )
      );
      assert.equal(frame.gpuCoverage.validRatio, gpuTiming ? frame.gpuCoverage.ready / frame.passes.length : null);
    }
  }
  if (report.supported)
    for (const row of summary) assert.ok(row.spans.counts.ready > 0, 'No positive frame interval for ' + row.name);
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
}
