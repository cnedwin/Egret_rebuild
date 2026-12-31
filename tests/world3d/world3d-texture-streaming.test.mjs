// SPDX-License-Identifier: Apache-2.0
// Streamed textures through the public entries on recording devices: what is read and uploaded as the picture asks for
// it, how the budget and the limits of a frame hold, how levels ease in, and what happens when a read fails, a
// texture is disposed of or the device cannot draw the format.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  InstancedMesh3D,
  Mesh3D,
  Scene3D,
  StreamedTexture3D,
  createCustomShader3D,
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
    [fileOf(256).subarray(0, 104), /level index/],
    [changed(88, 5), /level 0 has the wrong size/],
    [changed(96, 5), /level 0 has the wrong size/],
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

test('ST02a streamed levels cannot share bytes with the index, metadata or another level', async () => {
  for (const at of [80, 48, 56, 104]) {
    const file = fileOf(256);
    const view = new DataView(file.buffer);
    // Point the largest level into the index, one of the metadata sections, or the next level.
    view.setUint32(80, at === 80 ? at : view.getUint32(at, true), true);
    const read = readerOf(file);
    await assert.rejects(createStreamedTexture3D(read), { code: 'WORLD3D_INPUT_INVALID' });
    assert.equal(read.calls.length, 1);
  }
});

test('ST02b resident levels own their bytes even when the reader returns views', async () => {
  const file = Buffer.from(fileOf(8));
  const texture = await createStreamedTexture3D(readerOf(file));
  file.fill(0);
  assert.deepEqual(
    texture.source.levels.map(level => level[0]),
    [1, 2, 3, 4]
  );
});

test('ST02c invalid, cancelled or disposed level reads do not start or publish work', async () => {
  const read = readerOf(fileOf(256));
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(createStreamedTexture3D(read, { signal: abort.signal }), { code: 'WORLD3D_RESOURCE_FAILED' });
  assert.equal(read.calls.length, 0);
  const opening = new AbortController();
  const pendingOpen = createStreamedTexture3D(readerOf(fileOf(256)), { signal: opening.signal });
  opening.abort();
  await assert.rejects(pendingOpen, { code: 'WORLD3D_RESOURCE_FAILED' });

  const texture = await createStreamedTexture3D(read);
  const active = new AbortController();
  assert.equal(texture.chainBytes(texture.levelCount), 0, 'the empty suffix costs nothing');
  for (const first of [-1, 0.5, NaN, texture.levelCount + 1])
    assert.throws(() => texture.chainBytes(first), { code: 'WORLD3D_INPUT_INVALID' });
  await assert.rejects(texture.readLevels(0.2, 0.7, active.signal), { code: 'WORLD3D_INPUT_INVALID' });
  await assert.rejects(texture.readLevels(0, 1, abort.signal), { code: 'WORLD3D_RESOURCE_FAILED' });
  assert.equal(read.calls.length, 1);

  // The reader can complete even when it ignores a cancellation.
  const pending = texture.readLevels(0, 1, active.signal);
  active.abort();
  await assert.rejects(pending, { code: 'WORLD3D_RESOURCE_FAILED' });
  const signal = new AbortController().signal;
  const last = texture.readLevels(0, 1, signal);
  texture.dispose();
  await assert.rejects(last, { code: 'WORLD3D_DISPOSED' });
  await assert.rejects(texture.readLevels(0, 1, signal), { code: 'WORLD3D_DISPOSED' });
  assert.equal(read.calls.length, 3);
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
    ['readTimeoutMs', -1],
    ['readTimeoutMs', NaN],
    ['readTimeoutMs', Infinity],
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

/** Blocks with every BC7 mode in turn and the reserved one, their other bits at random but always the same. */
function randomBc7(count) {
  let seed = 7;
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) & 255;
  };
  const blocks = Uint8Array.from({ length: count * 16 }, next);
  for (let i = 0; i < count; i++) {
    const mode = i % 9;
    blocks[i * 16] = mode === 8 ? 0 : (blocks[i * 16] & ~((2 << mode) - 1)) | (1 << mode);
  }
  return blocks;
}
/** The RGBA8 pixels that a WebGPU device without block formats gets for the largest level of `file`. */
async function decoded(t, file, options) {
  const { renderer, gpu, info } = await webgpu(t, { compressed: false }),
    written = [],
    { writeTexture } = gpu.device.queue;
  gpu.device.queue.writeTexture = (to, data, layout, size) => {
    if (to.texture.format.startsWith('rgba8') && size[0] > 1) written.push([to.texture.format, new Uint8Array(data)]);
    writeTexture(to, data, layout, size);
  };
  const { scene, camera } = wall([await createStreamedTexture3D(readerOf(file), options)], 0.05);
  await settle(renderer, scene, camera);
  assert.equal(info.unsupported, 1);
  assert.equal(written.length, 1);
  return written[0];
}

