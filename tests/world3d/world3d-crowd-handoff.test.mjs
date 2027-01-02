// SPDX-License-Identifier: Apache-2.0
// The same row drives the live rig, the baked draw and independent attachments.
// CPU coverage of playback and draw-list decisions. It does not execute a shader.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Attribute3D,
  Bone3D,
  Mesh3D,
  Object3D,
  Raycaster3D,
  RenderList3D,
  Scene3D,
  Skeleton3D,
  World3DError,
  bakeAnimationTexture3D,
  createAnimationClip3D,
  createBoxGeometry3D,
  createCrowdHandoff3D,
  createHairMaterial3D,
  createSilkMaterial3D,
  createSkinMaterial3D,
  createOrthographicCamera3D,
  createSkinnedInstancedMesh3D,
  createSolidTexture3D,
  createStandardMaterial3D,
  mat4Multiply
} from '@egret/engine/world3d';

const close = (a, b) => assert.ok(Math.abs(a - b) < 0.00002, a + ' != ' + b);
const matrix = () => new Float32Array(16);
const same = (a, b) => a.forEach((value, i) => close(value, b[i]));
const code = value => error => error instanceof World3DError && error.code === value;

function actor() {
  const scene = new Scene3D(),
    root = new Object3D(),
    base = new Bone3D(),
    tip = new Bone3D();
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({});
  const n = geometry.getAttribute('position').count;
  const joints = new Uint16Array(n * 4),
    weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    joints[4 * i] = 1;
    weights[4 * i] = 1;
  }
  geometry.setAttribute('joints', new Attribute3D(joints, 4));
  geometry.setAttribute('weights', new Attribute3D(weights, 4));
  geometry.setMorphTargets([{ name: 'bend', position: new Float32Array(n * 3).fill(0.1) }]);
  const mesh = new Mesh3D(geometry, material);
  root.name = 'actor';
  mesh.name = 'body';
  base.name = 'base';
  tip.name = 'tip';
  scene.addChild(root);
  root.addChild(mesh);
  mesh.addChild(base);
  base.addChild(tip);
  mesh.setPosition(0.25, 0.5, 0);
  base.setPosition(0, 0, 0.125);
  tip.setPosition(0, 1, 0);
  scene.updateWorldMatrices();
  mesh.bind(new Skeleton3D([base, tip]));
  const walk = createAnimationClip3D({
    name: 'walk',
    tracks: [{ targetName: 'tip', path: 'position', times: [0, 1], values: [0, 1, 0, 4, 1, 0] }]
  });
  const lift = createAnimationClip3D({
    name: 'lift',
    tracks: [
      { targetName: 'tip', path: 'position', times: [0, 2], values: [0, 1, 0, 0, 5, 0] },
      { targetName: 'body', path: 'weights', times: [0, 2], values: [0, 1] }
    ]
  });
  const stride = createAnimationClip3D({
    name: 'stride',
    tracks: [{ targetName: 'actor', path: 'position', times: [0, 1], values: [0, 0, 0, 6, 0, 0] }]
  });
  const turn = createAnimationClip3D({
    name: 'turn',
    tracks: [{ targetName: 'base', path: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, 0, 0, 1, 0] }]
  });
  const clips = [walk, lift, stride, turn, createAnimationClip3D({ name: 'still', tracks: [] })];
  const table = bakeAnimationTexture3D(root, mesh, clips, { fps: 4 });
  const crowd = createSkinnedInstancedMesh3D(geometry, material, table, 3);
  scene.addChild(crowd);
  return { root, mesh, clips, crowd, index: 1, scene, tip, base, material, geometry, n };
}

