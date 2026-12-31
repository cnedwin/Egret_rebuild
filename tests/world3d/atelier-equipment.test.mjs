// SPDX-License-Identifier: Apache-2.0
// CPU checks of scene ownership and actual posed joints. No renderer required.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as W from '@egret/engine/world3d';
import { createFigure } from '../../examples/open-world/kit/figure.mjs';
import { createActions } from '../../examples/open-world/atelier/actions.mjs';
import { assembleActor, createActorLoader } from '../../examples/open-world/atelier/actor.mjs';
import { preparePortrait } from '../../examples/open-world/atelier/prepare.mjs';

const tool = () => new W.Mesh3D(W.createBoxGeometry3D(), W.createStandardMaterial3D({ color: 0x546473 }));
const close = (a, b) => assert.ok(Math.hypot(...a.map((v, i) => v - b[i])) < 1e-4, a + ' versus ' + b);
const point = (node, p) => node.localToWorld([0, 0, 0], p);

test('an external sash and four-joint accessory are never clothes, even on a bone', async (t) => {
  const actor = await assembleActor(W, preparePortrait({ id: 1 }, 'play'));
  const { bones } = actor.figure;
  const sash = bones.hips.addChild(tool());
  sash.name = 'sash';
  const extra = actor.object.addChild(tool());
  extra.bind(new W.Skeleton3D([bones.hips, bones.spine1, bones.spine2, bones.spine3]));
  const nested = extra.addChild(tool());
  nested.visible = false;
  const own = actor.object.getObjectByName('sash');
  const foreign = tool();
  const mesh = actor.head.poses[0].mesh;
  const original = mesh.material;
  const ownMap = actor.head.images.weave;
  const gameMap = new W.Texture3D(ownMap.source);
  actor.head.images.weave = gameMap;
  const medallion = tool();
  t.after(() => {
    gameMap.dispose();
    W.disposeSubtree3D(medallion);
  });
  mesh.material = foreign.material;
  t.after(() => {
    actor.dispose();
    for (const obj of [extra, sash, foreign]) W.disposeSubtree3D(obj);
  });
  assert.notEqual(own, sash);
  for (const enabled of [true, false, true]) {
    assert.ok(await actor.outfit(enabled));
    assert.equal(own.visible, !enabled);
    for (const on of [false, true]) {
      actor.ornaments(on);
      assert.ok(sash.visible && extra.visible && !nested.visible);
      if (enabled) {
        await actor.dress.equip('pendant', on ? { node: medallion, joint: 'spine2' } : null);
        assert.equal(actor.dress.get('overcoat').visible, !on);
        assert.equal(actor.dress.get('atelierRobe').visible, on);
      }
    }
  }
  actor.dispose();
  assert.ok(original.isDisposed && own.geometry.isDisposed);
  assert.ok(ownMap.isDisposed && !gameMap.isDisposed && !medallion.geometry.isDisposed);
  assert.equal(extra.parent, undefined);
  assert.equal(sash.parent, undefined);
  assert.equal(nested.parent, extra);
  for (const obj of [extra, sash, nested, foreign]) assert.ok(!obj.material.isDisposed && !obj.geometry.isDisposed);
});

test('a failed or cancelled replacement cannot strip the previous robe', async (t) => {
  const actor = await assembleActor(W, preparePortrait({ id: 2 }, 'play'));
  t.after(() => actor.dispose());
  assert.ok(await actor.outfit(true));
  const old = actor.dress.get('overcoat'),
    robe = actor.dress.get('atelierRobe');
  const hand = actor.figure.bones.handL,
    forearm = hand.parent;
  hand.removeFromParent();
  try {
    await assert.rejects(actor.outfit(true), /skeleton/);
    assert.equal(actor.dress.get('overcoat'), old);
    assert.equal(actor.dress.get('atelierRobe'), robe);
    assert.ok(!old.geometry.isDisposed && !robe.geometry.isDisposed && robe.visible);
  } finally {
    forearm.addChild(hand);
  }
  const lost = actor.outfit(false),
    latest = actor.outfit(true);
  assert.deepEqual(await Promise.all([lost, latest]), [false, true]);
  assert.ok(old.geometry.isDisposed && robe.geometry.isDisposed);
  assert.ok(actor.dress.get('atelierRobe').visible);
  const pending = actor.outfit(true);
  actor.dispose();
  assert.equal(await pending, false);
});

