// SPDX-License-Identifier: Apache-2.0
// The material of layered ground, made and drawn through the public entries on devices that keep what they are asked:
// what it binds, what changes while it runs, what stands in for it on WebGL2, and what it refuses. Pixels need a
// browser: examples/open-world/ground.mjs draws them.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

const refuses = (text, make) =>
  assert.throws(make, error => {
    assert.ok(error instanceof w.World3DError && error.code === 'WORLD3D_INPUT_INVALID', String(error));
    assert.match(error.message, text);
    return true;
  });
const solid = (r, g, b, a = 128, size = 4) => ({
  width: size,
  height: size,
  data: Uint8Array.from({ length: size * size * 4 }, (_, i) => [r, g, b, a][i & 3])
});
const paints = [
  [200, 0, 0],
  [0, 200, 0],
  [0, 0, 200],
  [90, 90, 90],
  [250, 250, 250]
];
/** Five layers over a map of 8 x 8 texels, one page of which holds the first four; the west half is layer 0. */
function parts() {
  const pages = [0, 1].map(() => new Uint8Array(8 * 8 * 4));
  for (let i = 0; i < 64; i++) {
    if (i % 8 < 4) pages[0][i * 4] = 255;
    else pages[1][i * 4] = 255;
  }
  return {
    colors: w.createTextureArray3D(paints.map(paint => solid(...paint))),
    surfaces: w.createTextureArray3D(
      paints.map(() => solid(128, 128, 200, 255)),
      { colorSpace: 'linear' }
    ),
    weights: { width: 8, height: 8, pages },
    layers: paints.map(() => ({ size: 2 }))
  };
}
function stage(material) {
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 100 }),
    field = w.createHeightField3D({ columns: 9, rows: 9, width: 16, depth: 16, sample: () => 0 }),
    terrain = w.createTerrain3D(field, material, { chunkCells: 8, levels: 1 });
  camera.setPosition(0, 6, 10).lookAt(0, 0, 0);
  scene.addChild(terrain);
  scene.addChild(w.createDirectionalLight3D({ intensity: 1 }));
  scene.time = 0;
  return { scene, camera, terrain };
}
/** Where the settings of the ground are bound, which no other draw of these scenes has. */
const PARAMS = 15;
async function open(t) {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  const frame = (scene, camera, target) => {
    recording.take();
    renderer.render(scene, camera, target);
    const seen = recording.take();
    // Without those that make smaller levels of a picture.
    return { ...seen, draws: seen.draws.filter(draw => draw.pipeline.code.includes('groundWeights')) };
  };
  return { recording, renderer, frame };
}
test('WebGPU binds the three arrays and the settings, and reports the ground', async t => {
  const { recording, renderer, frame } = await open(t),
    input = parts(),
    material = w.createTerrainLayersMaterial3D(input),
    { scene, camera } = stage(material);
  const [draw] = frame(scene, camera).draws;
  assert.deepEqual(renderer.info.features, { terrainLayers: 'active' });
  assert.deepEqual(
    [16, 17, 18].map(binding => recording.bound(draw, 1, binding).texture.depthOrArrayLayers),
    [5, 5, 2]
  );
  assert.equal(recording.bound(draw, 1, 16).texture.format, 'rgba8unorm-srgb');
  assert.equal(recording.bound(draw, 1, 17).texture.format, 'rgba8unorm');
  const params = new Float32Array(recording.bound(draw, 1, PARAMS).data);
  assert.equal(params[0], 5);
  assert.deepEqual([...params.slice(8, 12)], [8, 8, 0, 1]);
  assert.equal(params[16], 0.5);
  // Levels are chosen in the shader, and half a texel of them kept from the border, where the sampler would repeat.
  assert.match(draw.pipeline.code, /textureSampleLevel\(groundWeights, extensionSampler, at, 0, level\)/);
  assert.match(draw.pipeline.code, /clamp\(across \* inside \+ 0\.5 \/ map\.xy, clear, 1\.0 - clear\)/);
});

