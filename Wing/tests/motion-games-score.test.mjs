// SPDX-License-Identifier: Apache-2.0
// Controlled local receipts. No model, credentials, remote assets or browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import { cases } from '../benchmarks/motion-games/cases.mjs';
import { score } from '../benchmarks/motion-games/score.mjs';

const fixtures = cases();
const take = (clip, positive = true) =>
  structuredClone(fixtures.find(c => c.clip === clip && !!c.truth.length === positive));
function inverse(c) {
  const times = c.truth.map(f => Math.fround(f.peak));
  const findings = c.truth.map(({ kind, bone, channel, key, delta }, i) => ({
    kind,
    bone,
    frame: i + 1,
    time: times[i],
    edits: [{ channel, key, delta }]
  }));
  return { id: c.id, times, findings, animation: structuredClone(c.clean) };
}

test('restoring the complete animation differs from identifying and repairing the event', () => {
  const c = take('attack');
  const reply = inverse(c);
  const before = structuredClone([c, reply]);
  const good = score(c, reply);
  for (const key of [
    'positive',
    'covered',
    'detected',
    'alert',
    'edited',
    'scope',
    'sameDuration',
    'exact',
    'restored',
    'linked'
  ])
    assert.equal(good[key], true, key);
  assert.equal(good.invalid, false);
  assert.ok(good.before.maxPosition > 0);
  assert.equal(good.after.maxPosition, 0);
  assert.deepEqual([c, reply], before);
  for (const change of [{ kind: 'timing' }, { bone: 'root' }, { time: 0 }]) {
    const bad = structuredClone(reply);
    Object.assign(bad.findings[0], change);
    if (change.time === 0) bad.times[0] = 0;
    const row = score(c, bad);
    assert.equal(row.detected, false);
    assert.equal(row.restored, true);
    assert.equal(row.linked, false);
  }
  reply.findings[0].edits[0].key++;
  const wrongKey = score(c, reply);
  assert.ok(wrongKey.detected && wrongKey.restored && !wrongKey.linked);
});

test('a neutral offset can omit value, but an adjacent key, an endpoint and event payload are immutable', () => {
  const c = take('attack');
  const reply = inverse(c);
  const [{ bone, channel, key }] = c.truth;
  delete reply.animation.bones[bone][channel][key].value;
  const row = score(c, reply);
  assert.ok(row.exact && row.restored && row.linked);
  for (const touch of [
    clip => {
      clip.bones[bone][channel][key - 1].value += 0.00001;
    },
    clip => {
      clip.bones[bone][channel][0].value += 0.00001;
    },
    clip => {
      clip.events[0].string = 'changed';
    },
    clip => {
      clip.events.shift();
    },
    clip => {
      clip.bones[bone][channel][key].curve = [0, 0, 0, 0];
    }
  ]) {
    const bad = structuredClone(reply);
    touch(bad.animation);
    const check = score(c, bad);
    assert.ok(!check.scope && !check.restored && !check.linked && !check.exact);
  }
});

test('timing is checked across 4.1 seconds and at authored sub-frame times without relaxing geometric limits', () => {
  const c = take('idle');
  const factor = 4.1 / c.request.duration;
  for (const clip of new Set([c.clean, c.original, c.source.document.animations.take])) {
    for (const tracks of Object.values(clip.bones))
      for (const track of Object.values(tracks)) for (const key of track) key.time *= factor;
  }
  c.request.duration = 4.1;
  const [fault] = c.truth;
  for (const field of ['start', 'peak', 'end']) fault[field] *= factor;
  const reply = inverse(c);
  const result = score(c, reply);
  assert.ok(result.probes >= 493 && result.restored && result.exact);
  const target = reply.animation.bones[fault.bone][fault.channel][fault.key];
  target.value = 0.01;
  const near = score(c, reply);
  assert.ok(near.restored && !near.exact);
  target.value = 3.01;
  const far = score(c, reply);
  assert.ok(far.scope && far.after.maxDegrees > 3 && !far.restored && !far.linked);
});

test('every labelled event needs its own window, same-joint diagnosis and correct edit', () => {
  const c = take('idle');
  const second = { ...c.truth[0], bone: 'arm', key: 3, start: 1.1, peak: 1.2, end: 1.3 };
  c.truth.push(second);
  c.source.document.animations.take.bones.arm.rotate[3].value -= second.delta;
  const reply = inverse(c);
  const good = score(c, reply);
  assert.ok(good.covered && good.detected && good.restored && good.linked);
  reply.findings[1].edits = [];
  const partial = score(c, reply);
  assert.ok(partial.detected && partial.restored && !partial.linked);
  reply.findings.pop();
  reply.times.pop();
  const missed = score(c, reply);
  assert.ok(!missed.covered && !missed.detected && !missed.linked && missed.restored);
});

test('an alert, an actual bad edit and a rejected response are separate outcomes', () => {
  const c = take('idle', false);
  const reply = inverse(c);
  const clear = score(c, reply);
  assert.ok(!clear.positive && !clear.edited && !clear.alert && !clear.restored);
  reply.findings = [{ kind: 'timing', bone: 'head', time: 0.8, edits: [] }];
  const advisory = score(c, reply);
  assert.ok(advisory.alert && !advisory.edited);
  reply.animation.bones.head.rotate[2].value = 9;
  assert.ok(score(c, reply).edited);
  const damaged = take('idle');
  const rejected = score(damaged, { ...inverse(damaged), error: 'MOTION_INSPECTION_REPLY' });
  assert.ok(
    rejected.invalid &&
      rejected.covered &&
      !rejected.alert &&
      !rejected.detected &&
      !rejected.edited &&
      !rejected.restored
  );
  const refused = score(damaged, { error: 'MOTION_INVALID' });
  assert.ok(refused.invalid && !refused.covered);
});
test('a finding cannot claim an unsampled time or two overlapping events', () => {
  const c = take('idle');
  const reply = inverse(c);
  reply.times[0] = 0;
  const row = score(c, reply);
  assert.ok(row.alert && !row.covered && !row.detected && !row.linked);
  c.truth.push({ ...c.truth[0] });
  assert.throws(() => score(c, inverse(c)), /Ambiguous/);
});

test('a missing offset is zero, an explicit null and displaced synthetic control are rejected', () => {
  const c = take('attack');
  const [{ bone, channel, key }] = c.truth;
  const reply = inverse(c);
  reply.animation.bones[bone][channel][key].value = null;
  assert.equal(score(c, reply).scope, false);
  c.clean.bones[bone][channel][key].value = 1;
  assert.throws(() => score(c, inverse(c)), assert.AssertionError);
});
