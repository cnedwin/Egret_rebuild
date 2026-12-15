// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { planRetarget, adaptRetarget } from '../server/retro-retarget.mjs';
import { createBonesRig } from '../public/runtime/egret-bones.mjs';
import { bakeSpring, prepareSpring } from '../src/retro-rig-spring-model.ts';

const source = {
  format: 'egret.bones/1',
  skeleton: { width: 40, height: 100, fps: 30 },
  bones: [{ name: 'root' }, { name: 'head', parent: 'root', y: 40 }, { name: 'hair', parent: 'head', x: 6 }],
  slots: [],
  skins: [],
  animations: {
    move: {
      bones: {
        root: {
          translatex: [
            { time: 0, value: 0 },
            { time: 0.3, value: 10 },
            { time: 1, value: 0 }
          ]
        },
        head: {
          rotate: [
            { time: 0, value: 0 },
            { time: 0.4, value: 24 },
            { time: 1, value: 0 }
          ],
          translatey: [
            { time: 0, value: 0, curve: [0.1, 1, 0.25, 3] },
            { time: 0.4, value: 5 },
            { time: 1, value: 0 }
          ]
        }
      }
    }
  }
};
const target = {
  ...source,
  skeleton: { width: 50, height: 200 },
  bones: [{ name: '根骨' }, { name: '支点', parent: '根骨', y: 30 }, { name: '头部', parent: '支点', y: 30 }]
};
const atlas = 'sheet.png\nsize: 32,32\nfilter: Linear,Linear\n';
test('map Chinese aliases through a static bridge, scale root and limb curves independently', () => {
  const before = structuredClone(source);
  const plan = planRetarget(source, target, 'move');
  assert.deepEqual(plan.boneMap, { root: '根骨', head: '头部' });
  assert.ok(!plan.error);
  const adapted = adaptRetarget(source, target, 'move', plan);
  const tracks = adapted.animations.move.bones;
  assert.equal(tracks['根骨'].translatex[1].value, 20);
  assert.equal(tracks['头部'].translatey[1].value, 7.5);
  assert.deepEqual(tracks['头部'].translatey[0].curve, [0.1, 1.5, 0.25, 4.5]);
  assert.deepEqual(source, before);
  assert.ok(plan.warnings.length);
});
test('manual aliases remain injective and preserve animated ancestry', () => {
  const other = { ...target, bones: [target.bones[0], target.bones[1], { ...target.bones[2], name: 'A' }] };
  assert.ok(planRetarget(source, other, 'move').error);
  assert.ok(!planRetarget(source, other, 'move', { head: 'A' }).error);
  for (const map of [{ head: '根骨' }, { root: 'A', head: '根骨' }, { head: 'missing' }, { unknown: 'A' }])
    assert.ok(planRetarget(source, other, 'move', map).error);
});
test('spring bakes editable keys reproducibly from playback, keeps endpoints and parent tracks', () => {
  const before = structuredClone(source);
  const s = prepareSpring(source, source.animations, 'move', 'hair', atlas, createBonesRig);
  const options = { frequency: 3, damping: 0.65, strength: 0.75, limit: 15 };
  const a = bakeSpring(s, options);
  assert.deepEqual(a, bakeSpring(s, options));
  const keys = a.animations.move.bones.hair.rotate;
  assert.equal(keys[0].value, 0);
  assert.equal(keys.at(-1).value, 0);
  assert.equal(keys.at(-1).time, 1);
  assert.ok(keys.some(k => Math.abs(k.value) > 0.01));
  assert.ok(keys.every(k => Math.abs(k.value) <= 15));
  assert.deepEqual(a.animations.move.bones.head, source.animations.move.bones.head);
  assert.deepEqual(source, before);
  const rig = createBonesRig({ ...source, animations: a.animations }, atlas);
  assert.ok(
    keys.every(k => Math.abs(rig.pose({ animation: 'move', time: k.time }).bones[2].rotation - k.value) < 0.001)
  );
  assert.throws(() => bakeSpring(s, { ...options, frequency: NaN }));
  assert.throws(() => prepareSpring(source, source.animations, 'move', 'root', atlas, createBonesRig));
});

test('a static intermediate may be inserted but must not route a clip through an unrelated branch', () => {
  const actor = parent => ({
    ...source,
    bones: [
      { name: 'root' },
      { name: 'torso', parent: 'root' },
      { name: 'leg', parent: 'root' },
      { name: 'LeftHand', parent }
    ],
    animations: { hold: { bones: { LeftHand: { rotate: [{ value: 15 }] } } } }
  });
  assert.ok(planRetarget(actor('torso'), actor('leg'), 'hold').error);
  const valid = actor('torso');
  valid.bones[3].name = '左手';
  assert.equal(planRetarget(actor('torso'), valid, 'hold').boneMap.LeftHand, '左手');
  const sheared = structuredClone(target);
  sheared.bones[1].shearY = 12;
  assert.ok(planRetarget(source, sheared, 'move').error);
});

