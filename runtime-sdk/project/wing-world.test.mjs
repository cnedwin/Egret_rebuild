// SPDX-License-Identifier: Apache-2.0
// The packet encoder refuses a whole frame when one value lies outside its format. These tests put ordinary scene
// content through the Wing adapter and the real encoder, and read back what the packet says about each draw.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {
  AnimationTexture3D, Attribute3D, Geometry3D, GpuParticles3D, HeightField3D, IndirectLight3D, InstancedMesh3D, LightProbeVolume3D, Lod3D, Mesh3D, Object3D, RenderTarget3D, Scene3D,
  Skeleton3D, SkinnedInstancedMesh3D, Texture3D, createAmbientLight3D, createBatchedMesh3D, createBoxGeometry3D, createCustomShader3D, createDirectionalLight3D, createFatLine3D,
  createEyeMaterial3D, createGlassMaterial3D, createGradientCubeTexture3D, createGridHelper3D, createHairMaterial3D, createHdrCubeTexture3D,
  createLambertMaterial3D, createMassInstances3D, createMatcapMaterial3D, createPerspectiveCamera3D, createPlaneGeometry3D, createPointLight3D,
  createScreenLayer3D, createSilkMaterial3D, createSkinMaterial3D, createSphereGeometry3D, createSprite3D, createStandardMaterial3D, createTerrain3D,
  createTerrainLayersMaterial3D, createTextureArray3D, createToonMaterial3D, createTrail3D, createUnlitMaterial3D, createWater3D
} from '@egret/engine/world3d';

const routes = new Map([
  ['@egret/native-world3d','./portable-world3d.mjs'],
  ['@egret/native-world-pages','./native-world-pages.mjs']
]);
const hooks = registerHooks({resolve(specifier,context,next) {
  return routes.has(specifier)
    ? {url:new URL(routes.get(specifier),import.meta.url).href,shortCircuit:true}
    : next(specifier,context);
}});
let wingWorld;
try { ({wingWorld} = await import('./wing-world.mjs')); }
finally { hooks.deregister(); }

const standard = (options={}) => createStandardMaterial3D(options);
const box = () => createBoxGeometry3D({});
const image = (level=200,options={},size=4) =>
  new Texture3D({width:size,height:size,data:new Uint8Array(4*size*size).fill(level)},options);
const near = (actual,expected,label) => {
  assert.equal(actual.length,expected.length,label);
  actual.forEach((value,i)=>assert.ok(Math.abs(value-expected[i])<.002,`${label ?? 'values'}: ${actual} is not ${expected}`));
};

function hud(tick,magic=0x32524745) {
  const bytes = new Uint8Array(24), view = new DataView(bytes.buffer);
  [magic,tick,320,192,0,0].forEach((word,i)=>view.setUint32(4*i,word,true));
  return bytes;
}

// The draw table is the part of the packet that every material goes through.
function drawTable(packet) {
  const view = new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
  const word = at => view.getUint32(at,true), floats = (at,count) => Array.from({length:count},(_,i)=>view.getFloat32(at+4*i,true));
  const count = word(16)&0xffff, start = packet.length-word(8)-(word(16)>>>16)-132*count;
  return Array.from({length:count},(_,i)=>{
    const at = start+132*i, flags = word(at+92);
    return {shape:word(at), place:floats(at+52,3), color:floats(at+68,3), roughness:view.getFloat32(at+80,true),
      metallic:view.getFloat32(at+84,true), map:word(at+88), double:Boolean(flags&1), colored:Boolean(flags&2),
      blend:Boolean(flags&4), mask:Boolean(flags&8), unlit:Boolean(flags&16), alpha:(flags>>>8)/0xffffff,
      normalMap:word(at+100), relief:floats(at+108,2), skinned:word(at+104)>0, glow:floats(at+116,3), group:word(at+128)};
  });
}

// A game on a phone: one world with its scene, encoded frame after frame as the player does.
async function open(build) {
  const reports = [], world = wingWorld({},320,192,name=>{if (!reports.includes(name)) reports.push(name);});
  const app = await world.attach({canvas:{}}).ready;
  const scene = new Scene3D(), camera = createPerspectiveCamera3D().setPosition(0,0,8);
  const extra = build(scene,camera,app) ?? {};
  app.show(scene,camera);
  const native = world.compose(()=>world.world3D(extra.sun));
  const shapes = new Map();
  let tick = 0;
  const encode = magic => {
    const pages = new Map(world.worldPages().map(page=>[page.source,page.slot]));
    return native.encode(hud(tick,magic),pages,1,tick-1,pages);
  };
  return {scene,camera,app,reports,encode,extra,
    frame() {
      const packet = encode(), draws = drawTable(packet);
      // New vertices travel beside the packet in segments of one shape each.
      for (let ordinal=0, count=1; ordinal<count; ordinal++) {
        let bytes;
        try { bytes = native.geometryBatch(1,tick,ordinal); } catch { break; }
        const view = new DataView(bytes.buffer), [,,,total,id,vertices,indices,offset] =
          Array.from({length:8},(_,i)=>view.getUint32(4*i,true));
        count = total;
        if (!offset) shapes.set(id,{vertices,indices,bytes:new Uint8Array(68*vertices+4*indices)});
        shapes.get(id).bytes.set(bytes.subarray(32),offset);
      }
      tick++;
      return draws;
    },
    // What the phone holds of one drawn shape.
    shape({shape:id}) {
      const {vertices,indices,bytes} = shapes.get(id), view = new DataView(bytes.buffer);
      const lane = (row,at,count) => Array.from({length:count},(_,i)=>view.getFloat32(68*row+at+4*i,true));
      return {
        vertices,
        position:row=>lane(row,0,3), normal:row=>lane(row,12,3),
        joints:row=>[...bytes.subarray(68*row+32,68*row+36)], weights:row=>lane(row,36,4),
        index:Array.from({length:indices},(_,i)=>view.getUint32(68*vertices+4*i,true))
      };
    },
    close() { world.dispose(); }
  };
}

// One object in front of the camera, and what a phone draws for it.
async function one(material,geometry=box(),prepare) {
  const game = await open(scene=>{
    const mesh = scene.addChild(new Mesh3D(geometry,material));
    prepare?.(mesh,scene);
  });
  const draws = game.frame();
  assert.equal(draws.length,1);
  return {...game,draw:draws[0]};
}

// A box whose two halves name different materials.
function halves() {
  const geometry = box();
  geometry.clearGroups();
  geometry.addGroup(0,18,0);
  geometry.addGroup(18,18,1);
  return geometry;
}

