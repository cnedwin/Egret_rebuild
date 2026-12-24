// SPDX-License-Identifier: Apache-2.0
// Pages both shared Hosts upload between frames, before a frame draws them: public Engine and Hosts on test-owned
// ports. The cases state what is written, when, and what a frame has left to do; not how long a device takes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { reportMemoryPressure } from '@egret/engine/web/game';
import { egret } from '../fixtures/gl-shared-rendering.mjs';
import { withPorts } from '../fixtures/gpu-shared-rendering.mjs';
import { backends, MiB } from '../fixtures/texture-pressure.mjs';

const pause = (ms = 1) => new Promise(resolve => setTimeout(resolve, ms));
const until = async condition => {
  for (let i = 0; i < 2000 && !condition(); i++) await pause();
  assert.ok(condition(), 'it happened');
};
const picture = (width, height = width, value = 255) =>
  egret.createImageData2D({ width, height, pixels: new Uint8Array(4 * width * height).fill(value) });
/** How many textures of this many pixels a side there are. */
const sized = (held, side) =>
  [...held.values()].filter(({ width, height }) => width === side && height === side).length;

for (const [name, pressure] of backends) {
  // Break caught: the frame that first showed a picture converted and sent all of it.
  test(`WP01 ${name}: a prepared picture is on the device before a frame draws it, which sends nothing`, () =>
    pressure({}, async ({ host, page, draw, idle, held, images }) => {
      const image = picture(1024),
        other = picture(512);
      assert.equal(await host.prepareSharedImages([image, other, image]), true);
      assert.deepEqual([sized(held, 1024), sized(held, 512), images().readyBytes], [1, 1, 5 * MiB]);
      assert.deepEqual(draw(await page(1024, 1024, { image }), await page(512, 512, { image: other, x: 1 })), {
        ok: true,
        pages: 2,
        uploaded: 0
      });
      await idle();
      assert.equal(await host.prepareSharedImages([image]), true, 'it is there already');
      assert.equal(await host.prepareSharedImages([]), true);
      assert.throws(() => host.prepareSharedImages([{}]), /OPTIONS_INVALID|options/i);
    }));

  // Break caught: a picture needed before it was all sent was sent again from the start, or drawn half written.
  test(`WP02 ${name}: a picture is sent in parts, and the frame that needs it sends what is missing`, () =>
    pressure({}, async ({ host, page, draw, idle, images, writes }) => {
      const list = [1, 2, 3].map(value => picture(2048, 2048, 99 + value)),
        nodes = [];
      for (const [x, image] of list.entries()) nodes.push(await page(2048, 2048, { image, x }));
      const done = host.prepareSharedImages(list);
      await until(() => writes().bytes > 0);
      const begun = writes().bytes;
      assert.ok(begun < 48 * MiB, 'not all in one turn');
      const frame = draw(...nodes);
      assert.deepEqual([frame.ok, frame.uploaded], [true, 48 * MiB - begun]);
      assert.equal(await done, true);
      await idle();
      assert.equal(images().readyBytes, 48 * MiB);
    }));

  // Break caught: an image of 4,096 pixels each way was refused, or its page could not be sent.
  test(`WP10 ${name}: an image of 4,096 pixels a side is drawn, and prepared in parts`, () =>
    pressure({}, async ({ host, page, draw, idle, images }) => {
      const first = await page(4096, 4096, { image: picture(4096, 4096, 100) }),
        frame = draw(first);
      assert.deepEqual([frame.ok, frame.uploaded], [true, 64 * MiB]);
      await idle();
      assert.equal(images().readyBytes, 64 * MiB);
      const second = picture(4096, 4096, 120);
      first.visible = false;
      assert.equal(await host.prepareSharedImages([second]), true);
      const drawn = draw(await page(4096, 4096, { image: second }));
      assert.deepEqual([drawn.ok, drawn.uploaded], [true, 0]);
      await idle();
    }));

  // Break caught: preparing threw away pages in use, or its promise never settled where there was no room.
  test(`WP03 ${name}: without room nothing in use goes, and the caller is told`, () =>
    pressure({ capacity: 6 * MiB }, async ({ host, page, draw, idle, held, memory }) => {
      const shown = await page(1024);
      draw(shown);
      await idle();
      assert.equal(await host.prepareSharedImages([picture(1024, 1024, 1)]), false);
      assert.equal(sized(held, 1024), 1);
      assert.ok(memory.refused > 0);
      assert.deepEqual(draw(shown), { ok: true, pages: 1, uploaded: 0 });
      await idle();
      assert.equal(host.getStatus().state, 'active');
      assert.equal(await host.prepareSharedImages([picture(256, 256, 2)]), true, 'a smaller one still fits');
    }));

  // Break caught: pictures nobody asked for took the place of ones shown a moment ago, or were uploaded in a page
  // that had just been told the memory was short.
  test(`WP04 ${name}: pictures loaded without a call wait for room to spare and for memory`, () =>
    pressure({ maxReadyPageBytes: 8 * MiB }, async ({ host, page, draw, idle, held }) => {
      const shown = await page(1024);
      draw(shown);
      await idle();
      const loaded = [picture(1024, 1024, 1), picture(1024, 1024, 2)];
      assert.equal(await host.prepareSharedImages(loaded, { ahead: true }), true, 'nobody waits for them');
      await until(() => sized(held, 1024) === 2);
      await pause(40);
      assert.equal(sized(held, 1024), 2, 'the page a frame drew lately keeps its place');
      reportMemoryPressure('critical');
      assert.equal(sized(held, 1024), 1);
      const later = picture(512, 512, 3);
      await host.prepareSharedImages([later], { ahead: true });
      await pause(60);
      assert.equal(sized(held, 512), 0);
      assert.equal(await host.prepareSharedImages([later]), true, 'asked for, it is uploaded all the same');
    }));

  // Break caught: smaller copies were left to the frame that samples them.
  test(`WP05 ${name}: the smaller copies are prepared on request`, () =>
    pressure({}, async ({ host, page, draw, held }) => {
      const image = picture(512);
      assert.equal(await host.prepareSharedImages([image], { mipmaps: true }), true);
      assert.deepEqual(
        [...held.values()].filter(({ width }) => width === 512).map(({ levels }) => levels),
        [10]
      );
      const material = egret.createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' });
      assert.equal(draw(await page(512, 512, { image, material })).uploaded, 0);
    }));

  // Break caught: a caller waited forever for a Host that had ended.
  test(`WP06 ${name}: a Host that closes answers who waits`, async () => {
    let waiting;
    await pressure({}, async ({ host }) => {
      waiting = host.prepareSharedImages([picture(2048), picture(2048), picture(2048)]);
    });
    assert.equal(await waiting, false);
  });
}

