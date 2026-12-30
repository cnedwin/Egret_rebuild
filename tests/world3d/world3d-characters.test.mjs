// SPDX-License-Identifier: Apache-2.0
// What the public character materials take, and what the renderers ask of a stand-in device for them.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import {
  CharacterHead3D,
  CharacterMaterial3D,
  Mesh3D,
  Object3D,
  Scene3D,
  Texture3D,
  createCharacterHead3D,
  createDirectionalLight3D,
  createEyeMaterial3D,
  createHairMaterial3D,
  createPerspectiveCamera3D,
  createPlaneGeometry3D,
  createSilkMaterial3D,
  createSkinMaterial3D,
  createStandardMaterial3D,
  disposeSubtree3D
} from '@egret/engine/world3d';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';
import { recordingGL } from '../fixtures/world3d-recording.mjs';

const picture = () => new Texture3D({ width: 1, height: 1, data: new Uint8Array(4) });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} is not ${b}`);

test('a character material takes parameters of its kind and starts with sound ones', () => {
  const skin = createSkinMaterial3D({ stylization: 0.5, scatterColor: [1, 0.4, 0.2], thickness: 0.01 });
  assert.equal(skin.kind, 'skin');
  assert.equal(skin.shading, 'standard');
  assert.equal(skin.stylization, 0.5);
  near(skin.get('thickness'), 0.01);
  assert.equal(skin.thickness, 0, 'the thickness of glass is another one');
  const color = skin.get('scatterColor', new Float32Array(3));
  near(color[1], 0.4);
  assert.equal(createEyeMaterial3D().stylization, 0);
});

test('parameters out of range or of another kind are refused by name', () => {
  const code = { code: 'WORLD3D_INPUT_INVALID' };
  assert.throws(() => createSkinMaterial3D({ stylization: 1.2 }), code);
  assert.throws(() => createSkinMaterial3D({ stylization: 1.2 }), /stylization goes from 0 to 1/);
  assert.throws(() => createSilkMaterial3D({ sheen: NaN }), code);
  assert.throws(() => createSilkMaterial3D().set('sheenRoughness', 0.1), /0\.2 to 1/);
  for (const value of [NaN, -5, 1e9, Infinity])
    assert.throws(() => createSkinMaterial3D().set('contourColor', value), /contourColor goes from 0x000000/);
  assert.throws(() => createHairMaterial3D().set('sheen', 1), /has no "sheen"/);
  assert.throws(() => createHairMaterial3D().setMap('threadMap', picture()), /no map "threadMap"/);
  assert.throws(() => createSkinMaterial3D({ faceShadowMap: 'face.png' }), /faceShadowMap must be a Texture3D/);
  assert.throws(() => createHairMaterial3D().setMap('strandMap', null), /strandMap must be a Texture3D/);
});

test('the standard material beneath silk has the sheen the silk was told, first and later', () => {
  const silk = createSilkMaterial3D({ sheen: 0.5, sheenColor: [1, 0.5, 0.25] });
  near(silk.sheen, 0.5);
  near(silk.sheenRoughness, 0.35);
  near(silk.sheenColor[2], 0.25);
  silk.set('sheen', 0).set('sheenRoughness', 0.8).set('sheenColor', [0, 1, 0]);
  assert.equal(silk.sheen, 0);
  near(silk.sheenRoughness, 0.8);
  assert.deepEqual([...silk.sheenColor], [0, 1, 0]);
});

test('hair with a grain of its own is cut like other hair where no grain is drawn', () => {
  // Shadow maps, WebGL2 and the material switched off cut by alpha alone.
  assert.equal(createHairMaterial3D({ dither: true }).alphaCutoff, createHairMaterial3D().alphaCutoff);
  assert.equal(createHairMaterial3D({ dither: true, alphaCutoff: 0.6 }).alphaCutoff, 0.6);
});

test('a map that comes or goes changes the shader, one that is swapped does not', () => {
  const hair = createHairMaterial3D({ strandMap: picture() }),
    version = hair.version,
    { program } = hair.extension;
  hair.setMap('strandMap', picture());
  assert.equal(hair.version, version);
  assert.equal(hair.extension.program, program);
  hair.setMap('strandMap', undefined);
  assert.equal(hair.version, version + 1);
  assert.notEqual(hair.extension.program, program);
});

test('a clone keeps everything and shares no numbers', () => {
  const silk = createSilkMaterial3D({
      color: [0.1, 0.2, 0.3],
      side: 'double',
      threadMap: picture(),
      sheen: 0.7,
      stylization: 1
    }),
    copy = silk.clone();
  assert.ok(copy instanceof CharacterMaterial3D);
  assert.equal(copy.kind, 'silk');
  assert.equal(copy.side, 'double');
  assert.deepEqual(copy.color, silk.color);
  near(copy.get('sheen'), 0.7);
  copy.stylization = 0;
  copy.color[0] = 1;
  assert.equal(silk.stylization, 1);
  near(silk.color[0], 0.1);
});

test('a head hands its place on to its materials', () => {
  const object = new Object3D(),
    hair = createHairMaterial3D();
  object.setPosition(1, 2, 3).setRotation(0, Math.PI / 2, 0);
  const head = createCharacterHead3D(object, { materials: [hair], center: [0, 0.1, 0] });
  assert.ok(head instanceof CharacterHead3D);
  const place = [...hair.extension.uniforms.subarray(32, 44)];
  // right, up and forward, each with a component of the middle behind it
  [0, 0, -1, 1, 0, 1, 0, 2.1, 1, 0, 0, 3].forEach((value, i) => near(place[i], value));
  object.setPosition(5, 2, 3);
  assert.equal(head.update(), head);
  near(hair.extension.uniforms[35], 5);
  // A face that looks a little upward: the way it looks is taken level with the head.
  object.setRotation(0, 0, 0);
  createCharacterHead3D(object, { materials: [hair], forward: [0, 0.5, 1] });
  [0, 0, 1].forEach((value, i) => near(hair.extension.uniforms[40 + i], value));
});

test('a head does not take a middle that is no place, a face that looks straight up, or other materials', () => {
  const make = options => () => createCharacterHead3D(new Object3D(), { materials: [], ...options }),
    code = 'WORLD3D_INPUT_INVALID';
  assert.throws(make({ center: [0, NaN, 0] }), { code });
  assert.throws(make({ forward: [0, 2, 0] }), { code, message: /point different ways/ });
  assert.throws(make({ up: [0, 0, 0] }), { code });
  assert.throws(make({ materials: [createStandardMaterial3D()] }), { code, message: /skin, hair, eyes and silk/ });
});

test('switched off, a material keeps what it is told and what it holds', () => {
  const map = picture(),
    skin = createSkinMaterial3D({ thicknessMap: map }),
    head = createCharacterHead3D(new Object3D(), { materials: [skin] });
  const own = skin.extension,
    on = skin.version;
  skin.enabled = false;
  assert.equal(skin.extension, undefined);
  const off = skin.version;
  assert.ok(off > on, 'the renderers are told');
  skin.enabled = false;
  assert.equal(skin.version, off, 'the same again changes nothing');
  skin.set('thickness', 0.5).setMap('faceShadowMap', picture());
  skin.stylization = 0.25;
  head.object.setPosition(3, 0, 0);
  head.update();
  const copy = skin.clone();
  assert.equal(copy.enabled, false);
  assert.equal(copy.stylization, 0.25);
  copy.enabled = skin.enabled = true;
  assert.equal(skin.extension.uniforms, own.uniforms);
  assert.equal(skin.extension.program, copy.extension.program);
  assert.deepEqual(Object.keys(skin.maps), ['thicknessMap', 'faceShadowMap']);
  assert.equal(skin.maps.thicknessMap, map);
  assert.equal(copy.maps.thicknessMap, map);
  assert.notEqual(copy.maps, skin.maps);
  near(skin.extension.uniforms[35], 3);
  // The maps are the material's also while it is off.
  skin.enabled = false;
  const mesh = new Mesh3D(createPlaneGeometry3D(), skin);
  disposeSubtree3D(mesh);
  assert.ok(map.isDisposed);
});

function stage(material) {
  const scene = new Scene3D(),
    camera = createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 }),
    sun = createDirectionalLight3D({ castShadow: true }),
    mesh = new Mesh3D(createPlaneGeometry3D(), material);
  camera.setPosition(0, 0, 3);
  sun.setPosition(1, 3, 2);
  sun.lookAt(0, 0, 0);
  mesh.castShadow = mesh.receiveShadow = true;
  scene.addChild(mesh);
  scene.addChild(sun);
  return { scene, camera, mesh };
}
const kinds = {
  characterSkin: () => createSkinMaterial3D({ thicknessMap: picture(), faceShadowMap: picture() }),
  characterHair: () => createHairMaterial3D({ strandMap: picture() }),
  characterEye: () => createEyeMaterial3D(),
  characterSilk: () => createSilkMaterial3D({ threadMap: picture() })
};

test('WebGPU draws each kind with its shading, and as a standard material while it is off, with pipelines made once', async t => {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  for (const [name, make] of Object.entries(kinds)) {
    const material = make(),
      { scene, camera } = stage(material);
    assert.equal(await renderer.preparePipelines(scene, camera), true);
    material.enabled = false;
    assert.equal(await renderer.preparePipelines(scene, camera), true);
    material.enabled = true;
    recording.take();
    const colored = () => {
      renderer.render(scene, camera);
      const taken = recording.take();
      assert.equal(taken.pipelines.length, 0, name + ' was prepared');
      return taken.draws.filter(draw => draw.pass.colors.length > 0)[0].pipeline.code;
    };
    assert.match(colored(), /egretTone/);
    assert.deepEqual(renderer.info.features, { [name]: 'active' });
    material.enabled = false;
    assert.doesNotMatch(colored(), /egretTone|extensionParams/);
    assert.deepEqual(renderer.info.features, {});
    material.enabled = true;
    assert.match(colored(), /egretTone/);
    // A number goes to the device once, and the style is one of them.
    material.stylization = 1;
    renderer.render(scene, camera);
    const params = write => new Float32Array(write.data).length === 44;
    assert.equal(recording.take().writes.filter(params).length, 1);
    renderer.render(scene, camera);
    assert.equal(recording.take().writes.filter(params).length, 0);
  }
});

test('hair is cut in shadows, spread over samples where a pass has them, and grained once the image moves', async t => {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  const { scene, camera } = stage(createHairMaterial3D({ map: picture() }));
  renderer.render(scene, camera);
  const { draws } = recording.take(),
    color = draws.find(draw => draw.pass.colors.length > 0),
    shadow = draws.find(draw => draw.pass.colors.length === 0);
  assert.equal(color.pipeline.descriptor.multisample.alphaToCoverageEnabled, true);
  for (const { pipeline } of [shadow, color]) {
    assert.match(pipeline.code, /frameExt\.jitter\.xy != vec2f\(0\.0\)/);
    // A camera without perspective has the last row of a sun's matrix, so the row above it tells a shadow map too.
    assert.match(pipeline.code, /let same = [^;]*other\[0\]\.w[^;]*other\[0\]\.z/);
  }
});

test('painted shade stays dark without light, a face map gives way overhead and a bright sheen takes no light away', async t => {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  for (const [name, make] of Object.entries(kinds)) {
    const { scene, camera } = stage(make());
    renderer.render(scene, camera);
    const { code } = recording.take().draws.find(draw => draw.pass.colors.length > 0).pipeline;
    assert.match(code, /smoothstep\(max\(middle - half, vec3f\(0\.0\)\), middle \+ half, light\)/);
    // A sheen brighter than white hides the cloth beneath and takes nothing more away.
    if (name === 'characterSilk') assert.equal(code.match(/max\(1\.0 - egretVeil \* [^;]*, 0\.0\);/g)?.length, 2);
    if (name === 'characterSkin')
      assert.match(code, /mix\(light, painted, egretFace\.b \* smoothstep\([^;]*length\(level\)\)\)/);
  }
});

test('the second highlight of lifelike hair is as strong as that of a real strand, that of painted hair as it is told', async t => {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  const hair = kinds.characterHair(),
    { scene, camera } = stage(hair);
  renderer.render(scene, camera);
  const { code } = recording.take().draws.find(draw => draw.pass.colors.length > 0).pipeline,
    [, lifelike, painted] = code.match(/let twice = [^;]* \* mix\(([\d.]+), ([\d.]+), style\);/);
  // A clear cylinder of index 1.55 sends 0.056 of the light on it back that way, traced over its width. With 0.3 dark
  // hair turned blond when the light came from behind the eye.
  assert.ok(Math.abs(hair.get('secondary') * Number(lifelike) - 0.056) < 0.01);
  assert.equal(Number(painted), 1);
});

test('light through skin, hair and silk is seen past the near side by several taps of the shadow map', async t => {
  const recording = recordingDevice(t),
    renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device });
  t.after(() => renderer.dispose());
  for (const name of ['characterSkin', 'characterHair', 'characterSilk']) {
    const { scene, camera } = stage(kinds[name]());
    renderer.render(scene, camera);
    const { code } = recording.take().draws.find(draw => draw.pass.colors.length > 0).pipeline,
      beyond = code.slice(code.indexOf('fn egretBeyond'));
    assert.match(code, /far = max\(far, egretBeyond\(/);
    assert.match(beyond, /for \(var tap = 0; tap < 4; tap\+\+\) \{[^}]*textureSampleCompareLevel\(shadowMap/);
  }
});

test('WebGL2 draws the standard material beneath and says so', async t => {
  const { canvas } = recordingGL(),
    renderer = webgl2.createWebGL2Renderer3D({ canvas });
  t.after(() => renderer.dispose());
  for (const [name, make] of Object.entries(kinds)) {
    const { scene, camera } = stage(make());
    renderer.render(scene, camera);
    assert.deepEqual(renderer.info.features, { [name]: 'unavailable' });
    assert.ok(renderer.info.drawCalls > 0);
  }
});