test('concurrent accessories cannot overwrite either layer of the fitted coat', async (t) => {
  const actor = await assembleActor(W, preparePortrait({ id: 3 }, 'play'));
  t.after(() => actor.dispose());
  const { dress } = actor;
  await actor.outfit(true);
  const plain = dress.get('plain'),
    silk = dress.get('overcoat'),
    robe = dress.get('atelierRobe');
  const check = (expected) => assert.deepEqual([plain.visible, silk.visible, robe.visible], expected);
  await Promise.all(['arm', 'ear'].map((name) => dress.equip(name, { node: new W.Object3D() })));
  actor.ornaments(false);
  check([false, true, false]);
  await Promise.all(['arm', 'ear'].map((name) => dress.equip(name, null)));
  actor.ornaments(true);
  check([false, false, true]);
  await dress.equip('cape', { node: new W.Object3D(), hide: ['overcoat'] });
  check([true, false, false]);
  actor.ornaments(false);
  check([true, false, false]);
  actor.ornaments(true);
  check([true, false, false]);
  await dress.equip('cape', null);
  check([false, false, true]);
  await dress.equip('cape', { node: new W.Object3D(), hide: ['atelierRobe'] });
  check([false, true, false]);
});

test('changing the silk slot drops only its paired robe, with no stale visibility writes', async (t) => {
  const actor = await assembleActor(W, preparePortrait({ id: 0 }, 'play'));
  t.after(() => actor.dispose());
  const { dress } = actor;
  const other = new W.Object3D();
  for (const replacement of [null, { node: other, hide: ['plain'] }]) {
    await actor.outfit(true);
    const old = dress.get('overcoat'),
      robe = dress.get('atelierRobe');
    if (replacement) await dress.apply({ overcoat: replacement });
    else await dress.equip('overcoat', null);
    assert.equal(dress.get('atelierRobe'), undefined);
    assert.equal(dress.get('overcoat'), replacement?.node);
    assert.equal(dress.get('plain').visible, !replacement);
    assert.ok(!old.parent && !robe.parent && old.geometry.isDisposed && robe.geometry.isDisposed);
    old.visible = robe.visible = false;
    actor.ornaments(false);
    actor.ornaments(true);
    assert.ok(!old.visible && !robe.visible && other.visible);
  }
  await actor.outfit(true);
  const external = new W.Object3D();
  await dress.equip('atelierRobe', { node: external });
  await dress.equip('overcoat', null);
  assert.equal(dress.get('atelierRobe'), external);
  assert.ok(external.visible);
});

test('clay is a loader option and far rigs also leave game assets alone', async (t) => {
  const loader = createActorLoader(W, { clay: true });
  t.after(() => loader.dispose());
  await loader.load({ id: 0 }, 'far');
  const prop = loader.current.object.addChild(tool());
  t.after(() => W.disposeSubtree3D(prop));
  await loader.load({ id: 0 }, 'play');
  assert.ok(!prop.parent && !prop.geometry.isDisposed && !prop.material.isDisposed);
  assert.ok(!loader.current.head.hair.children.some((c) => c instanceof W.Mesh3D));
  const job = preparePortrait({ id: 0 }, 'play');
  const actor = await assembleActor(W, { ...job, clay: true });
  t.after(() => actor.dispose());
  assert.ok(actor.head.hair.children.some((c) => c instanceof W.Mesh3D));
});

function basic(t) {
  const figure = createFigure(W, { cloth: {} }, { bones: 160, triangles: 2500, headless: true });
  const actions = createActions(W, figure);
  t.after(() => {
    actions.dispose();
    W.disposeSubtree3D(figure.object);
  });
  return { ...figure, actions };
}

