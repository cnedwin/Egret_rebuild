// SPDX-License-Identifier: Apache-2.0
// A mesh that asks to blend more than eight morph targets at once: what is uploaded for it on either backend, in every
// pass, and that meshes which do not ask are drawn as before. Pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import { recordCalls, recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

const invalid = pattern => error =>
  error instanceof w.World3DError && error.code === 'WORLD3D_INPUT_INVALID' && pattern.test(error.message);

/** A box with this many targets; `at` places it. */
function morphing(targets, { at = 0, normals = true, material = w.createStandardMaterial3D({}) } = {}) {
  const geometry = w.createBoxGeometry3D(),
    length = geometry.vertexCount * 3;
  geometry.setMorphTargets(
    Array.from({ length: targets }, (_, i) => ({
      name: 'target ' + i,
      position: new Float32Array(length).fill(0.01 * (i + 1)),
      ...(normals ? { normal: new Float32Array(length) } : {})
    }))
  );
  const mesh = new w.Mesh3D(geometry, material);
  mesh.setPosition(at, 0, 0);
  mesh.receiveShadow = true;
  return mesh;
}
/** Give the first `count` targets weights that fall from the first on, all exact in 32 bits. */
function move(mesh, count) {
  mesh.morphWeights.fill(0);
  for (let i = 0; i < count; i++) mesh.morphWeights[i] = 1 - i / 64;
  return mesh;
}
/** Hang all of a mesh on one bone. */
function bind(mesh) {
  const bone = new w.Bone3D(),
    { geometry } = mesh,
    weights = new Float32Array(geometry.vertexCount * 4).map((_, i) => (i % 4 ? 0 : 1));
  bone.name = 'bone';
  geometry.setAttribute('joints', new w.Attribute3D(new Uint16Array(weights.length), 4));
  geometry.setAttribute('weights', new w.Attribute3D(weights, 4));
  mesh.addChild(bone);
  return mesh.bind(new w.Skeleton3D([bone]));
}
const strongest = count => Array.from({ length: count }, (_, i) => [i, 1 - i / 64]);

function stage(...meshes) {
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }),
    sun = w.createDirectionalLight3D({ intensity: 1, castShadow: true });
  camera.setPosition(0, 0, 8).lookAt(0, 0, 0);
  sun.setPosition(1, 3, 2).lookAt(0, 0, 0);
  scene.time = 0;
  for (const node of [...meshes, sun]) scene.addChild(node);
  return { scene, camera, sun };
}
async function open(t) {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  const frame = (scene, camera) => {
    recording.take();
    renderer.render(scene, camera);
    return recording.take();
  };
  return { recording, renderer, frame };
}
/** The object group of a draw: its bytes in the buffer, and what its shader reads of the morph targets there. */
function objectOf(draw) {
  const group = draw.groups[2],
    { buffer, size } = group.entries[0].resource,
    from = group.offsets[0],
    ints = new Int32Array(buffer.data, from, size / 4),
    floats = new Float32Array(buffer.data, from, size / 4),
    wide = /morphIndices: array<vec4i, 8>/.test(draw.pipeline.code),
    [indices, weights] = wide ? [64, 96] : [48, 56];
  return {
    wide,
    from,
    size,
    least: draw.pipeline.descriptor.layout.bindGroupLayouts[2].entries[0].buffer.minBindingSize,
    room: buffer.size,
    count: ints[46],
    moved: Array.from({ length: ints[46] }, (_, i) => [ints[indices + i], floats[weights + i]]).sort(
      (a, b) => a[0] - b[0]
    )
  };
}
/** No two draws of a frame share a byte of the object buffer, and none reads past its end. */
function apart(draws) {
  const taken = draws.map(objectOf).sort((a, b) => a.from - b.from);
  taken.forEach(({ from, size, least, room }, i) => {
    assert.equal(size, least);
    assert.equal(from % 256, 0);
    assert.ok(from + size <= (taken[i + 1]?.from ?? room), 'draw ' + i);
  });
}
const isColor = draw => draw.pass.colors.length > 0;

