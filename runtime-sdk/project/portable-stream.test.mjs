// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createEngine} from '@egret/engine';
import {AnimationMixer3D, Mesh3D, Scene3D, createPerspectiveCamera3D, createPlaneGeometry3D, createStandardMaterial3D} from '@egret/engine/world3d';
import {makePennantGlb} from '../examples/portable-skin/source.mjs';
import {preparePortableGlb} from './prepare-portable-glb.mjs';
import {createAndroidPortableProject} from './portable-android.mjs';
import {createPortableScene} from './portable-scene.mjs';
import {createPortableWorld3D, loadPortableGlb} from './portable-world3d.mjs';

const packetLimit = 2 * 1024 * 1024;

// Reuse the authored pennant's embedded image and bounded VEC4 weights as
// test color data. The same image is deliberately sampled in two color spaces.
function materialPennant() {
  const source = makePennantGlb(), oldLength = source.readUInt32LE(12);
  const doc = JSON.parse(source.subarray(20,20+oldLength));
  const material = doc.materials[0], attributes = doc.meshes[0].primitives[0].attributes;
  material.pbrMetallicRoughness.metallicRoughnessTexture = {index:0};
  material.normalTexture = {index:0,scale:0.625};
  material.emissiveFactor = [0.125,0.25,0];
  attributes.COLOR_0 = attributes.WEIGHTS_0;
  const json = Buffer.from(JSON.stringify(doc));
  const length = Math.ceil(json.length/4)*4;
  const result = Buffer.concat([source.subarray(0,20),json,Buffer.alloc(length-json.length,32),source.subarray(20+oldLength)]);
  result.writeUInt32LE(result.length,8);
  result.writeUInt32LE(length,12);
  return preparePortableGlb(result);
}

function header(bytes) {
  return [bytes.toString('ascii',0,4),bytes.readUInt32LE(4),
    bytes.readUInt32LE(160),bytes.readUInt32LE(164),bytes.readUInt32LE(168)];
}

function definitions(bytes, tick, index, count) {
  assert.ok(bytes.length <= packetLimit);
  assert.equal(bytes.toString('ascii',0,4),'E3G1');
  assert.deepEqual([4,8,12].map(at=>bytes.readUInt32LE(at)),[tick,index,count]);
  assert.equal(bytes.toString('ascii',20,24),'E3D5');
  const result = new Map();
  let offset = 24;
  for (let i=0; i<bytes.readUInt32LE(16); i++) {
    const id = bytes.readUInt32LE(offset);
    const length = 12 + bytes.readUInt32LE(offset+4)*68 + bytes.readUInt32LE(offset+8)*4;
    result.set(id,bytes.subarray(offset,offset+length));
    offset += length;
  }
  assert.equal(offset,bytes.length);
  return result;
}

