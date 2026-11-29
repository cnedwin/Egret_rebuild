// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createEngine, Sprite } from '@egret/engine';
import {
  Scene3D, Mesh3D, Texture3D, createPerspectiveCamera3D, createPlaneGeometry3D, createStandardMaterial3D, loadGltf3D
} from '@egret/engine/world3d';
import { createPortableScene } from './portable-scene.mjs';
import { createPortableWorld3D } from './portable-world3d.mjs';
import { createWorldProjectEncoder } from './world3d-frame.mjs';

const example = new URL('../examples/portable-world3d/', import.meta.url);

test('portable static World3D emits a full Android packet, retires ownership and restores the same atlas', async () => {
  const pixels = new Uint8Array(await readFile(new URL('paint.rgba', example)));
  const model = await loadGltf3D(new Uint8Array(await readFile(new URL('gate.glb', example))));
  const source = { width: 8, height: 8, data: pixels };
  const texture = new Texture3D(source);
  const material = createStandardMaterial3D({ map: texture });
  const camera = createPerspectiveCamera3D({ fov: 60, aspect: 1, near: 0.1, far: 20 }).setPosition(0, 0, 4);
  const scene = new Scene3D();
  const mesh = new Mesh3D(model.geometries[0], material);
  scene.addChild(mesh);
  const view = () => ({ scene, camera });
  const uploads = [];
  let opaque = false;
  const player = createPortableScene({
    upload(id, width, height, data, worldColor) {
      uploads.push({ id, width, height, data: Buffer.from(data), worldColor });
      return true;
    }
  }, async host => {
    const engine = await createEngine({ host });
    const hud = new Sprite();
    engine.stage.addChild(hud);
    hud.graphics.beginFill(0x33aa77).drawRect(2, 4, 6, 8).endFill();
    return {
      width: 160, height: 120,
      pages: [{ slot: 3, source, width: 8, height: 8, pixels: () => pixels, worldColor: true }],
      world3D: createPortableWorld3D(view),
      capture: () => engine.captureSharedFrame({ width: 160, height: 120, clearAlpha: opaque ? 1 : 0 }),
      async close() {
        hud.dispose();
        texture.dispose();
        material.dispose();
        model.dispose();
        await engine.dispose();
      }
    };
  });
  try {
    await player.start();
    assert.equal(player.publish(), true);
    const first = Buffer.from(player.frame(7));
    assert.equal(first.subarray(0, 4).toString(), 'E3D2');
    const hud = first.subarray(first.length - first.readUInt32LE(8));
    assert.equal(hud.subarray(0, 4).toString(), 'EGR2');
    assert.equal(hud[16], 0);
    assert.equal(hud.readUInt32LE(20), 1);
    const pageIds = new Map([[source, 3]]);
    assert.deepEqual(first, Buffer.from(createWorldProjectEncoder()(view(), hud, pageIds)));
    assert.throws(() => createPortableWorld3D(view).encode(hud, new Map()), /live page/);
    player.pause();
    assert.throws(() => player.frame(8), /unavailable/);
    player.resume();
    assert.equal(player.publish(), true);
    assert.deepEqual(Buffer.from(player.frame(7)), first);
    assert.deepEqual(uploads, Array(2).fill({ id: 3, width: 8, height: 8, data: Buffer.from(pixels), worldColor: true }));
    mesh.setPosition(0.25, 0, 0);
    const changed = Buffer.from(player.frame(8));
    assert.equal(changed.subarray(0, 4).toString(), 'E3D2');
    assert.equal(changed.readUInt32LE(12), 1); // no unacknowledged resident geometry references
    assert.notDeepEqual(changed, first);
    material.map = undefined;
    assert.equal(Buffer.from(player.frame(9)).subarray(0, 4).toString(), 'E3D1');
    scene.fog = { kind: 'exponential', density: 0.02, color: [0, 0, 0] };
    assert.throws(() => player.frame(10), /extended lighting/);
    scene.fog = undefined;
    material.emissive.set([1, 0, 0]);
    assert.throws(() => player.frame(10), /full static/);
    opaque = true;
    assert.throws(() => player.frame(11), /transparent normal EGR2/);
  } finally { await player.close(); }
  assert.equal(model.geometries[0].isDisposed, true);
  assert.equal(texture.isDisposed, true);
  assert.throws(() => player.frame(10), /unavailable/);
});

test('solid and textured views require opt-in and a matching predecessor before referencing geometry', () => {
  const scene = new Scene3D(), camera = createPerspectiveCamera3D().setPosition(0,0,3);
  const geometry = createPlaneGeometry3D(), material = createStandardMaterial3D();
  const texture = new Texture3D({width:1,height:1,data:new Uint8Array([16,32,64,255])});
  try {
    scene.addChild(new Mesh3D(geometry,material));
    const view = () => ({scene,camera});
    const legacy = createPortableWorld3D(view);
    const resident = createPortableWorld3D(view,{residentGeometry:true});
    assert.throws(()=>createPortableWorld3D(view,{residentGeometry:1}),/boolean/);
    const hud = Buffer.alloc(24);
    hud.write('EGR2'); hud.writeUInt32LE(160,8); hud.writeUInt32LE(120,12);
    const pages = new Map([[texture.source,1]]);
    const frame = (world,tick,previous) => {
      hud.writeUInt32LE(tick,4);
      return Buffer.from(world.encode(hud,pages,7,previous)).toString('ascii',0,4);
    };
    assert.equal(frame(legacy,0,-1),'E3D1');
    assert.equal(frame(legacy,1,0),'E3D1');
    assert.equal(frame(resident,0,-1),'E3D1');
    assert.equal(frame(resident,1,0),'E3D3');
    material.map = texture;
    assert.equal(frame(resident,2,1),'E3D2');
    assert.equal(frame(resident,3,2),'E3D4');
    assert.equal(frame(resident,5,3),'E3D2');
    assert.throws(()=>resident.recover(7,3),/unavailable/);
  } finally { texture.dispose(); material.dispose(); geometry.dispose(); }
});

test('a custom World3D encoder exposes only its returned byte range across the native bridge', async () => {
  const scratch = Buffer.alloc(700,0xcc), payload = scratch.subarray(31,196);
  const whole = new Uint8Array(165);
  let recoveryBytes = payload;
  const player = createPortableScene({},async host => {
    const engine = await createEngine({host});
    return {width:32,height:32,pages:[],
      capture:()=>engine.captureSharedFrame({width:32,height:32,clearAlpha:0}),
      world3D:{encode:()=>payload,recover:()=>recoveryBytes},close:()=>engine.dispose()};
  });
  try {
    await player.start();
    for (let index = 0; index < payload.length; index++) payload[index] = index;
    const frame = player.frame(1,2,-1), recovered = player.recoverWorldFrame(2,1);
    assert.deepEqual(Buffer.from(frame),payload);
    assert.deepEqual(Buffer.from(recovered),payload);
    payload.fill(0);
    assert.equal(new Uint8Array(recovered)[1],1);
    recoveryBytes = whole;
    assert.strictEqual(player.recoverWorldFrame(2,1),whole.buffer);
  } finally { await player.close(); }
});