// Which way a triangle faces, from the order of its corners.
function facing(shape,at=0) {
  const [a,b,c] = shape.index.slice(at,at+3).map(shape.position);
  const u = b.map((value,i)=>value-a[i]), v = c.map((value,i)=>value-a[i]);
  return [u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
}

function limb(bones,perVertex) {
  const geometry = createPlaneGeometry3D({width:4,height:1,widthSegments:bones-1,heightSegments:1});
  const {data,count} = geometry.getAttribute('position');
  const joints = new Uint16Array(4*count), weights = new Float32Array(4*count);
  for (let i=0; i<count; i++) {
    joints[4*i]=perVertex ? perVertex(i) : Math.round((data[3*i]/4+.5)*(bones-1));
    weights[4*i]=1;
  }
  geometry.setAttribute('joints',new Attribute3D(joints,4));
  geometry.setAttribute('weights',new Attribute3D(weights,4));
  const mesh = new Mesh3D(geometry,standard());
  const list = Array.from({length:bones},()=>mesh.addChild(new Object3D()));
  mesh.skeleton = new Skeleton3D(list,Float32Array.from({length:16*bones},(_,i)=>i%16%5===0 ? 1 : 0));
  return mesh;
}

test('an ordinary scene reaches the packet as it is authored, without a report',async()=>{
  const map = image(), material = standard({map,roughness:.35,metallic:.25});
  material.color.set([.2,.4,.6]);
  const {draw,reports,frame} = await one(material);
  near(draw.color,[.2,.4,.6]);
  near([draw.roughness,draw.metallic],[.35,.25]);
  assert.ok(draw.map>0);
  assert.equal(frame()[0].shape,draw.shape);
  assert.deepEqual(reports,[]);
});

test('ground of many layers is drawn with the picture that stands in for them, and says so',async()=>{
  const layer = (r,g,b) => ({width:1,height:1,data:Uint8Array.of(r,g,b,128)}), pages = [new Uint8Array(4*4*4)];
  for (let i=0; i<16; i++) pages[0][i*4+(i%4<2 ? 0 : 1)]=255;
  const material = createTerrainLayersMaterial3D({
    colors:createTextureArray3D([layer(200,0,0),layer(0,0,200)]), weights:{width:4,height:4,pages}, layers:[{size:2},{size:2}]
  });
  const {draw,reports,frame} = await one(material);
  assert.ok(draw.map>0);
  assert.equal(frame().length,1);
  assert.deepEqual(reports,['engine-shader-base-material']);
  assert.ok(material.extension,'the game keeps its material as it made it');
});

test('a clear coat sharpens the highlight of its base in proportion to its strength',async()=>{
  const coated = (clearcoat,{roughness=.7,clearcoatRoughness=.1,metallic=0}={}) => {
    const material = standard({roughness,metallic});
    material.clearcoat=clearcoat;
    material.clearcoatRoughness=clearcoatRoughness;
    return one(material);
  };
  const strong = await coated(.8);
  near([strong.draw.roughness],[.22]);
  assert.deepEqual(strong.reports,['clearcoat-as-roughness']);
  near([(await coated(.5)).draw.roughness],[.4]);
  // A coat cannot make its base rougher, and a metal keeps the look of its metal.
  near([(await coated(1,{roughness:.2,clearcoatRoughness:.6})).draw.roughness],[.2]);
  near([(await coated(1,{metallic:1})).draw.roughness],[.7]);
  const lambert = createLambertMaterial3D();
  lambert.clearcoat=1;
  assert.deepEqual((await one(lambert)).reports,['lambert-as-rough-standard']);
});

test('sheen lifts an even base color a little, and leaves a mapped one alone',async()=>{
  const cloth = (options={}) => {
    const material = standard(options);
    material.color.set([.2,.2,.9]);
    material.sheen=1;
    material.sheenColor.set([.8,.4,.8]);
    return one(material);
  };
  const plain = await cloth();
  near(plain.draw.color,[.28,.24,.98]);
  assert.deepEqual(plain.reports,['sheen-as-base']);
  near((await cloth({map:image()})).draw.color,[.2,.2,.9]);
});

test('toon and matcap surfaces become lit ones, and authored tangents give way to texture coordinates',async()=>{
  const toon = await one(createToonMaterial3D({color:0xffffff}));
  assert.deepEqual([toon.draw.unlit,toon.draw.roughness,toon.draw.metallic],[false,1,0]);
  assert.deepEqual(toon.reports,['toon-as-rough-standard']);

  // A matcap shows without lights, so part of its tone is a glow.
  const matcap = await one(createMatcapMaterial3D({matcap:image(255)}));
  near(matcap.draw.color,[.6,.6,.6]);
  near(matcap.draw.glow,[.4,.4,.4]);
  assert.deepEqual(matcap.reports,['matcap-as-lit-color']);

  const geometry = box();
  geometry.computeTangents();
  const bumped = await one(standard({normalMap:image(128,{colorSpace:'linear'})}),geometry);
  assert.ok(bumped.draw.normalMap>0);
  assert.deepEqual(bumped.reports,['tangents-from-uv']);
  assert.ok(geometry.getAttribute('tangent'));
});

test('a normal map keeps the way its green points, whether the material or the tangents say it',async()=>{
  const relief = async (options,geometry=box()) =>
    (await one(standard({normalMap:image(128,{colorSpace:'linear'}),normalScale:.5,...options}),geometry)).draw.relief;
  assert.deepEqual(await relief(),[.5,.5]);
  assert.deepEqual(await relief({invertNormalMapY:true}),[.5,-.5]);
  // Tangents computed here agree with the coordinates. Those of a glTF file have the other handedness.
  const turned = () => {
    const geometry = box().computeTangents(), {data} = geometry.getAttribute('tangent');
    for (let i=3; i<data.length; i+=4) data[i]=-data[i];
    return geometry;
  };
  assert.deepEqual(await relief({},box().computeTangents()),[.5,.5]);
  assert.deepEqual(await relief({},turned()),[.5,-.5]);
  assert.deepEqual(await relief({invertNormalMapY:true},turned()),[.5,.5]);
  const bare = turned();
  bare.removeAttribute('normal');
  assert.deepEqual(await relief({},bare),[.5,-.5],'without normals each face has its own');
  // The base map moves the coordinates that the host follows. The tangents stay.
  const moved = change => {
    const map = image(255);
    change(map);
    return {map};
  };
  const across = moved(map=>map.repeat.set([-1,1])), along = moved(map=>map.repeat.set([1,-1]));
  const half = moved(map=>{map.rotation=Math.PI;});
  assert.deepEqual(await relief(across,turned()),[-.5,-.5]);
  assert.deepEqual(await relief(along,turned()),[.5,.5]);
  assert.deepEqual(await relief(half,turned()),[-.5,.5]);
  assert.deepEqual(await relief(half),[.5,.5],'without tangents the host is right by itself');
  // A far side is sent as the near side of a shape turned over, where the slopes lie the other way.
  assert.deepEqual(await relief({side:'back'}),[-.5,-.5]);
  assert.deepEqual(await relief({side:'back'},turned()),[-.5,.5]);
  assert.deepEqual(await relief({side:'double'},turned()),[.5,-.5]);
  // One material on both kinds of mesh keeps each side, frame after frame, and is given back as it was.
  const material = standard({normalMap:image(128,{colorSpace:'linear'})});
  const game = await open(scene=>{
    scene.addChild(new Mesh3D(box(),material));
    scene.addChild(new Mesh3D(turned(),material)).setPosition(1.5,0,0);
    scene.addChild(new Mesh3D(turned(),[material,standard()])).setPosition(-1.5,0,0).geometry.addGroup(0,18,0);
  });
  const sides = draws => draws.filter(draw=>draw.normalMap).map(draw=>draw.relief[1]).sort();
  const first = sides(game.frame());
  assert.deepEqual(first,[-1,-1,1]);
  assert.deepEqual(sides(game.frame()),first);
  assert.equal(material.invertNormalMapY,false);
  assert.equal(material.normalScale,1);
  // Two shapes can share their coordinates and tangents and still differ, by the way their normals point.
  const front = turned(), back = new Geometry3D();
  for (const [name,attribute] of front.attributes) back.setAttribute(name,attribute);
  back.setIndex(front.index.data);
  back.setAttribute('normal',new Attribute3D(front.getAttribute('normal').data.map(value=>-value),3));
  assert.deepEqual(await relief({},front),[.5,-.5]);
  assert.deepEqual(await relief({},back),[.5,.5]);
  const pair = await open(scene=>{
    scene.addChild(new Mesh3D(front,material));
    scene.addChild(new Mesh3D(back,material)).setPosition(1.5,0,0);
  });
  assert.deepEqual(sides(pair.frame()),[-1,1]);
  // So does an index that is filled later.
  const dealt = turned(), index = dealt.index, order = index.data.slice();
  index.data.fill(0);
  const filling = await open(scene=>{scene.addChild(new Mesh3D(dealt,material));});
  filling.frame();
  index.data.set(order);
  index.touch();
  assert.deepEqual(sides(filling.frame()),[-1]);
  // Normals that change in place are asked again.
  const changing = await open(scene=>{scene.addChild(new Mesh3D(back,material));});
  assert.deepEqual(sides(changing.frame()),[1]);
  const normals = back.getAttribute('normal');
  normals.data.forEach((value,i)=>{normals.data[i]=-value;});
  normals.touch();
  assert.deepEqual(sides(changing.frame()),[-1]);
  // A crowd stands in one pose, with the same side.
  const {geometry:rig} = limb(3), signs = rig.computeTangents().getAttribute('tangent').data;
  const still = Float32Array.from({length:16*4*3},(_,i)=>i%16%5===0 ? 1 : 0);
  const clips = new AnimationTexture3D(3,30,still,[{name:'rest',start:1,frames:1,duration:1/30}]);
  const crowd = await open(scene=>{scene.addChild(new SkinnedInstancedMesh3D(rig,material,clips,2));});
  assert.deepEqual(sides(crowd.frame()),[1]);
  for (let i=3; i<signs.length; i+=4) signs[i]=-signs[i];
  rig.getAttribute('tangent').touch();
  assert.deepEqual(sides(crowd.frame()),[-1]);
  // Faces without an area say nothing. The answer comes with the positions, and stays with its own geometry.
  const late = turned(), position = late.getAttribute('position'), whole = position.data.slice();
  position.data.fill(0);
  const growing = await open(scene=>{scene.addChild(new Mesh3D(late,material));});
  growing.frame();
  position.data.set(whole);
  position.touch();
  late.invalidateBounds();
  assert.deepEqual(sides(growing.frame()),[-1]);
});

test('a far-side surface shows the far faces and keeps its authored normals',async()=>{
  const geometry = box(), {draw,reports,shape} = await one(standard({side:'back'}),geometry);
  assert.equal(draw.double,false);
  assert.deepEqual(reports,['back-side-as-front']);
  const sent = shape(draw);
  assert.equal(sent.vertices,geometry.vertexCount);
  for (let at=0; at<sent.index.length; at+=3) {
    const [x,y,z] = facing(sent,at), [nx,ny,nz] = sent.normal(sent.index[at]);
    assert.ok(x*nx+y*ny+z*nz<0,'every triangle is turned over');
    assert.deepEqual([nx,ny,nz],[...geometry.getAttribute('normal').data.subarray(3*sent.index[at],3*sent.index[at]+3)]);
  }
  // The same shape on an ordinary surface beside it keeps its own faces.
  const pair = await open(scene=>{
    scene.addChild(new Mesh3D(geometry,standard({side:'back'}))).setPosition(-1,0,0);
    scene.addChild(new Mesh3D(geometry,standard())).setPosition(1,0,0);
  });
  const [left,right] = pair.frame().sort((a,b)=>a.place[0]-b.place[0]);
  assert.notEqual(left.shape,right.shape);
  assert.equal(right.shape,geometry.id);
});

test('glass stays glass where one thin pane can stand for it, and is tinted and see-through elsewhere',async()=>{
  const preset = await one(createGlassMaterial3D());
  assert.equal(preset.draw.blend,true);
  const thick = createGlassMaterial3D({thickness:1});
  thick.attenuationDistance=1;
  thick.attenuationColor.set([.25,1,.5]);
  const tinted = await one(thick);
  near(tinted.draw.color,[.25,1,.5]);
  assert.ok(tinted.reports.includes('glass-as-thin'));

  const mapped = await one(createGlassMaterial3D({map:image()}));
  assert.ok(mapped.reports.includes('glass-as-opacity'));
  assert.equal(mapped.draw.blend,true);
  assert.ok(mapped.draw.alpha>=.19 && mapped.draw.alpha<.6,'the scene behind it shows through');

  const crowd = await open(scene=>{scene.addChild(new InstancedMesh3D(box(),createGlassMaterial3D(),3));});
  assert.equal(crowd.frame()[0].blend,true);
  assert.ok(crowd.reports.includes('glass-as-opacity'));
  // A browser lets light through a standard surface only.
  const toon = createToonMaterial3D();
  toon.transmission=1;
  const solid = await one(toon);
  assert.equal(solid.draw.blend,false);
  assert.deepEqual(solid.reports,['toon-as-rough-standard']);
});

test('only the ponds and panes in view count toward their limits',async()=>{
  const ponds = await open(scene=>{
    for (let i=0; i<10; i++) scene.addChild(createWater3D({width:2,depth:2})).setPosition(i<8 ? 500+10*i : 2*i-17,-1,0);
  });
  assert.equal(ponds.frame().length,2);
  assert.ok(!ponds.reports.includes('glass-as-opacity'));
  const panes = await open(scene=>{
    const material = createGlassMaterial3D(), shape = createPlaneGeometry3D({});
    for (let i=0; i<300; i++) scene.addChild(new Mesh3D(shape,material)).setPosition(i<280 ? 900+3*i : i%5-2,i%4-2,0);
  });
  assert.equal(panes.frame().length,20);
  assert.deepEqual(panes.reports,[]);
  // The packet holds eight ponds. A ninth one in view is drawn as tinted glass.
  const crowd = await open(scene=>{
    for (let i=0; i<9; i++) scene.addChild(createWater3D({width:2,depth:2})).setPosition(i-4,-1,0);
  });
  assert.equal(crowd.frame().length,9);
  assert.ok(crowd.reports.includes('glass-as-opacity'));
});

test('one material worn by several objects suits each of them, and later edits reach all of them',async()=>{
  const material = standard({roughness:.7,map:image()});
  material.clearcoat=.8;
  material.clearcoatRoughness=.1;
  const bare = box();
  bare.removeAttribute('uv');
  const game = await open(scene=>{
    for (const [x,geometry] of [[-2,box()],[0,bare],[2,box()]])
      scene.addChild(new Mesh3D(geometry,material)).setPosition(x,0,0);
  });
  const look = () => game.frame().sort((a,b)=>a.place[0]-b.place[0]);
  let draws = look();
  // Substituting twice would leave the second object smoother than the first.
  near(draws.map(draw=>draw.roughness),[.22,.22,.22]);
  assert.deepEqual(draws.map(draw=>draw.map>0),[true,false,true]);
  assert.deepEqual(game.reports.sort(),['clearcoat-as-roughness','image-without-uv-left-out']);

  material.clearcoat=.5;
  draws = look();
  near(draws.map(draw=>draw.roughness),[.4,.4,.4]);
  material.clearcoat=0;
  material.color.set([.1,.2,.3]);
  draws = look();
  near(draws.map(draw=>draw.roughness),[.7,.7,.7]);
  for (const draw of draws) near(draw.color,[.1,.2,.3]);
  material.shading='toon';
  assert.deepEqual(look().map(draw=>draw.roughness),[1,1,1]);
  assert.equal(material.shading,'toon');
});

test('shapes follow their authored vertices and indices from frame to frame',async()=>{
  const geometry = box();
  geometry.removeAttribute('normal');
  const {frame,shape,draw} = await one(standard({side:'back'}),geometry);
  const before = shape(draw);
  const {data} = geometry.getAttribute('position');
  data[1]+=.5;
  geometry.getAttribute('position').touch();
  geometry.invalidateBounds();
  near(shape(frame()[0]).position(0),[...data.subarray(0,3)]);
  geometry.setIndex(geometry.index.data.slice(6));
  assert.equal(shape(frame()[0]).index.length,before.index.length-6);
  [geometry.index.data[0],geometry.index.data[1]]=[geometry.index.data[1],geometry.index.data[0]];
  geometry.index.touch();
  const [first,second] = geometry.index.data;
  assert.deepEqual(shape(frame()[0]).index.slice(0,2),[second,first]);
});

// Every own field reachable from the scene, with the numbers its buffers hold.
function record(root) {
  const seen = new Map(), queue = [[root,'root']];
  // The engine itself counts drawn frames and measures skeletons and groups while it builds a frame, and the renderer
  // tells of its frames in `info`.
  const engine = new Set(['lastDrawnBuild','boneMatrices','localSphere','info']);
  while (queue.length) {
    const [item,path] = queue.pop();
    if (item === null || typeof item !== 'object' || seen.has(item)) continue;
    if (ArrayBuffer.isView(item)) {
      seen.set(item,{path,fields:new Map([['data',Buffer.from(item.buffer,item.byteOffset,item.byteLength).toString('latin1')]])});
      continue;
    }
    const fields = new Map(), walk = (key,value) => {fields.set(key,value);queue.push([value,`${path}.${String(key)}`]);};
    if (item instanceof Map) for (const [key,value] of item) walk(key,value);
    for (const key of Reflect.ownKeys(item)) if (!engine.has(key) && !(item instanceof Skeleton3D && key==='version')) {
      const own = Object.getOwnPropertyDescriptor(item,key);
      if ('value' in own) walk(key,own.value); else fields.set(key,own.get);
    }
    if (item instanceof Object3D) {
      walk('<parent>',item.parent);
      item.children.forEach((child,i)=>walk(`<child ${i}>`,child));
      fields.set('<children>',item.children.length);
    }
    if (item instanceof Geometry3D) {
      for (const [name,attribute] of item.attributes) walk(`<${name}>`,attribute);
      fields.set('<names>',[...item.attributes.keys()].join());
      walk('<index>',item.index);
      fields.set('<layout>',item.layoutVersion);
    }
    if (item instanceof Texture3D) fields.set('<version>',item.version);
    seen.set(item,{path,fields});
  }
  return seen;
}

function assertUntouched(before,after) {
  const changed = [];
  for (const [item,{path,fields}] of before) {
    const now = after.get(item)?.fields;
    for (const key of new Set([...fields.keys(),...(now?.keys() ?? [])]))
      if (!now || !Object.is(fields.get(key),now.get(key)) || fields.has(key) !== now.has(key)) changed.push(`${path}.${String(key)}`);
  }
  assert.deepEqual(changed,[]);
}

// One of everything that the adapter replaces, in one scene.
function busy(scene,camera) {
  camera.setPosition(0,3,8);
  camera.lookAt(0,0,0);
  const add = (geometry,material,x=0) => scene.addChild(new Mesh3D(geometry,material)).setPosition(x,1,0);
  const coat = standard({roughness:.7,map:image(90,{flipY:true})});
  coat.clearcoat=.8;
  coat.sheen=.4;
  const bare = createBoxGeometry3D({});
  bare.removeAttribute('uv');
  bare.removeAttribute('normal');
  add(box(),coat,-3);
  add(bare,coat,-2);
  const parts = halves();
  parts.computeTangents();
  add(parts,[createToonMaterial3D(),standard({side:'back',normalMap:image(128,{colorSpace:'linear'})})],-1);
  add(box(),createGlassMaterial3D({thickness:.4}));
  add(box(),Object.assign(standard(),{wireframe:true,depthTest:false}),1);
  add(box(),createLambertMaterial3D({color:0x336699}),2);
  const bright = createUnlitMaterial3D({map:image()});
  bright.color.set([3,1,1]);
  add(box(),bright,3);
  scene.addChild(createGridHelper3D());
  scene.addChild(createWater3D({reflective:true}));
  const morphing = box();
  morphing.setMorphTargets([{name:'open',position:new Float32Array(3*morphing.vertexCount).fill(.1)}]);
  const open = add(morphing,standard(),4);
  open.syncMorphWeights();
  open.morphWeights[0]=.5;
  const group = scene.addChild(new InstancedMesh3D(box(),createToonMaterial3D(),3));
  group.setColorAt(0,20,1,1);
  group.instanceMatrices[17]=NaN;
  group.instanceVersion++;
  scene.addChild(limb(60));
  const trail = scene.addChild(createTrail3D({points:8,color:[3,1,1]}));
  trail.push(0,0,0);
  trail.update(.05);
  trail.push(1,0,0);
  scene.fog={kind:'linear',color:[1,1,1],near:2,far:1};
  scene.background=[1.5,1,1];
  scene.clippingPlanes.push([0,1,0,0]);
  const sun = createDirectionalLight3D({castShadow:true}), other = createPointLight3D({castShadow:true});
  sun.shadow.cascades=3;
  scene.addChild(createDirectionalLight3D());
  scene.addChild(sun);
  scene.addChild(createDirectionalLight3D());
  scene.addChild(other);
  return {sun};
}

test('every borrowed value is back after a frame, and after a frame that is refused',async()=>{
  const game = await open(busy);
  game.frame();
  const root = {scene:game.scene,camera:game.camera,renderer:game.app.renderer}, authored = record(root);
  assert.ok(game.frame().length>12);
  assertUntouched(authored,record(root));
  // A host that hands over a wrong screen layer is not a scene to be simplified, so its error is still thrown.
  const reports = [...game.reports];
  assert.throws(()=>game.encode(1),/HUD/);
  assertUntouched(authored,record(root));
  assert.deepEqual(game.reports,reports);
  assert.ok(game.frame().length>12);
  game.close();
});

test('an object that cannot be shown leaves the frame and not the game',async()=>{
  const broken = values => {
    const geometry = box();
    geometry.getAttribute('position').data.set(values,3);
    return geometry;
  };
  const beyond = box();
  beyond.index.data[0]=99;
  const closed = box();
  // The engine refuses such an edit, and then the shape whenever its corners are counted.
  const refused = () => {
    const geometry = box(), position = geometry.getAttribute('position');
    position.data[0]=NaN;
    assert.throws(()=>position.touch(),{code:'WORLD3D_INPUT_INVALID'});
    assert.throws(()=>geometry.drawCount,{code:'WORLD3D_INPUT_INVALID'});
    return geometry;
  };
  const unseen = standard(), odd = new Geometry3D();
  unseen.visible=false;
  odd.topology='lines';
  odd.setAttribute('position',new Attribute3D(new Float32Array(9),3));
  const cases = [
    ['lines-and-points-left-out',scene=>scene.addChild(createGridHelper3D())],
    ['screen-layer-left-out',scene=>scene.addChild(createScreenLayer3D({width:4,height:4,data:new Uint8Array(64)}))],
    ['broken-geometry-left-out',scene=>scene.addChild(new Mesh3D(broken([NaN,0,0]),standard()))],
    ['broken-geometry-left-out',scene=>scene.addChild(new Mesh3D(beyond,standard()))],
    ['broken-object-left-out',scene=>scene.addChild(new Mesh3D(box(),standard())).setPosition(NaN,0,0)],
    [undefined,scene=>{scene.addChild(new Mesh3D(closed,standard()));closed.dispose();}],
    ['broken-geometry-left-out',scene=>scene.addChild(new Mesh3D(refused(),standard()))],
    ['lines-and-points-left-out',scene=>scene.addChild(new Mesh3D(odd,standard()))],
    [undefined,scene=>scene.addChild(new Mesh3D(refused(),unseen))],
    [undefined,scene=>{scene.addChild(new InstancedMesh3D(refused(),standard(),2)).count=0;}]
  ];
  for (const [name,add] of cases) {
    const game = await open(scene=>{
      scene.addChild(new Mesh3D(box(),standard())).setPosition(-1,0,0);
      add(scene);
      scene.addChild(new Mesh3D(box(),standard())).setPosition(1,0,0);
    });
    for (const draws of [game.frame(),game.frame()]) assert.deepEqual(draws.map(draw=>draw.place[0]).sort(),[-1,1],name);
    assert.deepEqual(game.reports,name ? [name] : []);
    game.close();
  }
  // A line with a width is made of triangles, so it is drawn.
  const line = await open(scene=>{scene.addChild(createFatLine3D([[0,0,0],[1,1,0],[2,0,0]],{width:.1}));});
  assert.equal(line.frame().length,1);
});

test('an object that mends itself is drawn again',async()=>{
  const game = await open(scene=>({mesh:scene.addChild(new Mesh3D(box(),standard())).setPosition(Infinity,0,0)}));
  assert.equal(game.frame().length,0);
  const {mesh} = game.extra, position = mesh.geometry.getAttribute('position');
  mesh.setPosition(0,0,0);
  assert.equal(game.frame().length,1);
  position.data[0]=NaN;
  // The engine refuses the edit at once, and the shape in every frame until it is mended.
  assert.throws(()=>position.touch(),{code:'WORLD3D_INPUT_INVALID'});
  for (let i=0; i<2; i++) assert.equal(game.frame().length,0);
  assert.deepEqual(game.reports,['broken-object-left-out','broken-geometry-left-out']);
  position.data[0]=0;
  position.touch();
  assert.equal(game.frame().length,1);
});

test('an object that computes its shape for each frame leaves only itself when the engine refuses it',async()=>{
  const game = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard())).setPosition(-1,0,0);
    const trail = scene.addChild(createTrail3D({points:8}));
    trail.push(0,0,0);
    trail.update(.05);
    trail.push(1,0,0);
    const line = scene.addChild(createFatLine3D([[0,0,0],[1,1,0]],{width:.1}));
    const group = scene.addChild(new InstancedMesh3D(box(),standard(),2)), wave = {height:1};
    const position = group.geometry.getAttribute('position'), rest = position.data.slice();
    group.beforeRender=()=>{
      for (let i=1; i<rest.length; i+=3) position.data[i]=rest[i]*wave.height;
      position.touch();
    };
    const batch = scene.addChild(createBatchedMesh3D(standard({vertexColors:true}))), item = batch.addGeometry(box());
    return {trail,line,group,wave,batch,item};
  });
  const {trail,line,group,wave,batch,item} = game.extra, whole = game.frame().length;
  assert.equal(whole,5);
  for (const set of [value=>{trail.width=value;},value=>{line.width=value;},value=>{wave.height=value;},
    value=>{batch.setColorAt(item,value,1,1);}]) {
    set(NaN);
    for (let i=0; i<3; i++) assert.equal(game.frame().length,whole-1);
    set(.5);
    for (let i=0; i<2; i++) assert.equal(game.frame().length,whole);
  }
  assert.deepEqual(game.reports,['broken-geometry-left-out']);

  // Such a group can also fill itself, so it is asked while it has no rows. It sees its own shape there, not the empty
  // one that stands in for a damaged shape, and nothing is missing without rows.
  const seen = new Set(), own = box(), position = own.getAttribute('position');
  const idle = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard()));
    const group = scene.addChild(new InstancedMesh3D(own,standard(),2));
    group.count=0;
    group.beforeRender=()=>seen.add(group.geometry);
    return {group};
  });
  position.data[0]=NaN;
  assert.throws(()=>position.touch(),{code:'WORLD3D_INPUT_INVALID'});
  for (let i=0; i<2; i++) assert.equal(idle.frame().length,1);
  assert.deepEqual([...seen],[own]);
  assert.equal(idle.extra.group.geometry,own);
  assert.deepEqual(idle.reports,[]);
});

