// SPDX-License-Identifier: Apache-2.0
// Through the public World3D entries: render lists stamp what they draw, a mixer may leave its pose unwritten while
// none of its meshes was drawn, the list lets go of meshes that left the scene, only a choosing camera picks the
// shown level of detail, and disposing a subtree disposes what it owns and leaves what is shared.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as v8 from 'node:v8';
import * as vm from 'node:vm';
import {
  AnimationMixer3D,
  AnimationTexture3D,
  Attribute3D,
  Skeleton3D,
  SkinnedInstancedMesh3D,
  Lod3D,
  Mesh3D,
  Object3D,
  RenderList3D,
  RenderTarget3D,
  Scene3D,
  Sprite3D,
  Texture3D,
  createAnimationClip3D,
  createBoxGeometry3D,
  createDirectionalLight3D,
  createGpuParticles3D,
  createGradientCubeTexture3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D,
  disposeSubtree3D,
  planShadowAtlas3D
} from '@egret/engine/world3d';
import { createOrbitControls3D, createWorld3DView } from '@egret/engine/webgl2/world3d';

/** A camera that looks at the origin, or away from it. */
function eye(scene, away = false) {
  const camera = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 100 });
  camera.setPosition(0, 0, 10).lookAt(0, 0, away ? 20 : 0);
  scene.addChild(camera);
  return camera;
}
const slide = name =>
  createAnimationClip3D({
    name,
    tracks: [{ targetName: 'box', path: 'position', times: [0, 1], values: [0, 0, 0, 1, 0, 0] }]
  });

function animatedBox() {
  const scene = new Scene3D();
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({});
  const box = new Mesh3D(geometry, material);
  box.name = 'box';
  scene.addChild(box);
  const mixer = new AnimationMixer3D(scene);
  const action = mixer.clipAction(slide('slide')).play();
  return { scene, box, mixer, action, geometry, material };
}

test('render lists stamp each mesh they draw with their build, counted across every list', () => {
  const { scene, box } = animatedBox();
  const hidden = new Mesh3D(box.geometry, box.material);
  hidden.setPosition(0, 0, 40);
  scene.addChild(hidden);
  const camera = eye(scene);
  const first = new RenderList3D(),
    second = new RenderList3D();
  assert.equal(box.lastDrawnBuild, 0);
  const before = RenderList3D.builds;
  first.build(scene, camera);
  second.build(scene, camera);
  assert.deepEqual([first.lastBuild, second.lastBuild, RenderList3D.builds], [before + 1, before + 2, before + 2]);
  assert.equal(box.lastDrawnBuild, second.lastBuild);
  assert.equal(hidden.lastDrawnBuild, 0, 'outside the frustum is not drawn');
  // A shadow tile that draws a caster stamps it too.
  const sun = createDirectionalLight3D({ castShadow: true });
  sun.setPosition(0, 10, 40).lookAt(0, 0, 40);
  Object.assign(sun.shadow, { extent: 5, near: 0.1, far: 30 });
  scene.addChild(sun);
  hidden.castShadow = true;
  first.build(scene, camera);
  planShadowAtlas3D(first, 1024, true, camera);
  assert.equal(hidden.lastDrawnBuild, first.lastBuild);
  assert.equal(hidden.clone().lastDrawnBuild, 0);
});