test('weather, settings and one page of weights change without a pipeline or a picture made again', async t => {
  const { recording, renderer, frame } = await open(t),
    input = parts(),
    weights = w.createTextureArray3D(
      input.weights.pages.map(data => ({ width: 8, height: 8, data })),
      { colorSpace: 'linear', mipmaps: false }
    ),
    material = w.createTerrainLayersMaterial3D({ ...input, weights }),
    { scene, camera } = stage(material);
  const buffer = recording.bound(frame(scene, camera).draws[0], 1, PARAMS);
  const quiet = () => {
    const seen = frame(scene, camera);
    assert.deepEqual([seen.pipelines.length, seen.textures.length, seen.buffers.length], [0, 0, 0]);
    return seen.writes.filter(write => write.buffer === buffer).length;
  };
  assert.equal(quiet(), 0);
  scene.weather = w.createWeather3D({ wetness: 1, snow: 0.5 });
  assert.equal(quiet(), 0);
  w.setTerrainLayers3D(material, { layers: input.layers, triplanar: false, breakRepetition: false, puddles: 0 });
  assert.equal(quiet(), 1);
  const now = new Float32Array(buffer.data);
  assert.deepEqual([now[1], now[2], now[11], now[15]], [10, 11, 0, 0]);
  assert.deepEqual([now[8], now[9]], [8, 8], 'the size of the weight map stays');
  weights.setLayer(1, solid(9, 9, 9, 9, 8));
  assert.equal(quiet(), 0);
  // Another terrain material and back again: both pipelines are kept.
  const plain = w.createStandardMaterial3D({});
  const { terrain } = { terrain: scene.children[0] };
  terrain.material = plain;
  frame(scene, camera);
  assert.deepEqual(renderer.info.features, {});
  terrain.material = material;
  assert.equal(quiet(), 0);
  assert.deepEqual(renderer.info.features, { terrainLayers: 'active' });
});

test('any number of layers shares one pipeline, and ground made ahead is ready when it is shown', async t => {
  const { recording, renderer, frame } = await open(t),
    input = parts(),
    { scene, camera, terrain } = stage(w.createTerrainLayersMaterial3D(input));
  assert.equal(await renderer.preparePipelines(scene, camera), true);
  // Smaller levels of the pictures are made by pipelines of their own, with the first upload.
  const made = list => list.pipelines.filter(pipeline => pipeline.code.includes('groundWeights')).length;
  assert.equal(made(recording.take()), 1);
  assert.equal(made(frame(scene, camera)), 0);
  terrain.material = w.createTerrainLayersMaterial3D({
    ...input,
    layers: input.layers.slice(0, 2),
    surfaces: undefined
  });
  assert.equal(made(frame(scene, camera)), 0);
});

test('a target, a lost device and disposal leave nothing behind', async t => {
  const { recording, renderer, frame } = await open(t),
    input = parts(),
    { scene, camera, terrain } = stage(w.createTerrainLayersMaterial3D(input)),
    target = new w.RenderTarget3D(16, 16, {});
  frame(scene, camera, target);
  frame(scene, camera);
  const held = recording.live.size;
  for (let i = 0; i < 3; i++) {
    const next = w.createTerrainLayersMaterial3D(input),
      last = terrain.material;
    terrain.material = next;
    // The weights and the small picture are the tile's own; the arrays of the layers are everybody's.
    for (const texture of [last.map, last.extension.textures.groundWeights]) texture.dispose();
    last.dispose();
    frame(scene, camera);
    frame(scene, camera);
  }
  assert.equal(recording.live.size, held);
  const next = recordingDevice(t);
  recording.lose();
  await Promise.resolve();
  await renderer.restoreDevice(next.device);
  renderer.render(scene, camera);
  const draw = next.draws.find(each => each.pipeline.code.includes('groundWeights'));
  assert.equal(next.bound(draw, 1, 16).texture.depthOrArrayLayers, 5);
  assert.equal(new Float32Array(next.bound(draw, 1, PARAMS).data)[0], 5);
});

