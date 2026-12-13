// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {Lod3D, Mesh3D, PlanarReflection3D, Scene3D, createBoxGeometry3D, createPerspectiveCamera3D,
  createSphereGeometry3D, createStandardMaterial3D, exportGlb3D, loadGltf3D} from '@egret/engine/world3d';
import {texture} from '../../Wing/tests/model-lod-fixture.mjs';
import {preparePortableGlb} from './prepare-portable-glb.mjs';
import {createPortableWorld3D, loadPortableGlb} from './portable-world3d.mjs';

const geometry = createSphereGeometry3D({widthSegments: 80, heightSegments: 60});
const source = Buffer.from(exportGlb3D(geometry));
geometry.dispose();
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const original = hash(source);
const packed = preparePortableGlb(source);
const options = {residentGeometry: true, streamGeometry: true, composableWorld3D: true};

async function open(t, bytes = packed) {
  const assets = {async *readChunks() {
    yield bytes.subarray(0, 13);
    yield bytes.subarray(13);
  }};
  const model = await loadPortableGlb(assets, 'orb.egret-model');
  t.after(() => model.dispose());
  const scene = new Scene3D(), camera = createPerspectiveCamera3D({near: .1, far: 500});
  scene.addChild(model.scene);
  const mesh = model.scene.children[0];
  return {model, scene, camera, mesh, id: mesh.geometry.id};
}

function hud(frame) {
  const bytes = new Uint8Array(24), view = new DataView(bytes.buffer);
  [0x32524745, frame, 960, 540, 0, 0].forEach((word, i) => view.setUint32(i * 4, word, true));
  return bytes;
}

function draws(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length), word = at => view.getUint32(at, true);
  assert.equal(word(0), 0x42443345);
  const count = word(16) & 65535;
  const start = bytes.length - word(8) - (word(16) >>> 16) - count * 132;
  return {batches: word(168), ids: Array.from({length: count}, (_, i) => word(start + 132 * i))};
}

function batch(world, frame) {
  const data = world.geometryBatch(1, frame, 0);
  const view = new DataView(data.buffer, data.byteOffset, data.length);
  assert.equal(view.getUint32(0, true), 0x31473345);
  return {id: view.getUint32(24, true), vertices: view.getUint32(28, true), indices: view.getUint32(32, true)};
}

test('portable preparation keeps a legacy-readable model, adds bounded indices and preserves input bytes', async t => {
  assert.equal(hash(source), original);
  assert.ok(packed.length > source.length && packed.length < 1.18 * source.length);
  assert.deepEqual(preparePortableGlb(source), packed);
  const legacy = await loadGltf3D(packed);
  t.after(() => legacy.dispose());
  const {mesh, model} = await open(t);
  assert.ok(mesh instanceof Mesh3D);
  assert.equal(model.scene.children.length, 1);
  assert.equal(mesh.geometry.drawCount, 28800);
  assert.equal(mesh.material, model.materials[0]);
  assert.deepEqual(legacy.geometries[0].index.data, mesh.geometry.index.data);
});

test('E3DB uses a smaller E3G1 index stream, replays that same tick and returns to the retained near model', async t => {
  const data = await open(t);
  const {camera, mesh, id} = data, geometry = mesh.geometry, material = mesh.material;
  const world = createPortableWorld3D(() => data, options);
  const frame = (index, z) => {
    camera.setPosition(0, 0, z).lookAt(0, 0, 0);
    return draws(world.encode(hud(index), new Map(), 1, index - 1));
  };
  assert.deepEqual(frame(0, 2), {ids: [id], batches: 1});
  assert.deepEqual(batch(world, 0), {id, vertices: geometry.vertexCount, indices: 28800});
  const far = frame(1, 80);
  assert.notEqual(far.ids[0], id);
  const definition = batch(world, 1);
  assert.equal(definition.id, far.ids[0]);
  assert.equal(definition.vertices, geometry.vertexCount);
  assert.ok(definition.indices > 0 && definition.indices <= 14400);
  assert.equal(mesh.geometry, geometry);
  assert.equal(mesh.material, material);
  assert.equal(mesh.parent, data.model.scene);
  assert.equal(mesh.visible, true);
  assert.deepEqual(frame(2, 2), {ids: [id], batches: 0});
  assert.deepEqual(frame(3, 80), {ids: far.ids, batches: 0});
  camera.setPosition(0, 0, 2);
  assert.deepEqual(draws(world.recover(1, 3)), far);
  assert.deepEqual(batch(world, 3), definition);
  assert.equal(mesh.geometry.drawCount, 28800);
});