test('a mixer that culls leaves its pose unwritten while none of its meshes was drawn, and keeps its time', () => {
  const { scene, box, mixer, action } = animatedBox();
  const looking = eye(scene),
    away = eye(scene, true);
  const list = new RenderList3D();
  let finished = 0;
  action.loop = 'once';
  action.clampWhenFinished = true;
  action.onFinished = () => finished++;
  assert.equal(mixer.cullWhenNotDrawn, false, 'off by default');
  mixer.cullWhenNotDrawn = true;

  mixer.update(0.25);
  assert.equal(mixer.isCulled, false, 'the first update has nothing to judge by');
  assert.equal(box.position[0], 0.25);
  list.build(scene, looking);
  mixer.update(0.25);
  assert.equal(mixer.isCulled, false);
  assert.equal(box.position[0], 0.5);

  list.build(scene, away);
  mixer.update(0.25);
  assert.equal(mixer.isCulled, true);
  assert.equal(box.position[0], 0.5, 'the pose stays as it was last drawn');
  assert.equal(action.time, 0.75, 'time still advances');
  // Updates with no build between them are not judged.
  mixer.update(0);
  assert.deepEqual([mixer.isCulled, box.position[0]], [false, 0.75]);
  list.build(scene, away);
  mixer.update(0.5);
  assert.equal(mixer.isCulled, true);
  assert.equal(finished, 1, 'a once action still ends while culled');

  list.build(scene, looking);
  mixer.update(0);
  assert.equal(mixer.isCulled, false);
  assert.equal(box.position[0], 1, 'the first drawn update writes the pose of the current time');

  // Without culling, the same frames write every pose.
  const plain = animatedBox();
  plain.mixer.update(0.25);
  list.build(plain.scene, eye(plain.scene, true));
  plain.mixer.update(0.25);
  assert.deepEqual([plain.mixer.isCulled, plain.box.position[0]], [false, 0.5]);
});

test('a culling mixer counts a skin on its bones and a shadow it casts; one that moves no mesh keeps updating', () => {
  const scene = new Scene3D();
  const away = eye(scene, true);
  // A rig whose bone is animated and whose skinned mesh sits beside it, under the same root.
  const rig = new Object3D();
  const bone = new Object3D();
  bone.name = 'box';
  rig.addChild(bone);
  const skin = new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({}));
  skin.skeleton = new Skeleton3D([bone]);
  skin.frustumCulled = false;
  rig.addChild(skin);
  scene.addChild(rig);
  const rigMixer = new AnimationMixer3D(rig);
  rigMixer.clipAction(slide('rig')).play();
  rigMixer.cullWhenNotDrawn = true;
  // A light that slides, with no mesh at all.
  const lamp = createDirectionalLight3D();
  lamp.name = 'box';
  const holder = new Object3D();
  holder.addChild(lamp);
  scene.addChild(holder);
  const lampMixer = new AnimationMixer3D(holder);
  lampMixer.clipAction(slide('lamp')).play();
  lampMixer.cullWhenNotDrawn = true;

  const list = new RenderList3D();
  for (const mixer of [rigMixer, lampMixer]) mixer.update(0.1);
  skin.layers = 2; // seen by no camera layer below, so drawn only if it is drawn some other way
  away.layerMask = 1;
  list.build(scene, away);
  for (const mixer of [rigMixer, lampMixer]) mixer.update(0.1);
  assert.deepEqual([rigMixer.isCulled, lampMixer.isCulled], [true, false]);
  assert.ok(Math.abs(lamp.position[0] - 0.2) < 1e-6);

  // The skin casts into a shadow tile: that is a draw.
  skin.castShadow = true;
  const sun = createDirectionalLight3D({ castShadow: true });
  sun.setPosition(0, 10, 0).lookAt(0, 0, 0);
  scene.addChild(sun);
  list.build(scene, away);
  planShadowAtlas3D(list, 1024, true, away);
  rigMixer.update(0.1);
  assert.equal(rigMixer.isCulled, false);
  assert.ok(Math.abs(bone.position[0] - 0.3) < 1e-6);
});

test('a World3D view culls the mixers it updates by what its renderer drew in the tick before', () => {
  const { scene, box, mixer } = animatedBox();
  mixer.cullWhenNotDrawn = true;
  const looking = eye(scene),
    away = eye(scene, true);
  const list = new RenderList3D();
  const view = createWorld3DView(
    { clock: { onTick: () => ({ dispose() {} }) } },
    { use() {} },
    {
      renderer: {
        canvas: { width: 64, height: 64 },
        render(drawn, camera) {
          list.build(drawn, camera);
          return true;
        }
      },
      scene,
      camera: looking,
      mixers: [mixer],
      autoResize: false,
      updateParticles: false
    }
  );
  try {
    view.tick(0.25, 0.25);
    view.tick(0.25, 0.5);
    assert.equal(box.position[0], 0.5);
    view.camera = away;
    view.tick(0.25, 0.75);
    assert.equal(box.position[0], 0.75, 'drawn in the tick before, so still written');
    view.tick(0.25, 1);
    assert.equal(mixer.isCulled, true);
    assert.equal(box.position[0], 0.75);
  } finally {
    view.dispose();
  }
});

