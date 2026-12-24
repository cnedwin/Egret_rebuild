// SPDX-License-Identifier: Apache-2.0
// What a frame's images cost, and what a shared Host does when the device has no room for them: public Engine and
// Host on test-owned ports. These cases state admission, order and ownership, not pixels, speed or a driver's memory.
import test from 'node:test';
import assert from 'node:assert/strict';
import { egret } from '../fixtures/gl-shared-rendering.mjs';
import { backends, MiB, pressureWebGL2 } from '../fixtures/texture-pressure.mjs';

for (const [name, pressure] of backends) {
  // Break caught: a frame was charged the whole of every image it named, uploaded or not, and refused past 64 MiB.
  test(`TP01 ${name}: one pixel of each of four images of 2048 and a fifth image is drawn, and uploads nothing again`, () =>
    pressure({}, async ({ page, draw, idle, host }) => {
      const nodes = [];
      for (const edge of [2048, 2048, 2048, 2048, 1]) nodes.push(await page(edge, edge, { x: 4 * nodes.length }));
      assert.deepEqual(draw(...nodes), { ok: true, pages: 5, uploaded: 64 * MiB + 4 });
      await idle();
      assert.deepEqual(draw(), { ok: true, pages: 5, uploaded: 0 });
      await idle();
      assert.equal(host.getStatus().state, 'active');
      assert.equal(host.getStatus().firstFailure, null);
    }));

  // Break caught: WebGL2 wrote the same pages again for each frame drawn before the first one had finished.
  test(`TP02 ${name}: a frame drawn before the last has finished uploads none of its images again`, () =>
    pressure({}, async ({ page, draw, idle, hold, release }) => {
      const nodes = [await page(256), await page(256)];
      hold();
      assert.equal(draw(...nodes).uploaded, 512 * 1024);
      assert.deepEqual(draw(), { ok: true, pages: 2, uploaded: 0 });
      release();
      await idle();
      assert.equal(draw().uploaded, 0);
      await idle();
    }));

  // Break caught: WebGL2 let the page go that came first, though it was the last one drawn.
  test(`TP03 ${name}: the image let go is the one drawn longest ago`, () =>
    pressure({ maxReadyPageBytes: 3 * MiB }, async ({ page, draw, idle }) => {
      const nodes = [];
      for (let i = 0; i < 4; i++) nodes.push(await page(512));
      const uploaded = [];
      for (const index of [0, 1, 2, 0, 3, 0, 1]) {
        uploaded.push(draw(nodes[index]).uploaded / MiB);
        await idle();
      }
      assert.deepEqual(uploaded, [1, 1, 1, 0, 1, 0, 1]);
    }));

  // Break caught: images past the budget were let go after each frame and uploaded again for the next.
  test(`TP04 ${name}: a scene of more images than the budget keeps them all while it is drawn`, () =>
    pressure({}, async ({ page, draw, idle, memory }) => {
      const nodes = [];
      for (let i = 0; i < 10; i++) nodes.push(await page(2048));
      const uploaded = [];
      for (let i = 0; i < 4; i++) {
        uploaded.push(draw(...nodes).uploaded / MiB);
        await idle();
      }
      assert.deepEqual(uploaded, [160, 0, 0, 0]);
      assert.ok(memory.live >= 160 * MiB);
    }));

  // Break caught: more than 64 images, or more than 256 kept, however small they are.
  test(`TP05 ${name}: three hundred small images are drawn and kept`, () =>
    pressure({}, async ({ page, draw, idle, images }) => {
      const nodes = [];
      for (let i = 0; i < 300; i++) nodes.push(await page(4));
      assert.deepEqual(draw(...nodes), { ok: true, pages: 300, uploaded: 300 * 64 });
      await idle();
      assert.equal(images().readyEntries, 300);
      assert.equal(draw().uploaded, 0);
      await idle();
    }));

  // Break caught: one allocation refused failed the Host for good.
  test(`TP06 ${name}: images not in use make room when the device has no more`, () =>
    pressure({ capacity: 40 * MiB }, async ({ page, draw, idle, host, held, memory, diagnostics }) => {
      const a = await page(2048),
        b = await page(2048),
        c = await page(2048);
      for (const node of [a, b]) {
        assert.equal(draw(node).ok, true);
        await idle();
      }
      // WebGL2 knows at once and draws the frame; WebGPU is told after it, and draws the next one.
      draw(c);
      await idle().catch(() => {});
      assert.equal(draw(c).ok, true);
      await idle();
      assert.equal(draw(c).uploaded, 0);
      await idle();
      assert.ok(memory.refused > 0);
      assert.equal(host.getStatus().state, 'active');
      assert.equal(host.getStatus().firstFailure, null);
      assert.ok(
        [...held.values()].some(({ width }) => width === 2048),
        'the image is held whole'
      );
      assert.ok(diagnostics.every(({ code }) => code.endsWith('_OUT_OF_MEMORY')));
    }));

  // Break caught: a scene the device cannot hold was not drawn at all.
  test(`TP07 ${name}: what does not fit whole is drawn at half its size, then left out, and the rest is drawn`, () =>
    pressure({ capacity: 38 * MiB }, async ({ page, draw, idle, host, held, memory }) => {
      const nodes = [await page(64)];
      for (let i = 0; i < 4; i++) nodes.push(await page(2048));
      const settle = async () => {
        for (let i = 0; i < 6; i++) {
          draw(...nodes);
          await idle().catch(() => {});
        }
        return [...held.values()]
          .filter(({ width, height }) => !(width === 64 && height === 48))
          .map(({ width }) => width);
      };
      const sizes = await settle();
      assert.equal(host.getStatus().state, 'active');
      assert.ok(sizes.includes(64), 'the small image is whole');
      assert.ok(sizes.includes(1024), 'an image is held at half its size');
      assert.deepEqual(draw(), { ok: true, pages: 5, uploaded: 0 });
      await idle();
      // Too little even for one half: nothing of the images is drawn, and still the frame is.
      memory.capacity = memory.live;
      const more = [await page(2048), await page(2048)];
      nodes.push(...more);
      await settle();
      assert.equal(draw().ok, true);
      await idle();
      assert.equal(host.getStatus().state, 'active');
      // Room again: after a while the images left out are asked for again, whole.
      memory.capacity = Infinity;
      for (let i = 0; i < 300; i++) {
        draw();
        await idle();
      }
      assert.equal([...held.values()].filter(({ width }) => width === 2048).length, 6);
      assert.equal(draw().uploaded, 0);
      await idle();
    }));
}