test('synchronised row is drawable on blend, seek and clip change, without update(0)', () => {
  const { crowd } = actor();
  const pose = () => [...crowd.drawAnimation.subarray(12, 20)];
  crowd.setClipAt(1, 'walk', { time: 0.25 });
  crowd.setBlendAt(1, 'lift', 0.25);
  assert.deepEqual(pose(), [2, 3, 0, 3, 8, 9, 0, 0.25]);
  crowd.setTimeAt(1, -0.375);
  assert.deepEqual(pose(), [3, 4, 0.5, 3, 11, 12, 0, 0.25]);
  crowd.setClipAt(1, 'walk', { time: 1.25, loop: false });
  assert.deepEqual(pose(), [5, 5, 0, 3, 14, 14, 0, 0.25]);
  crowd.setClipAt(1, 'still');
  assert.deepEqual(pose().slice(4), [6, 7, 0, 0.25]);
  crowd.setBlendAt(1, 'lift', 0.25, { sync: false, time: 0.75, speed: -1 });
  assert.deepEqual(pose().slice(4), [9, 10, 0, 0.25]);
  crowd.update(0.25);
  assert.deepEqual(pose().slice(4), [8, 9, 0, 0.25]);
  crowd.setBlendAt(1, 'lift', 0.5, { sync: false, time: 0.75, speed: -1 });
  assert.deepEqual(pose().slice(4), [8, 9, 0, 0.5]);
});

test('reverse loops, independent clocks, morphs and a same-clip fade survive both switches', () => {
  const a = actor(),
    { crowd, mesh, tip } = a;
  crowd.setClipAt(1, 'walk', { time: 0.25, speed: -1 });
  crowd.setBlendAt(1, 'lift', 0.25);
  const handoff = createCrowdHandoff3D(a);
  assert.equal(handoff.mode, 'live');
  same(tip.position, [0.75, 1.25, 0]);
  close(mesh.morphWeights[0], 0.0625);
  const socket = handoff.boneWorld(1, matrix());
  assert.equal(handoff.sync('baked'), 'baked');
  same(handoff.boneWorld(1, matrix()), socket);
  crowd.update(0.5);
  handoff.sync('baked');
  const arrival = handoff.boneWorld(1, matrix());
  assert.equal(handoff.sync('live'), 'live');
  same(handoff.boneWorld(1, matrix()), arrival);
  same(tip.position, [2.25, 1.75, 0]);
  close(mesh.morphWeights[0], 0.1875);
  crowd.setBlendAt(1, 'lift', 0.5, { sync: false, time: 0.25, speed: 2 });
  crowd.update(0.125);
  handoff.sync('live');
  same(tip.position, [1.25, 1.5, 0]);
  crowd.setBlendAt(1, 'lift', 0);
  crowd.setClipAt(1, 'walk', { time: 0.25, speed: 1, fade: 0.5 });
  crowd.update(0.125);
  handoff.sync('baked');
  const middle = handoff.boneWorld(1, matrix());
  handoff.sync('live');
  close(crowd.blendAt(1), 0.75);
  close(tip.position[0], 1.875);
  close(mesh.morphWeights[0], 0);
  same(handoff.boneWorld(1, matrix()), middle);
  crowd.update(0.375);
  handoff.sync('live');
  close(tip.position[0], 3);
  assert.equal(crowd.blendAt(1), 0);
  crowd.setClipAt(1, 'lift', { time: 1.875, loop: false });
  crowd.update(0.25);
  handoff.sync('live');
  same(tip.position, [0, 5, 0]);
  close(mesh.morphWeights[0], 1);
  handoff.dispose();
});