function gc() {
  v8.setFlagsFromString('--expose-gc');
  return vm.runInNewContext('gc');
}

test('a render list lets go of meshes that left the scene on its next build', async () => {
  const collect = gc();
  const scene = new Scene3D();
  const camera = eye(scene);
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({});
  const list = new RenderList3D();
  const refs = [];
  (() => {
    for (let i = 0; i < 12; i++) {
      const mesh = new Mesh3D(geometry, material);
      mesh.setPosition(i - 6, 0, 0);
      scene.addChild(mesh);
      refs.push(new WeakRef(mesh));
    }
    list.build(scene, camera);
    assert.equal(list.opaque.length > 0, true);
    scene.removeChildren();
  })();
  const kept = new Mesh3D(geometry, material);
  scene.addChild(kept);
  list.build(scene, camera);
  await new Promise(resolve => setTimeout(resolve, 0));
  collect();
  await new Promise(resolve => setTimeout(resolve, 0));
  collect();
  assert.equal(refs.filter(ref => ref.deref() !== undefined).length, 0);
  assert.equal(list.opaque[0].mesh, kept);
});

test('only a choosing camera sets the shown level; a reflection or minimap draws its own level and leaves it', () => {
  const scene = new Scene3D();
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({});
  const near = new Mesh3D(geometry, material),
    far = new Mesh3D(geometry, material);
  const lod = new Lod3D().addLevel(near, 0).addLevel(far, 30);
  scene.addChild(lod);
  const main = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 500 });
  main.setPosition(0, 0, 10).lookAt(0, 0, 0);
  const minimap = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 500 });
  minimap.setPosition(0, 100, 0).lookAt(0, 0, 0);
  assert.equal(main.choosesLevels, true);
  minimap.choosesLevels = false;
  assert.equal(minimap.clone().choosesLevels, false);
  const list = new RenderList3D();
  const drawn = () => list.opaque.map(item => item.mesh);

  list.build(scene, main);
  assert.deepEqual([lod.currentLevel, near.visible, far.visible], [0, true, false]);
  assert.deepEqual(drawn(), [near]);
  list.build(scene, minimap);
  assert.deepEqual(drawn(), [far], 'the minimap draws the level for its own distance');
  assert.deepEqual([lod.currentLevel, near.visible, far.visible], [0, true, false], 'and leaves the main choice');
  // A reflection pass, which builds with a filter, never chooses either, even through a choosing camera.
  main.setPosition(0, 0, 80);
  list.build(scene, main, { layerMask: 0xffffffff, hidden: [] });
  assert.deepEqual(drawn(), [far]);
  assert.deepEqual([lod.currentLevel, near.visible, far.visible], [0, true, false]);
  list.build(scene, main);
  assert.deepEqual([lod.currentLevel, near.visible, far.visible], [1, false, true]);
  assert.deepEqual(drawn(), [far]);
  // The minimap draws its own level even where the main choice hid it.
  minimap.setPosition(0, 5, 0);
  list.build(scene, minimap);
  assert.deepEqual(drawn(), [near]);
  assert.deepEqual([lod.currentLevel, near.visible, far.visible], [1, false, true]);
});

