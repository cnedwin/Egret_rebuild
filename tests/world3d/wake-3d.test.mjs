// SPDX-License-Identifier: Apache-2.0
// CPU geometry and render-list contract. Image quality and frame cost need a real backend.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  RenderList3D,
  Scene3D,
  Wake3D,
  World3DError,
  createPerspectiveCamera3D,
  createWake3D,
  createWater3D
} from '@egret/engine/world3d';

const code = value => error => error instanceof World3DError && error.code === value;
const invalid = code('WORLD3D_INPUT_INVALID');
const contact = (x, velocityX, immersion = 1) => ({ x, z: 0, velocityX, velocityZ: 0, immersion });
const active = wake => wake.geometry.groups[0].count;
const positions = wake => wake.geometry.getAttribute('position').data;
const colors = wake => wake.geometry.getAttribute('color').data;
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} != ${b}`);

// Every front has a middle row. The middle column on a bow is its original
// contact, transported by the flow. Read the data a renderer actually sees.
function bow(wake, index = 0) {
  const size = wake.geometry.vertexCount / wake.capacity;
  const center = index * size + (size - 1) / 2;
  const p = positions(wake);
  return { x: p[3 * center], y: p[3 * center + 1], z: p[3 * center + 2], alpha: colors(wake)[4 * center + 3] };
}

test('only immersed contacts moving through water emit a wake', () => {
  const wake = createWake3D();
  assert.ok(wake instanceof Wake3D);
  assert.equal(active(wake), 0);
  wake.update(0.1, contact(0, 4, 0));
  wake.update(0.1, contact(0, 2), 2, 0);
  wake.update(0, contact(0, 4));
  assert.equal(wake.count, 0);
  const strength = (flow, immersion = 1) => {
    wake.clear();
    wake.update(0.1, contact(0, 3, immersion), flow);
    assert.equal(wake.count, 1);
    return bow(wake).alpha;
  };
  const downstream = strength(2);
  const upstream = strength(-2);
  assert.ok(upstream > downstream && downstream > 0);
  close(strength(-2, 0.5), upstream / 2);
  wake.clear();
  wake.update(0.1, contact(0, 0), 2);
  assert.equal(wake.count, 1, 'an anchored hull meets moving water');
});

test('turning, stopping and leaving the water preserve and advect existing foam', () => {
  const wake = createWake3D({ width: 1, lifetime: 3 });
  wake.update(0.1, contact(0, 3));
  const initial = bow(wake);
  wake.update(0.5, { x: 0.5, z: 2, velocityX: 1, velocityZ: 4, immersion: 1 }, 1);
  assert.ok(wake.count > 1);
  close(bow(wake).x, 0.5);
  close(bow(wake).z, 0);
  assert.ok(bow(wake).alpha < initial.alpha);
  const count = wake.count;
  wake.update(0.25, contact(0.5, 0));
  assert.equal(wake.count, count);
  wake.update(0.25, contact(1, 10, 0), 0, -2);
  assert.equal(wake.count, count);
  close(bow(wake).z, -0.5);
  wake.update(3);
  assert.equal(wake.count, 0);
  assert.equal(active(wake), 0);
});

test('a single transparent draw follows surface heights, independent of the camera', () => {
  const water = createWater3D({ amplitude: 0, reflectionSize: 0, segments: 2 });
  water.setPosition(0, -1.65, 0).updateWorldMatrix();
  const scene = new Scene3D();
  const wake = scene.addChild(createWake3D({ heightAt: (x, z) => water.heightAt(x, z) }));
  const camera = createPerspectiveCamera3D({});
  const list = new RenderList3D();
  camera.setPosition(3, 6, 8).lookAt(0, 0, 0);
  list.build(scene, camera);
  assert.equal(list.transparent.length, 0);
  wake.update(0.1, contact(1, 5));
  assert.ok(bow(wake).y > -1.65 && bow(wake).y < -1.6);
  const first = positions(wake).slice();
  const drawn = active(wake);
  assert.ok(drawn > 0 && drawn < wake.geometry.drawCount);
  for (const x of [-8, 3]) {
    camera.setPosition(x, 5, 7).lookAt(0, 0, 0);
    list.build(scene, camera);
    assert.equal(list.transparent.length, 1);
    assert.equal(list.transparent[0].count, drawn);
    assert.equal(list.transparent[0].material.depthWrite, false);
    assert.equal(list.shadowCasters.length, 0);
    assert.deepEqual(positions(wake), first);
  }
  water.setPosition(0, 0, 0).updateWorldMatrix();
  wake.update(0.1);
  close(bow(wake).y - first[((wake.geometry.vertexCount / wake.capacity - 1) / 2) * 3 + 1], 1.65);
  wake.clear();
  list.build(scene, camera);
  assert.equal(list.transparent.length, 0);
  water.dispose();
});

test('ripples expand, drift and fade, then leave no draw', () => {
  const wake = createWake3D({ capacity: 1, lifetime: 2 });
  wake.ripple(5, 0, 0);
  assert.equal(wake.count, 0);
  wake.ripple(5, 0);
  const extent = () => {
    const x = positions(wake).filter((_, i) => i % 3 === 0);
    const min = Math.min(...x);
    const max = Math.max(...x);
    return { center: (max + min) / 2, width: max - min };
  };
  const old = extent();
  const alpha = bow(wake).alpha;
  close(old.center, 5);
  wake.update(0.5, undefined, -2);
  const moved = extent();
  close(moved.center, 4);
  assert.ok(moved.width > old.width);
  assert.ok(bow(wake).alpha > 0 && bow(wake).alpha < alpha);
  wake.update(1.5);
  assert.equal(active(wake), 0);
});

test('spacing is measured in water space, independent of update frequency', () => {
  function advance(steps) {
    const wake = createWake3D({ width: 2 });
    wake.update(0.01, contact(0, 4), 1);
    for (let i = 1; i <= steps; i++) wake.update(1 / steps, contact((4 * i) / steps, 4), 1);
    return Array.from({ length: wake.count }, (_, i) => bow(wake, i));
  }
  const single = advance(1);
  const many = advance(60);
  assert.ok(single.length > 2);
  assert.equal(single.length, many.length);
  for (let i = 0; i < single.length; i++) {
    close(many[i].x, single[i].x);
    close(many[i].alpha, single[i].alpha);
  }
});

test('an exact whole number of spacings emits the same last front at 24, 60 and 120 Hz', () => {
  for (const steps of [1, 24, 60, 120]) {
    const wake = createWake3D({ width: 1 });
    wake.update(0.01, contact(0, 3.5));
    for (let i = 1; i <= steps; i++) wake.update(1 / steps, contact((3.5 * i) / steps, 3.5));
    assert.equal(wake.count, 11);
    close(bow(wake, 10).x, 3.5);
  }
});

test('a refused surface sample cannot expose incomplete geometry', () => {
  let wet = true;
  const wake = createWake3D({ heightAt: () => (wet ? 0 : NaN) });
  wake.ripple(0, 0);
  wet = false;
  assert.throws(() => wake.update(0.1), invalid);
  assert.equal(active(wake), 0);
  wet = true;
  wake.update(0.1, contact(0, 2));
  assert.equal(wake.count, 1);
  assert.ok(active(wake) > 0);
});

test('capacity, catch-up, teleports and disposal remain bounded', () => {
  const wake = createWake3D({ capacity: 3 });
  const data = positions(wake);
  const material = wake.materialAt(0);
  wake.update(0.1, contact(0, 3));
  wake.update(0.1, contact(1e8, 1e9));
  assert.equal(wake.count, 3);
  assert.equal(active(wake), wake.geometry.drawCount);
  assert.equal(positions(wake), data);
  assert.ok(data.every(Number.isFinite));
  wake.update(0.1, contact(-100, 5));
  assert.equal(wake.count, 1);
  close(bow(wake).x, -100);
  wake.update(0.1, contact(-99.5, 5));
  wake.ripple(-99, 0);
  wake.clear();
  assert.equal(wake.count, 0);
  wake.dispose();
  wake.dispose();
  assert.ok(wake.geometry.isDisposed && material.isDisposed);
  assert.throws(() => wake.update(0.1), code('WORLD3D_DISPOSED'));
  assert.throws(() => wake.ripple(0, 0), code('WORLD3D_DISPOSED'));
});

test('invalid input cannot move or overwrite live foam', () => {
  for (const options of [{ width: 0 }, { lifetime: -1 }, { capacity: 0 }, { capacity: 1.1 }, { heightAt: 1 }])
    assert.throws(() => createWake3D(options), invalid);
  assert.throws(() => createWake3D({ capacity: 1000000 }), code('WORLD3D_BUDGET'));
  const wake = createWake3D();
  wake.update(0.1, contact(0, 1));
  const before = positions(wake).slice();
  assert.throws(() => wake.update(-1), invalid);
  assert.throws(() => wake.update(1, contact(0, NaN)), invalid);
  assert.throws(() => wake.update(1, contact(0, 1, 2)), invalid);
  assert.throws(() => wake.update(1, undefined, Infinity), invalid);
  assert.throws(() => wake.ripple(0, 1, -1), invalid);
  assert.deepEqual(positions(wake), before);
  assert.equal(wake.count, 1);
});
