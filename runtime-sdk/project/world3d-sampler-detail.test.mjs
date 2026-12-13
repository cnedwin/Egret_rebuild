// SPDX-License-Identifier: Apache-2.0
// Exercise the platform bridges without a GPU. Check the sampler codes that actually reach a draw and its retry.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEngine } from '@egret/engine';
import {
  Mesh3D,
  Scene3D,
  Texture3D,
  createBoxGeometry3D,
  createPerspectiveCamera3D,
  createStandardMaterial3D
} from '@egret/engine/world3d';
import { createIosScene } from '../ios/scene.mjs';
import { createHarmonySession } from '../harmonyos/session.mjs';
import { createAndroidPortableProject } from './portable-android.mjs';
import { createPortableWorld3D } from './portable-world3d.mjs';
import { wingWorldOptions } from './wing-profile.mjs';

function samplers(packet) {
  const view = new DataView(packet),
    word = offset => view.getUint32(offset, true);
  assert.equal(word(0), 0x42443345);
  const end = packet.byteLength - word(8),
    start = end - (word(16) >>> 16);
  if (start === end) return [];
  assert.equal(word(start), 0x31584657);
  for (let at = start + 16; at < end; at += 8 + word(at + 4)) {
    if (word(at) !== 0x31504d53) continue;
    assert.equal(word(at + 8), 0x31504d53);
    const count = word(at + 12);
    assert.equal(word(at + 4), 8 + 12 * count);
    return Array.from({ length: count }, (_, i) => [
      word(at + 16 + 12 * i),
      word(at + 20 + 12 * i),
      word(at + 24 + 12 * i)
    ]);
  }
  return [];
}

async function start(t, platform, { adaptive = true, custom = false, override, wing = false, version = 1 } = {}) {
  const width = 144,
    height = 96;
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D().setPosition(0, 0, 5);
  const geometry = createBoxGeometry3D();
  // An opaque source has no size. The page registry is the authority for the resident dimensions.
  const source = Object.freeze({});
  const pixels = new Uint8Array(1024 * 1024 * 4);
  const add = (options = {}) => {
    const map = new Texture3D(source, options);
    const material = createStandardMaterial3D({ map });
    const mesh = new Mesh3D(geometry, material);
    scene.addChild(mesh);
    t.after(() => {
      material.dispose();
      map.dispose();
    });
    return mesh;
  };
  const mesh = add();
  async function openGame(host) {
    const world = createPortableWorld3D(() => ({ scene, camera }), {
      residentGeometry: true,
      streamGeometry: true,
      composableWorld3D: true,
      composableSamplers: custom,
      ...(wing && { adaptiveAnisotropy: wingWorldOptions(host.worldAdaptiveAnisotropy).adaptiveAnisotropy })
    });
    const engine = await createEngine({ host });
    return {
      width,
      height,
      pages: [{ slot: 3, source, width: 1024, height: 1024, pixels: () => pixels, worldColor: true }],
      world3D: override ? { ...world, encode: override, recover: override } : world,
      capture: () => engine.captureSharedFrame({ width, height, clearAlpha: 0 }),
      close: () => engine.dispose()
    };
  }
  let time = 1000,
    frame = 0,
    uploads = 0;
  function upload(slot, w, h, bytes) {
    assert.equal(slot, 3);
    assert.equal(w * h * 4, bytes.byteLength);
    uploads++;
    return true;
  }
  const bridge = {
    projectFrameVersion: () => 8,
    portableWorldVersion: () => 10,
    worldInstancingVersion: () => 1,
    worldMixedMaterialsVersion: () => 1,
    worldComposableVersion: () => 20,
    ...(adaptive ? { worldAdaptiveSamplerVersion: () => version } : {}),
    now: () => time,
    pageBinaryVersion: () => 1,
    pageBinary: upload,
    upload,
    releasePage() {}
  };
  const android = platform === 'Android';
  const session = android
    ? createAndroidPortableProject({ width, height, openGame }, bridge)
    : createIosScene(bridge, openGame);
  t.after(async () => {
    try {
      await session.close();
    } finally {
      geometry.dispose();
    }
  });
  await session.start();
  if (!android) assert.ok(session.publish());
  return {
    mesh,
    map: mesh.material.map,
    material: mesh.material,
    add,
    scene,
    geometry,
    get uploads() {
      return uploads;
    },
    advance(count = 1, delta = 50) {
      let packet;
      for (let i = 0; i < count; i++) {
        time += delta;
        packet = session.frame(android ? time : frame, 1, frame - 1);
        frame++;
      }
      return packet;
    },
    recover: () => session.recoverWorldFrame(1, frame - 1)
  };
}

test('Only a negotiated GLES Wing player marks legal anisotropy and retains the marker on recovery', async t => {
  for (const [platform, version, wing, adapts] of [
    ['Android', 2, true, true],
    ['Android', 2, false, false],
    ['Android', 1, true, false],
    ['Android', 0, true, false],
    ['iOS', 1, true, false]
  ]) {
    const f = await start(t, platform, { custom: true, wing, version });
    f.map.anisotropy = 8;
    const expected = [[0, 0, (7 << 7) | (adapts ? 0x2000 : 0)]];
    assert.deepEqual(samplers(f.advance()), expected);
    assert.equal(f.map.anisotropy, 8);
    f.map.anisotropy = 1;
    assert.deepEqual(samplers(f.recover()), expected);
    assert.deepEqual(samplers(f.advance()), []);
    f.map.anisotropy = 8;
    f.map.magFilter = 'nearest';
    assert.throws(() => f.advance(), /sampler/i);
  }
});