test('a shape that is refused half way is built anew once it is mended',async()=>{
  const refuse = attr => {
    const kept = attr.data[0];
    attr.data[0]=attr.data instanceof Float32Array ? NaN : 60000;
    assert.throws(()=>attr.touch(),{code:'WORLD3D_INPUT_INVALID'});
    return () => {
      attr.data[0]=kept;
      attr.touch();
    };
  };
  // What the phone draws of a shape, corner by corner.
  const drawn = (game,draw) => {
    const shape = game.shape(draw);
    return shape.index.map(row=>[...shape.position(row),...shape.normal(row)].map(value=>value.toFixed(3)).join());
  };
  const morphing = geometry => {
    const mesh = new Mesh3D(geometry,standard());
    mesh.syncMorphWeights();
    mesh.morphWeights[0]=.5;
    return mesh;
  };
  const opening = (geometry,by=.1) =>
    geometry.setMorphTargets([{name:'open',position:new Float32Array(3*geometry.vertexCount).fill(by)}]);
  const bare = geometry => geometry.removeAttribute('normal');
  // The game goes on editing a shape while one of its streams is damaged. The private view that the packet reads has to
  // follow all of it: another index, and vertices that lean over and turn the normals with them.
  const kinds = [[opening,morphing],[bare,geometry=>new Mesh3D(geometry,standard())]];
  for (const [prepare,wear] of kinds) for (const damaged of ['position','another position','uv']) {
    const geometry = box();
    prepare(geometry);
    const game = await open(scene=>{scene.addChild(wear(geometry));});
    assert.equal(game.shape(game.frame()[0]).index.length,36);
    let mend;
    if (damaged === 'uv') mend=refuse(geometry.getAttribute('uv'));
    const leaning = geometry.getAttribute('position').data.slice();
    for (let i=0; i<leaning.length; i+=3) leaning[i]+=leaning[i+1]/2;
    if (damaged === 'another position') geometry.setAttribute('position',new Attribute3D(leaning,3));
    else {
      geometry.getAttribute('position').data.set(leaning);
      geometry.getAttribute('position').touch();
    }
    geometry.setIndex(geometry.index.data.slice(0,6));
    mend ??= refuse(geometry.getAttribute('position'));
    for (let i=0; i<2; i++) assert.equal(game.frame().length,0);
    mend();
    const [draw] = game.frame(), fresh = box();
    fresh.setAttribute('position',new Attribute3D(leaning.slice(),3));
    prepare(fresh);
    fresh.setIndex(geometry.index.data.slice());
    const never = await open(scene=>{scene.addChild(wear(fresh));});
    assert.deepEqual(drawn(game,draw),drawn(never,never.frame()[0]),damaged);
  }

  // One object more begins to wear a morphing shape with a damaged index.
  const shared = box();
  opening(shared);
  const game = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard())).setPosition(2,0,0);
    scene.addChild(morphing(shared));
  });
  assert.equal(game.frame().length,2);
  const mend = refuse(shared.index);
  game.scene.addChild(morphing(shared)).setPosition(-2,0,0);
  for (let i=0; i<3; i++) assert.equal(game.frame().length,1);
  mend();
  assert.equal(game.frame().length,3);

  // A weight that is too large for one frame takes the object away for that frame alone.
  const wide = box();
  opening(wide,100);
  const swelling = await open(scene=>({mesh:scene.addChild(morphing(wide))}));
  for (const [weight,count] of [[.001,1],[3e38,0],[.001,1]]) {
    swelling.extra.mesh.morphWeights[0]=weight;
    assert.equal(swelling.frame().length,count,String(weight));
  }

  // A mesh may ask its browser renderer to blend many targets; here every one that has a weight moves the shape.
  const face = box(), length = 3*face.vertexCount;
  face.setMorphTargets(Array.from({length:20},(_,i)=>({name:'t'+i,position:new Float32Array(length).fill(i/1024)})));
  const speaking = await open(scene=>{
    const mesh = scene.addChild(new Mesh3D(face,standard()));
    mesh.maxMorphInfluences=32;
    mesh.morphWeights.fill(.5);
    return {mesh};
  });
  const [spoken] = speaking.frame(), places = face.getAttribute('position').data;
  near(speaking.shape(spoken).position(0),[...places.subarray(0,3)].map(at=>at+.5*190/1024));

  // The normals of a crowd are damaged before its first frame, where others stand in for them.
  const {geometry:walker} = limb(3), rest = Float32Array.from({length:3*16*4},(_,i)=>i%16%5===0 ? 1 : 0);
  const clips = new AnimationTexture3D(3,30,rest,[{name:'walk',start:1,frames:2,duration:1/30}]);
  const heal = refuse(walker.getAttribute('normal'));
  const crowd = await open(scene=>{scene.addChild(new SkinnedInstancedMesh3D(walker,standard(),clips,4));});
  crowd.frame();
  heal();
  const [draw] = crowd.frame(), normal = walker.getAttribute('normal').data;
  near(crowd.shape(draw).normal(0),[...normal.subarray(0,3)]);
});

