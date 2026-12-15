// SPDX-License-Identifier: Apache-2.0
// Run this same file and server harness against both built Wing trees.
// No Playwright browser download, model, private project or external asset service.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { filterWorkbenchSlot } from '../tests/workbench-interaction.mjs';

// Diagnostic thresholds for the desktop journey. They are distinct from
// hard functional deadlines. Never substitute a threshold for a missing time.
export const budgetsMs = {
  panelMs: 1000,
  searchMs: 500,
  templateClickMs: 1500,
  templateFrameMs: 150,
  templatePostMs: 1000,
  templateServerMs: 3000,
  templatePrepareMs: 2500,
  templateReadyMs: 10000,
  copyClickMs: 1500,
  copyFrameMs: 150,
  copyPostMs: 1000,
  copyServerMs: 1000,
  copyAppliedMs: 3000,
  copyHotMs: 1000,
  pageGapMaxMs: 250,
  serviceLagMaxMs: 150
};

const round = n => Math.round(n * 10) / 10;
export function summarize(rows) {
  assert.ok(rows.length, 'No complete Wing journeys');
  const result = { count: rows.length };
  for (const [key, budget] of Object.entries(budgetsMs)) {
    const sorted = rows.map(row => row[key]).sort((a, b) => a - b);
    assert.ok(
      sorted.every(n => Number.isFinite(n) && n >= 0),
      'Missing or invalid ' + key
    );
    const middle = Math.floor(sorted.length / 2);
    const median = round((sorted[middle] + sorted[sorted.length - 1 - middle]) / 2);
    result[key] = { median, peak: sorted.at(-1), budget, over: sorted.filter(n => n > budget).length };
  }
  return result;
}

export function compare(base, candidate) {
  assert.equal(base.count, candidate.count, 'Use paired runs only');
  return Object.fromEntries(Object.keys(budgetsMs).map(k => [k, round(candidate[k].median - base[k].median)]));
}

export function finish(series, count) {
  const summaries = series.map(({ label, rows }) => {
    const complete = rows.filter(Boolean);
    return { label, ...(complete.length ? summarize(complete) : { count: 0 }) };
  });
  const result = { ok: summaries.at(-1).count === count, requested: count, summaries };
  if (series.length === 1) return result;

  // Never drop a failed candidate. A baseline miss excludes the same round
  // from the delta, but its candidate timing still counts in the raw summary.
  const pairedRuns = [];
  for (let i = 0; i < count; i++) if (series.every(s => s.rows[i])) pairedRuns.push(i + 1);
  const minimumPairs = Math.max(2, Math.ceil((2 * count) / 3));
  const ok = result.ok && pairedRuns.length >= minimumPairs;
  const medianDeltaMs = ok ? compare(...series.map(s => summarize(pairedRuns.map(i => s.rows[i - 1])))) : undefined;
  return { ...result, ok, baselineFailures: count - summaries[0].count, pairedRuns, minimumPairs, medianDeltaMs };
}

// Each CI runner measures one whole pair. Subtract on that runner first; differences of pooled
// medians can compare two different machines. Keep the local single-runner report separate.
export function pairedSummary(samples, platform) {
  assert.ok(['win32', 'darwin'].includes(platform));
  const count = 3;
  assert.equal(samples.length, count, 'Missing or extra runner report');
  const deltas = [];
  let baselineFailures = 0,
    candidateFailures = 0;
  for (const [i, sample] of samples.toSorted((a, b) => a.iteration - b.iteration).entries()) {
    assert.equal(sample.platform, platform);
    assert.deepEqual(sample.viewport, viewport, 'Mismatched desktop viewport');
    assert.equal(sample.templateSource, 'baseline');
    assert.equal(sample.iteration, i + 1, 'Missing or duplicate round');
    const rows = i % 2 ? sample.rows.toReversed() : sample.rows;
    assert.deepEqual(
      rows.map(row => row.label),
      ['baseline', 'candidate'],
      'Missing or unordered sample'
    );
    const [base, head] = rows;
    for (const row of rows) {
      assert.equal(row.iteration, i + 1);
      assert.equal(typeof row.ok, 'boolean');
      if (row.ok) {
        assert.equal(row.phase, 'complete');
        assert.ok(row.browser, 'Missing browser version');
        summarize([row.metrics]);
      }
    }
    if (!base.ok) baselineFailures++;
    if (!head.ok) candidateFailures++;
    if (base.ok && head.ok) {
      assert.equal(base.browser, head.browser, 'Browser changed between measurements');
      const delta = compare(summarize([base.metrics]), summarize([head.metrics]));
      deltas.push({ iteration: i + 1, delta });
    }
  }
  const ok = !candidateFailures && deltas.length >= 2;
  const pairedMedianDeltaMs = ok
    ? Object.fromEntries(
        Object.keys(budgetsMs).map(key => {
          const values = deltas.map(row => row.delta[key]).sort((a, b) => a - b);
          return [key, values.length === 3 ? values[1] : round((values[0] + values[1]) / 2)];
        })
      )
    : undefined;
  return {
    platform,
    ok,
    requested: count,
    baselineFailures,
    candidateFailures,
    pairedRuns: deltas.map(row => row.iteration),
    deltas,
    pairedMedianDeltaMs
  };
}