test('mesh limits keep the three saved keys and expose the blending limit separately', () => {
  const saved = { maxBones: 1024, maxInstances: 1048576, maxMaterials: 64 };
  assert.ok(Object.isFrozen(w.MESH3D_LIMITS));
  assert.deepEqual(Object.keys(w.MESH3D_LIMITS), Object.keys(saved));
  assert.deepEqual({ ...w.MESH3D_LIMITS }, saved);
  assert.equal(JSON.stringify(w.MESH3D_LIMITS), JSON.stringify(saved));
  assert.equal(w.MAX_MORPH_INFLUENCES_3D, 32);
  assert.deepEqual(Object.getOwnPropertyDescriptor(w.MESH3D_LIMITS, 'maxMorphInfluences'), {
    value: w.MAX_MORPH_INFLUENCES_3D,
    enumerable: false,
    writable: false,
    configurable: false
  });
});

test('W3MORPH01 a mesh blends eight targets unless it asks for more, up to 32', () => {
  const mesh = morphing(12);
  assert.equal(mesh.maxMorphInfluences, 8);
  assert.equal(w.MESH3D_LIMITS.maxMorphInfluences, 32);
  for (const wrong of [7, 33, 0, -8, 8.5, Number.NaN, '16', undefined, Infinity])
    assert.throws(
      () => (mesh.maxMorphInfluences = wrong),
      invalid(/maxMorphInfluences is .*whole number from 8 to 32/)
    );
  assert.equal(mesh.maxMorphInfluences, 8);
  mesh.maxMorphInfluences = 20;
  assert.equal(mesh.clone().maxMorphInfluences, 20);
  const many = new w.InstancedMesh3D(mesh.geometry, mesh.material, 2);
  many.maxMorphInfluences = 32;
  assert.equal(many.clone().maxMorphInfluences, 32);
});

test('W3MORPH02 the number is saved with a scene, and a .glb says that it leaves it out', async () => {
  const root = new w.Object3D(),
    more = move(morphing(12), 12),
    usual = morphing(12);
  more.name = 'more';
  usual.name = 'usual';
  more.maxMorphInfluences = 16;
  root.addChild(more);
  root.addChild(usual);
  const saved = JSON.parse(JSON.stringify(w.serializeScene3D(root)));
  assert.deepEqual(
    saved.nodes.filter(node => node.type === 'mesh').map(node => node.maxMorphInfluences),
    [16, undefined]
  );
  const back = w.deserializeScene3D(saved).root;
  assert.equal(back.getObjectByName('more').maxMorphInfluences, 16);
  assert.deepEqual([...back.getObjectByName('more').morphWeights], [...more.morphWeights]);
  assert.equal(back.getObjectByName('usual').maxMorphInfluences, 8);
  saved.nodes.find(node => node.name === 'more').maxMorphInfluences = 64;
  assert.throws(() => w.deserializeScene3D(saved), invalid(/maxMorphInfluences is 64/));

  const losses = [],
    glb = w.exportGlb3D(root, { onLoss: loss => losses.push(loss) });
  assert.ok(losses.some(loss => /how many morph targets are blended at once \(1\)/.test(JSON.stringify(loss))));
  // All targets and weights are in the file; only the number is set again after loading.
  const loaded = (await w.loadGltf3D(glb)).scene.getObjectByName('more');
  assert.equal(loaded.geometry.morphTargets.length, 12);
  assert.deepEqual([...loaded.morphWeights], [...more.morphWeights]);
});