test('a textured far level reuses the original page, material and public mesh', async t => {
  const bytes = texture(source), expected = hash(bytes);
  const data = await open(t, preparePortableGlb(bytes)), {model, camera, mesh, id} = data;
  const [page] = model.pages, material = mesh.material;
  assert.equal(hash(bytes), expected);
  assert.equal(model.pages.length, 1);
  assert.equal(page.source, material.map.source);
  assert.deepEqual([...page.pixels()], [45,89,126,255,100,194,42,255]);
  const world = createPortableWorld3D(() => data, options);
  camera.setPosition(0,0,80).lookAt(0,0,0);
  const result = draws(world.encode(hud(0), new Map([[page.source,page.slot]]), 1, -1));
  assert.notEqual(result.ids[0], id);
  assert.equal(batch(world, 0).id, result.ids[0]);
  assert.equal(mesh.geometry.id, id);
  assert.equal(mesh.material, material);
  assert.equal(material.map.source, page.source);
  model.dispose();
  assert.throws(() => page.pixels(), /disposed/);
});

test('legacy profiles, authored levels, shared draws, changed materials and edits stay on original triangles', async t => {
  const data = await open(t), {scene, camera, mesh, id} = data;
  camera.setPosition(0, 0, 80).lookAt(0, 0, 0);
  const legacy = createPortableWorld3D(() => data, {...options, composableWorld3D: false, instancing: true});
  legacy.encode(hud(0), new Map(), 1, -1);
  assert.equal(batch(legacy, 0).id, id);
  const world = createPortableWorld3D(() => data, options);
  const next = index => draws(world.encode(hud(index), new Map(), 1, index - 1)).ids;
  const copy = mesh.clone();
  scene.addChild(copy);
  assert.deepEqual(next(0), [id, id]);
  copy.removeFromParent();
  const group = new Lod3D().addLevel(data.model.scene);
  scene.addChild(group);
  assert.deepEqual(next(1), [id]);
  scene.addChild(data.model.scene);
  group.removeFromParent();
  const authored = mesh.material;
  mesh.material = createStandardMaterial3D();
  assert.deepEqual(next(2), [id]);
  mesh.material.dispose();
  mesh.material = authored;
  assert.notDeepEqual(next(3), [id]);
  mesh.geometry.index.touch();
  assert.deepEqual(next(4), [id]);
});

test('a real native mirror can include the loaded model without inserting a camera-dependent group', async t => {
  const data = await open(t);
  const mirror = new PlanarReflection3D({width: 320, height: 180});
  const ground = new Mesh3D(createBoxGeometry3D({width: 4, height: .1, depth: 4}), createStandardMaterial3D());
  t.after(() => { ground.geometry.dispose(); ground.material.dispose(); mirror.dispose(); });
  mirror.toneMapping = 'none';
  ground.material.reflectionMap = mirror.texture;
  ground.material.reflectionStrength = .4;
  data.scene.addChild(ground);
  data.model.scene.setPosition(0, 1, 0);
  data.camera.setPosition(0, 5, 80).lookAt(0, 0, 0);
  data.reflection = {mirror, plane: [0, 1, 0, 0], hidden: [ground]};
  const world = createPortableWorld3D(() => data, {...options, composableReflection: true});
  const draw = draws(world.encode(hud(0), new Map(), 1, -1));
  assert.ok(draw.ids.includes(data.id));
  assert.ok(draw.ids.includes(ground.geometry.id));
});

test('a damaged optional payload cannot break the base GLB, and an invalid source is still refused', async t => {
  const corrupt = Buffer.from(packed);
  corrupt[corrupt.length - 9] ^= 1;
  const data = await open(t, corrupt);
  data.camera.setPosition(0, 0, 80).lookAt(0, 0, 0);
  const world = createPortableWorld3D(() => data, options);
  assert.deepEqual(draws(world.encode(hud(0), new Map(), 1, -1)).ids, [data.id]);
  assert.throws(() => preparePortableGlb(source.subarray(0, source.length - 1)), /GLB/);
});