test('the private view of a shape keeps its number and wears the latest index',async()=>{
  // The phone holds each shape under its number, and has room for a limited count of them. The triangles of this shape
  // come and go, and later its places are damaged and mended.
  const strip = box(), corners = strip.index.data.slice(), numbers = new Set();
  strip.removeAttribute('normal');
  const game = await open(scene=>{scene.addChild(new Mesh3D(strip,standard()));});
  const whole = () => {
    const [draw] = game.frame();
    numbers.add(draw.shape);
    assert.deepEqual(game.shape(draw).index,[...corners]);
  };
  const position = strip.getAttribute('position'), rest = position.data[0];
  for (let i=0; i<3; i++) {
    whole();
    strip.setIndex(new Uint16Array(0));
    assert.equal(game.frame().length,0);
    strip.setIndex(corners.slice());
    whole();
    position.data[0]=NaN;
    assert.throws(()=>position.touch(),{code:'WORLD3D_INPUT_INVALID'});
    assert.equal(game.frame().length,0);
    position.data[0]=rest;
    position.touch();
  }
  whole();
  assert.equal(numbers.size,1);

  // Colors that are too bright take a private view. The shape gets another index while it is drawn as authored.
  const lamp = box(), color = new Attribute3D(new Float32Array(3*lamp.vertexCount),3);
  lamp.setAttribute('color',color);
  const flash = await open(scene=>{scene.addChild(new Mesh3D(lamp,standard({vertexColors:true})));});
  for (const [glow,face] of [[2,0],[1,1],[2,1],[1,2],[2,2]]) {
    const side = corners.slice(6*face,6*face+6);
    color.data.fill(glow);
    color.touch();
    if (glow === 1) lamp.setIndex(side);
    const [draw] = flash.frame();
    assert.deepEqual(flash.shape(draw).index,face ? [...side] : [...corners]);
  }
});