test('a child socket follows a rotating parent and a mirrored, moving actor under different world transforms', () => {
  const a = actor(),
    { root, scene, mesh, tip, crowd } = a;
  const carrier = new Object3D().setRotation(0, 0.7, 0).setPosition(3, 1, 0);
  scene.addChild(carrier);
  carrier.addChild(root);
  root.setScale(-1, 1.5, 2).setPosition(3, -1, 2);
  crowd.setPosition(-5, 3, 1).setRotation(0.1, 0, 0).setScale(2, 1, 1);
  crowd.setClipAt(1, 'turn', { time: 0.5 });
  const handoff = createCrowdHandoff3D(a);
  scene.updateWorldMatrices();
  const expected = tip.matrixWorld.slice();
  assert.equal(handoff.sync('baked'), 'baked');
  same(mat4Multiply(matrix(), crowd.matrixWorld, crowd.instanceMatrices.subarray(16, 32)), mesh.matrixWorld);
  same(handoff.boneWorld(1, matrix()), expected);
  carrier.setPosition(6, 2, -1);
  handoff.sync('baked');
  const moved = handoff.boneWorld(1, matrix());
  close(moved[12], expected[12] + 3);
  close(moved[13], expected[13] + 1);
  close(moved[14], expected[14] - 1);
  handoff.sync('live');
  same(handoff.boneWorld(1, matrix()), moved);
  crowd.setClipAt(1, 'stride', { time: 0.25 });
  assert.equal(handoff.sync('baked'), 'live');
  assert.equal(handoff.reason, 'animated-placement');
  close(root.position[0], 1.5);
  handoff.dispose();
});

test('a live logical row never returns in another view, a reflection or a shadow draw', () => {
  const a = actor(),
    { scene, mesh, crowd, root } = a;
  mesh.castShadow = crowd.castShadow = false;
  crowd.setTransformAt(0, [-10, 0, 0]);
  crowd.setTransformAt(2, [10, 0, 0]);
  crowd.setColorAt(0, 1, 0, 0);
  crowd.setColorAt(2, 0, 1, 0);
  crowd.setTimeAt(0, 0.25);
  crowd.setTimeAt(2, 0.5);
  crowd.cullRadius = 1;
  crowd.cullPadding = 0;
  const handoff = createCrowdHandoff3D(a);
  const list = new RenderList3D(),
    camera = createOrthographicCamera3D({ height: 6 });
  camera.setPosition(-10, 0, 5);
  list.build(scene, camera);
  assert.equal(crowd.drawCount, 1);
  close(crowd.drawMatrices[12], -10);
  close(crowd.drawAnimation[0], 2);
  same(crowd.drawColors.subarray(0, 3), [1, 0, 0]);
  camera.setPosition(10, 0, 5);
  list.build(scene, camera, { layerMask: 1, hidden: [] });
  assert.equal(crowd.drawCount, 1);
  close(crowd.drawMatrices[12], 10);
  close(crowd.drawAnimation[0], 3);
  same(crowd.drawColors.subarray(0, 3), [0, 1, 0]);
  camera.setPosition(0, 0, 5);
  list.build(scene, camera);
  assert.ok(list.opaque.some(draw => draw.mesh === mesh));
  assert.equal(crowd.drawCount, 0);
  mesh.castShadow = crowd.castShadow = true;
  list.build(scene, camera);
  assert.ok(list.shadowCasters.includes(mesh));
  assert.ok(list.shadowCasters.includes(crowd));
  assert.equal(crowd.drawCount, 2);
  assert.deepEqual([crowd.drawMatrices[12], crowd.drawMatrices[28]], [-10, 10]);
  assert.equal(handoff.sync('baked'), 'baked');
  list.build(scene, camera);
  assert.equal(root.visible, false);
  assert.ok(!list.shadowCasters.includes(mesh));
  assert.equal(crowd.drawCount, 3);
  close(crowd.drawMatrices[28], 0.25);
  assert.equal(crowd.count, 3);
  handoff.dispose();
});