test('TP08 a limit a developer gives is kept to, and may be higher than the one a Host starts with', async () => {
  for (const [name, pressure] of backends) {
    await pressure({ maxFramePageBytes: 32 * MiB }, async ({ page, draw, host }) => {
      const nodes = [await page(2048), await page(2048), await page(1)];
      assert.equal(draw(nodes[0], nodes[1]).ok, true);
      const refused = draw(...nodes);
      assert.deepEqual(
        [refused.ok, refused.code, refused.cause, refused.uploaded],
        [false, 'FRAME_RENDER_FAILED', name.toUpperCase() + '_FRAME_BUDGET', 0]
      );
      assert.equal(host.getStatus().state, 'active');
    });
    await pressure({ maxReadyPageBytes: 256 * MiB }, async ({ page, draw, idle }) => {
      const nodes = [];
      for (let i = 0; i < 12; i++) nodes.push(await page(2048));
      for (const node of nodes) {
        draw(node);
        await idle();
      }
      assert.equal(draw(nodes[0]).uploaded, 0);
      await idle();
    });
  }
});

// Break caught: a page of a frame refused was made smaller only when no other frame was in flight. A running loop
// always has one, so every frame was tried again as it was, and none was drawn.
test('TP09 images are made smaller while a loop keeps two frames in flight', async () => {
  for (const [, pressure] of backends)
    await pressure({ capacity: 38 * MiB }, async ({ page, draw, idle, host, held, memory }) => {
      const nodes = [];
      for (let i = 0; i < 4; i++) nodes.push(await page(2048));
      for (let i = 0; i < 8; i++) {
        draw(...nodes);
        draw();
        await idle().catch(() => {});
      }
      const { refused } = memory;
      assert.deepEqual(draw(), { ok: true, pages: 4, uploaded: 0 });
      await idle();
      assert.equal(memory.refused, refused);
      const widths = [...held.values()].filter(({ width }) => width > 64).map(({ width }) => width);
      assert.equal(widths.length, 4, 'every image is held');
      assert.ok(widths.includes(1024), 'an image is held at half its size');
      assert.equal(host.getStatus().firstFailure, null);
    });
});

