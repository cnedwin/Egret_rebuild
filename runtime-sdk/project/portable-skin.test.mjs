// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {AnimationMixer3D,Scene3D,createPerspectiveCamera3D} from '@egret/engine/world3d';
import {makePennantGlb} from '../examples/portable-skin/source.mjs';
import {preparePortableGlb} from './prepare-portable-glb.mjs';
import {loadPortableGlb,createPortableWorld3D} from './portable-world3d.mjs';
import {createWorldProjectEncoder} from './world3d-frame.mjs';

test('additional joint influences are refused in the source GLB and in previously prepared assets', async () => {
  function extraInfluences(input) {
    const length = input.readUInt32LE(12);
    const doc = JSON.parse(input.subarray(20,20+length));
    const attrs = doc.meshes[0].primitives[0].attributes;
    attrs.JOINTS_1 = attrs.JOINTS_0;
    attrs.WEIGHTS_1 = attrs.WEIGHTS_0;
    const json = Buffer.from(JSON.stringify(doc)), padded = Math.ceil(json.length/4)*4;
    const result = Buffer.concat([input.subarray(0,20),json,Buffer.alloc(padded-json.length,32),input.subarray(20+length)]);
    result.writeUInt32LE(result.length,8);
    result.writeUInt32LE(padded,12);
    return result;
  }
  const source = makePennantGlb();
  assert.throws(() => preparePortableGlb(extraInfluences(source)), /four joint influences/);
  const packed = extraInfluences(preparePortableGlb(source));
  await assert.rejects(loadPortableGlb({async *readChunks() {yield packed;}},'legacy.egret-model'), /four joint influences/);
});

test('a GLB animation changes its bone palette while full geometry, draws and HUD remain replayable',async () => {
  const bytes = preparePortableGlb(makePennantGlb());
  const asset = await loadPortableGlb({async *readChunks() {yield bytes;}},'pennant.egret-model');
  try {
    const scene = new Scene3D();
    const camera = createPerspectiveCamera3D().setPosition(0,0,3);
    scene.addChild(asset.scene);
    const view = () => ({scene,camera});
    const portable = createPortableWorld3D(view,{skinning:true});
    const defaultView = createPortableWorld3D(view);
    const hud = Buffer.alloc(24);
    hud.write('EGR2'); hud.writeUInt32LE(7,4); hud.writeUInt32LE(160,8); hud.writeUInt32LE(120,12);
    const pages = new Map(asset.pages.map(page => [page.source,page.slot]));
    assert.throws(() => defaultView.encode(hud,pages),/opt-in E3D5/);
    assert.throws(() => createPortableWorld3D(view,{skinning:'true'}),/boolean/);
    const wrongHud = Buffer.from(hud);
    wrongHud.write('EGR3');
    assert.throws(() => portable.encode(wrongHud,pages),/transparent EGR2 HUD/);
    const mixer = new AnimationMixer3D(asset.scene);
    const action = mixer.clipAction(asset.animations[0]).play();
    action.paused = true;
    function frame(time) {
      action.time = time;
      mixer.update(0);
      const result = portable.encode(hud,pages);
      assert.deepEqual(result,createWorldProjectEncoder()(view(),hud,pages));
      return Buffer.from(result);
    }
    const neutral = frame(0), bent = frame(1);
    assert.equal(neutral.toString('ascii',0,4),'E3D5');
    assert.equal(neutral.readUInt32LE(12),1);
    assert.equal(neutral.readUInt32LE(160),132);
    const palette = 164+12+6*68+12*4;
    assert.equal(neutral.readUInt32LE(palette),2);
    const tipY = palette+4+64+13*4;
    assert.equal(neutral.readFloatLE(tipY),0);
    assert.equal(bent.readFloatLE(tipY),Math.fround(0.6));
    const expected = Buffer.from(neutral);
    expected.writeFloatLE(0.6,tipY);
    assert.deepEqual(bent,expected);
    assert.deepEqual(frame(0),neutral);
    assert.deepEqual(bent.subarray(-hud.length),hud);
    asset.materials[0].emissive.set([0.2,0,0]);
    assert.throws(() => portable.encode(hud,pages),/base-color materials/);
    asset.materials[0].emissive.set([0,0,0]);
    asset.materials[0].normalMap = asset.textures[0];
    assert.throws(() => portable.encode(hud,pages),/base-color materials/);
  } finally { asset.dispose(); }
  assert.ok(asset.geometries[0].isDisposed && asset.textures[0].isDisposed);
});