test('ST13 a device without BC1, BC3 and BC7 gets their small levels decoded', async t => {
  const levels = [randomBc7(2048)];
  for (let size = 128; size > 0; size >>= 1)
    levels.push(new Uint8Array(Math.ceil(size / 4) * Math.ceil(Math.max(1, size / 2) / 4) * 16));
  const [format, pixels] = await decoded(t, writeKtx2('bc7-srgb', 256, 128, levels), { tailEdge: 1024 });
  assert.equal(format, 'rgba8unorm-srgb');
  // What an Apple M4 Pro reads from the same blocks through WebGPU, rounded to whole numbers.
  assert.equal(
    createHash('sha256').update(pixels).digest('hex'),
    'edb766c069f0e4571cb060ab77dc5de84ed00e41c3de0c1d16cf2867e653d1d8'
  );
  // Red and blue ends, and texels that pick the four entries of the table in turn.
  const first = async (vkFormat, block) => {
    const file = writeKtx2('bc7', 4, 4, [block, block, block]);
    new DataView(file.buffer).setUint32(12, vkFormat, true);
    const [, texels] = await decoded(t, file);
    return Array.from({ length: 4 }, (_, i) => [...texels.subarray(i * 4, i * 4 + 4)]);
  };
  const red = [0x00, 0xf8],
    blue = [0x1f, 0x00],
    picks = [0b11100100, 0b11100100, 0b11100100, 0b11100100];
  assert.deepEqual(await first(133, Uint8Array.from([...red, ...blue, ...picks])), [
    [255, 0, 0, 255],
    [0, 0, 255, 255],
    [170, 0, 85, 255],
    [85, 0, 170, 255]
  ]);
  // The smaller end first: a half-way colour, and clear black.
  assert.deepEqual(await first(133, Uint8Array.from([...blue, ...red, ...picks])), [
    [0, 0, 255, 255],
    [255, 0, 0, 255],
    [128, 0, 128, 255],
    [0, 0, 0, 0]
  ]);
  // BC3 has the alpha of a BC4 block in front, and four colours whatever the order.
  assert.deepEqual(await first(137, Uint8Array.from([210, 0, 0b10001000, 0, 0, 0, 0, 0, ...blue, ...red, ...picks])), [
    [0, 0, 255, 210],
    [255, 0, 0, 0],
    [85, 0, 170, 180],
    [170, 0, 85, 210]
  ]);
});

test('ST14 a texture marked as changed gets new storage on WebGL2 and streams again', async () => {
  const recorder = recordingGL(),
    { gl } = recorder,
    fixed = new Set();
  let bound;
  gl.getExtension = () => ({ TEXTURE_MAX_ANISOTROPY_EXT: 1 });
  gl.fenceSync = () => ({});
  gl.clientWaitSync = () => gl.ALREADY_SIGNALED;
  const { bindTexture, texStorage2D, compressedTexImage2D } = gl;
  gl.bindTexture = (target, texture) => {
    bound = texture;
    bindTexture(target, texture);
  };
  gl.texStorage2D = (...given) => {
    fixed.add(bound);
    texStorage2D(...given);
  };
  gl.compressedTexImage2D = (...given) => {
    assert.ok(!fixed.has(bound), 'texStorage2D fixes the size of a texture');
    compressedTexImage2D(...given);
  };
  const renderer = createWebGL2Renderer3D({ canvas: recorder.canvas, antialias: false }),
    texture = await createStreamedTexture3D(readerOf(fileOf(512))),
    { scene, camera } = wall([texture], 0.05);
  renderer.textureStreaming.uploadMsPerFrame = 1000;
  renderer.textureStreaming.fadeSeconds = 0;
  await settle(renderer, scene, camera);
  const before = fixed.size;
  assert.ok(before > 0);
  texture.anisotropy = 4;
  texture.touch();
  await settle(renderer, scene, camera);
  assert.ok(fixed.size > before);
  assert.equal(renderer.info.textureStreaming.textures, 1);
  assert.equal(renderer.info.textureStreaming.residentBytes, chain(512));
});

