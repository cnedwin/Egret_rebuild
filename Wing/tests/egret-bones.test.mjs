// SPDX-License-Identifier: Apache-2.0
// A marker after the old 280 ms cutoff must survive a frame skip, a restart and a blend.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRig } from '../public/runtime/motionforge/pose.mjs';
import * as player from '../public/runtime/egret-bones.mjs';
import { prepareBones } from '../public/runtime/bones-player.mjs';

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

test('prepared idle bounds use the first matching clip at time zero and exclude an attack effect', () => {
  const source = structuredClone(doc);
  source.skeleton = { x: -8, y: -64, width: 512, height: 128 };
  source.skins[0].attachments.part.wing.height = 20;
  source.slots.push({ name: 'effect', bone: 'root' });
  source.skins[0].attachments.effect = { burst: { path: 'wing', x: 248, width: 512, height: 128 } };
  source.animations = {
    attack: { slots: { effect: { attachment: [{ name: 'burst' }] } } },
    StandRelaxed: {
      bones: { root: { translatex: [{ value: 3 }, { time: 1, value: 23 }], translatey: [{ value: 12 }] } }
    },
    idle: doc.animations.idle
  };
  const attack = player.createBonesRig(source, atlas).pose({ animation: 'attack' });
  assert.equal(attack.draws[1].attachment, 'burst');
  assert.equal(Math.max(...attack.draws[1].positions), 504);

  const mount = prepareBones(source, atlas);
  const box = mount.idleBounds();
  assert.deepEqual(box, { x: -5, y: 2, width: 16, height: 20 });
  assert.throws(() => {
    box.width = 512;
  }, TypeError);
  assert.equal(mount.idleBounds(), box);
  assert.equal(mount.idleBounds().width, 16);
});

test('prepared idle bounds return null for a missing idle prefix or an empty first pose', () => {
  const missing = prepareBones(
    { ...doc, animations: { leap: doc.animations.leap, toIdle: doc.animations.idle } },
    atlas
  );
  assert.equal(missing.idleBounds(), null);
  assert.equal(missing.idleBounds(), null);
  const hidden = { slots: { part: { attachment: [{ name: null }] } } };
  const empty = prepareBones({ ...doc, animations: { wait: hidden, rest: doc.animations.idle } }, atlas);
  assert.equal(empty.idleBounds(), null);
  const resting = prepareBones({ ...doc, animations: { rest: doc.animations.idle } }, atlas);
  assert.deepEqual(resting.idleBounds(), { x: -8, y: -8, width: 16, height: 16 });
});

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

function wardrobe() {
  const source = structuredClone(doc);
  const region = { path: 'wing', width: 16, height: 16 };
  Object.assign(source.skins[0].attachments.part, { scarf: region, boots: region });
  Object.assign(source.skins[1].attachments.part, {
    scarf: { ...region, color: '00ff00ff' },
    crown: region
  });
  source.animations.leap.slots = { part: { attachment: [{ name: 'wing' }, { time: 0.4, name: null }] } };
  return source;
}

test('attachment overrides are local to one actor and survive clips, hides, skin changes and invalid requests', () => {
  const rig = player.createBonesRig(wardrobe(), atlas);
  const first = player.createBonesPlayer(rig);
  const second = player.createBonesPlayer(rig);
  const draw = () => first.pose().draws[0];
  assert.equal(first.setAttachment('part', 'scarf'), true);
  first.play('leap');
  second.play('leap');
  assert.equal(draw().attachment, 'scarf');
  assert.equal(second.pose().draws[0].attachment, 'wing');
  for (const [slot, key] of [
    ['part', 'crown'],
    ['part', 1],
    ['missing', null],
    ['missing', undefined]
  ]) {
    assert.equal(first.setAttachment(slot, key), false);
    assert.equal(draw().attachment, 'scarf');
  }
  first.setSkin('red');
  assert.deepEqual(draw().color, [0, 1, 0, 1]);
  assert.equal(first.setAttachment('part', 'boots'), true);
  assert.equal(draw().attachment, 'boots');
  assert.equal(first.setAttachment('part', 'crown'), true);
  first.setSkin('default');
  assert.equal(draw().attachment, 'wing');
  first.setSkin('red');
  assert.equal(draw().attachment, 'crown');
  assert.deepEqual(
    first.update(0.45).map(e => e.name),
    ['start', 'contact']
  );
  assert.equal(draw().attachment, 'crown');
  assert.equal(first.setAttachment('part', undefined), true);
  assert.equal(draw(), undefined);
  first.play('idle');
  assert.equal(draw().attachment, 'wing');
  assert.equal(first.setAttachment('part', null), true);
  first.play('leap');
  first.update(0.12);
  assert.equal(draw(), undefined);
  first.setSkin('default');
  assert.equal(draw(), undefined);
  assert.equal(first.setAttachment('part', undefined), true);
  assert.equal(draw().attachment, 'wing');
  assert.equal(first.time, 0.12);
  first.dispose();
  assert.equal(first.setAttachment('part', 'scarf'), false);
  assert.equal(second.pose().draws[0].attachment, 'wing');
});