test('live fallback protects required vertex colors, UV1 maps, layer and shadow roles and fixed capacity', () => {
  const a = actor(),
    { mesh, material, geometry, n, crowd } = a;
  geometry.setAttribute('color', new Attribute3D(new Float32Array(n * 3).fill(0.5), 3));
  geometry.setAttribute('uv1', new Attribute3D(new Float32Array(n * 2), 2));
  geometry.setAttribute('tangent', new Attribute3D(new Float32Array(n * 4), 4));
  material.normalMap = createSolidTexture3D(128, 127, 255);
  const handoff = createCrowdHandoff3D(a);
  function expect(reason) {
    assert.equal(handoff.sync('baked'), reason ? 'live' : 'baked');
    assert.equal(handoff.reason, reason);
    assert.equal(a.root.visible, !!reason);
  }
  expect(undefined);
  material.vertexColors = true;
  expect('vertex-colors');
  material.vertexColors = false;
  for (const key of ['occlusionMap', 'lightMap', 'emissiveMap']) {
    material[key] = createSolidTexture3D(255, 255, 255);
    expect(undefined);
    material[key].channel = 1;
    expect('uv1');
    material[key] = undefined;
  }
  mesh.receiveShadow = false;
  expect('visibility');
  mesh.receiveShadow = true;
  mesh.layers = 2;
  expect('visibility');
  mesh.layers = 1;
  mesh.material = createStandardMaterial3D({});
  expect('material');
  mesh.material = material;
  crowd.count = 1;
  expect('inactive');
  crowd.count = 3;
  crowd.instanceColors = Float32Array.of(1, 1, 1);
  expect('inactive');
  crowd.instanceColors = undefined;
  crowd.setColorAt(1, 1, 0.5, 1);
  expect('instance-color');
  crowd.setColorAt(1, 1, 1, 1);
  crowd.setScale(0);
  expect('transform');
  crowd.setScale(1);
  expect(undefined);
  handoff.dispose();
  a.tip.addChild(new Mesh3D(geometry, material));
  const attached = createCrowdHandoff3D(a);
  assert.equal(attached.sync('baked'), 'live');
  assert.equal(attached.reason, 'attachments');
  attached.dispose();
});

test('invalid or duplicate claims leave rows alone, disposal restores the borrowed placement and releases ownership', () => {
  const a = actor(),
    { crowd, root } = a;
  const invalid = code('WORLD3D_INPUT_INVALID');
  for (const index of [-1, 0.5, 3]) assert.throws(() => createCrowdHandoff3D({ ...a, index }), invalid);
  assert.throws(() => createCrowdHandoff3D({ ...a, clips: a.clips.slice().reverse() }), invalid);
  assert.throws(() => createCrowdHandoff3D({ ...a, root: a.scene }), code('WORLD3D_HIERARCHY_INVALID'));
  crowd.lookBone = 1;
  assert.throws(() => createCrowdHandoff3D(a), invalid);
  crowd.lookBone = -1;
  root.visible = false;
  crowd.setTransformAt(1, [9, 8, 7]);
  const handoff = createCrowdHandoff3D(a);
  assert.throws(() => createCrowdHandoff3D(a), invalid);
  assert.throws(() => createCrowdHandoff3D({ ...a, index: 2 }), invalid);
  assert.throws(() => handoff.boneWorld(2, matrix()), invalid);
  assert.throws(() => handoff.sync('other'), invalid);
  handoff.sync('baked');
  crowd.update(0.75);
  handoff.sync('live');
  crowd.compact(undefined);
  assert.equal(crowd.drawCount, 2);
  handoff.dispose();
  handoff.dispose();
  crowd.compact(undefined);
  assert.equal(crowd.drawCount, 3);
  assert.equal(root.visible, false);
  same(crowd.drawMatrices.subarray(28, 31), [9, 8, 7]);
  close(crowd.timeAt(1), 0.75);
  assert.throws(() => handoff.sync('live'), code('WORLD3D_DISPOSED'));
  createCrowdHandoff3D(a).dispose();
});

