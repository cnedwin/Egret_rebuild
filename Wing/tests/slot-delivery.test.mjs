// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { SlotInbox } from '../src/workbench/slot-inbox.ts';
import { SlotStream, sendBounded } from '../server/workbench/slot-stream.mjs';

const slot = (slotId, url) => ({ projectId: 'moon', slotId, url, stageUrl: url });
const event = (seq, id = 'music', url = 'sound.wav') => ({
  ...slot(id, url),
  epoch: 'a',
  seq,
  operationId: 'op' + seq
});
const snapshot = (seq, slots, epoch = 'a') => ({ projectId: 'moon', epoch, seq, slots });
function setup() {
  const sent = [],
    refresh = [];
  const inbox = new SlotInbox(
    'moon',
    (item) => sent.push(item),
    () => refresh.push(1)
  );
  inbox.bind('stage-1', {});
  inbox.snapshot(snapshot(0, []));
  return { inbox, sent, refresh };
}
test('HTTP and broadcast ordering cannot rewind the same slot or discard unrelated slots', () => {
  function permutations(items) {
    return items.length
      ? items.flatMap((item, i) => permutations(items.filter((_, j) => i !== j)).map((p) => [item, ...p]))
      : [[]];
  }
  for (const order of permutations([1, 1, 2, 2])) {
    const { inbox, sent } = setup();
    for (const n of order) inbox.receive(event(n));
    inbox.snapshot(snapshot(2, [event(2)]));
    assert.equal(sent.at(-1).seq, 2);
    assert.equal(new Set(sent.map((d) => d.operationId)).size, sent.length);
  }
  const { inbox, sent, refresh } = setup();
  inbox.receive(event(2));
  assert.equal(refresh.length, 1);
  inbox.snapshot(snapshot(2, [event(1, 'click'), event(2)]));
  assert.deepEqual(sent.map((d) => d.slotId).sort(), ['click', 'music']);
});
test('boot, lost final event, stale stage and old stream cannot reapply or lose work', () => {
  const { inbox, sent, refresh } = setup();
  inbox.receive(event(1));
  inbox.watermark('a', 2);
  assert.ok(refresh.length);
  inbox.snapshot(snapshot(2, [event(2)]));
  inbox.bind('new', { music: 'sound.wav' });
  inbox.receive(event(2));
  inbox.receive({ ...event(3), projectId: 'other' });
  assert.equal(sent.length, 2);
  inbox.snapshot(snapshot(1, [{ ...event(1, 'music', 'other.wav'), epoch: 'b' }], 'b'));
  inbox.receive(event(4));
  assert.equal(sent.at(-1).url, 'other.wav');
  assert.equal(sent.at(-1).stage, 'new');
  assert.equal(sent.length, 3);
});
test('versioned events preserve the model address and limit each slow peer independently', () => {
  const stream = new SlotStream();
  const changed = stream.publish('key', { ...slot('body', 'poster.png'), stageUrl: 'body.glb' });
  const snap = stream.snapshot('key', 'moon', [slot('body', 'body.glb')]);
  assert.equal(snap.slots[0].stageUrl, 'body.glb');
  assert.equal(snap.slots[0].operationId, changed.operationId);
  assert.notEqual(stream.snapshot('other', 'moon', []).epoch, snap.epoch);
  const sent = [];
  const a = {
    readyState: 1,
    bufferedAmount: 10 ** 8,
    send: () => assert.fail(),
    terminate() {
      this.ended = true;
    }
  };
  const b = { readyState: 1, bufferedAmount: 0, send: (msg) => sent.push(msg) };
  sendBounded(a, 'a');
  sendBounded(b, 'b');
  assert.ok(a.ended);
  assert.deepEqual(sent, ['b']);
});

test('a changed model at the boot URL still reaches the live stage and a lost receipt is visible', () => {
  const { inbox, sent, refresh } = setup();
  inbox.bind('stage-2', { music: 'sound.wav' }, { music: 'initial' });
  inbox.snapshot(snapshot(1, [event(1)]));
  assert.equal(sent.length, 1);
  assert.equal(inbox.acknowledge('stage-1', 'music', 'op1'), false);
  inbox.retry();
  inbox.retry();
  assert.equal(inbox.retry(), true);
  assert.equal(refresh.length, 1);
  inbox.snapshot(snapshot(1, [event(1)]));
  assert.equal(sent.length, 4);
  assert.equal(inbox.acknowledge('stage-2', 'music', 'op1'), true);
  inbox.retry();
  assert.equal(sent.length, 4);
});