test('a borrowed single-hand tool follows the palm without replacing skin data', (t) => {
  const { actions, bones, meshes } = basic(t);
  const model = tool().setScale(0.03, 0.09, 0.04);
  t.after(() => W.disposeSubtree3D(model));
  const vertices = meshes.skin.geometry.getAttribute('position').data;
  const snapshot = vertices.slice();
  const grip = [0.006, -0.012, 0.047];
  const mount = actions.hold(model, {
    primary: { hand: 'L', position: grip, rotation: [0.13, 0.44, -0.52], curl: [1, 0, 1, 1, 1] }
  });
  for (const kind of ['idle', 'walk', 'run', 'bow', 'work']) {
    actions.set(kind);
    actions.update(0.32);
    assert.equal(actions.prop, model);
    close(point(mount, grip), point(bones.handL, [-0.015, -0.082, 0.002]));
    assert.ok(Math.abs(bones.finger11L.quaternion[2]) < 1e-6);
    assert.ok(Math.abs(bones.finger21L.quaternion[2]) > 0.4);
  }
  assert.throws(() => actions.hold(new W.Object3D(), { primary: { radius: -1 } }), /radius/);
  assert.equal(model.parent, mount);
  assert.deepEqual(vertices, snapshot);
  actions.hold(null);
  actions.update(0.1);
  assert.ok(!model.parent && !mount.parent && !model.geometry.isDisposed);
  assert.equal(actions.prop.name, 'work');
  assert.ok(actions.prop.visible);
});

test('two wrists meet independent grips on a moving tool and report unreachable targets', (t) => {
  const { object, actions, bones } = basic(t);
  const model = tool();
  t.after(() => W.disposeSubtree3D(model));
  const left = [0.13, 0, 0],
    right = [-0.13, 0, 0];
  const parent = new W.Object3D().setScale(1.2);
  parent.addChild(object);
  const mount = actions.hold(model, {
    position: [0, 1.12, 0.27],
    rotation: [0.1, 0.04, 0],
    primary: { position: right, rotation: [-1.1, 0.23, -0.29] },
    secondary: { position: left, rotation: [-1.02, -0.19, 0.25], radius: 0.02 }
  });
  actions.set('walk');
  for (let i = 0; i < 30; i++) {
    parent.setRotation(0, i * 0.07, 0).setPosition(5, 0.3, -i * 0.04);
    mount.setPosition(0, 1.12 + 0.01 * Math.cos(i * 0.1), 0.27);
    actions.update(0.04);
    close(point(mount, right), point(bones.handR, [0.015, -0.082, 0.002]));
    close(point(mount, left), point(bones.handL, [-0.0222, -0.082, 0.002]));
    assert.ok(actions.handGap < 1e-4);
  }
  assert.throws(() => actions.hold(new W.Object3D(), { secondary: { hand: 'R' } }), /hand/);
  mount.setPosition(0, 1.2, 3);
  actions.update(0.05);
  assert.ok(actions.handGap > 1);
  actions.dispose();
  assert.ok(!model.parent && !model.material.isDisposed && !model.geometry.isDisposed);
});

test('standing, walking and running use the sampled local ground and preserve swing', (t) => {
  const { actions, bones, object } = basic(t);
  object.setPosition(3, 1, -7).setRotation(0, 0.3, 0).setScale(0.87);
  const foot = (side) => object.worldToLocal([0, 0, 0], bones['foot' + side].getWorldPosition());
  const level = (x, z, side) => {
    assert.ok(side === 'L' ? x > 0 : x < 0);
    return side === 'R' ? -0.04 : 0.06;
  };
  actions.setGround(level);
  actions.update(0.1);
  const check = (side, y) => assert.ok(Math.abs(foot(side)[1] - y) < 0.0002, side + ' ' + foot(side)[1]);
  check('L', 0.15);
  check('R', 0.05);
  for (const [kind, period] of [
    ['walk', 1.08],
    ['run', 0.68]
  ]) {
    actions.set(kind);
    actions.update(period);
    actions.update(0.05 * period);
    check('L', 0.15);
    actions.update(0.5 * period);
    check('R', 0.05);
    actions.update(0.2 * period);
    assert.ok(foot('L')[1] > 0.17);
  }
  actions.setGround(() => NaN);
  assert.throws(() => actions.update(0), /Terrain/);
  actions.setGround(null);
  actions.set('idle');
  actions.update(0.45);
  check('L', 0.09);
  check('R', 0.09);
});