test('an immediate pick follows the handoff, even before another view compacts the rows', () => {
  const a = actor(),
    { crowd, scene, root, mesh } = a;
  const holder = new Object3D();
  scene.addChild(holder);
  holder.addChild(root);
  crowd.setTransformAt(0, [-8, 0, 0]);
  crowd.setTransformAt(1, [6, 0, 0]);
  crowd.setTransformAt(2, [8, 0, 0]);
  const ray = new Raycaster3D();
  const pick = x =>
    ray
      .set([x, 0.15, 4], [0, 0, -1])
      .intersect(scene, { firstHitOnly: true })
      .map(hit => [hit.object.id, hit.instanceId]);
  const handoff = createCrowdHandoff3D(a);
  assert.deepEqual(pick(6), []);
  assert.deepEqual(pick(0.25), [[mesh.id, undefined]]);
  assert.deepEqual(pick(8), [[crowd.id, 2]]);
  root.setPosition(-3, 0, 0);
  handoff.sync('baked');
  assert.deepEqual(pick(-2.75), [[crowd.id, 1]]);
  assert.deepEqual(pick(0.25), []);
  root.setPosition(1, 0, 0);
  handoff.sync('live');
  assert.deepEqual(pick(-2.75), []);
  assert.deepEqual(pick(1.25), [[mesh.id, undefined]]);
  holder.visible = false;
  assert.equal(handoff.sync('baked'), 'live');
  assert.equal(handoff.reason, 'visibility');
  assert.deepEqual(pick(1.25), []);
  holder.visible = true;
  assert.equal(handoff.sync('baked'), 'baked');
  assert.deepEqual(pick(1.25), [[crowd.id, 1]]);
  handoff.dispose();
  assert.deepEqual(pick(6), [[crowd.id, 1]]);
  assert.deepEqual(pick(1.25), [[mesh.id, undefined]]);
});

test('two claims share one mask and releasing one cannot show the other or rewind its clock', () => {
  const a = actor(),
    { scene, root, mesh, crowd } = a;
  const other = root.clone();
  scene.addChild(other);
  other.setPosition(1, 0, 0);
  const one = createCrowdHandoff3D(a);
  const two = createCrowdHandoff3D({ ...a, root: other, mesh: other.getObjectByName(mesh.name), index: 2 });
  crowd.update(0.5);
  assert.equal(crowd.drawCount, 1);
  two.sync('live');
  one.dispose();
  crowd.compact(undefined);
  assert.equal(crowd.drawCount, 2);
  two.sync('baked');
  crowd.compact(undefined);
  assert.equal(crowd.drawCount, 3);
  close(crowd.drawMatrices[44], 1.25);
  close(crowd.timeAt(2), 0.5);
  two.dispose();
});

test('a refused playback edit leaves the old pose and clock in agreement', () => {
  const a = actor(),
    { crowd, tip } = a;
  crowd.setClipAt(1, 'walk', { time: 0.25 });
  crowd.setBlendAt(1, 'lift', 0.25);
  const handoff = createCrowdHandoff3D(a),
    invalid = code('WORLD3D_INPUT_INVALID');
  assert.throws(() => crowd.setClipAt(1, 'lift', { speed: NaN, fade: 1 }), invalid);
  assert.throws(() => crowd.setBlendAt(1, 'stride', 0.75, { time: Infinity }), invalid);
  assert.equal(handoff.sync('baked'), 'baked');
  const baked = handoff.boneWorld(1, matrix());
  handoff.sync('live');
  same(tip.position, [0.75, 1.25, 0]);
  same(handoff.boneWorld(1, matrix()), baked);
  handoff.dispose();
});