// Break caught: the same in WebGL2, where a driver may find out only when it draws that a texture has no room.
test('TP10 images are made smaller when WebGL2 runs out of memory at a draw, while a loop keeps two frames in flight', () =>
  pressureWebGL2({ drawnCapacity: 40 * MiB }, async ({ page, draw, idle, host, held, hold, release, ports }) => {
    const nodes = [];
    for (let i = 0; i < 4; i++) nodes.push(await page(2048));
    const small = await page(4);
    for (let i = 0; i < 12; i++) {
      hold();
      draw(small);
      draw(...nodes);
      release();
      await idle().catch(() => {});
    }
    assert.equal(ports.errors.length, 0);
    assert.equal(draw(...nodes).ok, true);
    await idle();
    assert.ok(
      [...held.values()].some(({ width }) => width === 1024),
      'an image is held at half its size'
    );
    assert.equal(host.getStatus().firstFailure, null);
  }));

const layersOf = name => (name === 'WebGPU' ? { enableLayers: true } : {});
for (const [name, pressure] of backends) {
  // Break caught: a refusal made only the pages a frame uploads smaller. With every page held already, a target that
  // did not fit beside them was asked for again in every frame, and no frame was drawn from then on.
  test(`TP11 ${name}: images held already are made smaller when an effect has no room beside them`, () =>
    pressure({ enableEffects: true }, async ({ page, draw, idle, memory, held, scope, host, diagnostics }) => {
      const nodes = [];
      for (let i = 0; i < 4; i++) nodes.push(await page(2048));
      draw(...nodes);
      await idle();
      const group = scope.use(new egret.DisplayObjectContainer());
      for (const node of nodes) {
        node.scaleX = 64;
        node.scaleY = 48;
        group.addChild(node);
      }
      group.renderEffect = { blurRadius: 3 };
      memory.capacity = 64 * MiB + 4 * 64 * 48 + 100;
      for (let i = 0; i < 4; i++) {
        draw(group);
        await idle().catch(() => {});
      }
      const told = diagnostics.length;
      assert.ok(told > 0);
      for (let i = 0; i < 20; i++) {
        assert.deepEqual(draw(), { ok: true, pages: 4, uploaded: 0 });
        await idle();
      }
      assert.equal(diagnostics.length, told);
      assert.ok(
        [...held.values()].some(({ width }) => width === 1024),
        'an image is held at half its size'
      );
      assert.equal(host.getStatus().firstFailure, null);
    }));

  // Break caught: a layer baked while a picture had no room was kept without the picture for good.
  test(`TP12 ${name}: a layer is not kept without one of its pictures, and the one before it stays`, () =>
    pressure(layersOf(name), async ({ page, show, idle, memory, engine, host }) => {
      const layer = host.createSharedLayer2D();
      const bake = async (...nodes) => {
        show(...nodes);
        const baked = layer.update(engine.captureSharedFrame({ width: 64, height: 48 })).then(
          () => 'baked',
          error => error.code
        );
        await idle().catch(() => {});
        return baked;
      };
      // Neither picture has a half: one is so small that it is worth nothing.
      const a = await page(64),
        b = await page(100);
      assert.equal(await bake(a), 'baked');
      memory.capacity = memory.live + 4 * 64 * 48 + 1000;
      for (let i = 0; i < 4; i++) assert.equal(await bake(a, b), name.toUpperCase() + '_OUT_OF_MEMORY');
      assert.equal(layer.state, 'ready');
      memory.capacity = Infinity;
      let last;
      for (let i = 0; i < 300 && last !== 'baked'; i++) last = await bake(a, b);
      assert.equal(last, 'baked');
      assert.equal(host.getStatus().firstFailure, null);
      layer.dispose();
    }));

  // Break caught: the target of a layer that had no storage was taken for a page's want of room, or not noticed.
  test(`TP13 ${name}: a layer whose own target has no room is not kept`, () =>
    pressure(layersOf(name), async ({ page, show, draw, idle, memory, held, engine, host }) => {
      const picture = await page(1024);
      draw(picture);
      await idle();
      memory.capacity = memory.live;
      const layer = host.createSharedLayer2D(),
        answers = [];
      show(picture);
      for (let i = 0; i < 4 && !answers.includes('baked'); i++) {
        layer.update(engine.captureSharedFrame({ width: 640, height: 480 })).then(
          () => answers.push('baked'),
          error => answers.push(error.code)
        );
        await idle().catch(() => {});
        await new Promise(resolve => setTimeout(resolve, 0));
        const target = [...held.values()].some(({ width, height }) => width === 640 && height === 480);
        assert.equal(answers.at(-1) === 'baked', target, answers.join());
      }
      assert.equal(answers[0], name.toUpperCase() + '_OUT_OF_MEMORY');
      assert.equal(answers.at(-1), 'baked');
      assert.equal(host.getStatus().firstFailure, null);
      layer.dispose();
    }));

  // Break caught: a developer's limit larger than the device was filled again and again, one refusal for each image.
  test(`TP14 ${name}: a limit larger than the device does not have it refuse image after image`, () =>
    pressure({ capacity: 70 * MiB, maxReadyPageBytes: 256 * MiB }, async ({ page, draw, idle, memory }) => {
      const nodes = [];
      for (let i = 0; i < 8; i++) nodes.push(await page(2048));
      for (let i = 0; i < 80; i++) {
        draw(nodes[i % 8]);
        await idle().catch(() => {});
      }
      assert.ok(memory.refused <= 2, memory.refused + ' refusals');
    }));
}