// Break caught: what was half written on a lost context was taken for written on the restored one.
test('WP07 WebGL2: pictures waiting when the context is lost are uploaded to the next one', () =>
  backends[0][1]({}, async ({ host, ports, writes, held }) => {
    const list = [1, 2, 3, 4].map(value => picture(2048, 2048, 99 + value)),
      done = host.prepareSharedImages(list);
    await until(() => writes().bytes > 0);
    ports.lose();
    held.clear();
    ports.restore();
    await host.whenReady();
    assert.equal(await done, true);
    assert.equal(sized(held, 2048), 4);
  }));

for (const [name, pressure] of backends) {
  // Break caught: a new scene of many large pictures stopped everything until all of it was converted and sent.
  test(`WP08 ${name}: a frame of more than 64 MiB of new pictures waits its turn, and not for long`, () =>
    pressure({}, async ({ host, page, draw, idle, images }) => {
      const scene = async (count, value) => {
        const nodes = [];
        for (let x = 0; x < count; x++)
          nodes.push(await page(2048, 2048, { x, image: picture(2048, 2048, value + x) }));
        return nodes;
      };
      const first = await scene(5, 100);
      assert.equal(draw(...first).ok, true, 'a Host that was not told to draws every frame');
      await idle();
      host.holdLargeFrames(250);
      assert.equal(draw(...(await scene(4, 110))).ok, true, '64 MiB are drawn at once');
      await idle();
      const next = await scene(6, 120);
      let sent = 0,
        beats = 0;
      const started = performance.now();
      for (;;) {
        const frame = draw(...next);
        sent += frame.uploaded;
        beats++;
        if (frame.ok) break;
        assert.match(frame.cause ?? frame.code, /BACKPRESSURE/);
        assert.ok(frame.uploaded < 96 * MiB);
        await pause(1);
      }
      assert.ok(beats > 1, 'it waited');
      assert.ok(performance.now() - started < 1500);
      await idle();
      assert.ok(sent <= 96 * MiB, 'nothing is sent twice');
      assert.equal(draw(...next).uploaded, 0);
      await idle();
      assert.ok(images().readyBytes >= 96 * MiB);
      assert.equal(draw(...(await scene(5, 130))).ok, true, 'and not again at once');
      await idle();
    }));
}