export function serviceTimings(events) {
  assert.deepEqual(
    events.map(e => e.phase),
    ['request', 'generating', 'generated', 'finish']
  );
  assert.equal(events.at(-1).status, 200);
  assert.ok(
    events.every((e, i) => e.id === events[0].id && Number.isFinite(e.at) && (!i || e.at >= events[i - 1].at)),
    'Incomplete server timing'
  );
  const [start, begin, end, done] = events.map(e => e.at);
  return { serverMs: round(done - start), prepareMs: round(begin - start), generateMs: round(end - begin) };
}

const actor = 'five-lanterns';
const slot = 'sfx-select';
const button = 'btn-gen-' + slot;
const stageSelector = '[data-testid="main-stage-iframe"]';
const deadline = 150000;
// Use the same full desktop controls and bounded preview surface as the replay check.
// The editor, stage and compositor keep their own clocks.
const viewport = { width: 1280, height: 600 };

// Capture input inside the actual page. A second rAF is an opportunity to
// paint the reaction, not evidence of a displayed frame or an audio sample.
function instrument({ button, slot, stageSelector, previewOrigin }) {
  if (window !== top) return;
  const trace = (window.__assetTiming = { clicks: [], gap: 0 });
  let last;
  function frame(now) {
    if (last) trace.gap = Math.max(trace.gap, now - last);
    last = now;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  document.addEventListener(
    'click',
    event => {
      if (!event.isTrusted || event.target.closest?.('button')?.dataset.testid !== button) return;
      const entry = { at: performance.now() };
      trace.clicks.push(entry);
      requestAnimationFrame(() => requestAnimationFrame(() => (entry.frame = performance.now() - entry.at)));
    },
    true
  );
  window.addEventListener('message', event => {
    const m = event.data;
    if (
      event.origin === previewOrigin &&
      event.source === document.querySelector(stageSelector)?.contentWindow &&
      m?.source === 'egret-wing-stage' &&
      m.type === 'slot-applied' &&
      m.slotId === slot &&
      trace.clicks.length === 2
    )
      trace.hot = { url: m.url, ms: performance.now() - trace.clicks[1].at };
  });
}

// Poll inside the requested frame. On a software renderer one round trip to
// the driver can take seconds even though the game has rendered a frame.
export async function ready(page, project) {
  const end = performance.now() + deadline;
  const remaining = () => {
    const left = Math.ceil(end - performance.now());
    assert.ok(left > 0, 'The stage exceeded its startup deadline');
    return left;
  };
  // The selector can update before React assigns the new stage URL. Do not retain the old document.
  const source = stageSelector + '[src*="?project=' + encodeURIComponent(project) + '&"]';
  const iframe = await page.locator(source).elementHandle({ timeout: remaining() });
  let handle;
  try {
    const frame = await iframe.contentFrame();
    assert.ok(frame, 'The stage frame detached during startup');
    await frame.waitForURL(url => url.searchParams.get('project') === project, {
      waitUntil: 'commit',
      timeout: remaining()
    });
    handle = await frame.waitForFunction(
      (id, stage = window) => {
        if (new URLSearchParams(stage.location.search).get('project') !== id) return;
        if (stage.__stageBootError) throw Error(String(stage.__stageBootError));
        const c = stage.__wingController;
        if (c?.runtime.rawGame && c.runtime.frameCount > 0) return { url: c.wing.asset('sfx-select') };
      },
      project,
      { polling: 100, timeout: remaining() }
    );
    const running = await handle.jsonValue();
    return running.url ? new URL(running.url, page.url()).pathname : null;
  } finally {
    await handle?.dispose();
    await iframe.dispose();
  }
}

// Bound a sequence of individually slow operations. Leave time for the other version and cleanup.
export function watchJourney(browser, report, schedule = setTimeout) {
  return schedule(() => {
    report.stalled = true;
    void browser.close().catch(() => {});
  }, 7 * 60_000);
}

async function run(wingRoot, sourceTemplate, server, chromium, executablePath, report) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-asset-bench-'));
  const home = path.join(root, 'home'),
    gamesRoot = path.join(root, 'games');
  const template = path.join(gamesRoot, actor);
  const file = path.join(template, 'slots.json');
  let browser, app, watchdog;
  const metrics = (report.metrics = {});
  try {
    report.phase = 'launch';
    fs.cpSync(sourceTemplate, template, { recursive: true });
    const original = fs.readFileSync(file);
    app = await server.startWorkbenchServer({ wingRoot, gamesRoot, home, slotFixtures: true });
    browser = await chromium.launch({ executablePath, headless: true });
    report.browser = browser.version();
    watchdog = watchJourney(browser, report);
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(deadline);
    const errors = [];
    page.on('pageerror', e => errors.push(e.name));
    const timings = [],
      calls = [];
    app.onTiming(event => timings.push(event));
    page.on('request', req => {
      if (req.method() === 'POST' && new URL(req.url()).pathname.endsWith('/slots/' + slot + '/generate'))
        calls.push({ path: new URL(req.url()).pathname, at: performance.now() });
    });
    await page.addInitScript(instrument, { button, slot, stageSelector, previewOrigin: app.previewOrigin });
    const opened = await page.request.post(app.url + '/api/workspace/opened', { data: { projectId: actor } });
    assert.equal(opened.status(), 200);
    report.phase = 'workbench';
    await page.goto(app.url);
    const select = page.getByTestId('project-select');
    report.phase = 'template first frame';
    await ready(page, actor);
    assert.equal(await select.inputValue(), actor);

    report.phase = 'panel';
    const search = page.getByTestId('asset-search-input');
    const openedAt = performance.now();
    await page.getByTestId('dock-tab-assets').click();
    await search.waitFor();
    metrics.panelMs = round(performance.now() - openedAt);
    const generate = page.getByTestId(button);

    async function deliver(id, first) {
      const key = first ? 'template' : 'copy';
      report.phase = key + ' filter';
      const filteredAt = performance.now();
      await filterWorkbenchSlot(page, slot, deadline);
      const details = (report[key] = { searchMs: round(performance.now() - filteredAt) });
      if (first) metrics.searchMs = details.searchMs;
      const endpoint = '/api/projects/' + encodeURIComponent(id) + '/slots/' + slot + '/generate';
      report.phase = key + ' generation';
      const began = performance.now(),
        elapsed = () => round(performance.now() - began);
      // Keep the click and response outcomes even if one reaches the deadline first.
      const [answer, click] = await Promise.allSettled([
        page
          .waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === endpoint)
          .then(r => {
            details.responseMs = elapsed();
            return r;
          }),
        generate.click().then(() => (metrics[key + 'ClickMs'] = elapsed()))
      ]);
      const sent = calls.filter(c => c.path === endpoint);
      details.requests = sent.length;
      details.serverRequests = timings.filter(t => t.endpoint === endpoint && t.phase === 'request').length;
      details.serverPhases = timings.filter(t => t.endpoint === endpoint).map(t => t.phase);
      if (click.status === 'rejected') details.clickError = click.reason.message.split('\n')[0].slice(0, 180);
      if (answer.status === 'rejected') details.responseError = answer.reason.message.split('\n')[0].slice(0, 180);
      if (sent.length) metrics[key + 'PostMs'] = round(sent[0].at - began);
      details.click = click.status;
      details.response = answer.status;
      if (click.status === 'rejected') throw click.reason;
      if (answer.status === 'rejected') throw answer.reason;
      assert.equal(sent.length, 1, 'Expected one generation request');
      details.status = answer.value.status();
      if (details.status !== 200) {
        // Keep failure attribution without logging service messages, paths or generated content.
        const problem = await answer.value.json().catch(() => null);
        if (typeof problem?.code === 'string' && /^[A-Z_]{1,48}$/.test(problem.code)) details.code = problem.code;
        if (['reserve', 'commit'].includes(problem?.phase)) details.failedPhase = problem.phase;
        const events = timings.filter(t => t.endpoint === endpoint);
        if (events[0]?.phase === 'request' && events.at(-1)?.phase === 'finish')
          details.serverMs = round(events.at(-1).at - events[0].at);
      }
      assert.equal(details.status, 200);
      const result = await answer.value.json();
      assert.match(result.url, /\.wav$/);
      report.phase = key + ' stage';
      if (first)
        await page.waitForFunction(id => document.querySelector('[data-testid="project-select"]').value !== id, actor);
      else await page.waitForFunction(url => window.__assetTiming.hot?.url === url, result.stageUrl ?? result.url);
      const copy = await select.inputValue();
      assert.ok(copy && copy !== actor && (first || copy === id), 'Unexpected copy');
      const projects = path.join(home, 'projects');
      assert.deepEqual(fs.readdirSync(projects), [copy]);
      if (first) {
        report.phase = 'copy first frame';
        assert.equal(await ready(page, copy), result.url);
      }
      metrics[first ? 'templateReadyMs' : 'copyAppliedMs'] = elapsed();
      const slots = JSON.parse(fs.readFileSync(path.join(projects, copy, 'slots.json'), 'utf8'));
      assert.equal(slots.slots.find(s => s.id === slot)?.url, result.url);
      const name = path.basename(result.url);
      assert.match(name, /^sfx-select-studio-\d+\.wav$/);
      const wav = fs.readFileSync(path.join(projects, copy, 'assets', name));
      assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
      assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
      assert.ok(wav.length > 44, 'Empty audio');
      // The reply also drains earlier phase notifications on the same IPC channel.
      await app.serviceLag();
      const work = serviceTimings(timings.filter(t => t.endpoint === endpoint));
      metrics[key + 'ServerMs'] = work.serverMs;
      if (first) metrics.templatePrepareMs = work.prepareMs;
      details.prepareMs = work.prepareMs;
      details.generateMs = work.generateMs;
      return { copy, url: result.url };
    }

    const first = await deliver(actor, true);
    const stage = page.frameLocator(stageSelector).locator('body');
    const epoch = await stage.evaluate(() => performance.timeOrigin);
    const second = await deliver(first.copy, false);
    assert.equal(await stage.evaluate(() => performance.timeOrigin), epoch, 'Copy stage reloaded');
    assert.equal(await ready(page, first.copy), second.url);
    assert.notEqual(first.url, second.url);
    assert.equal(calls.length, 2);
    assert.ok(original.equals(fs.readFileSync(file)), 'Protected template was modified');
    report.phase = 'input checks';
    await page.waitForFunction(
      () => window.__assetTiming.clicks.length >= 2 && window.__assetTiming.clicks.every(c => Number.isFinite(c.frame))
    );
    const trace = await page.evaluate(() => window.__assetTiming);
    assert.equal(trace.clicks.length, 2, 'Expected two trusted clicks');
    metrics.templateFrameMs = round(trace.clicks[0].frame);
    metrics.copyFrameMs = round(trace.clicks[1].frame);
    metrics.copyHotMs = round(trace.hot.ms);
    metrics.pageGapMaxMs = round(trace.gap);
    const lag = await app.serviceLag();
    metrics.serviceLagMaxMs = round(lag.maxMs);
    assert.ok(Number.isFinite(lag.p95Ms) && lag.p95Ms >= 0 && lag.maxMs > 0, 'Missing service loop sample');
    report.serviceLagP95Ms = round(lag.p95Ms);
    // Browser capability only. The game can select a different backend.
    report.pageWebGL2Probe = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return 'unavailable';
      const debug = gl.getExtension('WEBGL_debug_renderer_info');
      const name = debug && gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return !name ? 'unknown' : /swiftshader|llvmpipe|software|warp|basic render/i.test(name) ? 'software' : 'other';
    });
    assert.deepEqual(errors, [], 'Workbench page error');
    summarize([metrics]);
    assert.ok(!report.stalled, 'Asset journey exceeded seven minutes');
    report.phase = 'complete';
    return metrics;
  } finally {
    clearTimeout(watchdog);
    try {
      await browser?.close();
    } finally {
      try {
        await app?.close();
      } finally {
        fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
      }
    }
  }
}

