// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBonesRig, createBonesPlayer } from '../public/runtime/egret-bones.mjs';
import { createRig } from '../public/runtime/motionforge/pose.mjs';

const atlas = 'body.png\nsize:16,16\npart\nbounds:0,0,16,16\n';
function figure() {
  return {
    format: 'egret.bones/1',
    skeleton: { width: 16, height: 16 },
    bones: [
      { name: 'root' },
      { name: 'arm', parent: 'root', length: 4 },
      { name: 'elbow', parent: 'arm', x: 4, length: 3 },
      { name: 'wrist', parent: 'elbow', x: 3 },
      { name: 'mark', parent: 'root', x: 2, y: 1, rotation: 90, scaleX: 2 }
    ],
    slots: [{ name: 'hand', bone: 'wrist', attachment: 'part' }],
    skins: [{ name: 'default', attachments: { hand: { part: { width: 16, height: 16 } } } }],
    expressions: { lean: { bones: { arm: { rotate: 30 } } } },
    events: { step: {}, extra: {} },
    animations: {
      walk: {
        bones: { arm: { rotate: [{ value: 20 }], translatey: [{ value: 3 }] }, elbow: { rotate: [{ value: 10 }] } },
        events: [{ name: 'step', time: 1 }]
      },
      reach: {
        bones: {
          arm: { rotate: [{ value: 40 }, { value: 80, time: 1 }] },
          elbow: { rotate: [{ value: 60 }] },
          mark: { translatex: [{ value: 9 }] }
        },
        slots: { hand: { attachment: [{ name: null }] } },
        events: [{ name: 'extra', time: 0.1 }]
      }
    }
  };
}
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, a + ' ≠ ' + b);
function at(bone, x, y) {
  near(bone.worldX, x);
  near(bone.worldY, y);
}
const ik = { type: 'ik', bone: 'arm', child: 'elbow', x: 4, y: 3 };
const rig = () => createBonesRig(figure(), atlas);

test('IK resolves either bend, weighted reach and unreachable targets and drives rendered vertices', () => {
  const actor = createBonesPlayer(rig());
  assert.equal(actor.setConstraints([ik]), true);
  const p = actor.pose();
  at(p.bones[3], 4, 3);
  near(p.bones[1].rotation, 0);
  near(p.bones[2].rotation, 90);
  near((p.draws[0].positions[0] + p.draws[0].positions[4]) / 2, 4);
  near((p.draws[0].positions[1] + p.draws[0].positions[5]) / 2, 3);
  assert.ok(actor.setConstraints([{ ...ik, bend: -1 }]));
  at(actor.pose().bones[3], 4, 3);
  near(actor.pose().bones[2].rotation, -90);
  assert.ok(actor.setConstraints([{ ...ik, weight: 0.5 }]));
  near(actor.pose().bones[2].rotation, 45);
  assert.ok(actor.setConstraints([{ ...ik, x: 60, y: 80 }]));
  at(actor.pose().bones[3], 4.2, 5.6);
  assert.ok(actor.setConstraints([{ ...ik, x: 0, y: 0 }]));
  near(Math.hypot(actor.pose().bones[3].worldX, actor.pose().bones[3].worldY), 1);
  assert.ok(actor.setConstraints(null));
  at(actor.pose().bones[3], 7, 0);
});

test('IK maps a real tip through an oblique, scaled and reflected chain without assuming a horizontal limb', () => {
  const doc = figure();
  Object.assign(doc.bones[0], { rotation: 38, scaleX: -1.5, scaleY: 0.9, x: -9, y: 23 });
  Object.assign(doc.bones[1], { scaleX: 1.7, scaleY: 0.65, shearX: 7, shearY: -5, rotation: 11 });
  Object.assign(doc.bones[2], { x: 1, y: -4, length: 0, scaleY: 0.75, shearY: 10, rotation: 47 });
  Object.assign(doc.bones[3], { x: 0, y: -3 });
  const options = { x: 12, y: 34, scaleX: 2, scaleY: -2 };
  const goal = createBonesRig(doc, atlas).pose(options).bones[3];
  doc.bones[1].rotation = doc.bones[2].rotation = 0;
  const r = createBonesRig(doc, atlas);
  for (const target of [{ tip: 'wrist' }, { length: 3, axis: -90 }]) {
    const constraints = [{ ...ik, ...target, x: goal.worldX, y: goal.worldY }];
    at(r.pose({ ...options, constraints }).bones[3], goal.worldX, goal.worldY);
  }
  assert.throws(() => r.pose({ constraints: [ik] }));
});