test('ST15 nothing is waited for once the last texture is gone', async t => {
  const { renderer, info } = await webgpu(t),
    texture = await createStreamedTexture3D(readerOf(fileOf(1024))),
    { scene, camera } = wall([texture], 0.05);
  renderer.render(scene, camera);
  renderer.render(scene, camera);
  assert.deepEqual([info.waiting, info.loading], [1, 1]);
  scene.removeChild(scene.children[0]);
  texture.dispose();
  renderer.render(scene, camera);
  assert.deepEqual([info.waiting, info.loading], [0, 0]);
});

test('ST16 several uploads together stay within the bytes of a frame', async t => {
  const { renderer, info } = await webgpu(t),
    textures = [];
  for (let i = 0; i < 4; i++) textures.push(await createStreamedTexture3D(readerOf(fileOf(512))));
  // A row of blocks takes 1 or 2 KiB in the levels read, so what one texture leaves over is too little for the next.
  renderer.textureStreaming.uploadBytesPerFrame = 64.5 * KiB;
  const { scene, camera } = wall(textures, 0.05);
  await settle(renderer, scene, camera, ({ frameUploadBytes }) =>
    assert.ok(frameUploadBytes <= 64.5 * KiB, 'a frame uploaded ' + frameUploadBytes)
  );
  assert.equal(info.residentBytes, 4 * chain(512));
});

test('ST17 a draw of unknown size gives levels back like any other', async t => {
  const { renderer, info } = await webgpu(t),
    textures = [];
  for (let i = 0; i < 4; i++) textures.push(await createStreamedTexture3D(readerOf(fileOf(1024))));
  const { scene, camera, meshes } = wall(textures, 0.15);
  for (const mesh of meshes.slice(0, 2)) mesh.material.screenSpace = true;
  await settle(renderer, scene, camera);
  assert.equal(info.residentBytes, 4 * chain(1024));
  // Room for all of them one level down, but not for two that keep everything.
  renderer.textureStreaming.budgetBytes = 2.2 * chain(1024);
  await settle(renderer, scene, camera);
  assert.ok(info.budgetBias <= 1.25, 'held back by ' + info.budgetBias);
});

test('ST18 crowds are measured for each camera, a bounded number a frame', async t => {
  const { renderer, info } = await webgpu(t),
    { scene, camera } = wall([], 0.05),
    behind = createPerspectiveCamera3D({ fov: 90, aspect: 2, near: 0.01, far: 5000 }),
    geometry = createPlaneGeometry3D({ width: 10, height: 10 }),
    crowd = async (count, near) => {
      const map = await createStreamedTexture3D(readerOf(fileOf(256))),
        mesh = new InstancedMesh3D(geometry, createUnlitMaterial3D({ map, lightMap: map, emissiveMap: map }), count);
      for (let i = 0; i < count; i++) mesh.setTransformAt(i, [0, 0, i === near ? 0 : -4000]);
      scene.addChild(mesh);
      return mesh;
    };
  behind.setPosition(0, 0, 4500);
  const mesh = await crowd(16384, 16000);
  // The two cameras take turns, as those of a split screen do.
  for (let i = 0; i < 60; i++) {
    renderer.render(scene, camera);
    await turn();
    renderer.autoClear = false;
    renderer.render(scene, behind);
    renderer.autoClear = true;
  }
  assert.equal(info.residentBytes, chain(256), 'the instance near the first camera was found');
  let read = 0;
  const count = target => {
    const { instanceMatrices } = target;
    Object.defineProperty(target, 'instanceMatrices', {
      get() {
        read++;
        return instanceMatrices;
      }
    });
  };
  count(mesh);
  for (let i = 0; i < 40; i++) count(await crowd(1000, -1));
  // The first frame meets the textures and the second counts their crowds, whose share the next ones know.
  for (let i = 0; i < 2; i++) {
    renderer.render(scene, camera);
    await turn();
  }
  read = 0;
  renderer.render(scene, camera);
  assert.ok(read < 10000, read + ' instances were measured');
});

