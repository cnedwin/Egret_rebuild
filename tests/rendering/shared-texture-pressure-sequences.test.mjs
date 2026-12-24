// SPDX-License-Identifier: Apache-2.0
// Frames, effects, layers, staged frames, frames in flight, losses and a device whose memory comes and goes, in orders
// a seed chooses, on both shared Hosts through the public Engine and test-owned ports. In every order the Host stays
// active, draws no deleted texture, keeps a developer's limit, and in the end its accounts agree with the device and
// no texture is left behind. These are controlled ports: they prove no pixel and no real driver.
import test from 'node:test';
import assert from 'node:assert/strict';
import { backends, MiB } from '../fixtures/texture-pressure.mjs';
import { egret } from '../fixtures/gl-shared-rendering.mjs';

const random = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
const ignore = () => {};

/** Fails the native call that draws or binds a texture that was deleted. */
function watchDeleted(backend, ports) {
  const gone = new WeakSet();
  if (backend === 'webgl2') {
    const { bindTexture, deleteTexture } = ports.gl;
    ports.gl.bindTexture = (target, texture) => {
      assert.ok(!texture || !gone.has(texture), 'binds a deleted texture');
      bindTexture(target, texture);
    };
    ports.gl.deleteTexture = texture => {
      gone.add(texture);
      deleteTexture(texture);
    };
    return;
  }
  const { destroyTexture } = ports.hooks,
    { submit } = ports.queue;
  let seen = 0;
  ports.hooks.destroyTexture = texture => {
    gone.add(texture);
    destroyTexture(texture);
  };
  ports.queue.submit = function (...buffers) {
    for (; seen < ports.calls.length; seen++) {
      const call = ports.calls[seen];
      if (call[0] !== 'setBindGroup') continue;
      for (const { resource } of call[2].descriptor.entries)
        assert.ok(!resource.texture || !gone.has(resource.texture), 'draws with a destroyed texture');
    }
    return submit.apply(this, buffers);
  };
}

for (const [name, pressure] of backends)
  for (const seed of [2, 3, 8, 16])
    test(`TPS ${name} sequence ${seed}`, async () => {
      const next = random(seed * 7919),
        pick = count => Math.floor(next() * count),
        limit = seed % 3 === 0 ? 5 * MiB : undefined;
      let left, live;
      const options = { enableEffects: true };
      if (name === 'WebGPU') options.enableLayers = true;
      if (limit !== undefined) options.maxReadyPageBytes = limit;
      await pressure(options, async world => {
        const { page, show, draw, idle, host, memory, held, engine, scope, hold, release, ports, images, backend } =
          world;
        watchDeleted(backend, ports);
        left = memory;
        live = held;
        const smaller = egret.createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' }),
          nodes = [];
        for (let i = 0; i < 14; i++)
          nodes.push(
            await page([1024, 512, 700, 128, 64, 1, 512][i % 7], undefined, i % 4 === 1 ? { material: smaller } : {})
          );
        const group = scope.use(new egret.DisplayObjectContainer()),
          layers = [host.createSharedLayer2D(), host.createSharedLayer2D()],
          waits = [];
        const some = share => nodes.filter(() => next() < share),
          capture = () => engine.captureSharedFrame({ width: 64, height: 48 });
        const steps = [
          () => draw(...some(0.35)),
          () => {
            group.removeChildren();
            for (const node of some(0.35)) {
              node.scaleX = node.scaleY = 1 + 29 * pick(2);
              group.addChild(node);
            }
            group.renderEffect = { blurRadius: 1 + pick(3) };
            draw(group);
          },
          hold,
          release,
          () => void (memory.capacity = [Infinity, 3 * MiB, 6 * MiB, 10 * MiB, memory.live][pick(5)]),
          () => {
            show(...some(0.3));
            waits.push(layers[pick(2)].update(capture()).catch(ignore));
          },
          () => {
            show(...some(0.3));
            const upload = host.stageSharedFrame(capture()),
              used = next() < 0.7;
            waits.push(upload.ready.then(() => (used ? upload.submit().completed : upload.dispose())).catch(ignore));
          },
          () => {
            const ready = layers.filter(({ state }) => state === 'ready');
            show(...some(0.2));
            host.renderSharedFrameWithLayers(
              capture(),
              ready.map(layer => ({ layer, x: 0, y: 0, width: 64, height: 48 }))
            );
          },
          async () => {
            if (backend !== 'webgl2' || next() < 0.6) return;
            release();
            memory.capacity = Math.max(memory.capacity, MiB);
            ports.lose();
            held.clear();
            memory.live = 0;
            ports.errors.length = 0;
            await tick();
            ports.restore();
            await host.whenReady();
          }
        ];
        for (let i = 0; i < 300; i++) {
          // Half of the steps draw.
          const step = steps[next() < 0.5 ? 0 : pick(steps.length)];
          try {
            await step();
          } catch (error) {
            // Refused before it began, or not drawn for want of memory; anything else is a failure of the Host.
            assert.match(String(error.code), /_(?:BACKPRESSURE|OUT_OF_MEMORY)$/, error.stack);
          }
          if (next() < 0.55) {
            release();
            await tick();
            if (next() < 0.5) hold();
          }
          assert.equal(host.getStatus().state, 'active', String(host.getStatus().firstFailure?.cause?.stack));
          if (limit !== undefined) assert.ok(images().readyBytes <= limit, 'more ready than the limit');
        }
        memory.capacity = Infinity;
        release();
        for (let i = 0; i < 8; i++) {
          await tick();
          await idle().catch(ignore);
        }
        await Promise.all(waits);
        for (let i = 0; i < 6; i++) {
          assert.equal(draw(...nodes).ok, true);
          await tick();
          await idle();
        }
        const pages = images();
        assert.deepEqual([pages.reservedCreditBytes, pages.pinnedReadyBytes], [0, 0]);
        assert.equal(pages.allocatedLogicalBytes, pages.readyBytes);
        assert.equal(host.getSharedStatus().pendingCanonicalBytes, 0);
        if (backend === 'webgl2') assert.equal(ports.errors.length, 0);
        for (const layer of layers) layer.dispose();
      });
      assert.equal(left.live, 0, [...live.values()].map(({ width, height }) => width + 'x' + height).join());
    });