test('a figure with a damaged bone leaves only what that bone moves',async()=>{
  // The second figure is drawn in two pieces, and the first of them has the damaged bone.
  for (const [count,left] of [[3,[1,1,1]],[60,[2,2,1]]]) {
    const figure = limb(count), {skeleton:{bones,inverseBindMatrices},bindMatrix} = figure;
    let asked = 0;
    const game = await open(scene=>{
      scene.addChild(new Mesh3D(box(),standard())).setPosition(2,0,0).beforeRender=()=>{asked++;};
      scene.addChild(figure);
    });
    const whole = game.frame().length;
    [value=>bones[1].setPosition(value,0,0),value=>{inverseBindMatrices[16+12]=value;},value=>{bindMatrix[12]=value;}]
      .forEach((set,i)=>{
        for (const value of [NaN,Infinity]) {
          set(value);
          asked=0;
          for (let frame=0; frame<3; frame++) assert.equal(game.frame().length,left[i],`${count} bones, ${i}, ${value}`);
          // Only the first of these frames was refused and built twice.
          assert.equal(asked,4);
          set(0);
          assert.equal(game.frame().length,whole);
        }
      });
    assert.deepEqual(game.reports.filter(name=>name !== 'geometry-in-pieces'),['broken-object-left-out']);
  }
  // A crowded frame leaves out the figure, and no more of the others than before.
  const tight = await open(scene=>{
    for (let i=0; i<150; i++) scene.addChild(new Mesh3D(box(),standard())).setPosition(i%15-7,Math.floor(i/15)/2-2,-i/2);
    return {figure:scene.addChild(limb(3))};
  });
  const seen = () => {
    const draws = tight.frame();
    return [draws.length,draws.filter(draw=>draw.skinned).length];
  };
  assert.deepEqual([seen(),seen()],[[128,1],[128,1]]);
  tight.extra.figure.skeleton.bones[1].setPosition(NaN,0,0);
  assert.deepEqual([seen(),seen()],[[128,0],[128,0]]);
  // This part of a figure has no vertex on the damaged bone.
  const part = limb(60);
  part.geometry.setIndex(part.geometry.index.data.slice(0,part.geometry.index.count/2));
  part.skeleton.bones[59].setPosition(NaN,0,0);
  const game = await open(scene=>{scene.addChild(part);});
  assert.equal(game.frame().length,1);
  assert.deepEqual(game.reports,[]);
});

test('an instance group in a level of detail is asked for its rows only while its level is shown',async()=>{
  const asked = [];
  const game = await open(scene=>{
    const detail = scene.addChild(new Lod3D());
    for (const [name,distance] of [['near',0],['far',20]]) {
      const group = new InstancedMesh3D(box(),standard(),1);
      group.beforeRender=()=>{asked.push(name);};
      detail.addLevel(group,distance);
    }
  });
  const frames = () => {
    asked.length=0;
    for (let i=0; i<3; i++) assert.equal(game.frame().length,1);
    return asked;
  };
  assert.deepEqual(frames(),['near','near','near']);
  // Both can be asked in the frame that changes the level.
  game.camera.setPosition(0,0,30);
  game.frame();
  assert.deepEqual(frames(),['far','far','far']);

  // Each level of these two objects is damaged when it is shown for the first time.
  const other = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard())).setPosition(2,0,0);
    for (const detail of [new Lod3D(),new Lod3D()]) for (const distance of [0,20]) {
      const shape = box(), group = new InstancedMesh3D(shape,standard(),1);
      group.beforeRender=()=>{
        shape.getAttribute('position').data[0]=NaN;
        shape.getAttribute('position').touch();
      };
      scene.addChild(detail).addLevel(group,distance);
    }
  });
  for (const z of [5,30,5]) {
    other.camera.setPosition(0,0,z);
    for (let i=0; i<2; i++) assert.equal(other.frame().length,1);
  }
  assert.deepEqual(other.reports,['broken-geometry-left-out']);
});

