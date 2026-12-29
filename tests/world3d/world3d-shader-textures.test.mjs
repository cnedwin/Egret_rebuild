// SPDX-License-Identifier: Apache-2.0
// The textures of a custom shader and texture arrays, through the public entries, on stand-in devices that keep what
// they are asked: what each renderer declares, binds, uploads, replaces and releases. Pixels need a real browser.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import { recordCalls, recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

const refused = (code, pattern) => error => error.code === code && pattern.test(error.message);
/** Pixels of one value, so that an upload can be told by its first byte. */
const pixels = (value, size = 4, height = size) => ({
  width: size,
  height,
  data: new Uint8Array(size * height * 4).fill(value)
});
const blocks = (value, size = 8, format = 'bc1') => {
  const levels = [];
  for (let edge = size; edge >= 1; edge >>= 1)
    levels.push(new Uint8Array(Math.max(1, edge / 4) ** 2 * (format === 'bc1' ? 8 : 16)).fill(value));
  return { format, width: size, height: size, levels };
};
const plain = value => new w.Texture3D(pixels(value), { mipmaps: false });

/** A lit box that casts a shadow, drawn by a shader with these textures. */
function boxScene(textures, { key = 'own', cut = true } = {}) {
  const scene = new w.Scene3D(),
    camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }),
    sun = w.createDirectionalLight3D({ intensity: 1, castShadow: true }),
    material = w.createStandardMaterial3D({});
  camera.setPosition(0, 0, 5);
  camera.lookAt(0, 0, 0);
  sun.setPosition(1, 3, 2);
  sun.lookAt(0, 0, 0);
  material.shader = w.createCustomShader3D({
    key,
    wgsl:
      'fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f { ' +
      (cut ? 'if (uv.x > 2.0) { discard; } ' : '') +
      'return color; }',
    glsl:
      'vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) { ' +
      (cut ? 'if (uv.x > 2.0) discard; ' : '') +
      'return color; }',
    textures
  });
  const mesh = new w.Mesh3D(w.createBoxGeometry3D(), material);
  mesh.castShadow = true;
  scene.addChild(mesh);
  scene.addChild(sun);
  return { scene, camera, material, mesh };
}
async function onWebGPU(t, options) {
  const recording = recordingDevice(t, options),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  return { recording, renderer };
}
function onWebGL2(t) {
  const given = recordingGL();
  const watched = recordCalls(given),
    renderer = webgl2.createWebGL2Renderer3D({ canvas: given.canvas });
  t.after(() => renderer.dispose());
  return { watched, renderer };
}

test('a custom shader takes up to four textures, flat or arrays, and refuses anything else', () => {
  const make = textures => w.createCustomShader3D({ key: 'k', glsl: 'x', textures });
  const four = [plain(1), plain(2), w.createTextureArray3D([pixels(3)]), plain(4)],
    shader = make(four);
  assert.deepEqual([...shader.textures], four);
  // The list is the shader's own: its entries may be replaced, its length may not.
  four[0] = plain(9);
  assert.notEqual(shader.textures[0], four[0]);
  shader.textures[0] = four[0];
  assert.throws(() => shader.textures.push(plain(5)), TypeError);
  assert.equal(make([]).textures, undefined);
  assert.throws(() => make([...four, plain(5)]), refused('WORLD3D_BUDGET', /at most 4 textures, not 5/));
  assert.throws(() => make([{}]), refused('WORLD3D_INPUT_INVALID', /must be Texture3D or TextureArray3D/));
  assert.throws(() => make(plain(1)), refused('WORLD3D_INPUT_INVALID', /must be Texture3D/));
});

