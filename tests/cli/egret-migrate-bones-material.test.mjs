// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import * as sdk from '@egret/engine';
import { createLegacyBones } from '../../tools/egret-migrate/legacy-bones.mjs';

import { PNG } from 'pngjs';
import { paddedBonePage } from '../../tools/egret-migrate/legacy-assets.mjs';
test('only a complete, transparent, nonoverlapping ring admits page sampling', () => {
  const atlas = {
    width: 8,
    height: 4,
    regions: [{ rect: { x: 1, y: 1, width: 2, height: 2 } }, { rect: { x: 4, y: 1, width: 2, height: 2 } }]
  };
  const data = Buffer.alloc(128);
  data[39] = 255;
  const check = () => paddedBonePage(atlas, PNG.sync.write({ width: 8, height: 4, data }));
  assert.deepEqual(check(), [
    [1, 1, 2, 2],
    [4, 1, 2, 2]
  ]);
  data[3] = 1;
  assert.equal(check(), undefined);
  data[3] = 0;
  atlas.regions[1].rect.x = 3;
  assert.equal(check(), undefined);
  atlas.regions[1].rect.x = 2;
  assert.equal(check(), undefined);
  atlas.regions[1].rect.x = 5;
  assert.ok(check());
  atlas.regions[1].rect.x = 6;
  assert.equal(check(), undefined);
  atlas.regions[1].rect.x = 5;
  atlas.regions[1].rotated = true;
  assert.equal(check(), undefined);
});

async function withActor(
  { tint, rotated = false, pixelArt = false, older = false, web = true, padded, matching = true, blendMode = 'add' },
  run
) {
  const engine = await sdk.createEngine({
    host: { surface: {}, start() {}, stop() {}, async close() {}, setTimeout: () => () => {} }
  });
  try {
    const scope = engine.createScope();
    const type = sdk.createAssetType('bone-material', sdk.isTexture);
    engine.assets.register(type, {
      async load() {
        return sdk.createTexture(sdk.createImageData2D({ width: 8, height: 4, pixels: new Uint8Array(128) }));
      },
      dispose(v) {
        v.dispose();
      }
    });
    const lease = scope.use(await engine.assets.acquire(sdk.createAssetRef(type, 'atlas')));
    const bind = [0, 0, 0, 0, 1, 1];
    const regions = [
      { name: 'plain', rect: { x: 0, y: 0, width: 4, height: 2 } },
      { name: 'other', rect: { x: 4, y: 0, width: 4, height: 2 }, rotated }
    ];
    if (padded) for (const [i, r] of regions.entries()) r.rect = { x: 1 + 3 * i, y: 1, width: 2, height: 2 };
    const data = {
      schema: 'egret.migrate-bones/1',
      schemaVersion: 1,
      name: 'test',
      atlas: { name: 'test', width: 8, height: 4, regions, paddedPage: padded && { texture: 'page', bounds: padded } },
      armatures: [
        {
          name: 'actor',
          bones: [{ name: 'root', parent: -1, bind, alpha: 1 }],
          frameRate: 8,
          defaultClip: null,
          slots: [
            {
              name: 'hand',
              bone: 0,
              displayIndex: 0,
              alpha: 1,
              colorAlpha: 1,
              colorTint: tint,
              blendMode,
              attachments: regions.map(r => ({ ...r, bind, anchor: [0, 0] }))
            }
          ],
          clips: []
        }
      ]
    };
    const api = older
      ? {
          ...sdk,
          createSharedMaterial2D(d) {
            if (d.filter === 'linear-srgb') throw new TypeError('Unsupported filter');
            return sdk.createSharedMaterial2D(d);
          }
        }
      : sdk;
    const { EgretFactory } = createLegacyBones({
      sdk: api,
      game: { engine, stage: engine.stage, scope },
      getTexture: () => lease,
      pixelArt,
      codeFilter: web,
      matchesPage: (_, n) => matching && n === 'page'
    });
    const factory = EgretFactory.factory;
    factory.parseDragonBonesData(data);
    factory.parseTextureAtlasData(data, null);
    const actor = factory.buildArmatureDisplay('actor');
    engine.stage.addChild(actor);
    const active = () => {
      const nodes = Array.from({ length: actor.numChildren }, (_, i) => actor.getChildAt(i)).filter(n => n.visible);
      assert.equal(nodes.length, 1);
      return nodes[0];
    };
    run(actor.armature.getSlots()[0], active, actor);
    actor.dispose();
  } finally {
    await engine.dispose();
  }
}
test('classic neutral slots smooth by default and allow an explicit pixel-art override', async () => {
  await withActor({}, (slot, active) => {
    const initial = active().sharedMaterial;
    assert.equal(initial.filter, 'linear-srgb');
    assert.equal(initial.samplingDomain, 'region');
    assert.equal(initial.blend, 'add-accumulate');
    slot.displayIndex = 1;
    assert.equal(active().sharedMaterial, initial);
    slot.display.smoothing = false;
    assert.equal(active().sharedMaterial.filter, 'nearest');
    slot.display.smoothing = true;
    assert.equal(active().sharedMaterial.filter, 'linear-srgb');
  });
  await withActor({ pixelArt: true }, (_, active) => assert.equal(active().sharedMaterial.filter, 'nearest'));
  await withActor({ older: true }, (_, active) => assert.equal(active().sharedMaterial.filter, 'linear'));
});
test('a newer SDK with a native frame encoder keeps a supported filter', async () => {
  await withActor({ web: false }, (slot, active) => {
    assert.equal(active().sharedMaterial.filter, 'linear');
    slot.display.smoothing = false;
    assert.equal(active().sharedMaterial.filter, 'nearest');
  });
});
test('plain slots preserve an explicitly inherited material on pose changes', async () => {
  await withActor({ blendMode: 'normal' }, (slot, active, actor) => {
    actor.sharedMaterial = sdk.createSharedMaterial2D({ blend: 'multiply-factor' });
    slot.displayIndex = 1;
    assert.equal(active().sharedMaterial, null);
    actor.sharedMaterial = null;
    slot.displayIndex = 0;
    assert.equal(active().sharedMaterial.filter, 'linear-srgb');
  });
});
test('stopped displays respond immediately to material and blend changes without advancing the pose', async () => {
  await withActor({ blendMode: 'normal' }, (slot, active, actor) => {
    const node = active();
    const previous = node.sharedMaterial;
    const multiply = sdk.createSharedMaterial2D({ blend: 'multiply-factor' });
    actor.sharedMaterial = multiply;
    assert.equal(actor.sharedMaterial, multiply);
    assert.equal(node.sharedMaterial, null);
    actor.sharedMaterial = null;
    assert.equal(node.sharedMaterial, previous);
    actor.blendMode = 'add';
    assert.equal(actor.blendMode, 'add');
    assert.equal(node.sharedMaterial, null);
    slot.display.smoothing = false;
    actor.sharedMaterial = null;
    assert.equal(node.sharedMaterial.filter, 'nearest');
    assert.equal(active(), node);
  });
  await withActor({ tint: [0.5, 1, 1, 0, 0, 0] }, (_, active, actor) => {
    const original = active().sharedMaterial;
    actor.blendMode = 'multiply';
    assert.equal(active().sharedMaterial, original);
  });
});