test('W3MORPH03 WebGPU draws every moving target of such a mesh in color, depth and shadow, beside ordinary meshes', async t => {
  const { frame, renderer } = await open(t),
    before = move(morphing(40, { at: -2 }), 20),
    more = move(morphing(40), 20),
    after = move(morphing(3, { at: 2 }), 3),
    water = new w.Mesh3D(w.createPlaneGeometry3D(), w.createStandardMaterial3D({ alphaMode: 'blend' }));
  more.maxMorphInfluences = 32;
  // Few targets fit the ordinary shader, whatever the mesh asks for.
  after.maxMorphInfluences = 32;
  // A soft surface asks for the depth of the solid scene.
  water.material.softness = 1;
  const { scene, camera } = stage(before, more, after, water);
  const { draws } = frame(scene, camera);
  apart(draws);
  const seen = new Map();
  for (const draw of draws) {
    if (!seen.has(draw.pass)) seen.set(draw.pass, []);
    if (draw.count === 36) seen.get(draw.pass).push(objectOf(draw));
  }
  // The shadow map, the depth of the solid scene and the picture.
  assert.deepEqual([...seen.keys()].map(pass => pass.colors.length).sort(), [0, 0, 1]);
  for (const objects of seen.values()) {
    assert.deepEqual(objects.map(({ wide }) => wide).sort(), [false, false, true]);
    const wide = objects.find(object => object.wide);
    assert.equal(wide.size, 512);
    assert.deepEqual(wide.moved, strongest(20));
    const plain = objects.filter(object => !object.wide).sort((a, b) => a.count - b.count);
    assert.deepEqual(plain[0].moved, strongest(3));
    assert.deepEqual(plain[1].moved, strongest(8));
    assert.equal(plain[0].size, 256);
  }
  assert.equal(renderer.info.drawCalls, 4);
});

test('W3MORPH04 a number between keeps as many of the strongest, and no weight brings another shader in', async t => {
  const { frame } = await open(t),
    mesh = morphing(40);
  mesh.maxMorphInfluences = 16;
  // From weak to strong, some of them the other way.
  mesh.morphWeights.forEach((_, i) => (mesh.morphWeights[i] = ((i + 1) / 64) * (i % 3 ? 1 : -1)));
  const { scene, camera } = stage(mesh);
  const [draw] = frame(scene, camera).draws.filter(isColor);
  assert.deepEqual(
    objectOf(draw).moved,
    Array.from({ length: 16 }, (_, i) => [24 + i, mesh.morphWeights[24 + i]])
  );
  for (const count of [0, 1, 8, 9, 40]) {
    move(mesh, count);
    const { draws, pipelines } = frame(scene, camera);
    assert.equal(pipelines.length, 0, count + ' targets');
    assert.deepEqual(objectOf(draws.find(isColor)).moved, strongest(Math.min(count, 16)));
  }
});

test('W3MORPH05 the object buffer grows for hundreds of such meshes, and every one is drawn', async t => {
  const { frame, recording } = await open(t),
    first = morphing(9),
    meshes = Array.from({ length: 300 }, (_, i) => {
      const mesh = move(new w.Mesh3D(first.geometry, first.material), 9);
      mesh.maxMorphInfluences = 32;
      mesh.morphWeights[8] = (i + 1) / 1024;
      return mesh;
    });
  const { scene, camera } = stage(...meshes);
  // The first frame has room in the buffer the renderer starts with.
  meshes.forEach((mesh, i) => (mesh.visible = i < 3));
  assert.equal(frame(scene, camera).draws.length, 6);
  meshes.forEach(mesh => (mesh.visible = true));
  const { draws } = frame(scene, camera);
  apart(draws);
  assert.ok(draws.every(draw => recording.live.has(draw.groups[2].entries[0].resource.buffer)));
  for (const kind of [isColor, draw => !isColor(draw)]) {
    const own = draws.filter(kind).map(draw => objectOf(draw).moved[8][1]);
    assert.deepEqual(
      own.sort((a, b) => a - b),
      meshes.map(mesh => mesh.morphWeights[8])
    );
  }
});

test('W3MORPH06 the number changes while the game runs, both shaders ready beforehand', async t => {
  const { frame, renderer, recording } = await open(t),
    mesh = move(morphing(12), 12),
    { scene, camera } = stage(mesh);
  for (const most of [8, 32]) {
    mesh.maxMorphInfluences = most;
    assert.equal(await renderer.preparePipelines(scene, camera), true);
  }
  frame(scene, camera);
  for (const most of [8, 32, 8, 32]) {
    mesh.maxMorphInfluences = most;
    const held = recording.live.size,
      { draws, pipelines, buffers } = frame(scene, camera);
    assert.equal(pipelines.length, 0);
    assert.equal(buffers.length, 0);
    assert.equal(recording.live.size, held);
    for (const draw of draws) {
      const { count, wide } = objectOf(draw);
      assert.deepEqual([count, wide], most === 8 ? [8, false] : [12, true]);
    }
  }
});