test('ST19 numbers that are none do not keep a texture blurred', async t => {
  const { renderer, info } = await webgpu(t),
    { scene, camera, meshes } = wall([await createStreamedTexture3D(readerOf(fileOf(1024)))], 0.05),
    [mesh] = meshes,
    geometry = createPlaneGeometry3D({ width: 10, height: 10, widthSegments: 4, heightSegments: 4 });
  geometry.getAttribute('uv').data[0] = NaN;
  mesh.geometry = geometry;
  await settle(renderer, scene, camera);
  assert.equal(info.residentBytes, chain(1024));
  // An instance that stands nowhere does not ask for the largest level either.
  const map = await createStreamedTexture3D(readerOf(fileOf(1024))),
    crowd = new InstancedMesh3D(geometry, createUnlitMaterial3D({ map }), 3);
  crowd.setTransformAt(0, [0, 0, -400]);
  crowd.setTransformAt(1, [NaN, 0, 0]);
  crowd.setTransformAt(2, [0, 0, -400]);
  crowd.frustumCulled = false;
  scene.addChild(crowd);
  await settle(renderer, scene, camera);
  assert.equal(info.residentBytes, chain(1024) + chain(1024, 3));
});

test('ST20 measuring a crowd leaves next to no garbage', async t => {
  const { renderer } = await webgpu(t),
    { scene, camera } = wall([], 0.05),
    map = await createStreamedTexture3D(readerOf(fileOf(256))),
    crowd = new InstancedMesh3D(createPlaneGeometry3D({ width: 1, height: 1 }), createUnlitMaterial3D({ map }), 8192);
  for (let i = 0; i < 8192; i++) crowd.setTransformAt(i, [0, 0, -100 - i]);
  scene.addChild(crowd);
  for (let i = 0; i < 300; i++) {
    renderer.render(scene, camera);
    if (i % 10 === 0) await turn();
  }
  // A collection in between makes a sample small, so the middle one of many is looked at.
  const samples = [];
  for (let i = 0; i < 61; i++) {
    const before = process.memoryUsage().heapUsed;
    renderer.render(scene, camera);
    samples.push(process.memoryUsage().heapUsed - before);
  }
  const middle = samples.sort((a, b) => a - b)[30];
  // One number kept for each instance would come to 96 KiB or more.
  assert.ok(middle < 64 * KiB, middle + ' bytes a frame');
});

// Break caught: a picture that only a shader reads was never counted as seen, and stayed at its small levels.
test('ST21 a picture that only a custom shader reads sharpens like the colour map', async t => {
  const own = async () => {
    const given = wall([undefined], 0.05),
      { material } = given.meshes[0];
    material.shader = createCustomShader3D({
      key: 'own-picture',
      wgsl: `fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
  return textureSampleLevel(customTexture0, customTextureSampler, uv, 0.0);
}`,
      glsl: `vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
  return textureLod(customTexture0, uv, 0.0);
}`,
      textures: [await createStreamedTexture3D(readerOf(fileOf(1024)))]
    });
    return given;
  };
  const { renderer, info } = await webgpu(t),
    first = await own();
  await settle(renderer, first.scene, first.camera);
  assert.equal(info.residentBytes, chain(1024));

  const { canvas, gl } = recordingGL();
  gl.getExtension = () => ({ TEXTURE_MAX_ANISOTROPY_EXT: 1 });
  gl.fenceSync = () => ({});
  gl.clientWaitSync = () => gl.ALREADY_SIGNALED;
  const second = createWebGL2Renderer3D({ canvas, antialias: false }),
    other = await own();
  second.textureStreaming.uploadMsPerFrame = 1000;
  second.textureStreaming.fadeSeconds = 0;
  await settle(second, other.scene, other.camera);
  assert.equal(second.info.textureStreaming.residentBytes, chain(1024));
});

