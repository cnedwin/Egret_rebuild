// SPDX-License-Identifier: Apache-2.0
// Streamed textures through the public entries on recording devices: what is read and uploaded as the picture asks for
// it, how the budget and the limits of a frame hold, how levels ease in, and what happens when a read fails, a
// texture is disposed of or the device cannot draw the format.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  StreamedTexture3D,
  createPerspectiveCamera3D,
  createPlaneGeometry3D,
  createStreamedTexture3D,
  createUnlitMaterial3D,
  serializeScene3D
} from '@egret/engine/world3d';
import { createWebGL2Renderer3D, loadStreamedTexture3D } from '@egret/engine/webgl2/world3d';
import { createWebGPURenderer3D } from '@egret/engine/webgpu/world3d';
import { recordingGL, recordingGPU } from '../fixtures/world3d-recording.mjs';
import { writeKtx2 } from '../../tools/lib/textures3d.mjs';

const KiB = 1024;
/** A KTX2 file with every level down to 1 x 1. Level n holds the byte n + 1, and each row of blocks its number. */
function fileOf(width, height = width, format = 'bc7') {
  const levels = [];
  for (let level = 0; Math.max(width, height) >> level > 0; level++) {
    const blocks = size => Math.ceil(Math.max(1, size >> level) / 4);
    const data = new Uint8Array(blocks(width) * blocks(height) * 16).fill(level + 1);
    for (let row = 0; row < blocks(height); row++) data[row * blocks(width) * 16 + 1] = row;
    levels.push(data);
  }
  return writeKtx2(format, width, height, levels);
}
/** A reader of `file` that notes its reads and can be held back or made to fail. */
function readerOf(file) {
  const read = async (offset, length, signal) => {
    read.calls.push({ offset, length, signal });
    if (read.gate && read.calls.length > 1) await read.gate;
    if (read.fail && read.calls.length > 1) throw new Error('the line is down');
    return file.slice(offset, offset + length);
  };
  read.calls = [];
  return read;
}
const chain = (edge, first = 0) => {
  let bytes = 0;
  for (let size = edge >> first; ; size >>= 1) {
    bytes += Math.ceil(Math.max(size, 1) / 4) ** 2 * 16;
    if (size <= 1) return bytes;
  }
};
const turn = () => new Promise(resolve => setImmediate(resolve));

async function webgpu(t, { compressed = true } = {}) {
  const gpu = recordingGPU(t);
  if (!compressed) gpu.device.features.delete('texture-compression-bc');
  const copies = [],
    { createCommandEncoder } = gpu.device;
  gpu.device.createCommandEncoder = (...given) => {
    const encoder = createCommandEncoder(...given);
    encoder.copyTextureToTexture = (from, to, size) => copies.push({ from, to, size });
    return encoder;
  };
  // Where each slice of blocks goes, and the row of the file it begins with.
  const slices = [],
    { writeTexture } = gpu.device.queue;
  gpu.device.queue.writeTexture = (to, data, layout, size) => {
    if (to.texture.format.startsWith('bc'))
      slices.push([to.origin[1] / 4, new Uint8Array(data)[(layout.offset ?? 0) + 1]]);
    writeTexture(to, data, layout, size);
  };
  const renderer = await createWebGPURenderer3D({ canvas: gpu.canvas, device: gpu.device, antialias: false });
  renderer.textureStreaming.uploadMsPerFrame = 1000;
  renderer.textureStreaming.fadeSeconds = 0;
  return { renderer, gpu, copies, slices, info: renderer.info.textureStreaming };
}
/** A wall of 10 x 10 units facing the camera, which stands `away` in front of it; the picture is 32 pixels tall. */
function wall(textures, away) {
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ fov: 90, aspect: 2, near: 0.01, far: 5000 }),
    geometry = createPlaneGeometry3D({ width: 10, height: 10 }),
    meshes = textures.map(map => {
      const mesh = new Mesh3D(geometry, createUnlitMaterial3D({ map }));
      scene.addChild(mesh);
      return mesh;
    });
  camera.setPosition(0, 0, away);
  return { scene, camera, meshes };
}
/** Draws until streaming rests, handing each frame to `each`. */
async function settle(renderer, scene, camera, each = () => {}) {
  const { textureStreaming: info } = renderer.info;
  for (let quiet = 0, frame = 0; quiet < 30; frame++) {
    assert.ok(frame < 3000, 'streaming comes to rest');
    renderer.render(scene, camera);
    each(info);
    await turn();
    quiet = info.waiting || info.loading ? 0 : quiet + 1;
  }
}