// Break caught: one context lost early, whatever the cause, kept a Host to less than a scene used for good: images
// drawn in turn were uploaded again in every frame.
test('TP15 images drawn in turn after a lost context come to stay', () =>
  pressureWebGL2({}, async ({ page, draw, idle, host, ports, memory, held }) => {
    const nodes = [];
    for (let i = 0; i < 6; i++) nodes.push(await page(2048));
    draw(...nodes);
    await idle();
    ports.lose();
    held.clear();
    memory.live = 0;
    ports.restore();
    await host.whenReady();
    let last = 0;
    for (let i = 0; i < 900; i++) {
      if (draw(nodes[i % 6]).uploaded > 0) last = i;
      await idle();
    }
    assert.ok(last < 800, 'uploads until frame ' + last);
  }));

// Break caught: the clear texel that stands for an image left out was shared between frames. When the frame that made
// it had no memory for it, the next one in flight drew with it, which failed the Host as an error of its own.
test('TP16 a frame in flight does not fail for the memory another had not', async () => {
  const pressure = backends[1][1];
  await pressure({}, async ({ page, draw, idle, host, hold, release, memory, images }) => {
    const small = await page(64),
      large = await page(100);
    draw(small);
    await idle();
    memory.capacity = memory.live + 1000;
    // The large image is refused, and left out from the next frame on.
    draw(small, large);
    await idle().catch(() => {});
    assert.equal(images().readyEntries, 1);
    hold();
    memory.capacity = memory.live;
    draw();
    memory.capacity = Infinity;
    draw();
    release();
    await idle().catch(() => {});
    assert.equal(host.getStatus().firstFailure, null);
    assert.equal(host.getStatus().state, 'active');
    assert.equal(draw().ok, true);
    await idle();
  });
});

// Break caught: a picture that keeps no pixels was read for every frame, or its failure ended the frame or the Host.
for (const [name, pressure] of backends)
  test(`TP17 ${name}: a picture that keeps no pixels is read once for each upload, and one that cannot be read is left out`, () =>
    pressure({ maxReadyPageBytes: 640 * 1024 }, async ({ page, draw, idle, host, diagnostics }) => {
      const reloadable = egret.createImageData2D[Symbol.for('egret.contracts.imageData2D.reloadable')];
      let reads = 0,
        fault;
      const image = edge =>
        reloadable(edge, edge, () => {
          reads++;
          if (fault) throw fault;
          return new Uint8Array(4 * edge * edge).fill(255);
        });
      const a = await page(256, 256, { image: image(256) }),
        b = await page(256),
        c = await page(256);
      assert.equal(draw(a).uploaded, 262144);
      await idle();
      assert.equal(draw(a).uploaded, 0);
      await idle();
      assert.equal(reads, 1);
      // Two others take its place, and it is read again when it is drawn again.
      draw(b, c);
      await idle();
      assert.equal(draw(a).uploaded, 262144);
      await idle();
      assert.equal(reads, 2);
      fault = new Error('no memory to decode');
      const lost = await page(300, 300, { image: image(300) });
      assert.deepEqual(draw(a, lost), { ok: true, pages: 2, uploaded: 0 });
      await idle();
      assert.equal(draw(a, lost).ok, true);
      await idle();
      assert.equal(reads, 3, 'it is not asked for in every frame');
      assert.deepEqual(
        diagnostics.map(({ code, phase, cause }) => [code.replace(/^WEB[A-Z0-9]+_/, ''), phase, cause.cause]),
        [['IMAGE_UNREADABLE', 'frame', fault]]
      );
      assert.equal(host.getStatus().state, 'active');
      assert.equal(host.getStatus().firstFailure, null);
      fault = undefined;
      let uploaded = 0;
      for (let i = 0; i < 40; i++) {
        uploaded += draw(a, lost).uploaded;
        await idle();
      }
      assert.equal(uploaded, 360000);
    }));