test('disposing a subtree disposes what only it uses and leaves what the rest of its scene or keep uses', () => {
  const scene = new Scene3D();
  const pixels = () => ({ width: 1, height: 1, data: new Uint8Array(4) });
  const ownMap = new Texture3D(pixels()),
    sharedMap = new Texture3D(pixels()),
    keptMap = new Texture3D(pixels());
  const target = new RenderTarget3D(2, 2);
  const own = createStandardMaterial3D({ map: ownMap, normalMap: sharedMap }),
    mirrorLike = createStandardMaterial3D({ map: target.texture }),
    shared = createStandardMaterial3D({ map: sharedMap }),
    kept = createStandardMaterial3D({ emissiveMap: keptMap });
  const ownGeometry = createBoxGeometry3D({}),
    sharedGeometry = createBoxGeometry3D({}),
    templateGeometry = createBoxGeometry3D({});
  const level = new Object3D();
  const a = new Mesh3D(ownGeometry, [own, mirrorLike]);
  const b = new Mesh3D(sharedGeometry, kept);
  const c = new Mesh3D(templateGeometry, own);
  const sprite = new Sprite3D();
  level.addChild(a);
  level.addChild(b);
  level.addChild(c);
  level.addChild(sprite);
  scene.addChild(level);
  scene.addChild(new Mesh3D(sharedGeometry, shared));
  const template = new Mesh3D(templateGeometry, createStandardMaterial3D({}));
  const otherSprite = new Sprite3D();

  const result = disposeSubtree3D(level, { keep: [kept, template] });
  assert.deepEqual(
    [result.geometries, result.materials, result.textures],
    [[ownGeometry], [own, mirrorLike, sprite.material], [ownMap]]
  );
  assert.deepEqual(
    [ownGeometry, own, mirrorLike, ownMap].map(resource => resource.isDisposed),
    [true, true, true, true]
  );
  assert.deepEqual(
    [sharedGeometry, templateGeometry, shared, kept, sharedMap, keptMap, target.texture, sprite.geometry].map(
      resource => resource.isDisposed
    ),
    [false, false, false, false, false, false, false, false]
  );
  assert.equal(otherSprite.geometry, sprite.geometry, 'the quad every sprite shares stays');
  assert.equal(level.parent, undefined, 'the subtree leaves its parent');
  assert.equal(scene.children.length, 1);

  // A whole scene owns its background and environment; detach false leaves a subtree where it is.
  const sky = createGradientCubeTexture3D([0, 0, 255], [255, 255, 255], [0, 64, 0]);
  const whole = new Scene3D();
  whole.environment = sky;
  const room = new Object3D();
  whole.addChild(room);
  room.addChild(new Mesh3D(createBoxGeometry3D({}), createStandardMaterial3D({})));
  assert.equal(disposeSubtree3D(room, { detach: false }).geometries.length, 1);
  assert.equal(room.parent, whole);
  assert.deepEqual(disposeSubtree3D(whole).textures, [sky]);
  assert.equal(sky.isDisposed, true);
  assert.throws(() => disposeSubtree3D({}), { code: 'WORLD3D_INPUT_INVALID' });
  assert.throws(() => disposeSubtree3D(new Object3D(), { keep: [{}] }), { code: 'WORLD3D_INPUT_INVALID' });
  for (const resource of [sharedGeometry, templateGeometry, shared, kept, sharedMap, keptMap, target])
    resource.dispose();

  // SkinnedInstancedMesh3D animation tables owned by a subtree are disposed; shared/kept ones survive.
  const makeAnim = () =>
    new AnimationTexture3D(1, 30, new Float32Array(2 * 2 * 16), [{ name: 'idle', start: 1, frames: 1, duration: 0 }]);
  const ownAnim = makeAnim(),
    sharedAnim = makeAnim(),
    keptAnim = makeAnim();
  const crowdScene = new Scene3D();
  const crowdSubtree = new Object3D();
  const crowdGeo = createBoxGeometry3D({}),
    crowdMat = createStandardMaterial3D({});
  const vertCount = crowdGeo.getAttribute('position').count;
  crowdGeo.setAttribute('joints', new Attribute3D(new Uint16Array(vertCount * 4), 4));
  crowdGeo.setAttribute('weights', new Attribute3D(new Float32Array(vertCount * 4).fill(0.25), 4));
  crowdSubtree.addChild(new SkinnedInstancedMesh3D(crowdGeo, crowdMat, ownAnim, 2));
  crowdSubtree.addChild(new SkinnedInstancedMesh3D(crowdGeo, crowdMat, sharedAnim, 2));
  crowdSubtree.addChild(new SkinnedInstancedMesh3D(crowdGeo, crowdMat, keptAnim, 2));
  crowdScene.addChild(crowdSubtree);
  crowdScene.addChild(new SkinnedInstancedMesh3D(crowdGeo, crowdMat, sharedAnim, 2));
  const crowdDisposed = disposeSubtree3D(crowdSubtree, { keep: [keptAnim] });
  assert.deepEqual(crowdDisposed.animations, [ownAnim]);
  assert.deepEqual([ownAnim.isDisposed, sharedAnim.isDisposed, keptAnim.isDisposed], [true, false, false]);
  for (const r of [sharedAnim, keptAnim, crowdGeo, crowdMat]) r.dispose();
});