test('ST01 opening reads the start of the file and keeps the small levels', async () => {
  const read = readerOf(fileOf(1024)),
    texture = await createStreamedTexture3D(read, { name: 'wall' });
  assert.ok(texture instanceof StreamedTexture3D);
  assert.equal(read.calls.length, 1);
  assert.deepEqual(
    [texture.width, texture.height, texture.format, texture.levelCount, texture.tailLevel],
    [1024, 1024, 'bc7', 11, 3]
  );
  assert.deepEqual([texture.source.width, texture.source.levels.length], [128, 8]);
  assert.deepEqual([texture.source.levels[0][0], texture.source.levels[7][0]], [4, 11]);
  assert.equal(texture.chainBytes(0), chain(1024));
  const levels = await texture.readLevels(1, 3, new AbortController().signal);
  assert.deepEqual(
    levels.map(level => [level.length, level[0]]),
    [
      [512 * 512, 2],
      [256 * 256, 3]
    ]
  );
  // Levels lie side by side, so one read brings both.
  assert.equal(read.calls.length, 2);
  assert.throws(() => texture.setSource(texture.source), /its pixels come from its file/);
  const { scene } = wall([texture], 5);
  // A saved scene would hold the small levels only, so the texture is left out unless it is given a key.
  assert.equal(serializeScene3D(scene).textures.length, 0);
  assert.equal(serializeScene3D(scene, { textureKey: () => 'wall' }).textures[0].key, 'wall');
});

test('ST02 a file that cannot be streamed is refused with its reason', async () => {
  const open = (file, options) => createStreamedTexture3D(readerOf(file), options),
    changed = (at, value) => {
      const file = fileOf(256);
      new DataView(file.buffer).setUint32(at, value, true);
      return file;
    };
  for (const [file, reason] of [
    [new Uint8Array(200), /not a KTX2 file/],
    [changed(44, 2), /supercompressed/],
    [changed(12, 0), /block-compressed/],
    [changed(12, 37), /block-compressed/],
    [changed(36, 6), /one 2D picture/],
    [changed(88, 5), /level 0 has the wrong size/],
    [fileOf(2044), /powers of two/]
  ])
    await assert.rejects(open(file), error => error.code === 'WORLD3D_INPUT_INVALID' && reason.test(error.message));
  await assert.rejects(open(fileOf(256), { flipY: true }), /flipped/);
  await assert.rejects(open(fileOf(256), { tailEdge: 2 }), /tailEdge/);
  await assert.rejects(open(fileOf(256), { supports: () => false }), { code: 'WORLD3D_RESOURCE_FAILED' });
  const short = fileOf(1024),
    texture = await open(short.slice(0, short.length - 10));
  await assert.rejects(texture.readLevels(0, 1, new AbortController().signal), /bytes were asked for/);
});

