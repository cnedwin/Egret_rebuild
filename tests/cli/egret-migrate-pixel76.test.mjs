// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import * as engine from '@egret/engine';
import * as display from '@egret/engine/display';
import { createLegacyBindings } from '../../tools/egret-migrate/legacy-web.mjs';
import { createLegacyPixelHit } from '../../tools/egret-migrate/compat/legacy-pixel.mjs';

async function scene(t, features = display) {
  const sdk = { ...engine, ...features };
  const game = await sdk.createEngine({
    host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
  });
  t.after(() => game.dispose());
  const scope = game.createScope();
  const type = sdk.createAssetType('fixture.alpha', sdk.isTexture);
  // The two pages have complementary holes. Alpha 1 is already solid in Egret 5.
  const pages = [
    [0, 1, 0, 255, 255, 0, 255, 0],
    [1, 0, 255, 0, 0, 255, 0, 255]
  ];
  game.assets.register(type, {
    load(ref) {
      if (ref.id === 'bc7.ktx2')
        return sdk.createTexture(
          sdk.createCompressedImageData2D({ width: 4, height: 4, format: 'bc7', blocks: new Uint8Array(16) })
        );
      const pixels = new Uint8Array(32);
      pages.shift().forEach((alpha, i) => {
        pixels[4 * i + 3] = alpha;
      });
      return sdk.createTexture(sdk.createImageData2D({ width: 4, height: 2, pixels }));
    },
    dispose(texture) {
      texture.dispose();
    }
  });
  const { api, mount } = createLegacyBindings(
    sdk,
    {
      engine: game,
      scope,
      stage: game.stage,
      pointer: { events: { tap: sdk.createEventType('tap', { bubbles: true }) } },
      loadTexture: async url => scope.use(await game.assets.acquire(sdk.createAssetRef(type, url)))
    },
    {
      width: 160,
      height: 100,
      projectId: 'pixel_fixture',
      theme: { themePath: 'r/a.thm.json', skins: {}, exmls: [] },
      resources: {
        root: 'r/',
        configUrl: 'r/c.json',
        resources: [
          { name: 'atlas', type: 'json', url: 'atlas.json' },
          { name: 'bc7', type: 'image', url: 'bc7.ktx2' },
          ...['a', 'b'].map(name => ({ name, type: 'image', url: name + '.png' }))
        ]
      },
      sheets: [
        {
          name: 'atlas',
          page: 'a',
          subkeys: ['turn'],
          frames: [
            {
              name: 'turn',
              x: 1,
              y: 0,
              width: 2,
              height: 3,
              offsetX: 1,
              offsetY: 1,
              sourceWidth: 4,
              sourceHeight: 5,
              rotated: true
            }
          ]
        }
      ]
    },
    { storage: () => ({}) }
  );
  const { egret, RES } = api;
  const root = new egret.Sprite();
  await mount(root);
  await RES.loadConfig('r/c.json', 'r/');
  const a = await RES.getResAsync('a');
  const b = await RES.getResAsync('b');
  const back = new egret.Sprite();
  back.hitArea = { x: 0, y: 0, width: 160, height: 100 };
  back.touchEnabled = true;
  root.addChild(back);
  const top = scope.use(new egret.Bitmap(a));
  top.touchEnabled = true;
  root.addChild(top);
  return {
    top,
    back,
    a,
    b,
    egret,
    eui: api.eui,
    root,
    scope,
    RES,
    stage: game.stage,
    pick: (x, y) => game.stage.hitTest(x, y)
  };
}