test('W3MORPH07 such a mesh is drawn again after the device was lost, and with instances and a bone', async t => {
  const { frame, renderer, recording } = await open(t),
    mesh = move(morphing(12), 12),
    many = new w.InstancedMesh3D(mesh.geometry, mesh.material, 2);
  mesh.maxMorphInfluences = many.maxMorphInfluences = 32;
  many.setMatrixAt(0, new w.Object3D().matrix);
  many.setMatrixAt(1, new w.Object3D().matrix);
  move(many, 11);
  const boned = bind(morphing(12));
  boned.maxMorphInfluences = 32;
  move(boned, 10);
  const { scene, camera } = stage(mesh, many, boned),
    counts = draws =>
      draws
        .filter(isColor)
        .map(draw => objectOf(draw).count)
        .sort();
  const { draws } = frame(scene, camera);
  apart(draws);
  assert.deepEqual(counts(draws), [10, 11, 12]);
  const next = recordingDevice(t),
    layouts = new Set(),
    { createBindGroupLayout } = next.device;
  next.device.createBindGroupLayout = descriptor => {
    const layout = createBindGroupLayout(descriptor);
    layouts.add(layout);
    return layout;
  };
  recording.lose();
  await Promise.resolve();
  await renderer.restoreDevice(next.device);
  recording.take();
  renderer.render(scene, camera);
  assert.deepEqual(counts(next.draws), [10, 11, 12]);
  assert.equal(recording.take().draws.length, 0);
  for (const { groups, pipeline } of next.draws) {
    assert.ok(next.live.has(groups[2].entries[0].resource.buffer));
    assert.ok(layouts.has(groups[2].layout));
    assert.ok(pipeline.descriptor.layout.bindGroupLayouts.every(layout => layouts.has(layout)));
  }
});

test('W3MORPH08 WebGL2 gives such a mesh longer lists in its own program and leaves the other program alone', () => {
  const recording = recordingGL(),
    traced = recordCalls(recording),
    renderer = webgl2.createWebGL2Renderer3D({ canvas: recording.canvas }),
    usual = move(morphing(40, { at: -2 }), 20),
    more = move(morphing(40, { at: 2 }), 20),
    { scene, camera } = stage(usual, more);
  more.maxMorphInfluences = 32;
  const lists = () => {
    const calls = traced.take(),
      out = [];
    calls.forEach((call, i) => {
      if (call[0] === 'uniform1iv')
        out.push({ size: call[2].length, indices: [...call[2]], weights: [...calls[i + 1][2]] });
    });
    return { out, sources: calls.filter(call => call[0] === 'shaderSource').map(call => call[2]) };
  };
  renderer.render(scene, camera);
  const { out, sources } = lists();
  assert.deepEqual([...new Set(out.map(({ size }) => size))].sort(), [32, 8]);
  for (const { size, indices, weights } of out) {
    const count = size === 32 ? 20 : 8;
    assert.deepEqual(
      indices
        .slice(0, count)
        .map((index, i) => [index, weights[i]])
        .sort((a, b) => a[0] - b[0]),
      strongest(count)
    );
  }
  const vertex = sources.filter(source => /uMorphIndices/.test(source));
  assert.ok(vertex.some(source => /uMorphIndices\[32\];/.test(source) && /uMorphWeights\[32\];/.test(source)));
  assert.ok(vertex.some(source => /uMorphIndices\[8\];/.test(source) && !/MANY_MORPHS/.test(source)));
  // The weights choose nothing, and going back to eight finds the first program again.
  move(more, 1);
  renderer.render(scene, camera);
  more.maxMorphInfluences = 8;
  renderer.render(scene, camera);
  assert.equal(lists().sources.length, 0);
  renderer.dispose();
});

