// SPDX-License-Identifier: Apache-2.0
// Scenes of full-size textures on both shared Hosts, over test-owned ports that model how much texture memory a
// device has. The ports state what a Host asks for, in what order, and what it does when the device refuses; they
// draw no pixel and prove nothing of a real driver.
import assert from 'node:assert/strict';
import { createSharedWebGL2Host } from '@egret/engine/webgl2';
import { egret, glPorts } from './gl-shared-rendering.mjs';
import { tick, withPorts } from './gpu-shared-rendering.mjs';

export const MiB = 1048576;
const LEVEL_BYTES = (levels, width, height) => {
  let bytes = 0;
  for (let level = 0; level < levels; level++) bytes += 4 * Math.max(1, width >> level) * Math.max(1, height >> level);
  return bytes;
};

/** The parts of a scene both backends share: pages of one edge length each, drawn as one of their pixels. */
async function scene(host, uploads, body, extra) {
  const engine = await egret.createEngineForProfile({ host }, egret.SHARED_FRAME_PROFILE_2D);
  const scope = engine.createScope(),
    type = egret.createAssetType('test.pressure.page', egret.isTexture),
    images = [];
  engine.assets.register(type, {
    load: ref => Promise.resolve(egret.createTexture(images[Number(ref.id)])),
    dispose: texture => texture.dispose()
  });
  /** A node that draws one pixel of an image of its own, at `x`, or of the `image` given. */
  const page = async (width, height = width, { x = 0, pixels, material, image } = {}) => {
    const id = images.length;
    images.push(
      image ?? egret.createImageData2D({ width, height, pixels: pixels ?? new Uint8Array(4 * width * height).fill(255) })
    );
    const lease = scope.use(
      await engine.assets.acquire(egret.createAssetRef(type, String(id)), { signal: scope.signal })
    );
    const node = scope.use(new egret.Bitmap(lease));
    node.sourceRect = { x: 0, y: 0, width: 1, height: 1 };
    node.x = x;
    if (material !== undefined) node.sharedMaterial = material;
    return node;
  };
  const show = (...nodes) => {
    engine.stage.removeChildren();
    for (const node of nodes) engine.stage.addChild(node);
  };
  /** One frame: whether it was taken, what it refused with, and the bytes of pages written for it. */
  const draw = (...nodes) => {
    if (nodes.length) show(...nodes);
    const before = uploads.bytes;
    let result;
    try {
      const frame = engine.renderSharedFrame({ width: 64, height: 48 });
      result = { ok: true, pages: frame.pages.length };
    } catch (error) {
      result = { ok: false, code: error.code, cause: error.cause?.code };
    }
    return { ...result, uploaded: uploads.bytes - before };
  };
  try {
    await body({ engine, scope, host, page, show, draw, images: () => host.getSharedStatus().resources.current.images, writes: () => uploads, ...extra });
  } finally {
    scope.dispose();
    const closing = engine.dispose();
    closing.catch(() => {});
    await extra.settle();
    await closing;
  }
}

/**
 * A WebGL2 Host on ports with `capacity` bytes for textures. An allocation past it leaves OUT_OF_MEMORY to be asked
 * for and no storage; writes to such a texture leave INVALID_OPERATION, as a context does. Past `drawnCapacity`
 * it is a draw that leaves OUT_OF_MEMORY, as with a driver that finds room for a texture when it is first drawn.
 */
export async function pressureWebGL2(options, body, canvas = {}) {
  const { capacity = Infinity, drawnCapacity = Infinity, ...hostOptions } = options;
  const ports = glPorts(),
    { gl } = ports,
    memory = { capacity, live: 0, peak: 0, refused: 0 },
    uploads = { bytes: 0 },
    held = new Map();
  let bound = null;
  const { bindTexture, deleteTexture, drawArrays, texStorage2D } = gl;
  gl.drawArrays = (...args) => {
    drawArrays(...args);
    if (memory.live > drawnCapacity) ports.errors.push(gl.OUT_OF_MEMORY);
  };
  gl.bindTexture = (target, texture) => {
    bindTexture(target, texture);
    bound = texture;
  };
  gl.texStorage2D = (target, levels, format, width, height) => {
    texStorage2D(target, levels, format, width, height);
    const bytes = LEVEL_BYTES(levels, width, height);
    if (memory.live + bytes > memory.capacity) {
      memory.refused++;
      ports.errors.push(gl.OUT_OF_MEMORY);
      return;
    }
    held.set(bound, { bytes, width, height, levels });
    memory.live += bytes;
    memory.peak = Math.max(memory.peak, memory.live);
  };
  // The pixels are counted and not kept: the ordinary port would log each page whole.
  gl.texSubImage2D = (target, level, x, y, width, height, format, type, data) => {
    assert.equal(data.byteLength, 4 * width * height);
    if (!held.has(bound)) ports.errors.push(gl.INVALID_OPERATION);
    else uploads.bytes += data.byteLength;
  };
  gl.deleteTexture = texture => {
    deleteTexture(texture);
    memory.live -= held.get(texture)?.bytes ?? 0;
    held.delete(texture);
  };
  ports.canvas.width = 64;
  ports.canvas.height = 48;
  Object.assign(ports.canvas, canvas);
  const diagnostics = [],
    host = createSharedWebGL2Host({ canvas: ports.canvas, onDiagnostic: event => diagnostics.push(event), ...hostOptions });
  await scene(host, uploads, body, {
    backend: 'webgl2',
    ports,
    memory,
    held,
    diagnostics,
    idle: () => host.whenIdle(),
    hold: () => (ports.autoSignal = false),
    release: () => {
      ports.autoSignal = true;
      ports.signalAll();
    },
    settle: () => {
      ports.autoSignal = true;
      ports.signalAll();
    }
  });
}