test('an emitter that casts shadows keeps a hook of its own',async()=>{
  let asked = 0;
  const game = await open(scene=>{
    const cloud = scene.addChild(new GpuParticles3D({count:9,seed:3,lifetime:5}));
    cloud.castShadow=true;
    cloud.beforeRender=()=>{
      asked++;
      cloud.count=5;
    };
    cloud.update(1);
    scene.addChild(new Mesh3D(box(),standard())).castShadow=true;
    return {sun:scene.addChild(createDirectionalLight3D({castShadow:true})),cloud};
  });
  for (let i=0; i<2; i++) assert.equal(game.frame().length,2);
  assert.deepEqual([asked,game.extra.cloud.castShadow],[2,true]);
});

test('a material that a hook puts on is worn from the next frame on',async()=>{
  // The materials of a frame are prepared before the hooks run. A new one can have an image without a page.
  const bare = createMatcapMaterial3D({opacity:.5}), others = [standard({map:image()}),standard({normalMap:image()}),
    standard({map:image(200,{flipY:true})}),createMatcapMaterial3D({map:image()}),bare];
  for (const other of others) for (const group of [false,true]) {
    const own = standard({color:[1,0,0]});
    let painted = false;
    const game = await open(scene=>{
      const mesh = scene.addChild(group ? new InstancedMesh3D(box(),own,1) : new Mesh3D(box(),own));
      mesh.beforeRender=()=>{mesh.material=painted ? other : own;};
    });
    const red = () => game.frame().map(({color,map,normalMap})=>color.join() === '1,0,0' && map+normalMap===0);
    assert.deepEqual([red(),red()],[[true],[true]]);
    for (painted of [true,false,true]) assert.deepEqual([red(),red(),red()],[[painted],[!painted],[!painted]]);
  }
});

test('what stands on the ground is drawn as it is anywhere else',async()=>{
  const land = async add => {
    const game = await open((scene,camera)=>{
      camera.setPosition(0,6,10);
      camera.lookAt(0,0,0);
      const field = new HeightField3D({columns:17,rows:17,width:16,depth:16,sample:x=>Math.sin(x)*.2});
      const ground = scene.addChild(createTerrain3D(field,standard(),{chunkCells:8,levels:2}));
      add?.(ground);
      return {ground};
    });
    return {game,count:game.frame().length};
  };
  const {count:bare} = await land();
  const mark = await land(ground=>ground.createDecal(standard(),{position:[0,0,0],normal:[0,1,0],width:2,height:2}));
  assert.equal(mark.count,bare+1);
  const house = await land(ground=>ground.addChild(new Mesh3D(halves(),[standard({roughness:.2}),standard()])).setPosition(0,1,0));
  assert.equal(house.count,bare+2);
  const position = house.game.extra.ground.children.at(-1).geometry.getAttribute('position');
  position.data[0]=NaN;
  assert.throws(()=>position.touch(),{code:'WORLD3D_INPUT_INVALID'});
  for (let i=0; i<2; i++) assert.equal(house.game.frame().length,bare);
  assert.deepEqual(house.game.reports,['broken-geometry-left-out']);
});

test('several materials, many joints and many vertices are dealt into draws the packet can hold',async()=>{
  const paint = color => {
    const material = standard();
    material.color.set(color);
    return material;
  };
  const painted = async (materials,geometry=halves()) => {
    const game = await open(scene=>{scene.addChild(new Mesh3D(geometry,materials));});
    const draws = game.frame();
    assert.deepEqual(game.reports,[]);
    return draws.map(draw=>[...draw.color,game.shape(draw).index.length]).sort((a,b)=>b[0]-a[0]);
  };
  const red = paint([1,0,0]), blue = paint([0,0,1]);
  assert.deepEqual(await painted([red,blue]),[[1,0,0,18],[0,0,1,18]]);
  assert.deepEqual(await painted([red,red]),[[1,0,0,36]]);
  // The first slot has one triangle, and two corners of it are the same vertex.
  const thin = box();
  thin.clearGroups();
  thin.addGroup(0,3,0);
  thin.addGroup(3,33,1);
  thin.index.data[1]=thin.index.data[0];
  thin.index.touch();
  assert.deepEqual(await painted([red,blue],thin),[[0,0,1,33]]);
  blue.visible=false;
  assert.deepEqual(await painted([red,blue]),[[1,0,0,18]]);

  // Sixty joints move this strip. Each piece names at most 56 of them, stands where the strip was bound, and no triangle
  // is lost.
  const mesh = limb(60), triangles = mesh.geometry.index.count/3;
  mesh.bindMatrix.set([1,2,0],12);
  const game = await open(scene=>{scene.addChild(mesh);});
  const pieces = game.frame();
  assert.ok(pieces.length>1 && pieces.every(draw=>draw.skinned));
  assert.equal(pieces.reduce((sum,draw)=>sum+game.shape(draw).index.length/3,0),triangles);
  for (const draw of pieces) {
    const shape = game.shape(draw), used = new Set();
    for (let row=0; row<shape.vertices; row++) used.add(shape.joints(row)[0]);
    assert.ok(used.size<=56 && Math.max(...used)<56);
    assert.deepEqual(draw.place,[1,2,0]);
  }
  assert.deepEqual(game.reports,['geometry-in-pieces']);
  assert.ok(mesh.lastDrawnBuild>0,'the animation of the strip keeps running');
  assert.equal(mesh.children.length,60);
  // Parts of one character often share their vertices. This part draws half of them, with half of the joints.
  const part = limb(60);
  part.geometry.setIndex(part.geometry.index.data.slice(0,part.geometry.index.count/2));
  const half = await open(scene=>{scene.addChild(part);}), [only,...rest] = half.frame();
  assert.deepEqual([rest.length,only.skinned,half.shape(only).index.length],[0,true,part.geometry.index.count]);
  assert.deepEqual(half.reports,[]);

  const globe = createSphereGeometry3D({widthSegments:500,heightSegments:500});
  assert.ok(68*globe.vertexCount>16*1024*1024);
  const large = await open(scene=>{scene.addChild(new Mesh3D(globe,standard()));});
  assert.equal(large.frame().reduce((sum,draw)=>sum+large.shape(draw).index.length,0),globe.index.count);
  assert.deepEqual(large.reports,['geometry-in-pieces']);
});

test('a frame with too much in view keeps what covers the most of the screen',async()=>{
  const game = await open(scene=>({far:Array.from({length:150},(_,i)=>
    scene.addChild(new Mesh3D(box(),standard())).setPosition(i%15-7,Math.floor(i/15)/2-2,-i/2))}));
  for (const draws of [game.frame(),game.frame()]) {
    assert.equal(draws.length,128);
    assert.equal(Math.min(...draws.map(draw=>draw.place[2])),-63.5,'the farthest wait');
  }
  assert.deepEqual(game.reports,['frame-limit']);
  // With room again, everything is drawn.
  for (const mesh of game.extra.far.slice(0,50)) mesh.visible=false;
  assert.equal(game.frame().length,100);
  assert.equal(game.frame().length,100);

  // Objects on a layer that the camera does not show take no room from the others.
  const layered = await open((scene,camera)=>{
    camera.layerMask=1;
    for (let i=0; i<270; i++) {
      const mesh = scene.addChild(new Mesh3D(box(),standard())).setPosition(i%15-7,i%18/3-3,i<140 ? 0 : -8);
      mesh.layers=i<140 ? 2 : 1;
    }
  });
  assert.equal(layered.frame().length,128);
});