test('HarmonyOS negotiates Wing anisotropy independently of ordinary sampler support', async t => {
  for (const [samplers, adaptive] of [[false, true], [true, false], [true, true]]) {
    let negotiated;
    const session = createHarmonySession(async host => {
      negotiated = host.worldAdaptiveAnisotropy;
      return { width: 1, height: 1, pages: [], capture() {}, close() {} };
    }, {}, undefined, {
      mixedWorld3D: true,
      instancedWorld3D: true,
      composableWorld3D: true,
      composableSamplers: samplers,
      adaptiveAnisotropy: adaptive
    });
    t.after(() => session.close());
    await session.ready;
    assert.equal(negotiated, samplers && adaptive ? true : undefined);
  }
});

for (const platform of ['Android', 'iOS']) {
  test(
    platform + ' adjusts default PBR samplers without an opt-in, replays a snapshot and restores full detail',
    async t => {
      const f = await start(t, platform);
      const version = f.map.version;
      assert.deepEqual(samplers(f.advance()), []);
      assert.deepEqual(samplers(f.advance(40)), [[0, 0, 0x800]]);
      const low = f.advance(40);
      assert.deepEqual(samplers(low), [[0, 0, 0x1000]]);
      assert.equal(new DataView(low).getUint32(168, true), 0, 'no geometry reupload');
      f.mesh.setScale(2);
      assert.deepEqual(samplers(f.advance()), [], 'a prominent visible mesh keeps full detail');
      assert.deepEqual(samplers(f.recover()), []);
      f.mesh.setScale(1);
      assert.deepEqual(samplers(f.advance()), [[0, 0, 0x1000]]);
      f.map.magFilter = 'nearest';
      assert.deepEqual(samplers(f.recover()), [[0, 0, 0x1000]], 'recovery uses the captured sampler');
      f.map.magFilter = 'linear';
      f.material.alphaMode = 'mask';
      assert.deepEqual(samplers(f.advance()), [], 'alpha cutouts keep the authored sampler');
      f.material.alphaMode = 'opaque';
      assert.deepEqual(samplers(f.advance()), [[0, 0, 0x1000]]);
      // The first one-second window also contains the two slower draws above.
      assert.deepEqual(samplers(f.advance(660, 1000 / 60)), [[0, 0, 0x800]]);
      assert.deepEqual(samplers(f.advance(600, 1000 / 60)), []);
      assert.equal(f.uploads, 1);
      assert.equal(f.map.version, version);
    }
  );

  test(
    platform + ' keeps legacy sampling and still requires opt-in for authored addressing and anisotropy',
    async t => {
      const old = await start(t, platform, { adaptive: false });
      assert.deepEqual(samplers(old.advance(81)), []);
      for (const options of [{ wrapS: 'clamp' }, { anisotropy: 4 }]) {
        const f = await start(t, platform);
        f.advance(41);
        Object.assign(f.map, options);
        assert.throws(() => f.advance(), /sampler/i);
      }
      const custom = await start(t, platform, { custom: true });
      custom.map.wrapS = 'clamp';
      custom.map.wrapT = 'mirror';
      assert.deepEqual(samplers(custom.advance()), [[0, 0, 9]]);
      assert.deepEqual(samplers(custom.advance(40)), [[0, 0, 0x809]]);
      custom.map.anisotropy = 4;
      assert.deepEqual(samplers(custom.advance(40)), [[0, 0, 9 | (3 << 7)]]);
      custom.map.anisotropy = 1;
      custom.map.mipmaps = false;
      assert.deepEqual(samplers(custom.advance()), [[0, 0, 9 | 64]]);
    }
  );

  test(platform + ' validates sampler bits on initial delivery and recovery', async t => {
    const f = await start(t, platform);
    const packet = f.advance(41);
    assert.deepEqual(samplers(packet), [[0, 0, 0x800]]);
    const view = new DataView(packet);
    const codeAt = packet.byteLength - view.getUint32(8, true) - 4;
    assert.equal(view.getUint32(codeAt, true), 0x800);
    const override = () => new Uint8Array(packet);
    for (const [custom, adaptive, codes] of [
      [false, true, [1, 0x801]],
      [true, false, [0x800]],
      [true, true, [0x840, 0x1080, 0x1800, 0x2085]]
    ]) {
      const altered = await start(t, platform, { custom, adaptive, override });
      for (const code of codes) {
        view.setUint32(codeAt, code, true);
        assert.throws(() => altered.advance(), /auxiliary packet/);
        assert.throws(() => altered.recover(), /auxiliary packet/);
      }
    }
  });
}

test('optional floors yield to the original 64-state and 1024-row sampler limits', async t => {
  const f = await start(t, 'Android', { custom: true });
  assert.deepEqual(samplers(f.advance(41)), [[0, 0, 0x800]]);
  const wraps = ['repeat', 'clamp', 'mirror'];
  const variants = Array.from({ length: 64 }, (_, i) =>
    f.add({
      wrapS: wraps[i % 3],
      wrapT: wraps[Math.floor(i / 3) % 3],
      anisotropy: 2 + Math.floor(i / 9)
    })
  );
  const rows = samplers(f.advance());
  assert.equal(new Set(rows.map(row => row[2])).size, 64);
  assert.ok(rows.every(row => row[2] < 0x800));
  for (const mesh of variants) mesh.visible = false;
  // Distinct materials keep the identical boxes from being folded into one instanced draw.
  const materials = Array.from({ length: 1024 }, () => createStandardMaterial3D({ map: f.map }));
  t.after(() => {
    for (const material of materials) material.dispose();
  });
  for (const material of materials) f.scene.addChild(new Mesh3D(f.geometry, material));
  const large = f.advance();
  assert.equal(new DataView(large).getUint32(16, true) & 0xffff, 1025);
  assert.deepEqual(samplers(large), []);
  assert.deepEqual(samplers(f.recover()), []);
  assert.equal(f.uploads, 1);
});