test('ordered procedural offsets, limits and transform following use the current target and the parent inverse', () => {
  const constraints = [
    { type: 'offset', bone: 'mark', x: 2, y: -1, rotate: 20, scaleX: 1.25 },
    { type: 'limit', bone: 'mark', min: -30, max: 90 },
    { type: 'follow', bone: 'elbow', target: 'mark', x: 2, y: 1, scale: true }
  ];
  const { bones } = rig().pose({ constraints });
  at(bones[2], 3, 5);
  near(bones[2].rotation, 90);
  near(bones[2].scaleX, 2.5);
  at(bones[3], 3, 12.5);
  const partial = rig().pose({ constraints: [{ ...constraints[2], position: false, weight: 0.5 }] });
  at(partial.bones[2], 4, 0);
  near(partial.bones[2].rotation, 45);
});

test('arc length skips duplicate knots, surface uses bilinear coordinates and optional tangent orientation', () => {
  const r = rig();
  const path = {
    type: 'path',
    bone: 'arm',
    points: [
      [1, 2],
      [1, 2],
      [1, 5],
      [10, 5]
    ],
    t: 0.5
  };
  const point = r.pose({ constraints: [path] }).bones[1];
  at(point, 4, 5);
  near(point.rotation, 0);
  const edge = r.pose({ constraints: [{ ...path, t: 0 }] }).bones[1];
  at(edge, 1, 2);
  near(edge.rotation, 90);
  const surface = {
    type: 'surface',
    bone: 'elbow',
    points: [
      [0, 0],
      [8, 0],
      [0, 4],
      [12, 8]
    ],
    u: 0.5,
    v: 0.25
  };
  const bent = r.pose({ constraints: [{ type: 'offset', bone: 'arm', rotate: 53 }, surface] }).bones[2];
  at(bent, 4.5, 1.5);
  near(bent.rotation, (Math.atan2(1, 9) * 180) / Math.PI - 53);
});

test('invalid controls are atomic, bounded and detached. External document constraints are still rejected', () => {
  const actor = createBonesPlayer(rig());
  const path = {
    type: 'path',
    bone: 'arm',
    points: [
      [0, 0],
      [10, 0]
    ],
    t: 1
  };
  assert.ok(actor.setConstraints([path]));
  path.points[1][0] = 666;
  for (const invalid of [
    { ...ik, child: 'mark' },
    { ...ik, x: NaN },
    { ...ik, x: '3' },
    { ...ik, bend: 0 },
    { ...ik, weight: -1 },
    { ...ik, bone: 'ghost' },
    { ...ik, tip: 'wrist', length: 1 },
    { ...ik, tip: 'mark' },
    { ...ik, unknown: 2 },
    { type: 'limit', bone: 'arm', min: 5, max: 4 },
    {
      ...path,
      points: [
        [0, 0],
        [0, 0]
      ]
    },
    { ...path, t: 2 },
    { ...path, points: Array(129).fill([0, 0]) },
    { type: 'follow', bone: 'arm', target: 'wrist' },
    { type: 'surface', bone: 'arm', points: path.points, u: 0, v: 0 },
    { type: 'offset', bone: 'arm', scaleX: 9 },
    null
  ])
    assert.equal(actor.setConstraints([ik, invalid]), false, JSON.stringify(invalid));
  assert.equal(actor.setConstraints(Array(33).fill(ik)), false);
  at(actor.pose().bones[1], 10, 0);
  assert.throws(() => createBonesRig({ ...figure(), constraints: [ik] }, atlas));
  const { format, expressions, ...source } = figure();
  const old = createRig({ ...source, skeleton: { spine: '4.3.13' } }, atlas);
  assert.throws(() => old.pose({ constraints: [ik] }));
  assert.throws(() => old.pose({ layers: [{ animation: 'walk' }] }));
  actor.dispose();
  assert.equal(actor.setConstraints(null), false);
});

test('layers advance independent clocks, mask whole branches or a single bone, and preserve base events and attachments', () => {
  const r = rig(),
    blit = [];
  const a = createBonesPlayer(r, {
      samplePose: (rig, options) => {
        blit.push(options);
        return rig.pose(options);
      }
    }),
    b = createBonesPlayer(r);
  a.play('walk', { loop: false });
  b.play('walk');
  const layer = { animation: 'reach', mask: ['arm'], weight: 0.5, loop: false, speed: 2 };
  assert.ok(a.setLayers([layer]));
  layer.mask[0] = 'mark';
  layer.weight = 0;
  assert.deepEqual(a.update(0.25), []);
  const p = a.pose();
  near(p.bones[1].rotation, 40);
  near(p.bones[1].y, 3);
  near(p.bones[2].rotation, 35);
  near(p.bones[4].x, 2);
  assert.equal(p.draws.length, 1);
  near(b.pose().bones[1].rotation, 20);
  assert.equal(a.update(0.75)[0].name, 'step');
  assert.equal(a.complete, true);
  near(a.pose().bones[1].rotation, 50);
  assert.ok(
    a.setLayers([{ animation: 'reach', mask: ['arm'], time: 0.5, speed: 0, descendants: false, additive: true }])
  );
  near(a.pose().bones[1].rotation, 80);
  near(a.pose().bones[2].rotation, 10);
  assert.ok(a.setExpression('lean'));
  near(a.pose().bones[1].rotation, 110);
  assert.ok(a.setConstraints([{ type: 'limit', bone: 'arm', min: -30, max: 90 }]));
  near(a.pose().bones[1].rotation, 90);
  assert.equal(blit.length, 0);
  assert.ok(a.setLayers(null));
  assert.ok(a.setExpression(null));
  near(a.pose().bones[1].rotation, 20);
  assert.equal(blit.length, 0);
  assert.ok(a.setConstraints([]));
  a.pose();
  assert.equal(blit.length, 1);
});