test('portable streamed skin batches preserve one tick across partial delivery, recovery and device replacement', async () => {
  const packed = preparePortableGlb(makePennantGlb());
  let captures=0, pages=0, released=0, edit, setPose, setLarge, replace, world;
  const player = createAndroidPortableProject({width:160,height:120,async openGame(host) {
    const engine = await createEngine({host});
    const scope = engine.createScope();
    const model = scope.use(await loadPortableGlb({async *readChunks(){yield packed;}},'pennant.egret-model'));
    const scene = new Scene3D(), camera = createPerspectiveCamera3D().setPosition(0,0,3);
    scene.addChild(model.scene);
    const actionMixer = new AnimationMixer3D(model.scene);
    const action = actionMixer.clipAction(model.animations[0]).play();
    action.paused = true;
    setPose = time => { action.time=time; actionMixer.update(0); };
    setPose(0);
    const extras = [], material = scope.use(createStandardMaterial3D());
    for (let i=0; i<3; i++) {
      const mesh = new Mesh3D(scope.use(createPlaneGeometry3D({widthSegments:98,heightSegments:98})),material);
      mesh.frustumCulled = false;
      extras.push(mesh);
      scene.addChild(mesh);
    }
    setLarge = visible => { for (const mesh of extras) mesh.visible=visible; };
    replace = segments => { extras[2].geometry=scope.use(createPlaneGeometry3D({widthSegments:segments,heightSegments:segments})); };
    edit = amount => {
      const g = extras[2].geometry, attr = g.getAttribute('position');
      attr.data[0]=amount;
      attr.touch();
      return g.id;
    };
    return {width:160,height:120,pages:model.pages,
      world3D:world=createPortableWorld3D(()=>({scene,camera}),{skinning:true,residentGeometry:true,streamGeometry:true}),
      capture(){captures++;return engine.captureSharedFrame({width:160,height:120,clearAlpha:0});},
      async close(){action.stop();scope.dispose();await engine.dispose();}
    };
  }},{page(){pages++;},releasePage(){released++;}});
  const frame = (epoch,ack) => Buffer.from(player.frame(0,epoch,ack));
  const pull = (epoch,tick,index) => Buffer.from(player.worldGeometryBatch(epoch,tick,index));
  const recovery = (epoch,tick) => Buffer.from(player.recoverWorldFrame(epoch,tick));
  const all = (epoch,tick,count) => {
    const result = new Map();
    for(let i=0; i<count; i++) {
      for(const [id,bytes] of definitions(pull(epoch,tick,i),tick,i,count)) {
        assert.equal(result.has(id),false);
        result.set(id,bytes);
      }
    }
    return result;
  };
  try {
    await player.start();
    setLarge(false);
    assert.equal(frame(2,-1).toString('ascii',0,4),'E3D5');
    assert.equal(frame(2,0).toString('ascii',0,4),'E3D6');
    setLarge(true);
    const initial=frame(2,1);
    assert.deepEqual(header(initial),['E3D7',2,3,0,2]);
    assert.ok(initial.byteLength<=packetLimit);
    const part=pull(2,2,0);
    assert.throws(()=>pull(3,2,0),/unavailable/);
    assert.throws(()=>pull(2,1,0),/unavailable/);
    assert.throws(()=>pull(2,2,2),/unavailable/);
    assert.throws(()=>pull(2,2,-1),/unavailable/);
    // After the host stages only the first batch, retry the same tick's reset
    // and replay both immutable batches before it acknowledges the draw.
    assert.deepEqual(recovery(2,2),initial);
    assert.deepEqual(pull(2,2,0),part);
    const original=all(2,2,2);
    assert.equal(original.size,4);
    assert.ok([...original.values()].reduce((sum,b)=>sum+b.length,0)>packetLimit);
    setPose(1);
    const pose=frame(2,2);
    assert.deepEqual(header(pose),['E3D7',3,2,2,0]);
    assert.notDeepEqual(pose.subarray(176,308),initial.subarray(176,308));
    assert.throws(()=>pull(2,3,0),/unavailable/);
    const editedId=edit(-0.625);
    const changed=frame(2,3);
    assert.deepEqual(header(changed),['E3D7',4,2,3,1]);
    const changedDefinitions=definitions(pull(2,4,0),4,0,1);
    assert.deepEqual([...changedDefinitions.keys()],[editedId]);
    assert.equal(changedDefinitions.get(editedId).readFloatLE(12),-0.625);
    edit(-0.7);
    const reset=recovery(2,4);
    assert.deepEqual(header(reset),['E3D7',4,3,0,2]);
    assert.deepEqual(reset.subarray(172),changed.subarray(172));
    const restored=all(2,4,2);
    assert.deepEqual(restored,new Map([...original,...changedDefinitions]));
    assert.equal(captures,5);
    player.pause();
    assert.throws(()=>pull(2,4,0),/unavailable/);
    player.resume();
    assert.deepEqual(header(frame(3,4)),['E3D7',5,3,0,2]);
    assert.throws(()=>pull(2,4,1),/unavailable/);
    assert.equal(all(3,5,2).get(editedId).readFloatLE(12),Math.fround(-0.7));
    setLarge(false);
    assert.deepEqual(header(frame(3,5)),['E3D7',6,2,5,0]);
    setLarge(true);
    assert.deepEqual(header(frame(3,6)),['E3D7',7,2,6,0],'unculled immutable definitions do not cross the bridge again');
    setLarge(false);
    frame(3,7);
    assert.deepEqual(header(recovery(3,8)),['E3D7',8,3,0,1]);
    assert.equal(all(3,8,1).size,1,'same-tick reset contains just the visible pennant');
    setLarge(true);
    assert.deepEqual(header(frame(3,8)),['E3D7',9,2,8,2]);
    assert.equal(all(3,9,2).size,3,'first visibility after recovery republishes omitted definitions');
    setLarge(false);
    world.trimResidentGeometry();
    assert.deepEqual(header(frame(3,9)),['E3D7',10,0,9,0],'retiring unused geometry keeps visible definitions in place');
    setLarge(true);
    assert.deepEqual(header(frame(3,10)),['E3D7',11,2,10,2]);
    assert.equal(all(3,11,2).size,3);
    setLarge(false);
    world.trimResidentGeometry();
    frame(3,11);
    assert.deepEqual(header(recovery(3,12)),['E3D7',12,1,0,1]);
    assert.equal(all(3,12,1).size,1);
    setLarge(true);
    frame(3,12);
    let tick=13;
    // Replacing the same mesh creates a new geometry identity each time.
    // First exhaust stored bytes, then separately exhaust the definition count.
    for (const [segments, limit] of [[98,20],[1,65]]) {
      let rolled=false;
      for (let i=0;i<limit;i++) {
        replace(segments);
        const draw=frame(3,tick++);
        if(draw.readUInt32LE(160)===3) {
          assert.equal(draw.readUInt32LE(164),0);
          assert.equal(all(3,tick,draw.readUInt32LE(168)).size,4);
          rolled=true;
          break;
        }
        assert.deepEqual(header(draw),['E3D7',tick,2,tick-1,1]);
      }
      assert(rolled,'retained limit must reset with all currently visible definitions');
    }
    assert.equal(pages,1);
  } finally { await player.close(); }
  assert.equal(released,1);
  assert.throws(()=>pull(3,5,1),/unavailable/);
});

