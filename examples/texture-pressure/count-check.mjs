// SPDX-License-Identifier: Apache-2.0
// Shows that counters.mjs counts right, in two ways: calls made here by hand, whose counts are known beforehand, and
// a frame of the engine, against the sizes of its pictures and the engine's own count of the bytes it wrote.
import {
  Bitmap,
  SHARED_FRAME_PROFILE_2D,
  createAssetRef,
  createAssetType,
  createEngineForProfile,
  createImageData2D,
  createTexture,
  isTexture
} from '@egret/engine';
import { countCanvas, countGpu } from './counters.mjs';

const row = (zh, expected, counted) => ({ zh, expected, counted, ok: expected === counted });

function byHandWebGL2() {
  const canvas = document.createElement('canvas'),
    { tally } = countCanvas(canvas),
    gl = canvas.getContext('webgl2');
  const plain = gl.createTexture(),
    levels = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, plain);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 64, 32);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, levels);
  gl.texStorage2D(gl.TEXTURE_2D, 3, gl.SRGB8_ALPHA8, 16, 16);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 4, 4, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(256));
  // Unit 1 still holds the plain picture.
  gl.activeTexture(gl.TEXTURE1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64, 32, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(8192));
  for (let index = 0; index < 3; index++) gl.drawArrays(gl.TRIANGLES, 0, 3);
  const before = tally.textures().pageBytes,
    counts = tally.take();
  gl.deleteTexture(plain);
  return [before, counts, tally.textures().pageBytes];
}
async function byHandWebGPU() {
  const { tally } = countGpu(navigator.gpu),
    device = await (await navigator.gpu.requestAdapter()).requestDevice(),
    usage = GPUTextureUsage.COPY_DST | GPUTextureUsage.TEXTURE_BINDING;
  const plain = device.createTexture({ size: [64, 32], format: 'rgba8unorm', usage }),
    levels = device.createTexture({ size: [16, 16], mipLevelCount: 3, format: 'rgba8unorm-srgb', usage });
  device.queue.writeTexture({ texture: levels, origin: [4, 4] }, new Uint8Array(256), { bytesPerRow: 32 }, [8, 8]);
  device.queue.writeTexture({ texture: plain }, new Uint8Array(8192), { bytesPerRow: 256 }, { width: 64, height: 32 });
  // Draws without a pipeline are refused by the browser and counted all the same; nothing is submitted.
  device.pushErrorScope('validation');
  const encoder = device.createCommandEncoder(),
    target = device.createTexture({ size: [4, 4], format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT }),
    pass = encoder.beginRenderPass({
      colorAttachments: [{ view: target.createView(), loadOp: 'clear', storeOp: 'store' }]
    });
  for (let index = 0; index < 3; index++) pass.draw(3);
  pass.end();
  encoder.finish();
  await device.popErrorScope();
  const before = tally.textures().pageBytes,
    counts = tally.take();
  plain.destroy();
  const after = tally.textures().pageBytes;
  device.destroy();
  return [before, counts, after];
}

async function byEngine(backend) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 64, height: 48 }),
    { tally } = backend === 'webgpu' ? countGpu(navigator.gpu) : countCanvas(canvas);
  const host =
    backend === 'webgpu'
      ? (await import('@egret/engine/webgpu')).createSharedWebGPUHost({ canvas })
      : (await import('@egret/engine/webgl2')).createSharedWebGL2Host({ canvas });
  const engine = await createEngineForProfile({ host }, SHARED_FRAME_PROFILE_2D),
    scope = engine.createScope(),
    type = createAssetType('texture-pressure.check', isTexture),
    sizes = [
      [256, 256],
      [128, 64],
      [50, 33]
    ];
  engine.assets.register(type, {
    load: async ({ id }) => {
      const [width, height] = id.split('x').map(Number);
      return createTexture(createImageData2D({ width, height, pixels: new Uint8Array(width * height * 4).fill(200) }));
    },
    dispose: texture => texture.dispose()
  });
  for (const [index, size] of sizes.entries()) {
    const lease = scope.use(
        await engine.assets.acquire(createAssetRef(type, size.join('x')), { signal: scope.signal })
      ),
      node = scope.use(new Bitmap(lease));
    node.width = node.height = 10;
    node.x = index * 12;
    engine.stage.addChild(node);
  }
  const frame = async () => {
    const before = host.getSharedStatus().resources.totals;
    tally.take();
    engine.renderSharedFrame({ width: 64, height: 48 });
    await host.whenIdle();
    const after = host.getSharedStatus().resources.totals;
    return {
      ...tally.take(),
      engineBytes: after.pageWriteBytes - before.pageWriteBytes,
      engineCalls: after.pageWriteCalls - before.pageWriteCalls
    };
  };
  const first = await frame(),
    second = await frame();
  scope.dispose();
  await engine.dispose();
  return { first, second, bytes: sizes.reduce((total, [width, height]) => total + width * height * 4, 0) };
}

export async function check(backend) {
  const [held, counts, left] = backend === 'webgpu' ? await byHandWebGPU() : byHandWebGL2(),
    { first, second, bytes } = await byEngine(backend);
  return [
    row('手工：两张图的字节（一张带 3 级缩小）', 8192 + 1024 + 256 + 64, held),
    row('手工：写进图里的字节', 256 + 8192, counts.writtenBytes),
    row('手工：写图次数', 2, counts.writes),
    row('手工：写过几张图', 2, counts.writtenTextures),
    row('手工：Draw Call', 3, counts.draws),
    row('手工：删掉一张后剩的字节', 1024 + 256 + 64, left),
    row('引擎首帧：三张图的字节', bytes, first.writtenBytes),
    row('引擎首帧：引擎自己报的写入字节', first.engineBytes, first.writtenBytes),
    row('引擎首帧：引擎自己报的写图次数', first.engineCalls, first.writes),
    row('引擎第二帧：不再上传', 0, second.writtenBytes),
    row('引擎第二帧：引擎自己报的写入字节', second.engineBytes, second.writtenBytes)
  ];
}