test('WebGPU binds the textures of a custom shader in the color pass and in the shadow it cuts', async t => {
  const { recording, renderer } = await onWebGPU(t),
    first = new w.Texture3D(pixels(1), { wrapS: 'clamp', wrapT: 'clamp', mipmaps: false }),
    layers = w.createTextureArray3D([pixels(2), pixels(3)], { mipmaps: false }),
    { scene, camera, material } = boxScene([first, layers]);
  renderer.render(scene, camera);
  // The pipeline of a shadow that runs the hook is made in the background.
  await new Promise(resolve => setTimeout(resolve, 5));
  recording.take();
  renderer.render(scene, camera);
  const { draws } = recording.take(),
    own = draws.filter(draw => draw.pipeline.code.includes('customTexture0'));
  assert.ok(own.some(draw => draw.pass.colors.length === 0) && own.some(draw => draw.pass.colors.length === 1));
  for (const draw of own) {
    assert.deepEqual(recording.bindings(draw, 1).slice(-3), [18, 19, 21]);
    const [flat, array] = [19, 18].map(binding => recording.bound(draw, 1, binding));
    assert.equal(flat.texture.depthOrArrayLayers, 1);
    assert.equal(array.texture.depthOrArrayLayers, 2);
    assert.equal(array.dimension, '2d-array');
    const kinds = draw.pipeline.descriptor.layout.bindGroupLayouts[1].entries.slice(-3, -1);
    assert.deepEqual(
      kinds.map(entry => entry.texture.viewDimension),
      ['2d-array', undefined]
    );
    // One sampler for all, that of the first.
    assert.equal(recording.bound(draw, 1, 21).descriptor.addressModeU, 'clamp-to-edge');
  }
  // Nothing changed, so nothing is made again; another texture is bound with the next frame.
  renderer.render(scene, camera);
  assert.equal(recording.take().bindGroups.length, 0);
  material.shader.textures[0] = plain(7);
  renderer.render(scene, camera);
  const after = recording.take();
  assert.ok(after.writes.some(write => write.texture && write.bytes[0] === 7));
  const drawn = after.draws.find(
    draw => draw.pipeline.code.includes('customTexture0') && draw.pass.colors.length === 1
  );
  assert.equal(recording.bound(drawn, 1, 19).texture, after.textures.at(-1));
  assert.equal(after.pipelines.length, 0);
});

