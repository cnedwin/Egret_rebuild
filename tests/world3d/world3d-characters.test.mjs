// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CharacterHead3D,
  CharacterMaterial3D,
  Object3D,
  Texture3D,
  createEyeMaterial3D,
  createHairMaterial3D,
  createSilkMaterial3D,
  createSkinMaterial3D
} from '@egret/engine/world3d';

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
  assert.throws(() => createHairMaterial3D().set('sheen', 1), /has no "sheen"/);
  assert.throws(() => createHairMaterial3D().setMap('threadMap', picture()), /no map "threadMap"/);
});

test('a map that comes or goes changes the shader, one that is swapped does not', () => {
  const hair = createHairMaterial3D({ strandMap: picture() }),
    version = hair.version;
  hair.setMap('strandMap', picture());
  assert.equal(hair.version, version);
  hair.setMap('strandMap', undefined);
  assert.equal(hair.version, version + 1);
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

test('dithered hair leaves the edge to the grain', () => {
  const hair = createHairMaterial3D({ dither: true });
  assert.equal(hair.alphaMode, 'mask');
  assert.ok(hair.alphaCutoff < 0.05);
  assert.equal(hair.get('dither'), 1);
});

test('a head hands its place on to its materials', () => {
  const object = new Object3D(),
    hair = createHairMaterial3D();
  object.setPosition(1, 2, 3).setRotation(0, Math.PI / 2, 0);
  const head = new CharacterHead3D(object, { materials: [hair], center: [0, 0.1, 0] });
  const place = [...hair.extension.uniforms.subarray(32, 44)];
  // right, up and forward, each with a component of the middle behind it
  [0, 0, -1, 1, 0, 1, 0, 2.1, 1, 0, 0, 3].forEach((value, i) => near(place[i], value));
  object.setPosition(5, 2, 3);
  assert.equal(head.update(), head);
  near(hair.extension.uniforms[35], 5);
});