for (const [name, pressure] of backends) {
  // Break caught: one number stood for several things, so that nobody could tell what filled a device.
  test(`WP09 ${name}: a Host tells where the memory of images is, each byte in one place`, () =>
    pressure({}, async ({ host, page, draw, idle, hold, release, settle }) => {
      const status = () => host.getTextureStatus(),
        first = status();
      assert.deepEqual(
        [Object.values(first.bytes).every(value => value === 0), first.hitRate, first.missing, first.waiting],
        [true, 1, 0, 0]
      );
      const image = picture(1024),
        smaller = egret.createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' }),
        chain = (4 * MiB * 4) / 3,
        nodes = [
          await page(1024, 1024, { image }),
          await page(1024, 1024, { image: picture(1024), material: smaller })
        ];
      hold();
      draw(...nodes);
      const drawing = status();
      assert.ok(drawing.bytes.targets > 0, 'the frame has not finished');
      assert.equal(drawing.bytes.drawn, drawing.bytes.uploaded);
      assert.ok(Math.abs(drawing.bytes.drawn - 4 * MiB - chain) < 64);
      release();
      await settle();
      await idle();
      const rest = status();
      assert.deepEqual([rest.bytes.targets, rest.bytes.sources], [0, 8 * MiB]);
      assert.equal(rest.bytes.resident, drawing.bytes.drawn);
      assert.ok(rest.bytes.idle > 0);
      draw(...nodes);
      await idle();
      const again = status();
      assert.deepEqual([again.hits, again.misses, again.hitRate, again.bytes.uploaded], [2, 2, 0.5, 0]);
      const done = host.prepareSharedImages([picture(512)]);
      assert.deepEqual([status().waiting, status().bytes.waiting], [1, MiB]);
      await done;
      assert.deepEqual([status().waiting, status().prepared, status().bytes.waiting], [0, 1, 0]);
      assert.ok(status().budgetBytes >= 64 * MiB);
      assert.equal(status().deviceLimitBytes, undefined);
      assert.ok(Object.isFrozen(status()) && Object.isFrozen(status().bytes));
    }));
}

for (const [name, pressure] of backends) {
  // Break caught: a filter that grew a pixel a frame had two textures made and two deleted for each frame.
  test(`TS01 ${name}: a filter whose size changes a little each frame keeps its targets`, () =>
    pressure({ enableEffects: true }, async ({ scope, draw, idle, host, memory, held }) => {
      const node = scope.use(new egret.Sprite());
      node.renderEffect = { blurRadius: 1 };
      let made = 0;
      const { set } = held;
      held.set = function (...args) {
        made++;
        return set.apply(this, args);
      };
      const show = async size => {
        node.graphics.clear();
        node.graphics.beginFill(0xffffff).drawRect(0, 0, size, size).endFill();
        assert.equal(draw(node).ok, true);
        await idle();
      };
      await show(4);
      const first = made;
      for (let i = 0; i < 30; i++) await show(4 + i);
      assert.ok(made - first <= 4, made - first + ' textures for thirty sizes');
      const grown = made;
      for (let i = 0; i < 60; i++) await show(20 + 8 * Math.sin(i / 3));
      assert.ok(made - grown <= 2, made - grown + ' textures for a size that comes and goes');
      assert.ok(host.getTextureStatus().bytes.idle <= 32 * MiB);
      assert.ok(memory.live < 2 * MiB);
    }));
}