test('an optional live blend protects a rotating child socket until only one clip contributes', () => {
  const a = actor(),
    { crowd, tip } = a;
  const handoff = createCrowdHandoff3D({ ...a, keepLiveWhileBlending: true });
  crowd.setClipAt(1, 'still');
  crowd.setBlendAt(1, 'turn', 0.5, { sync: false, time: 0.5 });
  assert.equal(handoff.sync('baked'), 'live');
  assert.equal(handoff.reason, 'blend');
  const at = handoff.boneWorld(1, matrix());
  same(at, tip.matrixWorld);
  close(at[12], 0.25 - Math.SQRT1_2);
  close(at[13], 0.5 + Math.SQRT1_2);
  crowd.compact(undefined);
  assert.equal(crowd.drawCount, 2);
  crowd.setBlendAt(1, 'turn', 1, { sync: false });
  assert.equal(handoff.sync('baked'), 'baked');
  assert.equal(handoff.reason, undefined);
  close(handoff.boneWorld(1, matrix())[12], -0.75);
  crowd.setBlendAt(1, 'turn', 0);
  crowd.setClipAt(1, 'turn', { time: 0.5, speed: -1, fade: 0.25 });
  assert.equal(handoff.sync('baked'), 'baked');
  crowd.update(0.125);
  assert.equal(handoff.sync('baked'), 'live');
  assert.equal(handoff.reason, 'blend');
  close(crowd.timeAt(1), 0.375);
  crowd.update(0.125);
  assert.equal(handoff.sync('baked'), 'baked');
  assert.equal(handoff.reason, undefined);
  close(crowd.timeAt(1), 0.25);
  close(handoff.boneWorld(1, matrix())[12], 0.25 - Math.SQRT1_2);
  handoff.dispose();
});

test('retired placement tracks release the root across baking, return and disposal', () => {
  const a = actor(),
    { crowd, root } = a;
  crowd.setClipAt(1, 'stride', { time: 0.25 });
  const handoff = createCrowdHandoff3D(a);
  close(root.position[0], 1.5);
  crowd.setClipAt(1, 'walk', { time: 0.25 });
  handoff.sync('live');
  close(root.position[0], 0);
  root.setPosition(8, 0, 0);
  assert.equal(handoff.sync('baked'), 'baked');
  close(crowd.instanceMatrices[28], 8.25);
  close(handoff.boneWorld(1, matrix())[12], 9.25);
  handoff.sync('live');
  close(root.position[0], 8);
  close(handoff.boneWorld(1, matrix())[12], 9.25);
  root.setPosition(12, 0, 0);
  handoff.sync('live');
  close(root.position[0], 12);
  handoff.dispose();
  close(root.position[0], 12);
});

test('a zero-weight placement clip cannot reclaim the root after an independent blend takes over', () => {
  const a = actor(),
    { crowd, root } = a;
  crowd.setClipAt(1, 'stride', { time: 0.25 });
  const handoff = createCrowdHandoff3D(a);
  crowd.setBlendAt(1, 'walk', 1);
  handoff.sync('live');
  root.setPosition(4, 0, 0);
  assert.equal(handoff.sync('baked'), 'baked');
  close(crowd.instanceMatrices[28], 4.25);
  root.setPosition(9, 0, 0);
  handoff.dispose();
  close(root.position[0], 9);
});

test('only an enabled extension that consumes authored tangents keeps the live rig', () => {
  const a = actor(),
    { crowd, mesh, geometry } = a;
  const handoff = createCrowdHandoff3D(a);
  geometry.computeTangents();
  const tangent = geometry.getAttribute('tangent');
  assert.ok(tangent);
  for (const material of [createHairMaterial3D(), createSilkMaterial3D()]) {
    crowd.material = mesh.material = material;
    assert.equal(handoff.sync('baked'), 'live');
    assert.equal(handoff.reason, 'tangent');
    crowd.compact(undefined);
    assert.equal(crowd.drawCount, 2);
    material.enabled = false;
    assert.equal(handoff.sync('baked'), 'baked');
    material.enabled = true;
    geometry.removeAttribute('tangent');
    assert.equal(handoff.sync('baked'), 'baked');
    geometry.setAttribute('tangent', tangent);
    assert.equal(handoff.sync('baked'), 'live');
  }
  crowd.material = mesh.material = createSkinMaterial3D();
  assert.equal(handoff.sync('baked'), 'baked');
  assert.equal(handoff.reason, undefined);
  crowd.compact(undefined);
  assert.equal(crowd.drawCount, 3);
  handoff.dispose();
});