test('a mass of instances is drawn by ordinary groups, each level with the images of its own',async()=>{
  const near = createBoxGeometry3D({width:.2}), far = createPlaneGeometry3D({width:.2}), leaf = image(90);
  const game = await open((scene,camera)=>{
    const mass = createMassInstances3D({capacity:60,blockSize:8,fade:0,levels:[
      {geometry:near,material:standard(),distance:20},{geometry:far,material:standard({alphaMode:'mask',map:leaf})}]});
    for (let i=0; i<60; i++) mass.setInstance(i,[0,0,-i],undefined,1+i/60,[.5,1,1]);
    scene.addChild(mass);
    camera.setPosition(0,0,8);
    return {mass};
  });
  const rows = draws => draws.map(draw=>[game.shape(draw).vertices,draw.map>0]);
  for (let turn=0; turn<3; turn++) {
    const draws = game.frame();
    assert.ok(draws.every(draw=>draw.group>0));
    assert.deepEqual(rows(draws),[[near.vertexCount,false],[far.vertexCount,true]]);
  }
  assert.deepEqual(game.reports,['mass-as-plain-instances']);
  assert.equal(game.extra.mass.children.length,0,'the scene of the game is as it was');
  assert.equal(game.extra.mass.cullDistance,Infinity);
  // Nothing of it is drawn from behind, and the game goes on.
  game.camera.setPosition(0,0,-300).lookAt(0,0,-400);
  assert.equal(game.frame().length,0);
  game.camera.setPosition(0,0,8).lookAt(0,0,0);
  game.extra.mass.visible=false;
  assert.equal(game.frame().length,0);
  game.extra.mass.visible=true;
  game.extra.mass.setScale(1,0,1);
  assert.equal(game.frame().length,0);

  const crowded = await open(scene=>{
    const mass = createMassInstances3D({capacity:9000,levels:[{geometry:near,material:standard()}]});
    for (let i=0; i<9000; i++) mass.setInstance(i,[i%30-15,i%7-3,-Math.floor(i/30)/4]);
    scene.addChild(mass);
  });
  assert.equal(crowded.frame().length,1);
  assert.deepEqual(crowded.reports,['mass-as-plain-instances','mass-in-part']);
});

test('a crowd with animated bones stands in the first pose of its first clip',async()=>{
  // A frame has a matrix for each bone and one more. Poses start at frame one, where every bone is two units higher.
  const {geometry} = limb(3), frame = 16*(3+1);
  const matrices = Float32Array.from({length:3*frame},(_,i)=>i%16%5===0 ? 1 : i%16===13 && i>=frame ? 2 : 0);
  const clips = new AnimationTexture3D(3,30,matrices,[{name:'walk',start:1,frames:2,duration:1/30}]);
  const game = await open(scene=>{scene.addChild(new SkinnedInstancedMesh3D(geometry,standard(),clips,4));});
  const [draw] = game.frame(), [x,y,z] = geometry.getAttribute('position').data;
  near(game.shape(draw).position(0),[x,y+2,z]);
  assert.deepEqual([draw.skinned,draw.group>0],[false,true]);
  assert.deepEqual(game.reports,['crowd-as-posed-instances']);
});

test('instance groups keep the rows and colors the packet can hold',async()=>{
  const game = await open(scene=>{
    const crowd = scene.addChild(new InstancedMesh3D(box(),standard(),20000));
    for (let i=0; i<20000; i++) crowd.setTransformAt(i,[i%50/10-2.5,0,-i/5000]);
    const odd = scene.addChild(new InstancedMesh3D(box(),standard(),2));
    odd.setColorAt(0,40,-1,1);
    odd.instanceMatrices[12]=NaN;
    odd.instanceVersion++;
    return {crowd,odd};
  });
  assert.equal(game.frame().length,2);
  assert.deepEqual([...game.reports].sort(),['broken-instance-left-out','instance-limit','normalized-instance-color']);
  assert.equal(game.extra.crowd.count,20000);
  assert.ok(Number.isNaN(game.extra.odd.instanceMatrices[12]));
});

test('lights beyond the packet keep their share of the light',async()=>{
  const game = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard()));
    const suns = Array.from({length:4},()=>scene.addChild(createDirectionalLight3D({castShadow:true})));
    for (let i=0; i<300; i++) scene.addChild(createPointLight3D({range:i%2 ? 4 : 0})).setPosition(i%20-10,1,-i/20);
    scene.addChild(createAmbientLight3D()).color.set([-1,1,1]);
    return {sun:suns[2]};
  });
  assert.equal(game.frame().length,1);
  assert.deepEqual([...game.reports].sort(),['extra-suns-as-ambient','normalized-light','one-shadow-light',
    'point-light-limit','point-light-with-range']);
});

test('a point light without a range keeps it while it is one of the eight direct lights',async()=>{
  const lit = (endless,ended,prepare) => open((scene,camera)=>{
    scene.addChild(new Mesh3D(box(),standard()));
    for (let i=0; i<endless+ended; i++)
      scene.addChild(createPointLight3D({range:i<endless ? 0 : 6})).setPosition(i%7-3,2,3-i%5);
    prepare?.(scene,camera);
  });
  const lamps = await lit(1,9);
  assert.equal(lamps.frame().length,1);
  assert.deepEqual(lamps.reports,[]);
  const many = await lit(12,0);
  assert.equal(many.frame().length,1);
  assert.deepEqual(many.reports,['point-light-with-range']);
  // The view in a mirror has eight direct lights of its own.
  const mirrored = await lit(20,20,(scene,camera)=>{
    camera.setPosition(0,9,8);
    camera.lookAt(0,0,0);
    scene.addChild(createWater3D({reflective:true}));
  });
  assert.equal(mirrored.frame().length,2);
});

test('a lamp that is switched on slowly casts its shadow at every reach',async()=>{
  const game = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard())).castShadow=true;
    return {sun:scene.addChild(createPointLight3D({castShadow:true})).setPosition(0,2,2)};
  });
  const {sun} = game.extra, {near:authored} = sun.shadow;
  for (const range of [1e-6,.05,.5,3]) {
    sun.range=range;
    assert.equal(game.frame().length,1);
    assert.equal(sun.shadow.near,authored);
  }
  const cascaded = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard())).castShadow=true;
    const light = scene.addChild(createDirectionalLight3D({castShadow:true}));
    Object.assign(light.shadow,{cascades:3,cascadeDistance:.05});
    return {sun:light};
  });
  assert.equal(cascaded.frame().length,1);
});

test('images outside the packet leave without their surface',async()=>{
  const flipped = image(0);
  flipped.source.data.fill(255,0,16);
  flipped.flipY=true;
  const upright = await one(standard({map:flipped}));
  assert.ok(upright.draw.map>0);
  assert.deepEqual(upright.reports,[]);

  const closed = image();
  const gone = await one(standard({map:closed}),box(),()=>closed.dispose());
  assert.equal(gone.draw.map,0);
  assert.deepEqual(gone.reports,['image-left-out']);
  const target = await one(standard({map:new RenderTarget3D(64,64).texture}));
  assert.deepEqual([target.draw.map,target.reports],[0,['image-left-out']]);

  // A world lit only by its baked light would turn black without it.
  const baked = standard({color:0xffffff});
  baked.lightMap=image(128,{colorSpace:'linear'});
  const lit = await one(baked);
  near(lit.draw.glow,[.502,.502,.502]);
  assert.deepEqual(lit.reports,['light-map-as-glow']);

  const many = await open(scene=>{
    for (let i=0; i<120; i++)
      scene.addChild(new Mesh3D(box(),standard({map:image(i)}))).setPosition(i%15-7,Math.floor(i/15)/2-2,0);
  });
  const draws = many.frame();
  assert.equal(draws.length,120);
  assert.equal(draws.filter(draw=>draw.map>0).length,95);
  assert.deepEqual(many.reports,['image-limit']);
});

test('no mixture of ordinary material settings refuses the frame',async()=>{
  const makers = [createStandardMaterial3D,createLambertMaterial3D,createToonMaterial3D,createUnlitMaterial3D,createGlassMaterial3D];
  const looks = [{},{clearcoat:1,sheen:1},{wireframe:true},{depthTest:false,depthWrite:false},{billboard:true},{vertexColors:true},
    {opacity:1.4,metallic:NaN,roughness:-1},{alphaCutoff:2},{blending:'additive'},{blending:'multiply'},{softness:1}];
  const game = await open((scene,camera)=>{
    camera.setPosition(0,3,8);
    camera.lookAt(0,0,0);
    const sun = scene.addChild(createDirectionalLight3D({castShadow:true}));
    scene.addChild(createWater3D());
    return {sun,plain:scene.addChild(new Mesh3D(box(),standard())),
      instanced:scene.addChild(new InstancedMesh3D(box(),standard(),2)),moving:scene.addChild(limb(4))};
  });
  const {plain,instanced,moving} = game.extra;
  for (const make of makers) for (const look of looks) for (const side of ['front','back','double'])
    for (const alphaMode of ['opaque','mask','blend']) {
      const material = make({map:image(200,{repeat:[2,2]}),normalMap:image(128,{colorSpace:'linear'})});
      Object.assign(material,look,{side,alphaMode});
      plain.material=instanced.material=moving.material=material;
      const label = `${make.name} ${JSON.stringify(look)} ${side} ${alphaMode}`;
      assert.doesNotThrow(()=>game.frame(),label);
    }
});

