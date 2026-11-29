// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {AnimationMixer3D,Attribute3D,Geometry3D,Mesh3D,Scene3D,createPerspectiveCamera3D,createStandardMaterial3D} from '@egret/engine/world3d';
import {makePennantGlb} from '../examples/portable-skin/source.mjs';
import {preparePortableGlb} from './prepare-portable-glb.mjs';
import {loadPortableGlb,createPortableWorld3D} from './portable-world3d.mjs';
import {createWorldProjectEncoder} from './world3d-frame.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';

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

test('the shipped pennant reuses acknowledged geometry and can replay a rejected mixed frame exactly',async () => {
  // Match the standalone exporters' one public alias without installing a
  // release package or changing how the rest of the test process resolves.
  const hooks = registerHooks({resolve(specifier,context,next) {
    if (specifier === '@egret/native-world3d') return {url:new URL('./portable-world3d.mjs',import.meta.url).href,shortCircuit:true};
    return next(specifier,context);
  }});
  let openGame;
  try { ({openGame} = await import('../examples/portable-skin/game.mjs')); }
  finally { hooks.deregister(); }

  const asset = preparePortableGlb(makePennantGlb());
  let captures = 0, uploads = 0, releases = 0;
  const player = createAndroidPortableProject({width:160,height:120, async openGame(host) {
    const game = await openGame({...host,assets:{async *readChunks(name) {
      assert.equal(name,'pennant.egret-model');
      yield asset;
    }}});
    return {...game,capture(tick) { captures++; return game.capture(tick); }};
  }},{page(){uploads++;},releasePage(){releases++;}});

  function tap(x,y) {
    for (const type of ['down','up']) assert.ok(player.input({type,id:0,x,y}));
  }
  function packet(epoch,previous) {
    const bytes = Buffer.from(player.frame(0,epoch,previous));
    const tag = bytes.toString('ascii',0,4);
    assert.ok(tag === 'E3D5' || tag === 'E3D6');
    const delta = tag === 'E3D6';
    let end = delta ? 168 : 164;
    const definitions = [];
    for (let i = 0; i < bytes.readUInt32LE(12); i++) {
      const size = 12 + 68 * bytes.readUInt32LE(end+4) + 4 * bytes.readUInt32LE(end+8);
      definitions.push(bytes.subarray(end,end+size));
      end += size;
    }
    return {bytes,tag,definitions,tail:bytes.subarray(end),palette:bytes.subarray(end,end+bytes.readUInt32LE(delta?164:160))};
  }
  try {
    await player.start();
    const first = packet(11,-1);
    assert.equal(first.tag,'E3D5');
    assert.equal(first.bytes.length,1416);
    assert.deepEqual(first.definitions.map(d=>d.length),[468,308]);
    tap(145,10);
    const camera = packet(11,0);
    assert.deepEqual([camera.tag,camera.bytes.length,camera.definitions.length],['E3D6',644,0]);
    assert.equal(camera.bytes.readUInt32LE(160),0);
    assert.equal(camera.bytes.readFloatLE(88),Math.fround(0.2));
    assert.deepEqual(camera.palette,first.palette);
    tap(80,60);
    const pose = packet(11,1);
    assert.deepEqual([pose.tag,pose.bytes.length,pose.definitions.length],['E3D6',644,0]);
    assert.equal(pose.palette.readFloatLE(4+64+13*4),Math.fround(0.6));
    assert.deepEqual(pose.bytes.subarray(24,160),camera.bytes.subarray(24,160));
    tap(145,108);
    const changed = packet(11,2);
    assert.deepEqual([changed.tag,changed.bytes.length,changed.definitions.length],['E3D6',952,1]);
    assert.equal(changed.definitions[0].length,308);
    assert.equal(changed.definitions[0].readUInt32LE(),first.definitions[1].readUInt32LE());
    assert.notDeepEqual(changed.definitions[0],first.definitions[1]);
    assert.deepEqual(changed.palette,pose.palette);
    assert.throws(()=>player.recoverWorldFrame(12,3),/unavailable/);
    const recovered = Buffer.from(player.recoverWorldFrame(11,3));
    assert.equal(captures,4);
    assert.equal(recovered.toString('ascii',0,4),'E3D5');
    assert.equal(recovered.length,1416);
    assert.deepEqual(recovered.subarray(164),Buffer.concat([first.definitions[0],changed.definitions[0],changed.tail]));

    // A fresh device cannot use the last device's frame ID. Check every byte
    // against the same-tick retry except the two advancing frame counters.
    const fresh = packet(12,3);
    assert.equal(fresh.tag,'E3D5');
    const hud = recovered.length - recovered.readUInt32LE(8);
    recovered.writeUInt32LE(4,4);
    recovered.writeUInt32LE(4,hud+4);
    assert.deepEqual(fresh.bytes,recovered);
    assert.equal(packet(12,0).tag,'E3D5');
    assert.equal(packet(undefined,undefined).tag,'E3D5');
    assert.equal(uploads,1);
  } finally { await player.close(); }
  assert.equal(releases,1);
  assert.throws(()=>player.recoverWorldFrame(12,6),/unavailable/);
});

test('an oversized skin scene cannot put subsequent portable frames into the Android streamed protocol',async () => {
  const packed = preparePortableGlb(makePennantGlb());
  const model = await loadPortableGlb({async *readChunks(){yield packed;}},'pennant.egret-model');
  const material = createStandardMaterial3D();
  const extras = [];
  try {
    const scene = new Scene3D(), camera = createPerspectiveCamera3D().setPosition(0,0,3);
    scene.addChild(model.scene);
    for (let i = 0; i < 2; i++) {
      const geometry = new Geometry3D();
      geometry.setAttribute('position',new Attribute3D(new Float32Array(48000),3));
      geometry.setAttribute('normal',new Attribute3D(new Float32Array(48000),3));
      geometry.setIndex(new Uint16Array([0,1,2]));
      const mesh = new Mesh3D(geometry,material);
      mesh.frustumCulled = false;
      scene.addChild(mesh);
      extras.push(mesh);
    }
    const view = createPortableWorld3D(()=>({scene,camera}),{skinning:true,residentGeometry:true});
    const hud = Buffer.alloc(24);
    hud.write('EGR2'); hud.writeUInt32LE(160,8); hud.writeUInt32LE(120,12);
    const pages = new Map(model.pages.map(page=>[page.source,page.slot]));
    assert.throws(()=>view.encode(hud,pages,4,-1),/frame bytes/);
    extras[1].visible = false;
    const frame = Buffer.from(view.encode(hud,pages,4,-1));
    assert.equal(frame.toString('ascii',0,4),'E3D5');
    assert.equal(frame.readUInt32LE(12),2);
  } finally {
    for (const mesh of extras) mesh.geometry.dispose();
    material.dispose();
    model.dispose();
  }
});