test('only Egret Bones overrides win over attachment keys, preserving legacy timeline precedence', () => {
  const { format, ...source } = wardrobe();
  const legacy = createRig({ ...source, skeleton: { ...source.skeleton, spine: '4.3.13' } }, atlas);
  const bones = player.createBonesRig({ format, ...source }, atlas);
  const options = { animation: 'leap', time: 0.1, attachments: { part: null } };
  assert.equal(legacy.pose(options).draws[0].attachment, 'wing');
  assert.equal(bones.pose(options).draws.length, 0);
  assert.throws(() => bones.pose({ ...options, attachments: { part: 'absent' } }), /not defined/);
});

function transitions() {
  const constant = (x, rotation, duration = 1) => ({
    bones: {
      root: {
        translatex: duration ? [{ value: x }, { time: duration, value: x }] : [{ value: x }],
        rotate: [{ value: rotation }]
      }
    },
    events: [{ name: 'start' }, ...(duration ? [{ name: 'contact', time: duration }] : [])]
  });
  return player.createBonesRig(
    {
      ...doc,
      animations: {
        a: constant(0, 0),
        b: constant(100, 90),
        c: constant(-40, -40),
        short: constant(100, 90, 0.125),
        still: constant(100, 90, 0),
        layer: constant(12, 4)
      }
    },
    atlas
  );
}

test('interrupt a fade from the currently mixed base without baking live layers or constraints', () => {
  const rig = transitions();
  const actor = player.createBonesPlayer(rig);
  actor.play('a');
  actor.play('b', { mix: 1 });
  actor.update(0.25);
  assert.equal(actor.pose().bones[0].rotation, 22.5);
  assert.equal(actor.pose().bones[0].x, 25);
  actor.play('c', { mix: 1 });
  assert.equal(actor.pose().bones[0].x, 25);
  assert.equal(actor.pose().bones[0].rotation, 22.5);
  assert.deepEqual(
    actor.update(0).map(e => [e.clip, e.name]),
    [['c', 'start']]
  );
  actor.update(0.001);
  assert.ok(Math.abs(actor.pose().bones[0].rotation - 22.4375) < 1e-8);
  assert.ok(actor.setLayers([{ animation: 'layer', additive: true }]));
  assert.ok(actor.setConstraints([{ type: 'offset', bone: 'root', x: 4 }]));
  const base = actor.pose().bones[0].x - 16;
  for (let i = 0; i < 256; i++) {
    actor.play(i % 2 ? 'a' : 'b', { mix: 0.5 });
    assert.ok(Math.abs(actor.pose().bones[0].x - base - 16) < 1e-8);
  }
  actor.setConstraints(null);
  actor.setLayers(null);
  assert.ok(Math.abs(actor.pose().bones[0].x - base) < 1e-8);
  actor.update(0.5);
  assert.equal(actor.pose().bones[0].x, 0);
  actor.dispose();
});
for (const name of ['short', 'still'])
  test('a completed ' + name + ' action can finish its fade without repeating events', () => {
    const actor = player.createBonesPlayer(transitions(), { gpu: true });
    actor.play('a');
    actor.update(0.25);
    actor.play(name, { mix: 0.5, loop: false });
    const end = name === 'short' ? 0.125 : 0;
    assert.deepEqual(
      actor.update(0.125).map(e => e.name),
      end ? ['start', 'contact'] : ['start']
    );
    assert.equal(actor.time, end);
    assert.equal(actor.complete, true);
    assert.equal(actor.pose().bones[0].x, 25);
    assert.deepEqual(actor.update(0.125), []);
    assert.equal(actor.pose().bones[0].x, 50);
    assert.deepEqual(actor.update(1), []);
    assert.equal(actor.pose().bones[0].x, 100);
    assert.equal(actor.time, end);
    actor.play('c', { mix: 0 });
    assert.equal(actor.pose().bones[0].x, -40);
    actor.dispose();
  });