test('pixel mode targets the legacy bitmap, lets holes through and follows transforms, replacement and teardown', async t => {
  const { top, back, b, pick, stage } = await scene(t);
  assert.equal(top.pixelHitTest, false);
  assert.equal(pick(0.5, 0.5), top);
  assert.equal(top.hitTestPoint(0.5, 0.5, true), false);
  assert.equal(top.hitTestPoint(0.5, 0.5), true);
  top.pixelHitTest = true;
  assert.equal(pick(0.5, 0.5), back);
  assert.equal(pick(1.5, 0.5), top);
  assert.equal(pick(4, 0.5), back);
  assert.equal(display.getPixelHitStats(stage).active, 1);
  top.width = 40;
  top.height = 20;
  top.x = 80;
  top.y = 40;
  top.anchorOffsetX = 3;
  top.rotation = 90;
  top.scaleY = -0.5;
  const at = (x, y) => {
    const p = top.localToGlobal(x, y);
    assert.equal(top.hitTestPoint(p.x, p.y, true), pick(p.x, p.y) === top);
    return pick(p.x, p.y);
  };
  assert.equal(at(4, 4), back);
  assert.equal(at(14, 4), top);
  top.texture = b;
  assert.equal(at(4, 4), top);
  assert.equal(at(14, 4), back);
  top.pixelHitTest = false;
  assert.equal(display.getPixelHitStats(stage).active, 0);
  assert.equal(pick(82, 51), top);
  top.pixelHitTest = true;
  top.texture = null;
  assert.equal(display.getPixelHitStats(stage).active, 0);
  assert.equal(pick(82, 51), back);
  top.texture = b;
  assert.equal(at(14, 4), back);
  top.dispose();
  assert.equal(display.getPixelHitStats(stage).active, 0);
});

test('a trimmed sheet frame keeps transparent margins and authored hit areas survive a mode switch', async t => {
  const { top, back, a, egret, pick } = await scene(t);
  const sheet = new egret.SpriteSheet(a);
  top.texture = sheet.createTexture('piece', 1, 0, 2, 2, 1, 0, 4, 2);
  top.pixelHitTest = true;
  assert.deepEqual(
    [0.5, 1.5, 2.5, 3.5].map(x => pick(x, 0.5) === top),
    [false, true, false, false]
  );
  assert.equal(pick(2.5, 1.5), top);
  top.hitArea = { x: 8, y: 0, width: 3, height: 3 };
  const area = top.hitArea;
  top.texture = a;
  top.pixelHitTest = false;
  top.pixelHitTest = true;
  assert.equal(top.hitArea, area);
  assert.equal(pick(8.5, 0.5), top);
  assert.equal(pick(1.5, 0.5), back);
  sheet.dispose();
});

test('without the display entry legacy taps keep their rectangle and explicit shape queries still sample readable RGBA', async t => {
  const log = t.mock.method(console, 'warn', () => {});
  const { top, pick } = await scene(t, {});
  top.pixelHitTest = true;
  top.width = 40;
  assert.equal(pick(2, 0.5), top);
  assert.equal(top.hitTestPoint(2, 0.5, true), false);
  assert.equal(top.hitTestPoint(12, 0.5, true), true);
  assert.equal(log.mock.calls.length, 1);
  assert.match(log.mock.calls[0].arguments[0], /LEGACY_WEB_PIXEL_HIT_UNAVAILABLE/);
});

test('an EUI Image keeps pixel picking when layout changes its size, fill mode and image source', async t => {
  const { top, back, eui, root, a, b, pick } = await scene(t);
  top.visible = false;
  const icon = new eui.Image(a);
  icon.pixelHitTest = true;
  icon.width = 8;
  icon.height = 2;
  root.addChild(icon);
  assert.equal(pick(0.5, 0.5), back);
  assert.equal(pick(3.5, 0.5), icon);
  icon.fillMode = 'repeat';
  assert.equal(pick(4.5, 0.5), back);
  assert.equal(pick(5.5, 0.5), icon);
  icon.fillMode = 'clip';
  assert.equal(pick(3.5, 0.5), icon);
  assert.equal(pick(5.5, 0.5), back);
  icon.source = b;
  assert.equal(pick(0.5, 0.5), icon);
  icon.pixelHitTest = false;
  assert.equal(pick(5.5, 0.5), icon);
});

test('a real compressed texture uses geometry without touching the RGBA getter and a replacement restores picking', async t => {
  const log = t.mock.method(console, 'warn', () => {});
  const { top, back, a, pick, RES, stage } = await scene(t);
  assert.equal(top.getChildAt(0).textureLease.value.compressedImageData, null);
  top.pixelHitTest = true;
  assert.equal(pick(0.5, 0.5), back);
  top.texture = await RES.getResAsync('bc7');
  const compressed = top.getChildAt(0).textureLease.value;
  assert.equal(compressed.compressedImageData.format, 'bc7');
  assert.throws(() => compressed.imageData, { code: 'TEXTURE_IMAGE_COMPRESSED' });
  assert.equal(display.getPixelHitStats(stage).active, 0);
  assert.equal(pick(0.5, 0.5), top);
  assert.equal(top.hitTestPoint(0.5, 0.5, true), true);
  assert.equal(log.mock.calls.length, 1);
  assert.match(log.mock.calls[0].arguments[0], /LEGACY_WEB_PIXEL_HIT_UNAVAILABLE/);
  top.texture = a;
  assert.equal(display.getPixelHitStats(stage).active, 1);
  assert.equal(pick(0.5, 0.5), back);
});