test('ST03 a near wall sharpens two levels at a time, uploading only what is new', async t => {
  const { renderer, gpu, copies, slices, info } = await webgpu(t),
    read = readerOf(fileOf(1024)),
    texture = await createStreamedTexture3D(read),
    { scene, camera } = wall([texture], 0.05);
  renderer.textureStreaming.uploadBytesPerFrame = 128 * KiB;
  // The first draw puts the small levels on the device, and the next one asks for more.
  renderer.render(scene, camera);
  assert.equal(info.loading, 0);
  renderer.render(scene, camera);
  assert.equal(info.textures, 1);
  assert.equal(info.residentBytes, chain(1024, 3));
  assert.equal(info.pendingBytes, chain(1024, 1));
  gpu.take();
  let most = 0;
  await settle(renderer, scene, camera, ({ frameUploadBytes }) => (most = Math.max(most, frameUploadBytes)));
  const { uploads, textures, refusals } = gpu.take(),
    written = uploads.filter(upload => upload.texture?.format === 'bc7-rgba-unorm');
  assert.deepEqual(refusals, []);
  assert.deepEqual(
    textures.map(made => [made.width, made.levels]),
    [
      [512, 10],
      [1024, 11]
    ]
  );
  assert.equal(info.residentBytes, chain(1024));
  assert.equal(info.pendingBytes, 0);
  assert.ok(most <= 128 * KiB, 'a frame uploaded ' + most);
  // Levels 0 to 2 are uploaded once each; every other level is copied on the device.
  assert.equal(
    written.reduce((sum, upload) => sum + upload.bytes, 0),
    chain(1024) - chain(1024, 3)
  );
  assert.equal(info.uploadedBytes, chain(1024) - chain(1024, 3));
  assert.deepEqual(
    copies.slice(0, 1).map(copy => [copy.from.mipLevel, copy.to.mipLevel]),
    [[0, 2]]
  );
  assert.equal(copies.length, 8 + 10);
  for (const { from, to } of copies)
    assert.equal(from.texture.width >> from.mipLevel, to.texture.width >> to.mipLevel, 'a level goes to its own size');
  assert.ok(slices.some(([row]) => row > 0));
  for (const [row, begins] of slices) assert.equal(begins, row % 256);
  assert.equal(read.calls.length, 3);
});

test('ST04 each doubling of the distance asks for one level less', async t => {
  const held = async (away, change = () => {}) => {
    const { renderer, info } = await webgpu(t),
      texture = await createStreamedTexture3D(readerOf(fileOf(1024)), { tailEdge: 16 }),
      { scene, camera, meshes } = wall([texture], away);
    change({ texture, mesh: meshes[0], renderer, scene });
    await settle(renderer, scene, camera);
    const level = Array.from({ length: 7 }, (_, first) => chain(1024, first)).indexOf(info.residentBytes);
    renderer.dispose();
    return level;
  };
  // 1024 texels lie on 10 units, and a unit covers 16 / away pixels: one texel to a pixel at 0.156.
  assert.deepEqual(
    [await held(0.15), await held(0.2), await held(0.4), await held(0.8), await held(1.6)],
    [0, 0, 1, 2, 3]
  );
  assert.equal(await held(100), 6);
  assert.equal(await held(0.8, ({ texture }) => texture.repeat.set([2, 2])), 3);
  assert.equal(await held(0.8, ({ texture }) => (texture.detailScale = 2)), 1);
  assert.equal(await held(0.8, ({ renderer }) => (renderer.textureStreaming.detailBias = 1)), 3);
  assert.equal(await held(0.8, ({ mesh }) => mesh.setScale(2, 2, 2)), 1);
  // The nearest instance counts, wherever it stands among the others.
  const crowd = async near =>
    held(0.8, ({ mesh, scene }) => {
      const many = new InstancedMesh3D(mesh.geometry, mesh.material, 3000);
      for (let i = 0; i < 3000; i++) many.setTransformAt(i, [0, 0, i === near ? 0 : -400]);
      scene.removeChild(mesh);
      scene.addChild(many);
    });
  assert.equal(await crowd(2900), 2);
});

test('ST05 the budget holds in every frame, and textures out of sight make room', async t => {
  const { renderer, info } = await webgpu(t),
    textures = [];
  for (let i = 0; i < 8; i++) textures.push(await createStreamedTexture3D(readerOf(fileOf(1024))));
  const budget = 3.3 * chain(1024),
    // The small levels of a texture that comes into sight are there at once, and room is made for them after.
    fresh = 6 * chain(1024, 3),
    held = ({ residentBytes, pendingBytes }) =>
      assert.ok(residentBytes + pendingBytes <= budget + fresh, 'over budget');
  renderer.textureStreaming.budgetBytes = budget;
  const { scene, camera, meshes } = wall(textures, 0.05);
  meshes.forEach((mesh, i) => (mesh.visible = i < 2));
  await settle(renderer, scene, camera, held);
  assert.equal(info.budgetBias, 0);
  assert.deepEqual([info.textures, info.residentBytes], [2, 2 * chain(1024)]);
  meshes.forEach((mesh, i) => (mesh.visible = i > 5));
  await settle(renderer, scene, camera, held);
  assert.equal(info.budgetBias, 0);
  assert.ok(info.residentBytes >= 2 * chain(1024));
  // All eight at once do not fit: every one is held back alike rather than some left out.
  meshes.forEach(mesh => (mesh.visible = true));
  await settle(renderer, scene, camera, held);
  assert.ok(info.budgetBias >= 1);
  assert.equal(info.waiting, 0);
  assert.ok(info.peakBytes <= budget + fresh);
  assert.ok(info.residentBytes <= budget, info.residentBytes + ' of ' + budget);
  // A smaller budget is met by giving levels back.
  renderer.textureStreaming.budgetBytes = 8 * chain(1024, 2);
  await settle(renderer, scene, camera);
  for (let i = 0; i < 60; i++) {
    renderer.render(scene, camera);
    await turn();
  }
  assert.ok(info.residentBytes <= 8 * chain(1024, 2));
});