async function main() {
  const defaults = path.resolve(import.meta.dirname, '..');
  const { values } = parseArgs({
    options: {
      wing: { type: 'string', default: defaults },
      server: { type: 'string', default: path.join(defaults, 'tests/workbench-server.mjs') },
      baseline: { type: 'string' },
      label: { type: 'string', default: 'candidate' },
      runs: { type: 'string' },
      pair: { type: 'string' },
      report: { type: 'string' },
      summary: { type: 'string' },
      platform: { type: 'string' }
    }
  });
  if (values.summary) {
    const samples = [1, 2, 3].map(i =>
      JSON.parse(fs.readFileSync(path.join(values.summary, 'pair-' + i + '.json'), 'utf8'))
    );
    const result = pairedSummary(samples, values.platform);
    console.log(JSON.stringify({ benchmark: 'wing-asset-latency', ...result }));
    if (!result.ok) process.exitCode = 1;
    return;
  }
  const executablePath = process.env.WING_TEST_BROWSER_EXE;
  assert.ok(executablePath && fs.existsSync(executablePath), 'Set WING_TEST_BROWSER_EXE to an installed browser');
  const count = Number(values.runs ?? (values.baseline ? 3 : 1));
  assert.ok(Number.isInteger(count) && count >= 1 && count <= 7, 'Use 1 to 7 runs');
  assert.ok(!values.baseline || count >= 2, 'A comparison needs at least 2 paired runs');
  const pair = values.pair === undefined ? undefined : Number(values.pair);
  if (pair !== undefined)
    assert.ok(
      values.baseline && values.report && count === 3 && [1, 2, 3].includes(pair),
      'Use one of three paired runs'
    );
  const root = path.resolve(values.wing);
  const { chromium } = await import(pathToFileURL(path.join(root, 'node_modules/playwright-core/index.mjs')));
  const server = await import(pathToFileURL(path.resolve(values.server)));
  const series = [{ label: values.label, root, rows: [] }];
  if (values.baseline) series.unshift({ label: 'baseline', root: path.resolve(values.baseline), rows: [] });
  // Compare the same scene and asset bytes even when a template evolves.
  const sourceTemplate = path.join(series[0].root, 'games', actor);
  const environment = {
    templateSource: values.baseline ? 'baseline' : 'candidate',
    viewport,
    browserExecutable: path.basename(executablePath),
    platform: process.platform,
    arch: process.arch,
    node: process.version,
    playwright: JSON.parse(fs.readFileSync(path.join(root, 'node_modules/playwright-core/package.json'), 'utf8'))
      .version
  };
  const rows = [];
  const output = result => {
    if (result.iteration) rows.push(result);
    console.log(JSON.stringify({ benchmark: 'wing-asset-latency', ...environment, ...result }));
  };
  for (let i = 0; i < count; i++) {
    if (pair && pair !== i + 1) continue;
    for (const group of i % 2 ? [...series].reverse() : series) {
      const report = { label: group.label, iteration: i + 1 };
      try {
        group.rows.push(await run(group.root, sourceTemplate, server, chromium, executablePath, report));
        output({ ...report, ok: true });
      } catch (error) {
        group.rows.push(null);
        if (values.baseline && group === series[0])
          console.warn('::warning::Wing baseline failed in round ' + (i + 1) + '. See the JSON before comparing.');
        output({ ...report, ok: false, error: error.name, message: error.message.split('\n')[0].slice(0, 250) });
      }
    }
  }
  if (pair) {
    const record = {
      ...environment,
      iteration: pair,
      // Keep detailed error text on the originating job, out of the short-lived aggregate input.
      rows: rows.map(({ label, iteration, browser, ok, phase, metrics }) => ({
        label,
        iteration,
        browser,
        ok,
        phase,
        metrics
      }))
    };
    fs.writeFileSync(values.report, JSON.stringify(record) + '\n', { flag: 'wx' });
    if (!series.at(-1).rows[0]) process.exitCode = 1;
    return;
  }
  const result = finish(series, count);
  output(result);
  if (!result.ok) process.exitCode = 1;
}

if (import.meta.main) await main();
