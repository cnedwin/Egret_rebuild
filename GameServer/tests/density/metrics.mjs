// SPDX-License-Identifier: Apache-2.0
// Store counts, not player data. Nearest-rank percentiles use microsecond
// buckets up to one second and millisecond buckets for longer delays.
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

export class Measures {
  #metrics = new Map();
  add(name, ms) {
    assert.ok(Number.isFinite(ms) && ms >= 0, name);
    const key = ms <= 1000 ? Math.round(ms * 1000) : Math.ceil(ms) * 1000;
    let series = this.#metrics.get(name);
    if (!series) this.#metrics.set(name, series = { n: 0, total: 0, bins: new Map() });
    series.n++;
    series.total += ms;
    series.bins.set(key, (series.bins.get(key) || 0) + 1);
  }
  report() {
    const result = {};
    for (const [name, { n, total, bins }] of this.#metrics) {
      const entries = [...bins.entries()].sort(([a], [b]) => a - b);
      function at(q) {
        let left = Math.ceil(n * q);
        for (const [value, count] of entries) if ((left -= count) <= 0) return value / 1000;
      }
      result[name] = { n, mean: +(total / n).toFixed(3), p50: at(.5), p95: at(.95), p99: at(.99), max: at(1) };
    }
    return result;
  }
}

export class Decisions {
  #pending = new Map();
  #observe;
  #outcomes = new Map();
  #matched = 0;
  constructor(observe) { this.#observe = observe; }

  record(row) {
    const { table, operation, outcome, atUs, elapsedUs, seq, intentSeq } = row;
    this.#outcomes.set(outcome, (this.#outcomes.get(outcome) || 0) + 1);
    if (outcome !== 'committed') return;
    if (operation === 'choose') {
      assert.ok(this.#pending.size < 8192, 'Too many unpaired decisions');
      const id = table + '/' + seq;
      assert.ok(!this.#pending.has(id), 'Two committed intents with the same generation and sequence');
      this.#pending.set(id, row);
      return;
    }
    if (operation !== 'resolve' && operation !== 'publish') return;
    const id = table + '/' + intentSeq;
    const first = this.#pending.get(id);
    assert.ok(first, 'Ruling without a correlated player intent');
    this.#pending.delete(id);
    assert.equal(first.views, 4, 'An intent did not reach four seat queues');
    assert.equal(row.views, 4, 'A ruling did not reach four seat queues');
    assert.equal(seq, intentSeq + 1, 'Unexpected intervening commit');
    assert.ok(atUs >= first.atUs, "Ruling arrived before player intent");
    const elapsed = atUs + elapsedUs - first.atUs;
    // Only the actor clock is used. The interval between the two requests
    // includes client handling, external service work, HTTP and network delay.
    this.#observe('server', elapsed / 1000, first.atUs);
    this.#observe('outsideActors', Math.max(0, atUs - first.atUs - first.elapsedUs) / 1000);
    for (const name of ['admissionUs', 'queueUs', 'workerWaitUs', 'workerRunUs', 'projectionUs', 'enqueueUs', 'persistenceUs']) {
      if (row[name] != null && first[name] != null) {
        this.#observe(name.slice(0, -2), (row[name] + first[name]) / 1000);
      }
    }
    this.#observe('combinedProcessing', (first.elapsedUs + elapsedUs) / 1000);
    this.#observe('intent', first.elapsedUs / 1000);
    this.#observe('ruling', elapsedUs / 1000);
    this.#matched++;
  }

  summary() {
    return { matched: this.#matched, pending: this.#pending.size, outcomes: Object.fromEntries(this.#outcomes) };
  }
}

export async function measureNode({ url, admin }, observe) {
  const decisions = new Decisions(observe);
  let cursor = 0, epoch, wire, error, nowUs;
  const stop = new AbortController();
  async function drain() {
    let seen;
    do {
      const response = await fetch(url + '/v1/admin/timings', {
        method: 'POST', headers: { authorization: 'Bearer ' + admin },
        body: JSON.stringify({ after: cursor }), signal: AbortSignal.timeout(5000)
      });
      assert.equal(response.status, 200, 'Use an isolated node with --match-timings');
      const page = await response.json();
      epoch ??= page.epoch;
      nowUs = page.nowUs;
      assert.equal(page.notAdmitted, 0, 'Admission failed');
      assert.equal(page.abandoned, 0, 'Queued operation discarded');
      assert.equal(page.epoch, epoch, 'Host restarted');
      assert.equal(page.lost, 0, 'Timing history overwritten');
      assert.equal(page.after, cursor + page.samples.length);
      for (const sample of page.samples) decisions.record(sample);
      cursor = page.after;
      wire = page.wire;
      seen ??= page.used;
    } while (cursor < seen);
  }
  await drain();
  assert.equal(cursor, 0, 'Use a fresh EGS node for each run');
  const polling = (async () => {
    while (!stop.signal.aborted) {
      try { await delay(200, null, { signal: stop.signal }); }
      catch (e) { if (e.name === 'AbortError') break; throw e; }
      await drain();
    }
  })().catch(e => { error = e; });
  return {
    now() { return nowUs; },
    check() { if (error) throw error; },
    async finish() {
      stop.abort();
      await polling;
      if (error) throw error;
      await drain();
      return { ...decisions.summary(), wire };
    }
  };
}

export function requireCoverage(metrics, n, timings = true) {
  const required = ['ack', 'all', 'externalRoundTrip', 'refereeAck'];
  if (timings) required.push('server', 'combinedProcessing', 'outsideActors', 'admission', 'queue',
    'workerWait', 'workerRun', 'projection', 'enqueue', 'intent', 'ruling');
  for (const name of required) assert.equal(metrics[name]?.n, n, 'Missing samples for ' + name);
  // Memory runs cannot say anything about durable commit latency.
  assert.equal(metrics.persistence, undefined);
}