test('the streamed opaque profile preserves normal, metallic-roughness, emissive and vertex color at any size',async () => {
  const bytes = materialPennant();
  const assets = {async *readChunks(){yield bytes;}};
  await assert.rejects(loadPortableGlb(assets,'pennant'),/base-color/);
  let published, selected, legacy, tables;
  const scene = createPortableScene({upload(slot,width,height,rgba,color,data) {
    published = {slot,width,height,bytes:rgba.byteLength,color,data};
    return true;
  }},async host => {
    const engine = await createEngine({host});
    const model = await loadPortableGlb(assets,'pennant',{firstPage:12,streamGeometry:true});
    assert.equal(model.pages.length,1);
    assert.deepEqual([model.pages[0].worldColor,model.pages[0].worldData],[true,true]);
    const scene = new Scene3D(), camera = createPerspectiveCamera3D().setPosition(0,0,3);
    scene.addChild(model.scene);
    const getView = ()=>({scene,camera});
    legacy=createPortableWorld3D(getView,{skinning:true,residentGeometry:true});
    selected=createPortableWorld3D(getView,{skinning:true,residentGeometry:true,streamGeometry:true});
    for(const missing of [{skinning:true},{residentGeometry:true},{}]) {
      assert.throws(()=>createPortableWorld3D(getView,{...missing,streamGeometry:true}),/requires both/);
    }
    return {width:160,height:120,pages:model.pages,
      capture:()=>engine.captureSharedFrame({width:160,height:120,clearAlpha:0}),
      world3D:{...selected,encode(hud,pages,epoch,ack,data) {
        tables={hud,pages,data};
        return selected.encode(hud,pages,epoch,ack,data);
      }},
      async close(){model.dispose();await engine.dispose();}
    };
  });
  try {
    await scene.start();
    assert.ok(scene.publish());
    assert.deepEqual(published,{slot:12,width:8,height:8,bytes:256,color:true,data:true});
    const draw=Buffer.from(scene.frame(1,4,-1));
    assert.deepEqual(header(draw),['E3D7',1,3,0,1]);
    const record=draw.length-draw.readUInt32LE(8)-128;
    assert.deepEqual([88,92,96,100,104].map(offset=>draw.readUInt32LE(record+offset)),[12,2,12,12,1]);
    // The second scale is negative: the green of a glTF normal map points up the picture, against the coordinates.
    assert.deepEqual([108,112,116,120,124].map(offset=>draw.readFloatLE(record+offset)),[0.625,-0.625,0.125,0.25,0]);
    const [definition]=definitions(Buffer.from(scene.worldGeometryBatch(4,1,0)),1,0,1).values();
    assert.deepEqual([52,56,60,64].map(offset=>definition.readFloatLE(12+offset)),[1,0,0,0]);
    const {hud,pages,data}=tables;
    assert.deepEqual([...pages.values()],[12]);assert.deepEqual([...data.values()],[12]);
    assert.throws(()=>legacy.encode(hud,pages,4,-1,data),/base-color/);
    assert.throws(()=>selected.encode(hud,pages,4,-1,new Map()),/no live page/);
    assert.throws(()=>selected.encode(hud,pages),/device epoch/);
  } finally { await scene.close(); }
});