/**
 * A WebGPU Host on ports with `capacity` bytes for textures. An allocation past it is an error of the innermost
 * out-of-memory scope and gives an invalid texture; a binding of one is an error of the innermost validation scope.
 * Scopes answer after the frame, as a device does.
 */
export function pressureWebGPU(options, body, canvas = {}) {
  const { capacity = Infinity, ...hostOptions } = options;
  return withPorts(async f => {
    const memory = { capacity, live: 0, peak: 0, refused: 0 },
      uploads = { bytes: 0 },
      held = new Map(),
      invalid = new Set(),
      stack = [],
      diagnostics = [];
    let refuse = false,
      holding = false;
    const inScope = (filter, message) => {
      const scope = stack.findLast(entry => entry.filter === filter);
      assert.ok(scope, 'an error in a scope of ' + filter);
      scope.error ??= new Error(message);
    };
    Object.assign(f.hooks, {
      push: filter => void stack.push({ filter, error: undefined }),
      pop: answer => answer.resolve(stack.pop().error ?? null),
      beforeTexture: descriptor => {
        const bytes = LEVEL_BYTES(descriptor.mipLevelCount ?? 1, descriptor.size.width, descriptor.size.height);
        refuse = memory.live + bytes > memory.capacity;
        if (!refuse) return;
        memory.refused++;
        inScope('out-of-memory', 'no texture memory');
      },
      texture: texture => {
        if (refuse) return void invalid.add(texture);
        const { size, mipLevelCount: levels = 1 } = texture.descriptor,
          bytes = LEVEL_BYTES(levels, size.width, size.height);
        held.set(texture, { bytes, width: size.width, height: size.height, levels });
        memory.live += bytes;
        memory.peak = Math.max(memory.peak, memory.live);
      },
      destroyTexture: texture => {
        memory.live -= held.get(texture)?.bytes ?? 0;
        held.delete(texture);
      },
      binding: binding => {
        for (const { resource } of binding.descriptor.entries)
          if (invalid.has(resource?.texture)) inScope('validation', 'an invalid texture');
      },
      fence: fence => {
        if (!holding) fence.resolve();
      }
    });
    const { writeTexture } = f.queue;
    f.queue.writeTexture = function (destination, data, layout, size) {
      assert.equal(this, f.queue);
      if (invalid.has(destination.texture)) inScope('validation', 'a write to an invalid texture');
      else uploads.bytes += data.byteLength;
      // The ordinary port keeps a copy of what is written; keep one row.
      writeTexture.call(this, destination, data.subarray(0, 4), layout, size);
    };
    f.canvas.width = 64;
    f.canvas.height = 48;
    Object.assign(f.canvas, canvas);
    const host = f.sharedHost({ onDiagnostic: event => diagnostics.push(event), ...hostOptions });
    await f.ready(host);
    const settle = async () => {
      holding = false;
      for (let i = 0; i < 4; i++) {
        f.fences.forEach(fence => fence.resolve());
        await tick();
      }
    };
    await scene(host, uploads, body, {
      backend: 'webgpu',
      ports: f,
      memory,
      held,
      diagnostics,
      idle: async () => {
        await tick();
        await host.whenIdle();
      },
      hold: () => (holding = true),
      release: () => {
        holding = false;
        f.fences.forEach(fence => fence.resolve());
      },
      settle
    });
    f.hosts.length = 0;
  });
}
export const backends = [
  ['WebGL2', pressureWebGL2],
  ['WebGPU', pressureWebGPU]
];