test('vertical travel moves a sideways hanging attachment, while a still parent produces zero inertia', () => {
  const options = { frequency: 3, damping: 0.65, strength: 0.75, limit: 30 };
  const doc = {
    ...source,
    bones: [{ name: 'root' }, { name: 'wing', parent: 'root', x: 12 }],
    animations: {
      bounce: {
        bones: {
          root: {
            translatey: [
              { time: 0, value: 0 },
              { time: 0.4, value: 10 },
              { time: 1.2, value: 0 }
            ]
          }
        }
      }
    }
  };
  const result = () => bakeSpring(prepareSpring(doc, doc.animations, 'bounce', 'wing', atlas, createBonesRig), options);
  assert.ok(result().peak > 0);
  assert.equal(result().keys.length, 73);
  doc.animations.bounce.bones.root.translatey[1].value = 0;
  assert.equal(result().peak, 0);
  assert.throws(() =>
    bakeSpring(prepareSpring(doc, doc.animations, 'bounce', 'wing', atlas, createBonesRig), { ...options, limit: '20' })
  );
});

const traveler = {
  ...source,
  bones: [{ name: 'root' }, { name: 'head', parent: 'root', y: 60 }],
  animations: {
    move: {
      bones: {
        root: { rotate: [{ value: 0 }] },
        head: { translatey: [{ value: 0 }, { time: 1, value: 10 }] }
      }
    }
  }
};

function headHeights(doc, destination) {
  const plan = planRetarget(doc, destination, 'move');
  assert.equal(plan.error, '');
  const rig = createBonesRig({ ...destination, ...adaptRetarget(doc, destination, 'move', plan) }, atlas);
  return [0, 1].map(time => rig.pose({ animation: 'move', time }).bones.at(-1).worldY);
}

test('retarget measures bridge segments in world coordinates and converts back to parent units', () => {
  const bridged = {
    ...traveler,
    bones: [
      { name: 'root' },
      { name: 'offset', parent: 'root', y: 10, scaleY: 2 },
      { name: 'joint', parent: 'offset', y: 20, scaleY: 0.5 },
      { name: 'head', parent: 'joint', y: 10 }
    ]
  };
  assert.deepEqual(headHeights(traveler, bridged), [60, 70]);
  const scaled = {
    ...traveler,
    bones: [
      { name: 'root', scaleX: 2, scaleY: 2 },
      { name: 'head', parent: 'root', y: 30 }
    ]
  };
  assert.deepEqual(headHeights(traveler, scaled), [60, 70]);
  assert.deepEqual(headHeights(scaled, traveler), [60, 80]);
  const larger = { ...scaled, bones: [scaled.bones[0], traveler.bones[1]] };
  assert.deepEqual(headHeights(traveler, larger), [120, 140]);
});

test('animated roots, static ancestors and endpoints cannot silently reverse or distort axes', () => {
  for (const axes of [{ scaleY: -1 }, { scaleX: 0 }, { rotation: 90 }, { scaleX: 2 }, { shearX: 10 }]) {
    for (const index of [0, 1]) {
      const changed = structuredClone(traveler);
      Object.assign(changed.bones[index], axes);
      if (index === 0 && axes.scaleY === -1) changed.bones[1].y = -60;
      const plan = planRetarget(traveler, changed, 'move');
      assert.ok(plan.error, JSON.stringify({ index, axes }));
      assert.throws(() => adaptRetarget(traveler, changed, 'move', plan));
    }
  }
  const stillRoot = structuredClone(traveler);
  delete stillRoot.animations.move.bones.root;
  const mirrored = structuredClone(stillRoot);
  mirrored.bones[0].scaleY = -1;
  assert.ok(planRetarget(stillRoot, mirrored, 'move').error);
  assert.deepEqual(headHeights(mirrored, mirrored), [-60, -70]);
});

test('spring samples and plays stepped boundaries on the original float32 clock', () => {
  for (const boundary of [0.5, 1 / 30, 0.033333, 0.417]) {
    const doc = {
      ...traveler,
      animations: {
        move: {
          bones: {
            root: { rotate: [{ value: 0 }, { time: 0.7, value: 30 }] },
            head: {
              rotate: [
                { value: 0, curve: 'stepped' },
                { time: boundary, value: 45 }
              ]
            }
          }
        }
      }
    };
    const sample = prepareSpring(doc, doc.animations, 'move', 'head', atlas, createBonesRig);
    const result = bakeSpring(sample, { frequency: 3, damping: 0.65, strength: 0.75, limit: 10 });
    const rig = createBonesRig({ ...doc, animations: result.animations }, atlas);
    assert.equal(rig.animations[0].duration, Math.fround(0.7));
    for (const [time, expected] of [
      [Math.fround(boundary), 45],
      [Math.fround(boundary) - 0.0001, 0]
    ]) {
      const rotation = rig.pose({ animation: 'move', time }).bones[1].rotation;
      assert.ok(Math.abs(rotation - expected) <= result.peak + 1e-6, JSON.stringify({ time, expected, rotation }));
    }
    assert.equal(result.keys.at(-1).value, 45);
    assert.ok(result.keys.every((k, i) => i === 0 || k.time - result.keys[i - 1].time >= 1e-6));
  }
});