test('ST22 a stuck visible read yields a slot, backs off and cannot overwrite a newer read', async t => {
  const { renderer, info } = await webgpu(t);
  const slow = readerOf(fileOf(512)),
    other = readerOf(fileOf(512));
  const { scene, camera } = wall(
    [await createStreamedTexture3D(slow, { name: 'cliff' }), await createStreamedTexture3D(other)],
    0.05
  );
  const old = Promise.withResolvers(),
    retry = Promise.withResolvers();
  slow.gate = old.promise;
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const frame = async ms => {
    now += ms;
    renderer.render(scene, camera);
    await turn();
  };
  renderer.textureStreaming.maxReads = 1;
  renderer.textureStreaming.readTimeoutMs = 50;
  await frame(0);
  await frame(0);
  const original = slow.calls[1].signal;
  assert.ok(info.pendingBytes > 0);
  await frame(49);
  assert.equal(other.calls.length, 1);
  await frame(1);
  assert.equal(original.aborted, true);
  assert.equal(info.failures, 1);
  assert.match(info.lastError, /cliff: .*timed out/);
  assert.equal(other.calls.length, 2);
  for (let i = 0; i < 6; i++) await frame(0);
  assert.equal(info.pendingBytes, 0);
  assert.equal(info.residentBytes, chain(512, 2) + chain(512));
  await frame(999);
  assert.equal(slow.calls.length, 2);
  slow.gate = retry.promise;
  await frame(1);
  const active = slow.calls[2].signal;
  old.resolve();
  await turn();
  await frame(0);
  assert.equal(active.aborted, false);
  assert.equal(info.loading, 1);
  assert.equal(info.failures, 1);
  retry.resolve();
  await turn();
  await settle(renderer, scene, camera);
  assert.equal(info.failures, 1);
  assert.equal(info.residentBytes, 2 * chain(512));
  assert.equal(info.pendingBytes, 0);
});

test('ST23 only the active read phase ages, and zero disables the deadline', async t => {
  const { renderer, info } = await webgpu(t),
    read = readerOf(fileOf(512));
  const { scene, camera } = wall([await createStreamedTexture3D(read)], 0.05);
  const held = Promise.withResolvers();
  read.gate = held.promise;
  const settings = renderer.textureStreaming;
  assert.equal(settings.readTimeoutMs, 30000);
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  settings.readTimeoutMs = 0;
  settings.uploadBytesPerFrame = 4096;
  for (let i = 0; i < 8; i++) {
    now += 60000;
    renderer.render(scene, camera);
  }
  settings.readTimeoutMs = 110;
  now += 60000;
  renderer.render(scene, camera);
  assert.equal(read.calls[1].signal.aborted, false);
  held.resolve();
  await turn();
  settings.readTimeoutMs = 1;
  for (let i = 0; i < 130; i++) {
    now += 16;
    renderer.render(scene, camera);
    await turn();
  }
  assert.equal(info.failures, 0);
  assert.equal(info.residentBytes, chain(512));
  assert.equal(info.pendingBytes, 0);
});

test('ST24 repeated timeouts bound orphan reads even if cancellation is ignored', async t => {
  const { renderer, info } = await webgpu(t),
    read = readerOf(fileOf(512));
  const { scene, camera } = wall([await createStreamedTexture3D(read)], 0.05);
  const stuck = Promise.withResolvers();
  read.gate = stuck.promise;
  renderer.textureStreaming.maxReads = 1;
  renderer.textureStreaming.readTimeoutMs = 10;
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  for (let i = 0; i < 16; i++) {
    now += 30001;
    renderer.render(scene, camera);
    await turn();
  }
  assert.equal(read.calls.length, 3, 'open plus two outstanding reads for this texture');
  assert.equal(info.failures, 2);
  assert.equal(info.pendingBytes, 0);
  assert.equal(info.loading, 0);
  assert.equal(info.waiting, 1);
  read.gate = undefined;
  stuck.resolve();
  await turn();
  await settle(renderer, scene, camera);
  assert.equal(info.failures, 2);
  assert.equal(read.calls.length, 4);
  assert.equal(info.residentBytes, chain(512));
});