test('worlds with a mirror, a sky and levels of detail draw as well',async()=>{
  const game = await open((scene,camera)=>{
    camera.setPosition(0,3,8);
    camera.lookAt(0,0,0);
    scene.addChild(createWater3D({reflective:true}));
    const levels = new Lod3D();
    levels.addLevel(new Mesh3D(box(),createToonMaterial3D()));
    levels.addLevel(new Mesh3D(box(),standard()),20);
    scene.addChild(levels).setPosition(0,2,0);
    scene.addChild(createSprite3D({map:image(),side:'front'})).setPosition(1,2,0);
    scene.background=createGradientCubeTexture3D([.5,.6,1],[.3,.3,.3],[.1,.1,.1],16);
  });
  assert.equal(game.frame().length,3);
  assert.deepEqual([...game.reports].sort(),['reflection-left-out','toon-as-rough-standard']);

  // Like tiles that show one mirror stay separate draws, and each of them casts its shadow.
  const wet = await open((scene,camera)=>{
    camera.setPosition(0,6,12);
    camera.lookAt(0,0,0);
    const pond = scene.addChild(createWater3D({reflective:true})), material = standard(), shape = box();
    material.reflectionMap=pond.reflection.texture;
    for (let i=0; i<20; i++) scene.addChild(new Mesh3D(shape,material)).setPosition(i%5-2,1+i/9,i/5-2).castShadow=true;
    const sun = scene.addChild(createDirectionalLight3D({castShadow:true})).setPosition(2,12,4);
    sun.lookAt(0,0,0);
    return {sun};
  });
  const packet = wet.encode(), view = new DataView(packet.buffer,packet.byteOffset), word = at => view.getUint32(at,true);
  // The lane of the lights holds one byte for each draw, and its lowest bit marks a caster.
  let lane = packet.length-word(8)-(word(16)>>>16)+16;
  while (word(lane) !== 0x3154494c) lane+=8+word(lane+4);
  const flags = lane+8+128+28*word(lane+12);
  assert.equal(packet.subarray(flags,flags+21).filter(flag=>flag&1).length,20);

  const shader = standard();
  shader.shader=createCustomShader3D({key:'unknown',glsl:'vec4 customFragment(vec4 c,vec3 w,vec3 n,vec2 u){return c;}'});
  shader.clearcoat=1;
  assert.deepEqual((await one(shader)).reports,['custom-shader-base-material','clearcoat-as-roughness']);
});

test('a person keeps the colors and maps of the standard materials beneath skin, hair, eyes and silk',async()=>{
  const map = image();
  for (const make of [createSkinMaterial3D,createHairMaterial3D,createEyeMaterial3D,createSilkMaterial3D]) {
    const material = make({map,roughness:.6,stylization:1}), own = material.extension;
    material.sheen=0;
    const {draw,reports,frame} = await one(material);
    near(draw.color,[1,1,1]);
    assert.notEqual(draw.map,0);
    assert.deepEqual(reports,['engine-shader-base-material'],material.kind);
    assert.equal(frame().length,1);
    assert.equal(material.extension,own);
    // Without the shading there is nothing to tell.
    material.enabled=false;
    assert.deepEqual((await one(material)).reports,[]);
  }
});
test('screen effects of the browser are left out and told once, and the other post settings stay',async()=>{
  const {createAutoExposure3D,createColorGrade3D,createColorLut3D,createMotionBlur3D,createScreenReflections3D} =
    await import('./native-play3d-session.mjs');
  for (const [name,make] of Object.entries({
    reflections:createScreenReflections3D, autoExposure:createAutoExposure3D, motionBlur:createMotionBlur3D,
    lut:()=>createColorGrade3D({lut:createColorLut3D({size:2,data:new Float32Array(24)})})
  })) {
    const game = await open(scene=>{scene.addChild(new Mesh3D(box(),standard()));}), post = game.app.renderer.postProcess;
    post.enabled=true;
    game.frame();
    assert.deepEqual(game.reports,[],name);
    post[name]=make();
    assert.equal(game.frame().length,1);
    game.frame();
    assert.deepEqual(game.reports,['screen-effect-left-out'],name);
    game.reports.length=0;
    post[name].enabled=false;
    game.frame();
    assert.deepEqual(game.reports,[],name+' switched off');
    game.close();
  }
});
test('a renderer has what a browser gives a game to read, set and prepare, and names what it leaves out',async()=>{
  const {createScreenReflections3D,createTemporalAA3D} = await import('./native-play3d-session.mjs');
  const skin = createSkinMaterial3D();
  const game = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard()));
    scene.addChild(new Mesh3D(box(),skin));
  }), {renderer} = game.app, post = renderer.postProcess;
  assert.deepEqual(renderer.info.features,{});
  assert.equal(renderer.info.drawCalls,0);
  renderer.textureStreaming.budgetBytes=64*1024*1024;
  assert.equal(renderer.textureStreaming.budgetBytes,64*1024*1024);
  assert.throws(()=>{renderer.textureStreaming.budgetBytes=-1;},{code:'WORLD3D_INPUT_INVALID'});
  assert.equal(await renderer.preparePipelines(game.scene,game.camera),false);
  post.enabled=true;
  post.reflections=createScreenReflections3D();
  post.temporal=createTemporalAA3D();
  post.renderScale=.7;
  game.frame();
  assert.deepEqual(renderer.info.features,
    {reflections:'unavailable',temporal:'unavailable',renderScale:'unavailable',characterSkin:'unavailable'});
  assert.deepEqual([...game.reports].sort(),
    ['engine-shader-base-material','render-scale-as-full','screen-effect-left-out','temporal-as-single-frames']);
  const {frame} = renderer.info;
  post.enabled=post.reflections.enabled=post.temporal.enabled=skin.enabled=false;
  game.frame();
  assert.deepEqual(renderer.info.features,{});
  assert.equal(renderer.info.frame,frame+1);
  game.close();
});
test('gathering frames is left out and told once, and the other post settings stay',async()=>{
  const {createTemporalAA3D} = await import('./native-play3d-session.mjs');
  const game = await open(scene=>{scene.addChild(new Mesh3D(box(),standard()));}), post = game.app.renderer.postProcess;
  post.enabled=true;
  game.frame();
  assert.deepEqual(game.reports,[]);
  post.temporal=createTemporalAA3D({sharpness:.3});
  assert.equal(game.frame().length,1);
  game.frame();
  assert.deepEqual(game.reports,['temporal-as-single-frames']);
  game.reports.length=0;
  post.temporal.enabled=false;
  game.frame();
  assert.deepEqual(game.reports,[]);
  game.close();
});

// Source check across the hosts. Even two normalized directions can have a dot product one float above 1.
// Then a fifth power with a negative base can leave a lit pixel non-finite.
test('a scene with light probes and a sky of more than eight bits draws with the plain light of that sky',async()=>{
  const width = 16, height = 8, data = new Float32Array(width*height*3).fill(.25);
  // A sun in the picture, far brighter than white.
  data.fill(400,(2*width+3)*3,(2*width+5)*3);
  const sky = createHdrCubeTexture3D({width,height,data},{size:16});
  const game = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard()));
    scene.environment=scene.background=sky;
    const light = scene.indirectLight = new IndirectLight3D();
    light.volumes.push(new LightProbeVolume3D({min:[-1,-1,-1],max:[1,1,1],spacing:1}));
  });
  assert.equal(game.frame().length,1);
  assert.deepEqual([...game.reports].sort(),['bright-sky-in-eight-bits','light-probes-as-ambient']);
  assert.ok(game.scene.environment===sky && game.scene.background===sky,'the game keeps its own sky');
  assert.equal(game.frame().length,1);
  assert.equal(game.reports.length,2);

  const off = await open(scene=>{
    scene.addChild(new Mesh3D(box(),standard()));
    const light = scene.indirectLight = new IndirectLight3D();
    light.volumes.push(new LightProbeVolume3D({min:[-1,-1,-1],max:[1,1,1],spacing:1}));
    light.enabled=false;
  });
  assert.equal(off.frame().length,1);
  assert.deepEqual(off.reports,[]);
});

test('native direct light, water, thin glass and reflections bound the Fresnel cosine',()=>{
  for (const file of ['../desktop/host/src/shaders/world.wgsl','../native/src/world_standard.frag','../ios/app/World.metal']) {
    const source = readFileSync(new URL(file,import.meta.url),'utf8').replace(/\s/g,'').replace(/(\d\.0)f\b/g,'$1');
    assert.match(source,/vh=clamp\(dot\(v(?:iew)?,h(?:alfVector)?\),0\.0,1\.0\)/,file);
    assert.equal(source.match(/pow\(1\.0-clamp\(dot\(n,v(?:iew)?\),0\.0,1\.0\),5\.0\)/g)?.length,3,file);
  }
});

test('both build guides explain every substitution by its name',()=>{
  const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
  const names = new Set();
  for (const module of ['wing-world','wing-textures','wing-particles'])
    for (const [call] of read(`./${module}.mjs`).matchAll(/report\([^;]*/g))
      for (const [,name] of call.matchAll(/'([a-z0-9]+(?:-[a-z0-9]+)+)'/g)) names.add(name);
  assert.ok(names.size>50);
  for (const language of ['en','Cns']) {
    const guide = read(`../../knowledge-base/${language}/docs/wing-mobile-builds.md`);
    assert.deepEqual([...names].filter(name=>!guide.includes('`'+name+'`')),[],language);
  }
});