test('WebGL2 declares the textures of a custom shader in both stages and binds them to units of their own', t => {
  const { watched, renderer } = onWebGL2(t),
    { scene, camera, material } = boxScene([
      plain(1),
      w.createTextureArray3D([pixels(2), pixels(3)], { mipmaps: false })
    ]);
  const { gl } = watched;
  renderer.render(scene, camera);
  const calls = watched.take(),
    sources = calls.filter(([name]) => name === 'shaderSource').map(([, , text]) => text),
    own = sources.filter(text => text.includes('customTexture0'));
  assert.ok(own.length > 0);
  for (const text of own) {
    assert.match(text, /uniform highp sampler2D customTexture0;/);
    assert.match(text, /uniform highp sampler2DArray customTexture1;/);
    assert.match(text, /#define CUSTOM_TEXTURES/);
  }
  // Which unit a texture is bound to is said by the call before.
  const boundAt = list =>
    list.flatMap(([name, target, texture], at) =>
      name === 'bindTexture' && texture && list[at - 1]?.[0] === 'activeTexture'
        ? [[list[at - 1][1] - gl.TEXTURE0, target]]
        : []
    );
  assert.ok(boundAt(calls).some(([unit, target]) => unit === 14 && target === gl.TEXTURE_2D));
  assert.ok(boundAt(calls).some(([unit, target]) => unit === 15 && target === gl.TEXTURE_2D_ARRAY));
  // A disposed texture reads white: it is not uploaded a second time.
  const uploads = name => watched.take().filter(call => call[0] === name).length;
  material.shader.textures[1].dispose();
  renderer.render(scene, camera);
  assert.equal(uploads('texStorage3D'), 0);
  renderer.render(scene, camera);
  assert.equal(uploads('texImage3D'), 0);
});

test('the layers of an array are of one size and one format, and an error names the one that is not', () => {
  const make = (layers, options) => w.createTextureArray3D(layers, options);
  assert.throws(() => make([]), refused('WORLD3D_INPUT_INVALID', /one or more layers/));
  assert.throws(() => make(pixels(1)), refused('WORLD3D_INPUT_INVALID', /one or more layers/));
  assert.throws(
    () => make([pixels(1), pixels(2, 8)]),
    refused('WORLD3D_INPUT_INVALID', /layer 1 is 8x8, but every layer must be 4x4/)
  );
  assert.throws(
    () => make([blocks(1), pixels(2, 8)]),
    refused('WORLD3D_INPUT_INVALID', /layer 1: compressed and plain/)
  );
  assert.throws(
    () => make([blocks(1), blocks(2, 8, 'bc7')]),
    refused('WORLD3D_INPUT_INVALID', /layer 1 must have the format .* bc1, 4/)
  );
  assert.throws(() => make(Array(257).fill(pixels(1))), refused('WORLD3D_BUDGET', /texture array layers/));
  const array = make([pixels(1), pixels(2)]);
  assert.deepEqual([array.width, array.height, array.layerCount], [4, 4, 2]);
  // Two layers of 4x4, 2x2 and 1x1 pixels of four bytes.
  assert.equal(array.byteLength, 2 * 4 * (16 + 4 + 1));
  assert.equal(make([blocks(1)]).byteLength, 32 + 8 + 8 + 8);
  assert.throws(() => array.setLayer(2, pixels(3)), refused('WORLD3D_INPUT_INVALID', /layer 2: layers are 0 to 1/));
  assert.throws(() => array.setLayer(0, pixels(3, 2)), refused('WORLD3D_INPUT_INVALID', /layer 0 is 2x2/));
  assert.equal(array.revision, 0);
  array.setLayer(1, pixels(3));
  assert.deepEqual([array.revision, array.layerVersion(0), array.layerVersion(1), array.version], [1, 1, 2, 1]);
  array.dispose();
  assert.throws(
    () => array.setLayer(1, pixels(3)),
    error => error.code === 'WORLD3D_DISPOSED'
  );
});

test('WebGPU uploads an array once, then only the layer that was replaced, and gives its memory back', async t => {
  const { recording, renderer } = await onWebGPU(t, { features: ['texture-compression-bc'] }),
    array = w.createTextureArray3D([pixels(1), pixels(2), pixels(3)], { colorSpace: 'srgb' }),
    packed = w.createTextureArray3D([blocks(4), blocks(5)], { colorSpace: 'linear' }),
    { scene, camera } = boxScene([array, packed], { cut: false });
  const layersOf = list =>
    list
      .filter(write => [2, 3].includes(write.texture?.depthOrArrayLayers))
      .map(write => [write.layer, write.mipLevel, write.bytes[0]]);
  renderer.render(scene, camera);
  const first = recording.take();
  const [made, madePacked] = first.textures.filter(texture => [2, 3].includes(texture.depthOrArrayLayers));
  assert.deepEqual([made.format, made.mipLevelCount, made.depthOrArrayLayers], ['rgba8unorm-srgb', 3, 3]);
  assert.deepEqual([madePacked.format, madePacked.mipLevelCount], ['bc1-rgba-unorm', 4]);
  assert.deepEqual(layersOf(first.writes), [
    [0, 0, 1],
    [1, 0, 2],
    [2, 0, 3],
    ...[0, 1].flatMap(layer => [0, 1, 2, 3].map(level => [layer, level, 4 + layer]))
  ]);
  // The levels of plain pixels are drawn from one another, layer by layer.
  const levels = list =>
    list
      .filter(pass => pass.colors[0]?.view.texture === made)
      .map(({ colors: [{ view }] }) => [view.baseArrayLayer, view.baseMipLevel]);
  assert.deepEqual(
    levels(first.passes),
    [0, 1, 2].flatMap(layer => [
      [layer, 1],
      [layer, 2]
    ])
  );
  renderer.render(scene, camera);
  assert.deepEqual(layersOf(recording.take().writes), []);
  array.setLayer(1, pixels(8));
  packed.setLayer(0, blocks(9));
  renderer.render(scene, camera);
  const again = recording.take();
  assert.deepEqual(layersOf(again.writes), [[1, 0, 8], ...[0, 1, 2, 3].map(level => [0, level, 9])]);
  assert.deepEqual(levels(again.passes), [
    [1, 1],
    [1, 2]
  ]);
  assert.equal(again.textures.length, 0);
  // Changed as a whole, it is another texture and the old one goes.
  array.touch();
  renderer.render(scene, camera);
  assert.ok(!recording.live.has(made) && recording.take().textures.length === 1);
  const before = renderer.memory.usedBytes;
  array.dispose();
  assert.equal(before - renderer.memory.usedBytes, array.byteLength);
  packed.dispose();
  assert.equal(
    [...recording.live].filter(object => object.depthOrArrayLayers > 1 && object.format.startsWith('bc')).length,
    0
  );
});

test('WebGL2 uploads an array once, then only the layer that was replaced, and deletes it', t => {
  const { watched, renderer } = onWebGL2(t),
    array = w.createTextureArray3D([pixels(1), pixels(2), pixels(3)], { colorSpace: 'srgb', flipY: true }),
    packed = w.createTextureArray3D([blocks(4), blocks(5)], { colorSpace: 'linear' }),
    { scene, camera } = boxScene([array, packed], { cut: false });
  const { gl } = watched;
  const uploads = calls =>
    calls
      .filter(([name]) => /TexSubImage3D$|^texSubImage3D$/.test(name))
      .map(call => [call[5], call[2], call.at(-1)[0]]);
  renderer.render(scene, camera);
  const first = watched.take();
  assert.deepEqual(
    first.filter(([name]) => name === 'texStorage3D').map(call => call.slice(2)),
    [
      [3, gl.SRGB8_ALPHA8, 4, 4, 3],
      [4, 0x83f1, 8, 8, 2]
    ]
  );
  assert.deepEqual(uploads(first), [
    [0, 0, 1],
    [1, 0, 2],
    [2, 0, 3],
    ...[0, 1].flatMap(layer => [0, 1, 2, 3].map(level => [layer, level, 4 + layer]))
  ]);
  renderer.render(scene, camera);
  const quiet = watched.take();
  assert.deepEqual(uploads(quiet), []);
  assert.ok(!quiet.some(([name]) => name === 'generateMipmap'));
  // WebGL2 turns nothing over on its way into a layer, so the rows are: here one of ones and three of zeros.
  const top = pixels(0);
  top.data.fill(1, 0, 16);
  array.setLayer(1, top);
  renderer.render(scene, camera);
  const [[, , , , , layer, , , , , , rows]] = watched.take().filter(([name]) => name === 'texSubImage3D');
  assert.equal(layer, 1);
  assert.deepEqual([rows[0], rows[47], rows[48], rows[63]], [0, 0, 1, 1]);
  array.dispose();
  assert.equal(watched.take().filter(([name]) => name === 'deleteTexture').length, 1);
});

test('an array is made again on another WebGPU device', async t => {
  const { recording, renderer } = await onWebGPU(t),
    { scene, camera } = boxScene([w.createTextureArray3D([pixels(1), pixels(2)])]);
  renderer.render(scene, camera);
  recording.take();
  const next = recordingDevice(t);
  recording.lose();
  await Promise.resolve();
  await renderer.restoreDevice(next.device);
  renderer.render(scene, camera);
  assert.deepEqual(
    next.writes.filter(write => write.texture?.depthOrArrayLayers === 2).map(write => write.bytes[0]),
    [1, 2]
  );
  assert.equal(recording.take().writes.length, 0);
});
