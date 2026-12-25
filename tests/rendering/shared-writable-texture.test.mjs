// SPDX-License-Identifier: Apache-2.0
// Textures whose pixels the application replaces, on both shared Hosts over test-owned ports: what is sent for what was
// written, what a frame shows, and what is sent again after a loss. Whether a device shows it is a browser's to say.
import test from 'node:test';
import assert from 'node:assert/strict';
import { egret } from '../fixtures/gl-shared-rendering.mjs';
import { backends, MiB } from '../fixtures/texture-pressure.mjs';

const filled = (width, height, ...pixel) =>
  Uint8Array.from({ length: 4 * width * height }, (_, i) => pixel[i & 3] ?? 255);
const coded = code => error => error?.code === code;

test('WT01 a writable texture takes rectangles and refuses what does not fit', () => {
  const texture = egret.createWritableTexture(8, 6),
    pixels = () => egret.copyImageData2DPixels(texture.imageData);
  assert.ok(egret.isTexture(texture));
  assert.deepEqual([texture.width, texture.height], [8, 6]);
  assert.ok(pixels().every(value => value === 0));
  const given = filled(3, 2, 9, 8, 7, 6);
  texture.write({ x: 5, y: 4, width: 3, height: 2 }, given);
  given.fill(1);
  const after = pixels();
  for (let y = 0; y < 6; y++)
    for (let x = 0; x < 8; x++)
      assert.deepEqual(
        [...after.slice(32 * y + 4 * x, 32 * y + 4 * x + 4)],
        x > 4 && y > 3 ? [9, 8, 7, 6] : [0, 0, 0, 0]
      );
  texture.write({ x: 0, y: 0, width: 1, height: 1 }, new Uint8ClampedArray([1, 2, 3, 4]));
  assert.deepEqual([...pixels().slice(0, 4)], [1, 2, 3, 4]);
  for (const region of [
    { x: 6, y: 0, width: 3, height: 1 },
    { x: -1, y: 0, width: 1, height: 1 },
    { x: 0, y: 0, width: 0, height: 1 }
  ])
    assert.throws(() => texture.write(region, filled(3, 1)), coded('TEXTURE_REGION_INVALID'));
  assert.throws(() => texture.write({ x: 0, y: 0, width: 2, height: 1 }, filled(3, 1)), coded('TEXTURE_IMAGE_INVALID'));
  assert.throws(() => egret.createWritableTexture(0, 4), coded('TEXTURE_IMAGE_INVALID'));
  texture.dispose();
  assert.throws(() => texture.write({ x: 0, y: 0, width: 1, height: 1 }, filled(1, 1)), coded('TEXTURE_DISPOSED'));
});

for (const [name, pressure] of backends) {
  // Break caught: changing one corner of a picture sent all of it, or showed nothing.
  test(`WT02 ${name}: only what was written is sent, once, and near writes together`, () =>
    pressure({}, async ({ host, page, draw, idle, held, images }) => {
      const texture = egret.createWritableTexture(1024, 1024),
        node = await page(1024, 1024, { image: texture.imageData }),
        write = (x, y, width, height) => texture.write({ x, y, width, height }, filled(width, height, 1, 2, 3, 255));
      assert.equal(draw(node).uploaded, 4 * MiB);
      await idle();
      assert.equal(draw(node).uploaded, 0);
      await idle();
      write(10, 10, 16, 16);
      assert.equal(draw(node).uploaded, 4 * 16 * 16);
      await idle();
      assert.equal(draw(node).uploaded, 0);
      await idle();
      // Two that touch are sent as one, one far off by itself.
      write(100, 100, 16, 16);
      write(116, 100, 16, 16);
      write(900, 900, 8, 8);
      assert.equal(draw(node).uploaded, 4 * (32 * 16 + 8 * 8));
      await idle();
      // The same place again and again is one place.
      for (let i = 0; i < 20; i++) write(40, 40, 32, 32);
      assert.equal(draw(node).uploaded, 4 * 32 * 32);
      await idle();
      // More writes than are remembered one by one: what is around them, and not all of the picture.
      for (let i = 0; i < 40; i++) write(i, i, 1, 1);
      assert.ok(draw(node).uploaded <= 4 * 40 * 40);
      await idle();
      for (let i = 0; i < 100; i++) write(100 * (i % 10), 100 * Math.floor(i / 10), 16, 16);
      const { uploaded } = draw(node);
      assert.ok(uploaded >= 100 * 4 * 16 * 16 && uploaded < 1.5 * MiB, uploaded + ' bytes for a hundred small ones');
      await idle();
      assert.equal(images().readyBytes, 4 * MiB, 'it is one texture throughout');
      assert.equal([...held.values()].filter(({ width }) => width === 1024).length, 1);
      assert.equal(host.getStatus().firstFailure, null);
    }));

  // Break caught: the smaller copies went on showing the picture as it was.
  test(`WT03 ${name}: a material that samples smaller copies has them made again`, () =>
    pressure({}, async ({ page, draw, idle }) => {
      const texture = egret.createWritableTexture(256, 256),
        material = egret.createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' }),
        node = await page(256, 256, { image: texture.imageData, material }),
        chain = draw(node).uploaded;
      assert.ok(chain > 4 * 256 * 256);
      await idle();
      texture.write({ x: 0, y: 0, width: 4, height: 4 }, filled(4, 4));
      assert.equal(draw(node).uploaded, chain);
      await idle();
    }));

  // Break caught: pixels written between preparing a texture and drawing it were not on the device.
  test(`WT04 ${name}: what is written after a texture was prepared is sent with the frame that draws it`, () =>
    pressure({}, async ({ host, page, draw, idle }) => {
      const texture = egret.createWritableTexture(1024, 1024);
      assert.equal(await host.prepareSharedImages([texture.imageData]), true);
      texture.write({ x: 0, y: 0, width: 32, height: 32 }, filled(32, 32));
      assert.equal(draw(await page(1024, 1024, { image: texture.imageData })).uploaded, 4 * 32 * 32);
      await idle();
    }));
}

