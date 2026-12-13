// SPDX-License-Identifier: Apache-2.0
// Controlled Android/iOS bridge receipts. The native Metal fixture checks both actual role allocations.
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
import { createAndroidPortableProject } from './portable-android.mjs';
import { createPortableCompressedPage, createPortableWorld3D } from './portable-world3d.mjs';
import { inspectEtc2Packet } from './world-etc2-packet.mjs';

function authored(slot = 3, edge = 1024, marker = 10) {
  const levels = [];
  for (let side = edge; side > 0; side >>= 1)
    levels.push(new Uint8Array(Math.ceil(side / 4) ** 2 * 16).fill(marker + levels.length));
  return createPortableCompressedPage(
    slot,
    { format: 'etc2-rgba8', width: edge, height: edge, levels },
    { worldColor: true, worldData: true }
  );
}

const rgba = new Uint8Array(2048 * 2048 * 4);
function plain(slot) {
  return { slot, source: {}, width: 2048, height: 2048, pixels: () => rgba };
}

async function start(t, platform, { native = {}, initial = [authored()] } = {}) {
  const width = 144,
    height = 96,
    android = platform === 'Android';
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D().setPosition(0, 0, 8);
  const geometry = createBoxGeometry3D();
  const add = (page, options = {}, data = false) => {
    const map = new Texture3D(page.source, { colorSpace: data ? 'linear' : 'srgb', flipY: false, ...options });
    const material = createStandardMaterial3D(data ? { occlusionMap: map } : { map });
    const mesh = new Mesh3D(geometry, material);
    scene.addChild(mesh);
    t.after(() => {
      material.dispose();
      map.dispose();
    });
    return mesh;
  };
  const meshes = initial.map(page => add(page));
  const world = createPortableWorld3D(() => ({ scene, camera }), {
    residentGeometry: true,
    streamGeometry: true,
    composableWorld3D: true,
    composablePbrMaps: true,
    composableSamplers: true
  });
  let pages = initial;
  const openGame = async host => {
    const engine = await createEngine({ host });
    return {
      width,
      height,
      pages,
      currentPages: () => pages,
      world3D: world,
      capture: () => engine.captureSharedFrame({ width, height, clearAlpha: 0 }),
      close: () => engine.dispose()
    };
  };
  let time = 1000,
    id = 0,
    refused = false;
  const packets = [],
    selections = [],
    ordinary = [];
  function packet(slot, bytes) {
    const info = inspectEtc2Packet(bytes);
    packets.push([slot, info.width, info.levelCount, info.roles, info.payloadBytes, bytes[20], bytes.at(-1)]);
    if (!android) selections.push([slot, info.width]);
    bytes.fill(0);
    return !refused;
  }
  function upload(slot, w, h, bytes) {
    ordinary.push([slot, w, h, bytes.byteLength]);
    return true;
  }
  const bridge = {
    projectFrameVersion: () => 8,
    portableWorldVersion: () => 10,
    worldInstancingVersion: () => 1,
    worldMixedMaterialsVersion: () => 1,
    worldComposableVersion: () => 20,
    worldCompressedEtc2Version: () => 1,
    worldAdaptiveSamplerVersion: () => 1,
    worldTextureResidencyVersion: () => 1,
    pageBinaryVersion: () => 1,
    pageBinary: upload,
    upload,
    releasePage() {},
    release() {
      return true;
    },
    now: () => time,
    pageEtc2(slot, text) {
      const bytes = Buffer.from(text, 'base64');
      selections.push([slot, bytes.readUInt32LE(4)]);
      return packet(slot, bytes);
    },
    pageEtc2Level(slot, first) {
      selections.push([slot, pages.find(p => p.slot === slot).width >> first]);
      return !refused;
    },
    uploadEtc2(slot, buffer) {
      return packet(slot, new Uint8Array(buffer));
    },
    ...native
  };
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
    packets,
    selections,
    ordinary,
    initial,
    meshes,
    add,
    setPages(next) {
      pages = next;
    },
    refuse(value) {
      refused = value;
    },
    advance(n = 1) {
      let packet;
      for (let i = 0; i < n; i++) {
        time += 50;
        packet = session.frame(android ? time : id, 1, id - 1);
        id++;
      }
      return packet;
    },
    recover: () => session.recoverWorldFrame(1, id - 1),
    republish: () => session.publish()
  };
}