test('ST06 WebGL2 fills each chain from the file and eases the new level in', async () => {
  const recorder = recordingGL(),
    { gl } = recorder,
    parts = [],
    clamps = [];
  gl.getExtension = () => ({ TEXTURE_MAX_ANISOTROPY_EXT: 1 });
  gl.fenceSync = () => ({});
  gl.clientWaitSync = () => gl.ALREADY_SIGNALED;
  gl.compressedTexSubImage2D = (_target, level, x, y, width, height, _format, data, offset, length) =>
    parts.push({ level, x, y, width, height, first: data[offset], row: data[offset + 1], length });
  gl.texParameterf = (_target, name, value) => name === gl.TEXTURE_MIN_LOD && clamps.push(value);
  const renderer = createWebGL2Renderer3D({ canvas: recorder.canvas, antialias: false });
  renderer.textureStreaming.uploadMsPerFrame = 1000;
  renderer.textureStreaming.fadeSeconds = 0.02;
  renderer.textureStreaming.uploadBytesPerFrame = 64 * KiB;
  const { scene, camera } = wall([await createStreamedTexture3D(readerOf(fileOf(512)))], 0.05);
  await settle(renderer, scene, camera);
  assert.equal(renderer.info.textureStreaming.residentBytes, chain(512));
  assert.equal(
    parts.reduce((sum, part) => sum + part.length, 0),
    chain(512)
  );
  // Every row of blocks of the largest level is written once, from the right place of its data.
  const base = parts.filter(part => part.level === 0);
  assert.equal(
    base.reduce((sum, part) => sum + part.height, 0),
    512
  );
  assert.ok(parts.every(part => part.first === part.level + 1 && part.x === 0 && part.row === part.y / 4));
  // Sampling starts at the level shown before and ends free.
  assert.ok(clamps[0] > 0 && clamps[0] <= 2, 'began at ' + clamps[0]);
  assert.equal(clamps.at(-1), -1000);
  for (let i = 1; i < clamps.length; i++) assert.ok(clamps[i] < clamps[i - 1]);
});

test('ST07 a failed read is counted, named and tried again, and the picture stays', async t => {
  const { renderer, info } = await webgpu(t),
    read = readerOf(fileOf(1024)),
    { scene, camera } = wall([await createStreamedTexture3D(read, { name: 'rock' })], 0.05);
  read.fail = true;
  for (let i = 0; i < 6; i++) {
    assert.equal(renderer.render(scene, camera), true);
    await turn();
  }
  assert.equal(info.failures, 1);
  assert.match(info.lastError, /rock: the line is down/);
  assert.equal(info.pendingBytes, 0);
  assert.equal(info.waiting, 1);
  assert.equal(read.calls.length, 2, 'no second try at once');
  read.fail = false;
  const { now } = performance;
  t.mock.method(performance, 'now', () => now.call(performance) + 5000);
  await settle(renderer, scene, camera);
  assert.equal(info.residentBytes, chain(1024));
});

