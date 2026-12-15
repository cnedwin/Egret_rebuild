// SPDX-License-Identifier: Apache-2.0
// A marker after the old 280 ms cutoff must survive a frame skip, a restart and a blend.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as player from '../public/runtime/egret-bones.mjs';

const atlas = 'bird.png\nsize: 16, 16\nwing\nbounds: 0,0,16,16\n';
const doc = {
  format: 'egret.bones/1',
  skeleton: { width: 16, height: 16 },
  bones: [{ name: 'root' }],
  slots: [{ name: 'part', bone: 'root', attachment: 'wing' }],
  skins: [
    { name: 'default', attachments: { part: { wing: { width: 16, height: 16 } } } },
    { name: 'red', attachments: { part: { wing: { width: 16, height: 16, color: 'ff0000ff' } } } }
  ],
  events: { start: {}, contact: {} },
  animations: {
    idle: { bones: { root: { rotate: [{}, { time: 1 }] } } },
    leap: {
      bones: { root: { translatex: [{}, { time: 0.6, value: 60 }] } },
      events: [{ name: 'start' }, { time: 0.3, name: 'contact', int: 4 }]
    }
  }
};
test('native document, pages, event and skin without an external version or runtime', () => {
  const rig = player.createBonesRig(doc, atlas);
  assert.equal(rig.pages[0].name, 'bird.png');
  assert.deepEqual(rig.pose({ skin: 'red' }).draws[0].color, [1, 0, 0, 1]);
  assert.throws(() => player.createBonesRig({ ...doc, format: 'egret.bones/2' }, atlas));
  assert.throws(() => player.createBonesRig({ ...doc, skeleton: { spine: '4.3.13' } }, atlas));
  assert.throws(() => player.createBonesRig({ ...doc, ik: [{}] }, atlas));
});
test('first key fires once, crossing contact before completion returns the named event even on slow frames', () => {
  const actor = player.createBonesPlayer(player.createBonesRig(doc, atlas));
  actor.play('leap', { loop: false });
  assert.deepEqual(
    actor.update(0.28).map(e => e.name),
    ['start']
  );
  assert.equal(actor.complete, false);
  const fired = actor.update(0.35);
  assert.equal(fired.length, 1);
  assert.equal(fired[0].int, 4);
  assert.equal(fired[0].clip, 'leap');
  assert.equal(actor.complete, true);
  assert.deepEqual(actor.update(2), []);
  actor.play('leap', { loop: false, restart: true });
  assert.equal(actor.update(0.31).length, 2);
  actor.play('idle', { mix: 0.2 });
  assert.deepEqual(actor.update(0.1), []);
  assert.ok(Math.abs(actor.pose().bones[0].x - 15.5) < 0.01);
  actor.update(0.1);
  assert.equal(actor.pose().bones[0].x, 0);
  actor.setSkin('red');
  assert.deepEqual(actor.pose().draws[0].color, [1, 0, 0, 1]);
  assert.throws(() => actor.setSkin('absent'));
});
test('loop events cross multiple cycles in order and an update with no time never repeats them', () => {
  const actor = player.createBonesPlayer(player.createBonesRig(doc, atlas));
  actor.play('leap');
  assert.deepEqual(
    actor.update(1.31).map(e => e.name),
    ['start', 'contact', 'start', 'contact', 'start']
  );
  assert.deepEqual(actor.update(0), []);
  actor.dispose();
  assert.deepEqual(actor.update(0.4), []);
});

test('decimal final marker fires on the exact update and survives immediate replay', () => {
  const actor = player.createBonesPlayer(
    player.createBonesRig({ ...doc, animations: { once: { events: [{ name: 'contact', time: 0.3 }] } } }, atlas)
  );
  for (let n = 0; n < 2; n++) {
    actor.play('once', { loop: false, restart: true });
    assert.equal(actor.update(0.3).length, 1);
    assert.equal(actor.complete, true);
  }
  actor.play('once');
  for (let n = 0; n < 10; n++) {
    assert.equal(actor.update(0.3).length, 1);
    assert.equal(actor.update(0).length, 0);
  }
});

test('a long frame at a decimal loop boundary delivers the same markers as short frames', () => {
  const rig = player.createBonesRig(
    { ...doc, animations: { loop: { events: [{ name: 'start' }, { name: 'contact', time: 0.3 }] } } },
    atlas
  );
  const run = (...steps) => {
    const actor = player.createBonesPlayer(rig);
    actor.play('loop');
    return steps.flatMap(seconds => actor.update(seconds).map(e => e.name));
  };
  assert.deepEqual(run(0.6, 0), ['start', 'contact', 'start', 'contact', 'start']);
  assert.deepEqual(run(0.9), run(0.3, 0.3, 0.3));
  assert.deepEqual(run(0.5999, 0.0001), run(0.6));
  assert.deepEqual(run(0.5999), ['start', 'contact', 'start']);
});