test('unavailable pages report the geometric fallback once, without reading compressed data or retrying on taps', async t => {
  const log = t.mock.method(console, 'warn', () => {});
  let reads = 0;
  const pixels = createLegacyPixelHit({
    ...display,
    copyImageData2DPixels() {
      reads++;
      throw Object.assign(new Error(), { code: 'IMAGE_DATA_UNREADABLE' });
    }
  });
  const compressed = {
    page: {
      value: {
        compressedImageData: {},
        get imageData() {
          assert.fail('A compressed sheet has no RGBA getter to read.');
        }
      }
    }
  };
  const unreadable = { value: { imageData: { width: 10, height: 10 } } };
  const node = { width: 10, height: 10 };
  for (const entry of [compressed, unreadable]) {
    assert.equal(pixels.bind(node, entry, 'scale'), false);
    assert.equal(pixels.test(node, entry, 'scale', { x: 5, y: 5 }), true);
    assert.equal(pixels.bind(node, entry, 'scale'), false);
  }
  assert.equal(reads, 1);
  assert.equal(log.mock.calls.length, 2);
  assert.equal(pixels.bind(node, { tiles: [] }, 'scale'), false);
  assert.equal(pixels.bind({ ...node, width: 4097 }, unreadable, 'scale'), false);
  assert.equal(reads, 1);
  assert.equal(log.mock.calls.length, 3);
});

test('nine-slice mapping, negative scale and singular transforms preserve hit behavior', async t => {
  const { top, back, pick, egret } = await scene(t);
  top.scale9Grid = new egret.Rectangle(1, 0, 2, 2);
  top.width = 10;
  top.pixelHitTest = true;
  assert.deepEqual(
    [0.5, 1.5, 4.5, 5.5, 8.5, 9.5].map(x => pick(x, 0.5) === top),
    [false, true, true, false, false, true]
  );
  top.x = 10;
  top.scaleX = -1;
  assert.equal(top.hitTestPoint(9.5, 0.5, true), false);
  top.scaleX = 0;
  assert.equal(top.hitTestPoint(10, 0.5, true), false);
  assert.equal(pick(10, 0.5), back);
});

test('one alpha read serves sibling bitmaps and a rotated frame with a trim offset', async t => {
  let reads = 0;
  const { top, a, scope, egret, RES, stage, pick } = await scene(t, {
    ...display,
    copyImageData2DPixels(image) {
      reads++;
      return engine.copyImageData2DPixels(image);
    }
  });
  const sibling = scope.use(new egret.Bitmap(a));
  assert.equal(reads, 0);
  top.pixelHitTest = sibling.pixelHitTest = true;
  assert.equal(reads, 1);
  assert.equal(display.getPixelHitStats(stage).active, 2);
  assert.equal(display.getPixelHitStats(stage).bytes, 1);
  sibling.dispose();
  top.texture = await RES.getResAsync('turn');
  assert.equal(reads, 1);
  assert.deepEqual(
    [1.5, 2.5, 3.5].map(y => [0.5, 1.5, 2.5, 3.5].map(x => pick(x, y) === top)),
    [
      [false, true, false, false],
      [false, false, true, false],
      [false, true, false, false]
    ]
  );
  assert.equal(reads, 1);
  assert.equal(RES.destroyRes('atlas'), true);
  assert.equal(display.getPixelHitStats(stage).active, 0);
});

test('BitmapFillMode.CLIP stops at the image edge and scale restores the full hit map', async t => {
  const { top, back, pick } = await scene(t);
  top.width = 8;
  top.pixelHitTest = true;
  top.fillMode = 'clip';
  assert.equal(pick(1.5, 0.5), top);
  assert.equal(pick(6.5, 0.5), back);
  top.fillMode = 'scale';
  assert.equal(pick(1.5, 0.5), back);
  assert.equal(pick(6.5, 0.5), top);
});