test('World3DView steps visible GpuParticles3D and OrbitControls3D ignores 3+ touch rotation and restores touchAction', () => {
  const scene = new Scene3D();
  const camera = eye(scene);
  const particles = createGpuParticles3D({ count: 8, lifetime: 2 });
  const hiddenParticles = createGpuParticles3D({ count: 4, lifetime: 2 });
  hiddenParticles.visible = false;
  scene.addChild(particles);
  scene.addChild(hiddenParticles);

  let tickHandler;
  const fakeEngine = {
    clock: {
      onTick(_scope, fn) {
        tickHandler = fn;
        return { dispose() {} };
      }
    }
  };
  const scopeResources = [];
  const fakeScope = {
    use(item) {
      scopeResources.push(item);
      return item;
    }
  };
  const fakeRenderer = {
    canvas: { width: 100, height: 100 },
    resizeToDisplaySize() {},
    render() {
      return true;
    }
  };
  const view = createWorld3DView(fakeEngine, fakeScope, { renderer: fakeRenderer, scene, camera });
  tickHandler({ deltaSeconds: 0.25, elapsedSeconds: 0.25 });
  assert.equal(particles.time, 0.25);
  assert.equal(hiddenParticles.time, 0);
  view.dispose();

  const handlers = new Map();
  const fakeElement = {
    clientHeight: 200,
    style: { touchAction: 'pan-y' },
    addEventListener(type, fn) {
      handlers.set(type, fn);
    },
    removeEventListener(type) {
      handlers.delete(type);
    }
  };
  const orbitCam = createPerspectiveCamera3D({ fov: 50, aspect: 1, near: 0.1, far: 100 });
  orbitCam.setPosition(0, 0, 10).lookAt(0, 0, 0);
  const controls = createOrbitControls3D(orbitCam, fakeElement, { damping: 0 });
  assert.equal(fakeElement.style.touchAction, 'none');

  // Three simultaneous touch contacts must not fall into single-finger orbit rotation.
  controls.update(0);
  handlers.get('pointerdown')({ pointerId: 1, pointerType: 'touch', clientX: 10, clientY: 10, buttons: 1 });
  handlers.get('pointerdown')({ pointerId: 2, pointerType: 'touch', clientX: 30, clientY: 10, buttons: 1 });
  handlers.get('pointerdown')({ pointerId: 3, pointerType: 'touch', clientX: 50, clientY: 10, buttons: 1 });
  const beforePos = [...orbitCam.position];
  handlers.get('pointermove')({ pointerId: 1, pointerType: 'touch', clientX: 90, clientY: 80, buttons: 1 });
  controls.update(1 / 60);
  assert.deepEqual([...orbitCam.position], beforePos);

  controls.dispose();
  assert.equal(fakeElement.style.touchAction, 'pan-y');
});

test('a shadow-free layer skips caster batches without hiding off-camera casters on the next view', () => {
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({}),
    list = new RenderList3D();
  const geometry = createBoxGeometry3D({}),
    material = createStandardMaterial3D({});
  list.autoInstanceThreshold = 2;
  for (let i = 0; i < 3; i++) {
    const mesh = new Mesh3D(geometry, material);
    mesh.layers = 0;
    mesh.castShadow = true;
    scene.addChild(mesh);
  }
  list.build(scene, camera);
  assert.equal(list.shadowCasters.length, 1);
  list.build(scene, camera, undefined, false);
  assert.equal(list.shadowCasters.length, 0);
  assert.equal(list.opaque.length, 0);
  list.build(scene, camera);
  assert.equal(list.shadowCasters[0].count, 3);
});