test('ST25 WebGL2 rebinds each wall map after streaming to texture unit zero', async () => {
  const recorder = recordingGL(),
    { gl } = recorder;
  gl.getExtension = () => ({ TEXTURE_MAX_ANISOTROPY_EXT: 1 });
  gl.fenceSync = () => ({});
  gl.clientWaitSync = () => gl.ALREADY_SIGNALED;
  let active = gl.TEXTURE0,
    bound,
    writing;
  const draws = [];
  const { activeTexture, bindTexture, drawElements } = gl;
  gl.activeTexture = unit => {
    active = unit;
    activeTexture(unit);
  };
  gl.bindTexture = (target, texture) => {
    if (active === gl.TEXTURE0 && target === gl.TEXTURE_2D) bound = texture;
    bindTexture(target, texture);
  };
  gl.compressedTexSubImage2D = () => {
    assert.equal(active, gl.TEXTURE0);
    writing = bound;
  };
  gl.drawElements = (...args) => {
    draws.push(bound);
    drawElements(...args);
  };
  const renderer = createWebGL2Renderer3D({ canvas: recorder.canvas, antialias: false });
  try {
    const texture = () => createStreamedTexture3D(readerOf(fileOf(512)));
    const { scene, camera } = wall([await texture(), await texture()], 0.05);
    renderer.textureStreaming.maxReads = 1;
    renderer.textureStreaming.uploadMsPerFrame = 1000;
    renderer.textureStreaming.uploadBytesPerFrame = 64 * KiB;
    renderer.textureStreaming.fadeSeconds = 0;
    renderer.render(scene, camera);
    const [left, right] = draws;
    assert.ok(left && right && left !== right);
    const uploads = new Set();
    await settle(renderer, scene, camera, () => {
      const [a, b] = draws.slice(-2);
      if (writing) {
        uploads.add(writing);
        assert.notEqual(a, writing);
        assert.notEqual(b, writing);
        assert.notEqual(a, b);
        if (uploads.size === 1) {
          assert.equal(a, left);
          assert.equal(b, right);
        }
      }
      writing = undefined;
      gl.activeTexture(gl.TEXTURE0 + 3);
    });
    assert.equal(uploads.size, 2);
    assert.ok(draws.slice(-2).every(texture => uploads.has(texture)));
  } finally {
    renderer.dispose();
  }
});

test('ST26 a single never-settling read does not prevent its own retry', async t => {
  const { renderer, info } = await webgpu(t),
    read = readerOf(fileOf(512));
  const { scene, camera } = wall([await createStreamedTexture3D(read)], 0.05);
  renderer.textureStreaming.maxReads = 1;
  read.gate = new Promise(() => {});
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  renderer.render(scene, camera);
  renderer.render(scene, camera);
  read.gate = undefined;
  for (let i = 0; i < 299; i++) {
    now += 100;
    renderer.render(scene, camera);
  }
  assert.equal(info.failures, 0);
  now += 100;
  renderer.render(scene, camera);
  assert.equal(read.calls[1].signal.aborted, true);
  assert.equal(info.pendingBytes, 0);
  assert.equal(info.failures, 1);
  now += 1000;
  await settle(renderer, scene, camera);
  assert.equal(read.calls.length, 3);
  assert.equal(info.residentBytes, chain(512));
  assert.equal(info.failures, 1);
});

test('ST27 unrelated cancelled reads also share a limit until their promises settle', async t => {
  const { renderer, info } = await webgpu(t);
  const file = fileOf(512),
    reads = Array.from({ length: 6 }, () => readerOf(file));
  const { scene, camera } = wall(await Promise.all(reads.map(read => createStreamedTexture3D(read))), 0.05);
  const stuck = Promise.withResolvers();
  for (const read of reads) read.gate = stuck.promise;
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  renderer.textureStreaming.maxReads = 1;
  renderer.textureStreaming.readTimeoutMs = 20;
  for (let i = 0; i < 16; i++) {
    now += 30001;
    renderer.render(scene, camera);
    await turn();
  }
  const unresolved = reads.flatMap(read => read.calls.slice(1));
  assert.equal(unresolved.length, 3);
  assert.ok(unresolved.every(r => r.signal.aborted));
  assert.equal(info.pendingBytes, 0);
  for (const read of reads) read.gate = undefined;
  stuck.resolve();
  await turn();
  now += 30001;
  await settle(renderer, scene, camera);
  assert.equal(info.failures, 3);
  assert.equal(info.residentBytes, reads.length * chain(512));
});