// Break caught: after a loss the picture came back as it was first made.
test('WT05 WebGL2: a restored context is sent the pixels as they are now', () =>
  backends[0][1]({}, async ({ host, page, draw, idle, ports, held }) => {
    const texture = egret.createWritableTexture(64, 64),
      node = await page(64, 64, { image: texture.imageData });
    draw(node);
    await idle();
    ports.lose();
    held.clear();
    texture.write({ x: 0, y: 0, width: 2, height: 2 }, filled(2, 2, 200, 100, 50, 255));
    const sent = [],
      { texSubImage2D } = ports.gl;
    ports.gl.texSubImage2D = (...args) => {
      sent.push(args[8].slice(0, 4));
      return texSubImage2D(...args);
    };
    // The Host takes the methods of a context as it starts on it.
    ports.restore();
    await host.whenReady();
    assert.equal(draw(node).uploaded, 4 * 64 * 64);
    assert.deepEqual([...sent[0]], [200, 100, 50, 255]);
  }));

// Break caught: an on-demand game drew nothing when only pixels had changed.
test('WT06 writing pixels is a change that a watched stage has', () =>
  backends[0][1]({}, async ({ engine, scope }) => {
    const watch = engine.watchDisplayRevision(scope),
      before = watch.revision,
      texture = egret.createWritableTexture(2, 2);
    assert.equal(watch.revision, before);
    texture.write({ x: 0, y: 0, width: 1, height: 1 }, filled(1, 1));
    assert.notEqual(watch.revision, before);
    watch.dispose();
  }));

// Break caught: a page first uploaded as one white pixel went on drawing white after its pixels changed.
test('WT07 WebGL2 samples a repainted white pixel and keeps the solid path for immutable white', () =>
  backends[0][1]({}, async ({ page, draw, idle, ports }) => {
    const texture = egret.createWritableTexture(1, 1),
      pixel = { x: 0, y: 0, width: 1, height: 1 },
      node = await page(1, 1, { image: texture.imageData }),
      [sampled, solid] = ports.events.filter(row => row[0] === 'linkProgram').map(row => row[1]);
    // The first draw paints the bitmap. The final draw resolves the frame.
    const programFor = async bitmap => {
      const start = ports.events.length;
      assert.equal(draw(bitmap).uploaded, 4);
      await idle();
      let current;
      for (const [name, program] of ports.events.slice(start)) {
        if (name === 'useProgram') current = program;
        if (name === 'drawArrays') return current;
      }
      assert.fail('missing bitmap draw');
    };
    texture.write(pixel, filled(1, 1));
    await programFor(node);
    texture.write(pixel, filled(1, 1, 255, 0, 0));
    assert.equal(await programFor(node), sampled);
    assert.equal(await programFor(await page(1)), solid);
  }));