for (const [name, pressure] of backends) {
  // Break caught: a Host that failed while it prepared pictures left everyone but the first waiting for ever.
  test(`WP11 ${name}: a Host that fails answers who waits`, () =>
    pressure({}, async ({ host, ports, backend }) => {
      if (backend === 'webgl2') ports.errors.push(ports.gl.INVALID_OPERATION);
      else
        ports.hooks.beforeTexture = () => {
          throw new Error('a device that is broken');
        };
      const waiting = [1024, 512].map(side => host.prepareSharedImages([picture(side)]));
      const answers = await Promise.race([Promise.all(waiting), pause(1500).then(() => 'nobody was told')]);
      assert.deepEqual(answers, [false, false]);
      assert.equal(host.getStatus().state, 'failed');
      delete ports.hooks?.beforeTexture;
    }));

  // Break caught: the frame that sent the rest of a picture prepared in part did not tell of those bytes.
  test(`WP12 ${name}: what a frame sends of a picture that was begun before counts as sent by it`, () =>
    pressure({}, async ({ host, page, draw, idle, writes }) => {
      const image = picture(4096),
        node = await page(4096, 4096, { image });
      void host.prepareSharedImages([image]);
      await until(() => writes().bytes > 0);
      const { uploaded } = draw(node);
      assert.ok(uploaded > 0 && uploaded < 64 * MiB, 'a part of it was there');
      assert.equal(host.getTextureStatus().bytes.uploaded, uploaded);
      await idle();
    }));
}

// Break caught: the picture that was being written when the context went was given up, and its caller told `false`.
test('WP13 WebGL2: a context lost in the middle of a write costs no picture', () =>
  backends[0][1]({}, async ({ host, page, draw, idle, ports, held, images }) => {
    const list = [1, 2].map(value => picture(1024, 1024, 99 + value));
    draw(await page(1024, 1024, { image: picture(1024) }));
    await idle();
    assert.equal(host.getTextureStatus().bytes.sources, 4 * MiB);
    let binds = 0;
    ports.onCall = call => {
      if (call !== 'bindTexture' || ++binds !== 2) return;
      ports.onCall = undefined;
      held.clear();
      ports.lose();
    };
    const done = host.prepareSharedImages(list);
    await until(() => ports.onCall === undefined);
    ports.restore();
    await host.whenReady();
    assert.equal(await done, true);
    assert.deepEqual([sized(held, 1024), images().readyBytes], [2, 8 * MiB]);
    draw(await page(1024, 1024, { image: list[0] }), await page(1024, 1024, { image: list[1] }));
    await idle();
    assert.ok(host.getTextureStatus().bytes.sources <= 12 * MiB, 'an image is counted once');
  }));

// Break caught: a picture asked for before the device was there waited until a frame was drawn.
test('WP14 WebGPU: pictures asked for before the Host has started are uploaded once it has', () =>
  withPorts(async f => {
    f.canvas.width = 64;
    f.canvas.height = 48;
    Object.assign(f.hooks, { fence: fence => fence.resolve(), pop: answer => answer.resolve(null) });
    const host = f.sharedHost(),
      done = host.prepareSharedImages([picture(256)]);
    await f.ready(host);
    assert.equal(await Promise.race([done, pause(500).then(() => 'nobody was told')]), true);
  }));

// Break caught: a page written in part stayed on a device the application goes on using after the Host.
test('WP15 WebGPU: a Host that closes takes what it had begun off the device', async () => {
  let left;
  await backends[1][1]({}, async ({ host, writes, held }) => {
    left = held;
    void host.prepareSharedImages([picture(4096)]);
    await until(() => writes().bytes > 0);
    assert.equal(sized(held, 4096), 1);
  });
  assert.equal(sized(left, 4096), 0);
});

for (const [name, pressure] of backends) {
  // Break caught: a scene left while its pictures were being sent kept their room for a minute, and took the rest of it.
  test(`WP16 ${name}: the pictures of a large scene that is left again wait like any others`, () =>
    pressure({}, async ({ host, page, draw, idle, writes, held }) => {
      host.holdLargeFrames(250);
      const nodes = [];
      for (let x = 0; x < 6; x++) nodes.push(await page(4096, 4096, { x, image: picture(4096, 4096, 100 + x) }));
      const small = await page(64, 64),
        status = () => host.getTextureStatus();
      assert.equal(draw(...nodes).ok, false);
      await until(() => writes().bytes > 64 * MiB);
      for (let i = 0; i < 3; i++) {
        assert.equal(draw(small).ok, true);
        await idle();
      }
      await until(() => status().waiting === 0);
      await idle();
      assert.ok(sized(held, 4096) < 4, sized(held, 4096) + ' pictures of a scene nobody shows');
      assert.ok(status().budgetBytes <= 256 * MiB);
      host.holdLargeFrames(0);
      assert.equal(draw(...nodes).ok, true, 'and it can be shown all the same');
      await idle();
    }));
}
