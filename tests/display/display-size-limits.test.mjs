// SPDX-License-Identifier: Apache-2.0
// The width and height of large display trees, through the built public entry: whatever one frame can draw has a
// size, as the stage limit of pointer and hover input lets it be touched, and getBounds keeps its documented defaults.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as egret from '@egret/engine';
import { host } from '../helpers/engine.mjs';

const coded = code => error => error instanceof egret.EgretError && error.code === code;
const FRAME = Object.freeze({ width: 64, height: 48 });
const TEXTURES = egret.createAssetType('display-size-limits-textures', egret.isTexture);

async function withStage(run) {
  const engine = await egret.createEngine({ host: host().adapter }),
    scope = engine.createScope();
  try {
    await run({ engine, scope, frame: () => engine.captureSharedFrame(FRAME) });
  } finally {
    scope.dispose();
    await engine.dispose();
  }
}

// Tiles of 16 by 16 in rows of 100, as the audit's script lays out a map.
function tiles(scope, map, from, to) {
  for (let index = from; index < to; index++) {
    const tile = scope.use(new egret.Sprite());
    tile.graphics.beginFill(0x00ff00, 1).drawRect(0, 0, 16, 16).endFill();
    tile.x = (index % 100) * 16;
    tile.y = Math.floor(index / 100) * 16;
    map.addChild(tile);
  }
}

// One triangle of the unit square, repeated: legal geometry whose every use a frame and a bounds query count.
function repeatedTriangle(triangles) {
  const indices = new Uint32Array(triangles * 3);
  for (let triangle = 0; triangle < triangles; triangle++) indices.set([0, 1, 2], 3 * triangle);
  return egret.createTexturedGeometry2D({
    positions: new Float64Array([0, 0, 1, 0, 0, 1]),
    uvs: new Float64Array(6),
    lightColors: new Float64Array(12).fill(1),
    indices
  });
}

test('DS01 a container of more than 4,095 descendants has a width and a height, as the audit script reads them', () =>
  withStage(({ engine, scope }) => {
    const map = engine.stage.addChild(scope.use(new egret.DisplayObjectContainer()));
    // 4,096 children and the container: one node more than the default budget of getBounds.
    tiles(scope, map, 0, 4096);
    assert.deepEqual([map.width, map.height], [1600, 656]);
    tiles(scope, map, 4096, 5000);
    assert.deepEqual([map.width, map.height], [1600, 800]);
    map.width = 800;
    map.height = 200;
    assert.deepEqual([map.scaleX, map.scaleY, map.width, map.height], [0.5, 0.25, 800, 200]);
    // getBounds keeps its documented defaults: 4,096 nodes unless the caller asks for more.
    assert.throws(() => map.getBounds(), coded('BOUNDS_TREE_LIMIT'));
    assert.deepEqual(map.getBounds({ maxNodes: 65536 }), { x: 0, y: 0, width: 1600, height: 800 });
  }));

// A frame takes 65,536 nodes, the Stage and hidden ones included. The size of the Stage counts the same nodes, so it is
// read while the frame is drawn and refused when the frame is refused.
test('DS02 the size of a stage of exactly the nodes one frame takes is read, and one node more is refused with the frame', () =>
  withStage(({ engine, scope, frame }) => {
    const add = parent => parent.addChild(scope.use(new egret.Sprite()));
    const map = add(engine.stage);
    map.graphics.beginFill(1).drawRect(0, 0, 30, 20).endFill();
    // The Stage, the map, 255 hidden groups and 65,279 leaves. Groups keep each list of children short.
    let leaves = 255 * 256 - 1;
    for (let group = 0; group < 255; group++) {
      const parent = add(map);
      parent.visible = false;
      for (let child = 0; child < 256 && leaves > 0; child++, leaves--) add(parent);
    }
    frame();
    assert.deepEqual([engine.stage.width, engine.stage.height, map.width, map.height], [30, 20, 30, 20]);
    const extra = add(map);
    assert.throws(() => frame(), coded('FRAME_BUDGET_EXCEEDED'));
    assert.throws(() => engine.stage.width, coded('BOUNDS_TREE_LIMIT'));
    assert.throws(() => engine.stage.height, coded('BOUNDS_TREE_LIMIT'));
    extra.dispose();
    frame();
    assert.deepEqual([engine.stage.width, engine.stage.height], [30, 20]);
  }));

// A frame takes 65,536 mesh triangles besides its other content, and a bounds query counts each triangle as one
// primitive: what one frame draws can hold more primitives than the default budget of getBounds.
test('DS03 a mesh of the triangles one frame takes and a rectangle beside it have a size', () =>
  withStage(async ({ engine, scope, frame }) => {
    const texture = egret.createTexture(egret.createImageData2D({ width: 1, height: 1, pixels: new Uint8Array(4) }));
    engine.assets.register(TEXTURES, {
      async load() {
        return texture;
      },
      dispose(value) {
        value.dispose();
      }
    });
    const lease = scope.use(
      await engine.assets.acquire(egret.createAssetRef(TEXTURES, 'one'), { signal: scope.signal })
    );
    const group = engine.stage.addChild(scope.use(new egret.Sprite()));
    group.graphics.beginFill(1).drawRect(0, 0, 10, 20).endFill();
    group.addChild(scope.use(new egret.Mesh2D(lease, repeatedTriangle(65536))));
    frame();
    assert.deepEqual([group.width, group.height], [10, 20]);
    group.width = 20;
    group.height = 10;
    assert.deepEqual([group.scaleX, group.scaleY], [2, 0.5]);
    assert.throws(() => group.getBounds(), coded('BOUNDS_CONTENT_LIMIT'));
  }));