test('ST08 disposing of a texture stops its read and frees what it held', async t => {
  const { renderer, info } = await webgpu(t),
    read = readerOf(fileOf(1024)),
    texture = await createStreamedTexture3D(read),
    { scene, camera, meshes } = wall([texture], 0.05);
  renderer.render(new Scene3D(), camera);
  const before = renderer.memory.byCategory.textures.count;
  let open;
  read.gate = new Promise(resolve => (open = resolve));
  renderer.render(scene, camera);
  renderer.render(scene, camera);
  assert.equal(info.loading, 1);
  const { signal } = read.calls[1];
  assert.equal(signal.aborted, false);
  scene.removeChild(meshes[0]);
  texture.dispose();
  assert.equal(signal.aborted, true);
  assert.deepEqual([info.textures, info.residentBytes, info.pendingBytes], [0, 0, 0]);
  open();
  await turn();
  renderer.render(scene, camera);
  assert.equal(info.failures, 0);
  assert.equal(renderer.memory.byCategory.textures.count, before);
  // Disposing of the renderer stops reads as well.
  const other = readerOf(fileOf(1024));
  other.gate = new Promise(() => {});
  const next = wall([await createStreamedTexture3D(other)], 0.05);
  renderer.render(next.scene, next.camera);
  renderer.render(next.scene, next.camera);
  assert.equal(other.calls.length, 2);
  renderer.dispose();
  assert.equal(other.calls[1].signal.aborted, true);
});

test('ST09 a device without the format shows the small levels and says so', async t => {
  const { renderer, info } = await webgpu(t, { compressed: false }),
    read = readerOf(fileOf(1024, 1024, 'bc5')),
    texture = await createStreamedTexture3D(read),
    { scene, camera } = wall([texture], 0.05);
  await settle(renderer, scene, camera);
  assert.deepEqual([info.textures, info.unsupported, read.calls.length], [1, 1, 1]);
});

test('ST10 a view drawn over the first adds what it shows without moving the work on', async t => {
  const { renderer, info } = await webgpu(t),
    { scene, camera } = wall([await createStreamedTexture3D(readerOf(fileOf(1024)))], 1000),
    near = wall([], 0.05).camera;
  renderer.textureStreaming.maxReads = 0;
  renderer.render(scene, camera);
  await turn();
  renderer.autoClear = false;
  renderer.render(scene, near);
  assert.equal(info.waiting, 0);
  renderer.autoClear = true;
  renderer.render(scene, camera);
  assert.equal(info.waiting, 1);
  assert.equal(info.loading, 0);
});

test('ST11 settings refuse what they cannot use, and an unused feature stays at nought', async t => {
  const { renderer, info } = await webgpu(t);
  for (const [name, value] of [
    ['budgetBytes', -1],
    ['budgetBytes', NaN],
    ['uploadBytesPerFrame', 0],
    ['maxReads', 1000],
    ['fadeSeconds', '1']
  ])
    assert.throws(() => (renderer.textureStreaming[name] = value), { code: 'WORLD3D_INPUT_INVALID' }, name);
  renderer.render(new Scene3D(), createPerspectiveCamera3D());
  const { lastError, ...numbers } = info;
  assert.equal(lastError, '');
  assert.ok(Object.values(numbers).every(value => value === 0));
});

test('ST12 loading asks the server for ranges and makes do with a whole file', async t => {
  const file = fileOf(1024),
    asked = [];
  let ranges = true;
  t.mock.method(globalThis, 'fetch', async (_url, { headers }) => {
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(headers.Range);
    asked.push([Number(from), Number(to)]);
    return ranges
      ? new Response(file.slice(Number(from), Number(to) + 1), { status: 206 })
      : new Response(file, { headers: { 'content-length': String(file.length) } });
  });
  const texture = await loadStreamedTexture3D('/wall.ktx2', { anisotropy: 4 });
  assert.deepEqual([texture.name, texture.anisotropy, asked[0]], ['/wall.ktx2', 4, [0, 65535]]);
  const [level] = await texture.readLevels(0, 1, new AbortController().signal);
  assert.equal(level[0], 1);
  assert.equal(asked[1][1] - asked[1][0] + 1, 1024 * 1024);
  ranges = false;
  asked.length = 0;
  const whole = await loadStreamedTexture3D('/wall.ktx2');
  await whole.readLevels(0, 1, new AbortController().signal);
  assert.equal(asked.length, 1);
  await assert.rejects(loadStreamedTexture3D('/wall.ktx2', { maxBytes: 1000 }), { code: 'WORLD3D_BUDGET' });
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  await assert.rejects(loadStreamedTexture3D('/none.ktx2'), /HTTP 404/);
});