test('W3MORPH09 baked crowds read up to the sixteen targets of their table with the shader they always had', async t => {
  const root = new w.Object3D(),
    source = bind(morphing(20)),
    nod = w.createAnimationClip3D({
      name: 'nod',
      tracks: [{ targetName: 'bone', path: 'position', times: [0, 1], values: [0, 0, 0, 0, 1, 0] }]
    });
  root.addChild(source);
  const table = w.bakeAnimationTexture3D(root, source, [nod], { fps: 4 }),
    crowd = w.createSkinnedInstancedMesh3D(source.geometry, source.material, table, 2);
  crowd.count = 2;
  const { scene, camera } = stage(crowd),
    { frame } = await open(t),
    recording = recordingGL(),
    traced = recordCalls(recording),
    gl = webgl2.createWebGL2Renderer3D({ canvas: recording.canvas });
  t.after(() => gl.dispose());
  for (const [most, count] of [
    [8, 8],
    [12, 12],
    [32, 16]
  ]) {
    crowd.maxMorphInfluences = most;
    const { draws, pipelines } = frame(scene, camera);
    assert.ok(draws.length >= 2);
    for (const draw of draws) {
      const object = objectOf(draw);
      assert.equal(object.count, count);
      assert.equal(object.wide, false);
    }
    if (most > 8) assert.equal(pipelines.length, 0);
    traced.take();
    gl.render(scene, camera);
    const calls = traced.take();
    // The count is set twice for a crowd: from its own weights, then from the table.
    assert.ok(calls.some(call => call[0] === 'uniform1i' && call[2] === count));
    if (most > 8) assert.ok(!calls.some(call => call[0] === 'shaderSource'));
  }
});

test('W3MORPH10 a custom shader with textures of its own is drawn on such a mesh too', async t => {
  const { frame } = await open(t),
    material = w.createStandardMaterial3D({});
  material.shader = w.createCustomShader3D({
    key: 'morph.own',
    textures: [new w.Texture3D({ data: new Uint8Array(4).fill(255), width: 1, height: 1 })],
    wgsl: 'fn customFragment(color: vec4f, uv: vec2f, worldPosition: vec3f, normal: vec3f) -> vec4f { return color * textureSampleLevel(customTexture0, customTextureSampler, uv, 0.0); }'
  });
  const usual = move(morphing(12, { material }), 12),
    more = move(morphing(12, { material }), 12);
  more.maxMorphInfluences = 32;
  const { scene, camera } = stage(usual, more),
    { draws } = frame(scene, camera),
    colors = draws.filter(isColor);
  apart(draws);
  assert.deepEqual(colors.map(draw => objectOf(draw).count).sort(), [12, 8]);
  for (const draw of colors) assert.ok(draw.pipeline.descriptor.layout.bindGroupLayouts[1].entries.length > 15);
});

test('W3MORPH11 a face shows as many shapes as its mesh blends and counts the rest', () => {
  const geometry = w.createBoxGeometry3D(),
    length = geometry.vertexCount * 3;
  geometry.setMorphTargets(w.FACE_SHAPES_3D.map(name => ({ name, position: new Float32Array(length).fill(0.1) })));
  const mesh = new w.Mesh3D(geometry),
    face = w.createFacePlayer3D(mesh, { idle: false }),
    // Shapes that do not give way to each other.
    names = w.FACE_SHAPES_3D.filter(name => /^(brow|cheek|nose|jaw|mouth(Low|Upp|Smile|Roll|Shrug|Press))/.test(name));
  const pose = Object.fromEntries(names.map((name, i) => [name, 0.3 + i / 100]));
  face.layer('all').set(pose);
  const shown = most => {
    mesh.maxMorphInfluences = most;
    face.show();
    return [mesh.morphWeights.filter(weight => weight !== 0).length, face.leftOut];
  };
  assert.equal(names.length, 26);
  assert.deepEqual(shown(32), [26, 0]);
  assert.ok(Math.abs(mesh.morphWeights[w.FACE_SHAPES_3D.indexOf(names[0])] - 0.3) < 1e-6);
  assert.deepEqual(shown(16), [16, 10]);
  assert.deepEqual(shown(8), [8, 18]);
  assert.deepEqual(shown(32), [26, 0]);
});