test('a strict 7.6 consumer can still read every entry while new code can keep texture arrays', () => {
  const result = spawnSync(
    process.execPath,
    ['node_modules/typescript/bin/tsc', '--project', 'tests/types/world3d-disposal.json', '--pretty', 'false'],
    { cwd: new URL('../..', import.meta.url), encoding: 'utf8' }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test('only the last tile releases shared arrays, separately from its ordinary map', () => {
  const input = parts(),
    { scene, terrain: first } = stage(w.createTerrainLayersMaterial3D(input)),
    { terrain: last } = stage(w.createTerrainLayersMaterial3D(input));
  last.parent.removeChild(last);
  scene.addChild(last);
  const one = w.disposeSubtreeWithArrays3D(first);
  assert.deepEqual(one.textures, [first.material.map]);
  assert.deepEqual(one.textureArrays, [first.material.extension.textures.groundWeights]);
  assert.equal(input.colors.isDisposed, false);
  assert.equal(input.surfaces.isDisposed, false);
  const order = [last.material.map, input.colors, input.surfaces, last.material.extension.textures.groundWeights];
  const calls = [];
  for (const texture of order) texture.onDispose(() => calls.push(texture));
  const two = w.disposeSubtreeWithArrays3D(last);
  assert.deepEqual(calls, order);
  assert.deepEqual(two.textures, [last.material.map]);
  assert.equal(two.textureArrays.length, 3);
  for (const array of [input.colors, input.surfaces, last.material.extension.textures.groundWeights]) {
    assert.ok(two.textureArrays.includes(array));
    assert.equal(array.isDisposed, true);
  }
  const empty = w.disposeSubtree3D(scene);
  assert.deepEqual(w.disposeSubtreeWithArrays3D(scene), { ...empty, textureArrays: [] });
  assert.deepEqual(empty, { geometries: [], materials: [], textures: [], animations: [] });
});

test('the original disposal report keeps exactly four lists even when a tile owns arrays', () => {
  const input = parts(),
    { terrain } = stage(w.createTerrainLayersMaterial3D(input));
  const result = w.disposeSubtree3D(terrain);
  assert.deepEqual(Object.keys(result), ['geometries', 'materials', 'textures', 'animations']);
  assert.deepEqual(result.textures, [terrain.material.map]);
  assert.ok(input.colors.isDisposed && input.surfaces.isDisposed);
});

test('disposing of a tile spares the layers it shares when they are kept', () => {
  const input = parts(),
    { terrain } = stage(w.createTerrainLayersMaterial3D(input)),
    { map, extension } = terrain.material;
  const result = w.disposeSubtree3D(terrain, { keep: [input.colors, input.surfaces] });
  assert.deepEqual(result.textures, [map]);
  assert.equal('textureArrays' in result, false);
  assert.deepEqual(
    [map, extension.textures.groundWeights, input.colors, input.surfaces].map(texture => texture.isDisposed),
    [true, true, false, false]
  );
});

test('the detailed report lists just the released arrays and accepts an explicit keep list', () => {
  const input = parts(),
    { scene, terrain } = stage(w.createTerrainLayersMaterial3D(input)),
    { map, extension } = terrain.material;
  const result = w.disposeSubtreeWithArrays3D(terrain, { keep: [input.colors, input.surfaces], detach: false });
  assert.equal(terrain.parent, scene);
  assert.deepEqual(result.textures, [map]);
  assert.deepEqual(result.textureArrays, [extension.textures.groundWeights]);
  assert.deepEqual(
    [map, extension.textures.groundWeights, input.colors, input.surfaces].map(texture => texture.isDisposed),
    [true, true, false, false]
  );
});

test('WebGL2 draws the colours of the layers as one picture and says the layers are missing', t => {
  const recording = recordingGL(),
    renderer = webgl2.createWebGL2Renderer3D({ canvas: recording.canvas }),
    material = w.createTerrainLayersMaterial3D(parts()),
    { scene, camera } = stage(material);
  t.after(() => renderer.dispose());
  renderer.render(scene, camera);
  assert.deepEqual(renderer.info.features, { terrainLayers: 'unavailable' });
  assert.equal(recording.take().draws.length, 1);
  const { width, height, data } = material.map.source;
  assert.deepEqual([width, height, material.map.wrapS], [8, 8, 'clamp']);
  assert.deepEqual([...data.subarray(0, 4)], [200, 0, 0, 255]);
  assert.deepEqual([...data.subarray(28, 32)], [250, 250, 250, 255]);
});

test('the stand-in is one average colour under an area, the picture given, or nothing that cannot be read', () => {
  const input = parts(),
    area = { x: 0, z: 0, width: 16, depth: 16 },
    { map } = w.createTerrainLayersMaterial3D({ ...input, area });
  assert.equal(map.source.width, 1);
  // Half of 200 and 250 in red and half of 250 in the others, averaged as light.
  const [r, g, b] = map.source.data;
  assert.ok(r > 224 && r < 230 && g > 180 && g < 187 && g === b, [r, g, b].join());
  const own = new w.Texture3D(solid(1, 2, 3));
  assert.equal(w.createTerrainLayersMaterial3D({ ...input, map: own }).map, own);
  const images = w.createTextureArray3D(paints.map(() => ({ width: 4, height: 4 })));
  assert.equal(w.createTerrainLayersMaterial3D({ ...input, colors: images }).map, undefined);
});

test('channels past the last layer count for nothing, and unpainted ground is the first layer', async t => {
  const { frame } = await open(t),
    input = parts(),
    // As a painted picture comes: three layers, and an alpha of 255 that names none. One texel holds nothing at all.
    painted = solid(0, 255, 0, 255, 8);
  painted.data.fill(0, 0, 4);
  const material = w.createTerrainLayersMaterial3D({
      ...input,
      weights: { width: 8, height: 8, pages: [painted.data] },
      layers: input.layers.slice(0, 3)
    }),
    { scene, camera } = stage(material);
  assert.deepEqual([...material.map.source.data.subarray(0, 8)], [200, 0, 0, 255, 0, 200, 0, 255]);
  const { code } = frame(scene, camera).draws[0].pipeline;
  for (const [page, channels] of ['0.5, 1.5, 2.5, 3.5', '4.5, 5.5, 6.5, 7.5'].entries())
    assert.ok(code.includes(`at, ${page}, level) * step(vec4f(${channels}), vec4f(options.x))`), 'page ' + page);
});

test('where two projections meet the higher one covers the other', async t => {
  const { frame } = await open(t),
    { scene, camera } = stage(w.createTerrainLayersMaterial3D(parts())),
    { code } = frame(scene, camera).draws[0].pipeline;
  for (const [axis, name] of [
    ['y', 'above'],
    ['x', 'alongX'],
    ['z', 'alongZ']
  ])
    assert.ok(code.includes(`score.${axis} = sides.${axis} * (${name}.a + 0.2);`), axis);
  // The bumps follow the same shares, or they would belong to stones that are covered.
  assert.match(code, /\(\*copies\)\.sides = cover;/);
  assert.match(code, /let sides = copies\.sides;/);
});

test('frames gathered into one picture read finer levels of the ground', async t => {
  const { frame } = await open(t),
    { scene, camera } = stage(w.createTerrainLayersMaterial3D(parts())),
    { code } = frame(scene, camera).draws[0].pipeline;
  assert.match(code, /let finer = exp2\(mipBias\(\)\);/);
  for (const at of ['x', 'y']) assert.ok(code.includes(`let p${at} = dp${at} * vec3f(finer, -finer, finer);`), at);
});

test('settings past what the shader can count with are refused with their range', () => {
  const input = parts(),
    layers = change => ({ ...input, layers: input.layers.map(layer => ({ ...layer, ...change })) }),
    material = w.createTerrainLayersMaterial3D(input),
    before = material.extension.uniforms.slice();
  for (const [text, settings] of [
    [/layer size is from 0.01 to 100000, not 1e-300/, layers({ size: 1e-300 })],
    [/layer size is from/, layers({ size: 1e30 })],
    [/layer normalScale is from 0 to 16, not 1e\+30/, layers({ normalScale: 1e30 })],
    [/layer normalScale is from/, layers({ normalScale: -2 })],
    [/layer roughness is from 0 to 16/, layers({ roughness: 1e300 })],
    [/area.width is from/, { ...input, area: { x: 0, z: 0, width: 1e-300, depth: 1 } }],
    [/area.x is from/, { ...input, area: { x: 1e300, z: 0, width: 1, depth: 1 } }]
  ]) {
    refuses(text, () => w.createTerrainLayersMaterial3D(settings));
    refuses(text, () => w.setTerrainLayers3D(material, settings));
  }
  assert.deepEqual(material.extension.uniforms, before);
  const field = w.createHeightField3D({ columns: 3, rows: 3, width: 4, depth: 4, sample: () => 0 });
  refuses(/patches.size is from/, () =>
    w.createTerrainWeights3D(field, [{}, { patches: { size: 1e-300, amount: 0.5 } }])
  );
});

test('what would only look wrong is refused in words', () => {
  const input = parts(),
    make = more => () => w.createTerrainLayersMaterial3D({ ...input, ...more }),
    array = (count, options) =>
      w.createTextureArray3D(
        Array.from({ length: count }, () => solid(0, 0, 0)),
        options
      );
  refuses(/colors is a texture array/, make({ colors: new w.Texture3D(solid(0, 0, 0)) }));
  refuses(/colors needs 5 layers for this ground, not 2/, make({ colors: array(2) }));
  refuses(
    /colors must be made with colorSpace 'srgb', not 'linear'/,
    make({ colors: array(5, { colorSpace: 'linear' }) })
  );
  refuses(/surfaces must be made with colorSpace 'linear', not 'srgb'/, make({ surfaces: array(5) }));
  refuses(/colors must be made without flipY/, make({ colors: array(5, { flipY: true }) }));
  refuses(/weights needs 2 layers/, make({ weights: array(1, { colorSpace: 'linear' }) }));
  refuses(
    /weights needs 2 pages for 5 layers/,
    make({ weights: { width: 8, height: 8, pages: [new Uint8Array(256)] } })
  );
  refuses(/weights needs 2 pages/, make({ weights: undefined }));
  refuses(/takes 1 to 16 layers/, make({ layers: [] }));
  refuses(/takes 1 to 16 layers/, make({ layers: undefined }));
  refuses(/layer size/, make({ layers: input.layers.map(() => ({ size: 0 })) }));
  refuses(/layer heightBlend is from 0 to 1/, make({ layers: input.layers.map(() => ({ size: 1, heightBlend: 2 })) }));
  refuses(/triplanar.end lies above triplanar.start/, make({ triplanar: { start: 0.5, end: 0.4 } }));
  refuses(/puddles is from 0 to 1/, make({ puddles: 3 }));
  const map = new w.Texture3D(solid(0, 0, 0));
  map.repeat[0] = 8;
  refuses(/map lies over the whole ground once/, make({ map }));
  refuses(/that createTerrainLayersMaterial3D made/, () => w.setTerrainLayers3D(w.createStandardMaterial3D({}), input));
  // Fewer bumps than colours, found when more layers are asked for later.
  const few = make({ surfaces: array(2, { colorSpace: 'linear' }), layers: input.layers.slice(0, 2) })();
  refuses(/surfaces needs 5 layers/, () => w.setTerrainLayers3D(few, input));
  const made = make({})(),
    before = made.extension.uniforms.slice();
  refuses(/colors needs 6 layers/, () => w.setTerrainLayers3D(made, { layers: [...input.layers, { size: 1 }] }));
  assert.deepEqual(made.extension.uniforms, before, 'a refused change leaves the ground as it was');
});
