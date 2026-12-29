// SPDX-License-Identifier: Apache-2.0
// Face shapes: finding a model's targets, layers that stay within 0 to 1, the limit of the renderers, and blinking.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FACE3D_LIMITS,
  FACE_SHAPES_3D,
  Mesh3D,
  Object3D,
  createFacePlayer3D,
  createGeometry3D,
  createUnlitMaterial3D
} from '@egret/engine/world3d';

function faceMesh(names) {
  const geometry = createGeometry3D({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0] });
  geometry.setMorphTargets(names.map(name => ({ name, position: new Float32Array(9).fill(0.1) })));
  return new Mesh3D(geometry, createUnlitMaterial3D());
}
const near = (actual, expected, epsilon = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} != ${expected}`);
const still = { idle: false };

test('W3FACE01 there are 52 shapes, each with its other side', () => {
  assert.equal(FACE_SHAPES_3D.length, 52);
  assert.equal(new Set(FACE_SHAPES_3D).size, 52);
  // The names other tools write, so a misspelling here would leave a model's shape unmoved.
  const both =
      'eyeBlink eyeLookDown eyeLookIn eyeLookOut eyeLookUp eyeSquint eyeWide mouthSmile mouthFrown mouthDimple ' +
      'mouthStretch mouthPress mouthLowerDown mouthUpperUp browDown browOuterUp cheekSquint noseSneer',
    single =
      'jawForward jawLeft jawRight jawOpen mouthClose mouthFunnel mouthPucker mouthLeft mouthRight mouthRollLower ' +
      'mouthRollUpper mouthShrugLower mouthShrugUpper browInnerUp cheekPuff tongueOut';
  assert.deepEqual(
    [...FACE_SHAPES_3D].sort(),
    [...single.split(' '), ...both.split(' ').flatMap(name => [name + 'Left', name + 'Right'])].sort()
  );
  for (const name of FACE_SHAPES_3D)
    if (name.endsWith('Left')) assert.ok(FACE_SHAPES_3D.includes(name.replace('Left', 'Right')), name);
});

test('W3FACE02 targets are found by name however they are written, or by a map', () => {
  const mesh = faceMesh(['Face.eyeBlink_L', 'JAW_OPEN', 'mouthSmile', 'mouth_smile_left', 'A']);
  const face = createFacePlayer3D(mesh, { ...still, map: { mouthFunnel: { A: 0.5 } } });
  assert.equal(face.unmatched.length, 47);
  face.layer('all').set({ eyeBlinkLeft: 0.9, jawOpen: 0.8, mouthSmileLeft: 0.6, mouthSmileRight: 0.4, mouthFunnel: 0 });
  face.update(0);
  // The left smile has a target of its own; the right has only the one for both sides, and gives it half.
  [0.9, 0.8, 0.2, 0.6, 0].forEach((value, i) => near(mesh.morphWeights[i], value));
  face.layer('all').set({ mouthFunnel: 1 });
  face.update(0);
  near(mesh.morphWeights[4], 0.5);
  assert.throws(() => createFacePlayer3D(faceMesh(['x'])), /matches a face shape/);
  assert.throws(() => createFacePlayer3D(mesh, { map: { jawOpen: 'B' } }), /named "B"/);
  assert.throws(() => createFacePlayer3D(mesh, { map: { jaw: 'A' } }), /"jaw" is not one of the 52/);
  assert.throws(() => face.layer('all').set({ grin: 1 }), /"grin" is not one of the 52/);
});

test('W3FACE03 layers add up without leaving 0 to 1, whatever is written into them', () => {
  const mesh = faceMesh([...FACE_SHAPES_3D]),
    face = createFacePlayer3D(mesh, still);
  face.layer('a').set({ jawOpen: 0.5 });
  face.layer('b').set({ jawOpen: 0.5 });
  face.update(0);
  near(face.value('jawOpen'), 0.75);
  face.layer('b').weight = 0.5;
  face.update(0);
  near(face.value('jawOpen'), 0.625);
  let seed = 1;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647) * 4 - 1.5;
  for (let round = 0; round < 200; round++) {
    for (const name of ['a', 'b', 'c', 'd']) {
      face.layer(name).weight = random();
      face.layer(name).values.forEach((_, i, values) => (values[i] = random()));
    }
    face.update(0);
    for (const shape of FACE_SHAPES_3D) assert.ok(face.value(shape) >= 0 && face.value(shape) <= 1, shape);
    for (const weight of mesh.morphWeights) assert.ok(weight >= 0 && weight <= 1);
  }
});

test('W3FACE04 shapes that contradict each other give way', () => {
  const mesh = faceMesh([...FACE_SHAPES_3D]),
    face = createFacePlayer3D(mesh, still);
  face.layer('a').set({ eyeBlinkLeft: 1, eyeWideLeft: 1, eyeWideRight: 0.5, mouthClose: 1, jawOpen: 0.3 });
  face.update(0);
  near(face.value('eyeWideLeft'), 0);
  near(face.value('eyeWideRight'), 0.5);
  near(face.value('mouthClose'), 0.3);
  face.layer('a').set({ mouthPucker: 1, mouthSmileLeft: 1 });
  face.update(0);
  near(face.value('mouthSmileLeft'), 0.3);
});

test('W3FACE05 no more targets are on than the renderers blend, and none pops when it loses its place', () => {
  const mesh = faceMesh([...FACE_SHAPES_3D, 'scar']),
    face = createFacePlayer3D(mesh, still),
    scar = mesh.morphWeights.length - 1;
  const on = () => mesh.morphWeights.filter(weight => weight !== 0).length;
  const names = [
    'browInnerUp',
    'browDownLeft',
    'cheekPuff',
    'jawOpen',
    'jawLeft',
    'jawForward',
    'mouthLeft',
    'tongueOut'
  ];
  const pose = {};
  names.forEach((name, i) => (pose[name] = 0.3 + i * 0.07));
  face.layer('a').set(pose);
  face.update(0);
  assert.equal(on(), FACE3D_LIMITS.maxInfluences);
  assert.equal(face.leftOut, 0);
  names.forEach(name => near(mesh.morphWeights[FACE_SHAPES_3D.indexOf(name)], pose[name]));
  // A ninth rises past the weakest: every step is small, though one of them ends at 0 and the other in its place.
  let before = mesh.morphWeights.slice(),
    largest = 0;
  for (let step = 0; step <= 1000; step++) {
    face.layer('b').set({ noseSneerLeft: (step / 1000) * 0.6 });
    face.update(0);
    assert.ok(on() <= FACE3D_LIMITS.maxInfluences);
    mesh.morphWeights.forEach((weight, i) => (largest = Math.max(largest, Math.abs(weight - before[i]))));
    before = mesh.morphWeights.slice();
  }
  assert.ok(largest < 0.01, 'largest step ' + largest);
  assert.equal(face.leftOut, 1);
  near(mesh.morphWeights[FACE_SHAPES_3D.indexOf('noseSneerLeft')], 0.6);
  near(mesh.morphWeights[FACE_SHAPES_3D.indexOf('browInnerUp')], 0);
  // A target the game set itself is left alone and counted.
  mesh.morphWeights[scar] = 0.2;
  face.update(0);
  near(mesh.morphWeights[scar], 0.2);
  assert.ok(on() <= FACE3D_LIMITS.maxInfluences);
  assert.equal(face.leftOut, 2);
  // The same shapes spread over two meshes all fit.
  const head = new Object3D(),
    upper = faceMesh(['browInnerUp', 'browDownLeft', 'cheekPuff', 'noseSneerLeft']);
  head.addChild(upper);
  head.addChild(faceMesh(names.slice(3)));
  const split = createFacePlayer3D(head, still);
  split.layer('a').set({ ...pose, noseSneerLeft: 0.6 });
  split.update(0);
  assert.equal(split.leftOut, 0);
  near(upper.morphWeights[0], 0.3);
});

test('W3FACE06 blinks come at a natural rate, close both eyes, and are the same at the same time', () => {
  const count = seed => {
    const mesh = faceMesh([...FACE_SHAPES_3D]),
      face = createFacePlayer3D(mesh, { idle: { seed } });
    const starts = [];
    let shut = false,
      moved = 0;
    for (let i = 0; i < 60 * 120; i++) {
      face.update(1 / 60);
      const lid = face.value('eyeBlinkLeft');
      assert.equal(lid, face.value('eyeBlinkRight'));
      if (lid > 0.5 && !shut) starts.push(face.time);
      shut = lid > 0.5;
      const side = face.value('eyeLookOutLeft') + face.value('eyeLookInLeft');
      assert.ok(side <= 0.12 + 1e-6);
      moved = Math.max(moved, side);
    }
    assert.ok(moved > 0.05, 'the eyes move');
    return { starts, face };
  };
  const { starts, face } = count(1);
  // One in 4 s on average, some in pairs: 30 to 45 in two minutes.
  assert.ok(starts.length >= 30 && starts.length <= 45, starts.length + ' blinks');
  assert.notDeepEqual(count(2).starts.slice(0, 5), starts.slice(0, 5));
  const again = createFacePlayer3D(faceMesh([...FACE_SHAPES_3D]), { idle: { seed: 1 } });
  again.time = face.time;
  again.show();
  for (const shape of FACE_SHAPES_3D) assert.equal(again.value(shape), face.value(shape));
  again.layer('idle').weight = 0;
  again.show();
  for (const shape of FACE_SHAPES_3D) assert.equal(again.value(shape), 0);
});

test('W3FACE07 a seed that would be cut to another, and a layer too many, are refused with the reason', () => {
  const mesh = faceMesh(['eyeBlinkLeft']);
  for (const seed of [0.2, 0.7])
    assert.throws(() => createFacePlayer3D(mesh, { idle: { seed } }), /WORLD3D_INPUT_INVALID.*whole number/);
  const face = createFacePlayer3D(mesh);
  for (let i = 1; i < FACE3D_LIMITS.maxLayers; i++) face.layer('layer ' + i);
  assert.throws(() => face.layer('one more'), /WORLD3D_BUDGET.*"one more".*16/);
  assert.equal(face.layer('layer 1').name, 'layer 1');
});