test('an interrupted mix snapshot is isolated to one immutable rig without exposing mutable channels', () => {
  const rig = transitions(),
    another = transitions();
  const snapshot = rig.captureMix('b', 0, { animation: 'a', time: 0, alpha: 0.75 });
  const options = { animation: 'c', mix: { snapshot, alpha: 1 } };
  assert.ok(Object.isFrozen(snapshot));
  assert.deepEqual(Object.keys(snapshot), []);
  const sampled = rig.pose(options);
  sampled.bones[0].x = -1;
  assert.equal(rig.renderPose(options).bones[0].x, 25);
  assert.throws(() => another.pose(options), /snapshot/);
  assert.throws(() => rig.pose({ animation: 'c', mix: { snapshot: {}, alpha: 0.25 } }), /snapshot/);
  assert.throws(() => rig.captureMix('b', NaN), /finite/);
  rig.pose({ ...options, layers: [{ animation: 'layer', weight: 1 }] });
  assert.equal(rig.pose(options).bones[0].x, 25);
});

test('a limited joint follows its numeric interval during an interrupted turn across 180 degrees', () => {
  const turn = value => ({ bones: { root: { rotate: [{ value }, { time: 1, value }] } } });
  const rig = player.createBonesRig({ ...doc, animations: { a: turn(160), b: turn(180), c: turn(-165) } }, atlas);
  const a = player.createBonesPlayer(rig);
  a.play('a');
  a.setConstraints([{ type: 'limit', bone: 'root', min: -75, max: 75 }]);
  a.play('b', { mix: 1 });
  a.update(0.25);
  assert.equal(a.pose().bones[0].rotation, 75);
  a.play('c', { mix: 1 });
  let prev = a.pose().bones[0].rotation;
  for (let i = 0; i < 100; i++) {
    a.update(0.01);
    const next = a.pose().bones[0].rotation;
    assert.ok(Math.abs(next - prev) < 4, prev + ' -> ' + next);
    prev = next;
    if (i === 49) a.play('c', { mix: 0.5, restart: true });
  }
  assert.equal(prev, -75);
  const free = rig.pose({ animation: 'b', mix: { animation: 'c', alpha: 0.5 } });
  assert.equal(free.bones[0].rotation, 187.5);
});
test('a running spring keeps its lag on a continuous switch and resets on a hard cut', () => {
  const rig = player.createBonesRig(
    { ...doc, bones: [{ name: 'root' }, { name: 'tip', parent: 'root' }], animations: transitionsDoc() },
    atlas
  );
  function transitionsDoc() {
    const make = value => ({ bones: { root: { rotate: [{ value }, { time: 1, value }] } } });
    return { a: make(0), b: make(90), c: make(-40) };
  }
  const a = player.createBonesPlayer(rig);
  a.play('a');
  a.setConstraints([{ type: 'spring', bone: 'tip', frequency: 1, damping: 0.25, strength: 1, limit: 70 }]);
  a.play('b', { mix: 1 });
  a.update(0.25);
  const angle = a.pose().bones[1].rotation;
  assert.ok(Math.abs(angle) > 1);
  a.play('c', { mix: 1 });
  a.update(0);
  assert.equal(a.pose().bones[1].rotation, angle);
  a.play('a', { mix: 0 });
  assert.equal(a.pose().bones[1].rotation, 0);
});