test('padding evidence is bound to the registered page and the converted rectangles', async () => {
  const padded = [
    [1, 1, 2, 2],
    [4, 1, 2, 2]
  ];
  for (const [options, domain] of [
    [{ padded }, 'page'],
    [{ padded, matching: false }, 'region'],
    [{ padded, rotated: true }, 'region'],
    [{ padded: [padded[0], [5, 1, 2, 2]] }, 'region']
  ]) {
    await withActor(options, (_, active) => assert.equal(active().sharedMaterial.samplingDomain, domain));
  }
});
test('sustained tint follows the actual display through rotated, hidden and custom attachments', async () => {
  await withActor({ rotated: true, tint: [0.5, 1, 1, 0, 0, 0] }, (slot, active) => {
    for (const i of [0, 1, 0, 1]) {
      slot.displayIndex = i;
      const b = active();
      assert.equal(b.sharedMaterial.light[0], 0.5);
      assert.equal(b.sharedMaterial.samplingDomain, 'region');
      assert.equal(b.sharedMaterial.blend, 'add-accumulate');
      assert.equal(slot.display, b);
      slot.visible = false;
      slot.visible = true;
      assert.equal(active(), b);
    }
    const custom = new sdk.DisplayObjectContainer();
    slot.display = custom;
    assert.equal(active(), custom);
    assert.equal(custom.sharedMaterial, null);
    slot.displayIndex = 0;
    assert.equal(active().sharedMaterial.light[0], 0.5);
  });
});