test('bad layer data cannot replace a working loop. Layer time also advances without a base clip', () => {
  const a = createBonesPlayer(rig());
  assert.ok(a.setLayers([{ animation: 'reach', time: 0.75 }]));
  for (const invalid of [
    { animation: 'bogus' },
    { animation: 'walk', speed: 9 },
    { animation: 'walk', weight: NaN },
    { animation: 'walk', mask: [] },
    { animation: 'walk', mask: ['bogus'] },
    { animation: 'walk', descendants: 0 }
  ])
    assert.equal(a.setLayers([invalid]), false);
  assert.equal(a.setLayers(Array(9).fill({ animation: 'walk' })), false);
  a.update(0.5);
  near(a.pose().bones[1].rotation, 50);
  a.dispose();
  assert.equal(a.setLayers([]), false);
});
test('real-time spring is actor-local, stable across frame rates, seek-free on pose and reset on restart', () => {
  const doc = figure();
  doc.animations.turn = { bones: { arm: { rotate: [{ value: 0 }, { time: 1, value: 100 }] } } };
  const r = createBonesRig(doc, atlas);
  const input = { type: 'spring', bone: 'elbow', frequency: 3, damping: 0.65, strength: 0.75, limit: 30 };
  const solve = (fps, damping = 0.65) => {
    const a = createBonesPlayer(r);
    a.play('turn', { loop: false });
    assert.ok(a.setConstraints([{ ...input, damping }]));
    for (let i = 0; i < fps / 2; i++) a.update(1 / fps);
    const angle = a.pose().bones[2].rotation;
    assert.ok(angle < 0 && angle >= -30);
    a.update(0);
    near(a.pose().bones[2].rotation, angle);
    return a;
  };
  for (const d of [0.25, 0.65, 1, 1.6]) {
    const a = solve(30, d),
      b = solve(120, d);
    assert.ok(Math.abs(a.pose().bones[2].rotation - b.pose().bones[2].rotation) < 1e-4);
    assert.equal(a.setConstraints([{ ...input, damping: -1 }]), false);
    assert.equal(a.setConstraints([{ ...input, bone: 'root' }]), false);
    a.play('turn', { loop: false, restart: true });
    near(a.pose().bones[2].rotation, 0);
    assert.ok(b.pose().bones[2].rotation < 0);
    b.update(10);
    near(b.pose().bones[2].rotation, 0);
  }
  const a = solve(60);
  a.play('walk', { mix: 0 });
  near(a.pose().bones[2].rotation, 10);
  a.setConstraints(null);
  a.play('turn', { mix: 0 });
  a.update(0.2);
  near(a.pose().bones[2].rotation, 0);
});
test('a streamed target can keep the same spring and clearing it removes the lag', () => {
  const a = createBonesPlayer(rig());
  const stream = rotate =>
    a.setConstraints([
      { type: 'offset', bone: 'arm', rotate },
      { type: 'spring', bone: 'elbow', limit: 12 }
    ]);
  for (let i = 0; i <= 30; i++) {
    assert.ok(stream(i * 2));
    a.update(1 / 60);
  }
  const delta = a.pose().bones[2].rotation;
  assert.ok(delta < -1 && delta >= -12);
  a.setConstraints(null);
  assert.ok(stream(60));
  near(a.pose().bones[2].rotation, 0);
});
test('a zero parent scale can recover and a mirrored transform follow preserves its handedness', () => {
  const doc = figure();
  doc.bones[4].scaleY = -0.5;
  const r = createBonesRig(doc, atlas);
  const pose = r.pose({ constraints: [{ type: 'follow', bone: 'arm', target: 'mark', scale: true }] });
  const driven = pose.bones[1],
    target = pose.bones[4];
  for (const field of ['a', 'b', 'c', 'd']) near(driven[field], target[field]);
  const a = createBonesPlayer(r);
  assert.ok(a.setConstraints([{ type: 'offset', bone: 'root', scaleX: 0 }, ik]));
  assert.ok(a.pose().draws[0].positions.every(Number.isFinite));
  assert.ok(a.setConstraints([ik]));
  at(a.pose().bones[3], 4, 3);
});