for (const platform of ['Android', 'iOS']) {
  test(
    platform +
      ' reduces one complete ETC2 page only under pressure, restores the immutable chain and skips repeated uploads',
    async t => {
      const f = await start(t, platform),
        [page] = f.initial;
      page.source.levels.forEach(level => level.fill(233));
      f.advance(100);
      assert.deepEqual(f.selections, [[3, 1024]]);
      f.setPages([page, plain(4), plain(5)]);
      f.advance();
      assert.deepEqual(f.selections, [
        [3, 1024],
        [3, 256]
      ]);
      f.recover();
      f.advance(10);
      assert.equal(f.selections.length, 2);
      f.setPages([page]);
      f.advance(10);
      assert.deepEqual(f.selections, [
        [3, 1024],
        [3, 256],
        [3, 1024]
      ]);
      const full = [3, 1024, 11, 3, 1398128, 10, 20];
      assert.deepEqual(f.packets, platform === 'Android' ? [full] : [full, [3, 256, 9, 3, 87408, 12, 20], full]);
      assert.deepEqual(f.ordinary, [
        [4, 2048, 2048, 16777216],
        [5, 2048, 2048, 16777216]
      ]);
      assert.equal(f.meshes[0].material.map.version, 1);
      if (platform === 'iOS') {
        assert.ok(f.republish());
        assert.deepEqual(f.packets.at(-1), full);
      }
    }
  );
  test(
    platform + ' honours the finest visible colour or linear demand, explicit sampling and version changes',
    async t => {
      const f = await start(t, platform),
        [page] = f.initial;
      const other = f.add(page, { wrapS: 'clamp' }, true);
      f.setPages([page, plain(4), plain(5)]);
      f.advance(100);
      assert.deepEqual(f.selections, [[3, 1024]]);
      other.visible = false;
      f.advance();
      assert.deepEqual(f.selections.at(-1), [3, 256]);
      const cutout = f.add(page);
      cutout.material.alphaMode = 'mask';
      f.advance();
      assert.deepEqual(f.selections.at(-1), [3, 1024]);
      cutout.visible = false;
      f.advance();
      assert.deepEqual(f.selections.at(-1), [3, 256]);
      f.meshes[0].material.map.touch();
      f.advance(10);
      assert.deepEqual(f.selections, [
        [3, 1024],
        [3, 256],
        [3, 1024],
        [3, 256],
        [3, 1024]
      ]);
    }
  );
  test(platform + ' limits swaps per accepted packet and backs off after a refused optional level', async t => {
    const f = await start(t, platform, { initial: [authored(), authored(6, 512)] });
    f.advance(100);
    f.setPages([...f.initial, plain(4), plain(5)]);
    f.refuse(true);
    f.advance();
    f.refuse(false);
    assert.deepEqual(f.selections, [
      [3, 1024],
      [6, 512],
      [3, 256]
    ]);
    f.advance(119);
    assert.deepEqual(f.selections.slice(2), [
      [3, 256],
      [6, 256]
    ]);
    f.advance();
    assert.deepEqual(f.selections.slice(2), [
      [3, 256],
      [6, 256],
      [3, 256]
    ]);
    f.setPages(f.initial);
    f.advance();
    assert.deepEqual(f.selections.at(-1), [3, 1024]);
    f.advance();
    assert.deepEqual(f.selections.at(-1), [6, 512]);
  });
  test(platform + ' leaves older, incompatible and nonadaptive hosts on their original page', async t => {
    for (const native of [
      { worldTextureResidencyVersion: undefined },
      { worldTextureResidencyVersion: () => 2 },
      {
        worldTextureResidencyVersion() {
          throw new Error('unavailable');
        }
      },
      { diagnostics: true },
      { worldAdaptiveSamplerVersion: undefined }
    ]) {
      const f = await start(t, platform, { native });
      f.setPages([...f.initial, plain(4), plain(5)]);
      f.advance(100);
      assert.deepEqual(f.selections, [[3, 1024]]);
    }
  });
}

test('iOS exchanges two slot identities without dropping demand or replacing a fresh upload twice', async t => {
  const f = await start(t, 'iOS', { initial: [authored(), authored(6, 512, 50)] });
  const pressure = [plain(4), plain(5)];
  f.advance(100);
  f.setPages([...f.initial, ...pressure]);
  f.advance(2);
  assert.deepEqual(f.selections.slice(-2), [
    [3, 256],
    [6, 256]
  ]);
  const swapped = f.initial.map((page, i) =>
    createPortableCompressedPage(i ? 3 : 6, page.source, { worldColor: true, worldData: true })
  );
  f.setPages([...swapped, ...pressure]);
  f.advance();
  assert.deepEqual(f.selections.slice(4), [
    [6, 1024],
    [3, 512]
  ]);
  f.advance(2);
  assert.deepEqual(f.selections.slice(6), [
    [6, 256],
    [3, 256]
  ]);
  assert.deepEqual(
    f.packets.slice(6).map(p => p[5]),
    [12, 51]
  );
  assert.ok(f.republish());
  f.advance();
  assert.deepEqual(f.selections.slice(8), [
    [6, 1024],
    [3, 512]
  ]);
});

test('iOS never selects an oversized dual-role upload or a user-supplied uncaptured page', async t => {
  const f = await start(t, 'iOS', { initial: [authored(3, 2048), { ...authored(6) }] });
  f.setPages([...f.initial, plain(4), plain(5)]);
  f.advance(100);
  assert.deepEqual(f.selections, [
    [3, 2048],
    [6, 1024]
  ]);
});
