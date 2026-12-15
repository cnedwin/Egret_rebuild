// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetsMs, summarize, compare, finish, serviceTimings, ready } from '../scripts/asset-latency.mjs';

const values = n => Object.fromEntries(Object.keys(budgetsMs).map(key => [key, n]));

test('latency reports preserve tail spikes, compare medians and distinguish advisory budgets', () => {
  const outlier = budgetsMs.panelMs + 1000;
  const base = summarize([values(10), values(20), values(30), values(40)]);
  const head = summarize([values(outlier), values(5), values(10), values(20)]);
  assert.deepEqual(head.panelMs, { median: 15, peak: outlier, budget: budgetsMs.panelMs, over: 1 });
  assert.equal(compare(base, head).panelMs, -10);
  assert.equal(compare(head, base).panelMs, 10);
  assert.ok(Object.keys(head).includes('templatePostMs'));
  assert.ok(Object.keys(head).includes('copyAppliedMs'));
  assert.ok(Object.keys(head).includes('serviceLagMaxMs'));
  assert.ok(Object.keys(head).includes('templatePrepareMs'));
  assert.ok(Object.keys(head).includes('copyHotMs'));
});

test('a broken run cannot enter a timing comparison as a fast zero or an omitted sample', () => {
  assert.throws(() => summarize([]));
  for (const panelMs of [NaN, Infinity, undefined, null, -1, '3']) {
    assert.throws(() => summarize([values(20), { ...values(10), panelMs }]), /panelMs/);
  }
  assert.throws(() => compare(summarize([values(10)]), summarize([values(5), values(7)])), /paired/);
});

test('report the side that finished without comparing incomplete or failed pairs', () => {
  const baseline = { label: 'baseline', rows: [] };
  const head = { label: 'candidate', rows: [values(50)] };
  const partial = finish([baseline, head], 1);
  assert.equal(partial.ok, false);
  assert.equal(partial.summaries[0].count, 0);
  assert.equal(partial.summaries[1].panelMs.median, 50);
  assert.equal(partial.medianDeltaMs, undefined);
  baseline.rows.push(values(100));
  assert.equal(finish([baseline, head], 1).ok, false);
  assert.equal(finish([baseline, head], 2).ok, false);
  assert.equal(finish([head], 1).ok, true);
});

test('measure server preparation independently of synthesis and reject missing or reordered phases', () => {
  const records = ['request', 'generating', 'generated', 'finish'].map((phase, i) => ({
    phase,
    id: 9,
    at: [100, 201, 203, 210][i],
    status: i === 3 ? 200 : undefined
  }));
  assert.deepEqual(serviceTimings(records), { serverMs: 110, prepareMs: 101, generateMs: 2 });
  assert.throws(() => serviceTimings(records.slice(1)));
  assert.throws(() => serviceTimings([...records, records[0]]));
  for (const fault of [{ at: NaN }, { at: 90 }, { id: 11 }, { phase: 'finish' }])
    assert.throws(() => serviceTimings(records.with(2, { ...records[2], ...fault })));
});

test('allow a warned baseline miss only for enough same-round pairs, never for a candidate miss', () => {
  const baseline = { label: 'baseline', rows: [values(40), null, values(60)] };
  const head = { label: 'candidate', rows: [values(20), values(900), values(40)] };
  const result = finish([baseline, head], 3);
  assert.deepEqual(result.pairedRuns, [1, 3]);
  assert.equal(result.ok, true);
  assert.equal(result.baselineFailures, 1);
  assert.equal(result.summaries[1].count, 3);
  assert.equal(result.medianDeltaMs.panelMs, -20);
  assert.equal(finish([head, baseline], 3).ok, false);
  baseline.rows[2] = null;
  assert.equal(finish([baseline, head], 3).ok, false);
  assert.equal(finish([baseline, head], 3).medianDeltaMs, undefined);
});

test('stage readiness follows the requested iframe under one budget and preserves boot errors', async () => {
  const project = 'lanterns';
  const polls = [];
  const frame = {
    async waitForURL(matches, options) {
      assert.equal(matches(new URL('http://localhost/stage.html?project=other')), false);
      assert.equal(matches(new URL('http://localhost/stage.html?project=lanterns')), true);
      polls.push(options.timeout);
      await new Promise(resolve => setTimeout(resolve, 12));
    },
    async waitForFunction(predicate, id, options) {
      assert.equal(id, project);
      polls.push(options.timeout);
      const stage = { location: new URL('http://localhost/stage.html?project=lanterns') };
      assert.equal(predicate(id, stage), undefined);
      stage.__wingController = { runtime: { rawGame: {}, frameCount: 0 }, wing: { asset: key => key + '.wav' } };
      assert.equal(predicate(id, stage), undefined);
      stage.__wingController.runtime.frameCount++;
      assert.deepEqual(predicate(id, stage), { url: 'sfx-select.wav' });
      stage.__stageBootError = 'fixture stage rejected a missing asset';
      assert.equal(predicate('other', stage), undefined);
      return predicate(id, stage);
    }
  };
  const page = {
    locator: () => ({
      elementHandle: async options => {
        polls.push(options.timeout);
        return { contentFrame: async () => frame, dispose: async () => {} };
      }
    })
  };
  await assert.rejects(ready(page, project), /fixture stage rejected a missing asset/);
  assert.equal(polls.length, 3);
  assert.ok(polls[2] < polls[1]);
  assert.ok(polls.every((n, i) => n > 3000 && n <= 150000 && (!i || n <= polls[i - 1])));
});