test('W3MORPH12 such meshes are drawn into targets, through several cameras, in mirrors and after post-processing', async t => {
  const { frame, renderer, recording } = await open(t),
    lit = move(morphing(12), 12),
    // Held back until the picture is finished.
    sign = move(morphing(12, { at: 2, material: w.createUnlitMaterial3D({ toneMapped: false }) }), 11),
    water = w.createWater3D({ reflective: true });
  lit.maxMorphInfluences = sign.maxMorphInfluences = 32;
  water.setPosition(0, -1, 0);
  const { scene, camera } = stage(lit, sign, water),
    other = w.createPerspectiveCamera3D({ fov: 40, aspect: 1, near: 0.1, far: 50 }),
    target = new w.RenderTarget3D(32, 32);
  other.setPosition(3, 2, 7).lookAt(0, 0, 0);
  /** Every draw of the two meshes has room for its long list; the last picture of the frame is still in the buffer. */
  const check = ({ draws }) => {
    const own = draws.filter(draw => draw.count === 36),
      last = own.slice(-2).map(objectOf);
    // The mirror of the water, the shadow map and the picture.
    assert.equal(own.length, 6);
    assert.ok(own.every(draw => objectOf(draw).wide && objectOf(draw).size === 512));
    assert.deepEqual(last.map(object => object.count).sort(), [11, 12]);
    for (const { moved, count } of last) assert.deepEqual(moved, strongest(count));
  };
  check(frame(scene, camera));
  check(frame(scene, camera, target));
  check(frame(scene, other));
  Object.assign(renderer.postProcess, { enabled: true, bloom: 0.4 });
  check(frame(scene, camera));
  recording.canvas.width = 128;
  check(frame(scene, camera));
  renderer.postProcess.enabled = false;
  check(frame(scene, camera));
  target.dispose();
});

test('W3MORPH13 a weight that is no number moves nothing and leaves the other targets their places', async t => {
  const { frame } = await open(t),
    recording = recordingGL(),
    traced = recordCalls(recording),
    gl = webgl2.createWebGL2Renderer3D({ canvas: recording.canvas }),
    mesh = morphing(40),
    { scene, camera } = stage(mesh);
  t.after(() => gl.dispose());
  for (const most of [8, 32]) {
    mesh.maxMorphInfluences = most;
    // The first of them would hold its place against every stronger target that follows.
    mesh.morphWeights.forEach((_, i) => (mesh.morphWeights[i] = (i + 1) / 64));
    mesh.morphWeights.set([Number.NaN, Infinity, -Infinity]);
    const strong = Array.from({ length: most }, (_, i) => [40 - most + i, (41 - most + i) / 64]);
    const { draws } = frame(scene, camera);
    assert.ok(draws.length >= 2);
    for (const draw of draws) assert.deepEqual(objectOf(draw).moved, strong);
    traced.take();
    gl.render(scene, camera);
    const calls = traced.take(),
      lists = calls.flatMap((call, i) => (call[0] === 'uniform1iv' ? [[[...call[2]], [...calls[i + 1][2]]]] : []));
    assert.ok(lists.length >= 2);
    for (const [indices, weights] of lists)
      assert.deepEqual(
        indices.map((index, i) => [index, weights[i]]).sort((a, b) => a[0] - b[0]),
        strong
      );
  }
});

test('W3MORPH14 WebGL2 has the programs of both settings ready when they are asked for beforehand', async t => {
  const recording = recordingGL(),
    traced = recordCalls(recording),
    renderer = webgl2.createWebGL2Renderer3D({ canvas: recording.canvas }),
    mesh = move(morphing(12), 12),
    { scene, camera } = stage(mesh);
  t.after(() => renderer.dispose());
  for (const most of [8, 32]) {
    mesh.maxMorphInfluences = most;
    await renderer.preparePrograms([
      { mesh, material: mesh.material, receiveShadows: true },
      { mesh, material: mesh.material, pass: 'shadow' }
    ]);
  }
  const prepared = traced.take().filter(call => call[0] === 'shaderSource' && /uMorphIndices/.test(call[2]));
  assert.equal(prepared.filter(call => /uMorphIndices\[32\];/.test(call[2])).length, 2);
  for (const most of [32, 8]) {
    mesh.maxMorphInfluences = most;
    renderer.render(scene, camera);
    assert.ok(!traced.take().some(call => call[0] === 'shaderSource' && /uMorphIndices/.test(call[2])));
  }
});
