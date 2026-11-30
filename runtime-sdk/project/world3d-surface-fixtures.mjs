// SPDX-License-Identifier: Apache-2.0
// Actual engine capture with explicit authored UV and camera-facing controls.
// The reference meshes exist only in this fixture, not in the native renderer.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {
  InstancedMesh3D,Mesh3D,PlanarReflection3D,Scene3D,Texture3D,createAmbientLight3D,
  createDirectionalLight3D,createOrthographicCamera3D,createPerspectiveCamera3D,
  createPlaneGeometry3D,createSprite3D,createSpriteMaterial3D,createStandardMaterial3D,createUnlitMaterial3D
} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {nativeBillboardAxes} from './world3d-billboard.mjs';
import {worldUvTransform} from './world3d-uv-transform.mjs';

const width=192,height=128,opts={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
// Unit linear red passes through the existing default ACES and sRGB output.
const mapped=2.54/3.16,encoded=Math.round((1.055*Math.pow(mapped,1/2.4)-.055)*255);
const black=[0,0,0],red=[encoded,0,0];
function page(dir,name,slot,role,fn){
  const source={width:4,height:4,data:new Uint8Array(64)};
  for(let y=0;y<4;y++)for(let x=0;x<4;x++)source.data.set(fn(x,y),4*(y*4+x));
  const file=name+'.rgba';writeFileSync(join(dir,file),source.data);
  const descriptor={slot,width:4,height:4,file,worldColor:role==='srgb',worldData:role==='linear'};
  const texture=new Texture3D(source,{colorSpace:role,flipY:false,mipmaps:false,magFilter:'nearest',minFilter:'nearest',wrapS:'clamp',wrapT:'clamp'});
  return {source,texture,descriptor};
}
function clearUv(map){map.offset.set([0,0]);map.repeat.set([1,1]);map.rotation=0;}
function rotatedUv(map){map.offset.set([1,0]);map.rotation=Math.PI/2;}
function bake(geometry,original,affine){
  const uv=geometry.getAttribute('uv');
  for(let i=0;i<original.length;i+=2){
    const [u,v]=[original[i],original[i+1]];
    uv.data[i]=affine[0]*u+affine[1]*v+affine[2];
    uv.data[i+1]=affine[3]*u+affine[4]*v+affine[5];
  }
  uv.touch();
}
function restore(geometry,original){const uv=geometry.getAttribute('uv');uv.data.set(original);uv.touch();}
function surfaceProfile(dir,kind,world,resources=[]){
  const cases=[],pages=new Map(resources.filter(p=>p.descriptor.worldColor).map(p=>[p.source,p.descriptor.slot])),
    dataPages=new Map(resources.filter(p=>p.descriptor.worldData).map(p=>[p.source,p.descriptor.slot]));
  function save(suffix,{sameAs,changedFrom,darkerThan,brighterThan,probes,zeroUpload=false,zeroInstanceUpload=false,recover=false}={}){
    const name=kind+'-'+suffix,id=cases.length+1,hud=new Uint8Array(24),v=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((word,i)=>v.setUint32(i*4,word,true));
    function write(stem,bytes){
      const packet=Buffer.from(bytes);assert.equal(packet.toString('ascii',0,4),'E3DB');
      const batches=packet.readUInt32LE(168);
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return batches;
    }
    const captured=world.encode(hud,pages,1,id-1,dataPages),batches=write(name,captured);
    if(zeroUpload)assert.equal(batches,0);
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)):undefined;
    cases.push({name,id,batches,recover,recoveryBatches,zeroUpload,zeroInstanceUpload,probes,
      sameAs:sameAs?kind+'-'+sameAs:undefined,changedFrom:changedFrom?kind+'-'+changedFrom:undefined,
      darkerThan:darkerThan?kind+'-'+darkerThan:undefined,brighterThan:brighterThan?kind+'-'+brighterThan:undefined});
    return captured;
  }
  return {save,profile:{kind,pages:resources.map(p=>p.descriptor),cases}};
}
function flatScene(camera){const scene=new Scene3D();scene.background=black;scene.addChild(camera);return scene;}
function probe(x,y,rgb,tolerance=1){return [x,y,...rgb,tolerance];}
function billboardMatrix(model,camera,rotation,attenuation){
  const axes=nativeBillboardAxes(camera),right=axes.slice(0,3),up=axes.slice(3,6),back=axes.slice(6,9),
    center=model.slice(12,15),eye=camera.matrixWorld.slice(12,15);
  let sx=Math.hypot(model[0],model[1],model[2]),sy=Math.hypot(model[4],model[5],model[6]);
  if(!attenuation){const depth=-back.reduce((sum,n,i)=>sum+n*(center[i]-eye[i]),0);sx*=depth;sy*=depth;}
  const c=Math.cos(rotation),s=Math.sin(rotation);
  return Float32Array.of(...right.map((n,i)=>(n*c+up[i]*s)*sx),0,
    ...right.map((n,i)=>(-n*s+up[i]*c)*sy),0,
    ...back,0,...center,1);
}

export function writeWorldSurfaceFixtures(dir){
  const profiles=[];
  {
    const base=page(dir,'uv-base',1,'srgb',(x,y)=>[40+x*65,40+y*60,(x+y)%2?220:35,x===0&&y<2?0:255]);
    const normal=page(dir,'uv-normal',2,'linear',(x,y)=>[80+x*32,80+y*32,235,255]);
    const mr=page(dir,'uv-mr',3,'linear',(x,y)=>[255,45+x*55,20+y*45,255]);
    const emit=page(dir,'uv-emission',4,'srgb',(x,y)=>[30+y*45,30+x*35,90,255]);
    const ao=page(dir,'uv-occlusion',5,'linear',(x,y)=>[40+30*(x+y),0,0,255]);
    const camera=createOrthographicCamera3D({height:2,aspect:width/height,near:.1,far:40}).setPosition(0,0,6);
    const scene=flatScene(camera);scene.addChild(createAmbientLight3D({intensity:.2}));
    scene.addChild(createDirectionalLight3D({intensity:1.4}).setPosition(3,4,6).lookAt(0,0,0));
    const material=createStandardMaterial3D({map:base.texture,normalMap:normal.texture,metallicRoughnessMap:mr.texture,
      emissiveMap:emit.texture,occlusionMap:ao.texture,emissive:[.3,.3,.3],roughness:.8,metallic:.8,
      side:'double',alphaMode:'mask',alphaCutoff:.5});
    const geometry=createPlaneGeometry3D({width:2.4,height:1.6}),original=geometry.getAttribute('uv').data.slice();
    const mesh=new Mesh3D(geometry,material);scene.addChild(mesh);
    const world=createPortableWorld3D(()=>({scene,camera}),{...opts,composableUvTransform:true,composableSamplers:true,composablePbrMaps:true});
    const {save,profile}=surfaceProfile(dir,'uv-material',world,[base,normal,mr,emit,ao]);profiles.push(profile);
    save('baseline');rotatedUv(base.texture);const affine=worldUvTransform(material);
    save('transformed',{changedFrom:'baseline',zeroUpload:true,recover:true});
    clearUv(base.texture);bake(geometry,original,affine);
    save('authored-reference',{sameAs:'transformed'});
    restore(geometry,original);save('clear',{sameAs:'baseline'});
  }
  {
    const base=page(dir,'uv-shadow-alpha',1,'srgb',(x,y)=>[255,255,255,x<1||y===3?255:0]);
    const scene=new Scene3D();scene.background=[.02,.02,.02];
    const camera=createPerspectiveCamera3D({aspect:width/height,fov:60,near:.2,far:40}).setPosition(0,5,8).lookAt(0,0,0);
    camera.layerMask=1;scene.addChild(camera);scene.addChild(createAmbientLight3D({intensity:.2}));
    const sun=createDirectionalLight3D({intensity:2,castShadow:true}).setPosition(3,8,4).lookAt(0,0,0);
    Object.assign(sun.shadow,{extent:9,near:.1,far:30,bias:.0008,normalBias:.015,radius:1});scene.addChild(sun);
    const ground=new Mesh3D(createPlaneGeometry3D({width:10,height:10}),createStandardMaterial3D({side:'double'}))
      .setRotation(-Math.PI/2,0,0);ground.castShadow=false;ground.layers=1;scene.addChild(ground);
    const material=createUnlitMaterial3D({map:base.texture,alphaMode:'mask',alphaCutoff:.5,side:'double'}),
      geometry=createPlaneGeometry3D({width:4,height:3}),original=geometry.getAttribute('uv').data.slice();
    const caster=new Mesh3D(geometry,material).setRotation(-Math.PI/2,0,0).setPosition(0,1.7,0);
    caster.layers=2;caster.castShadow=true;caster.receiveShadow=false;scene.addChild(caster);
    const world=createPortableWorld3D(()=>({scene,camera,shadows:{mapSize:512}}),{...opts,composableUvTransform:true,
      composableSamplers:true,composableLighting:true,composableShadows:true});
    const {save,profile}=surfaceProfile(dir,'uv-cutout-shadow',world,[base]);profiles.push(profile);
    save('baseline');rotatedUv(base.texture);const affine=worldUvTransform(material);
    save('transformed',{changedFrom:'baseline',zeroUpload:true,recover:true});
    clearUv(base.texture);bake(geometry,original,affine);save('authored-reference',{sameAs:'transformed'});
    restore(geometry,original);save('clear',{sameAs:'baseline'});
  }
  {
    const camera=createOrthographicCamera3D({height:2,aspect:width/height,near:.1,far:30}).setPosition(0,0,6);
    const scene=flatScene(camera),sprite=createSprite3D({color:[1,0,0],sizeAttenuation:true});
    sprite.setScale(1.2,.6,1);scene.addChild(sprite);
    const world=createPortableWorld3D(()=>({scene,camera}),{...opts,composableBillboards:true});
    const {save,profile}=surfaceProfile(dir,'billboard-ortho',world);profiles.push(profile);
    const horizontal=[probe(96,64,red),probe(63,64,red),probe(96,35,black)],vertical=[probe(96,64,red),probe(63,64,black),probe(96,35,red)];
    save('horizontal',{probes:horizontal});
    camera.setRotation(0,0,Math.PI/2);
    save('camera-roll',{sameAs:'horizontal',zeroUpload:true,zeroInstanceUpload:true,recover:true,probes:horizontal});
    sprite.material.rotation=Math.PI/2;
    save('vertical',{changedFrom:'horizontal',zeroUpload:true,zeroInstanceUpload:true,recover:true,probes:vertical});
    // Independently evaluate Web's camera-facing placement as an ordinary model.
    sprite.material.billboard=false;sprite.updateWorldMatrix();
    sprite.setMatrix(billboardMatrix(sprite.matrixWorld,camera,sprite.material.rotation,true));
    save('authored-reference',{sameAs:'vertical',zeroUpload:true,probes:vertical});
  }
  {
    const camera=createPerspectiveCamera3D({aspect:width/height,fov:60,near:.2,far:40}).setPosition(0,0,6);
    const scene=flatScene(camera),sprite=createSprite3D({color:[1,0,0],sizeAttenuation:false});
    sprite.setScale(.55,.3,1);scene.addChild(sprite);
    const world=createPortableWorld3D(()=>({scene,camera}),{...opts,composableBillboards:true});
    const {save,profile}=surfaceProfile(dir,'billboard-perspective',world);profiles.push(profile);
    const probes=[probe(96,64,red),probe(73,64,red),probe(96,40,black)];
    save('near',{probes});camera.setPosition(0,0,12);
    save('far',{sameAs:'near',zeroUpload:true,zeroInstanceUpload:true,recover:true,probes});
    sprite.material.sizeAttenuation=true;save('attenuated',{changedFrom:'far',zeroUpload:true,probes:[probe(96,64,red),probe(73,64,black)]});
  }
  {
    const camera=createOrthographicCamera3D({height:3,aspect:width/height,near:.1,far:40}).setPosition(0,0,6);
    const scene=flatScene(camera),material=createSpriteMaterial3D({color:[0,1,0],alphaMode:'opaque',rotation:.4}),
      instances=new InstancedMesh3D(createPlaneGeometry3D({width:1,height:1}),material,2);
    instances.castShadow=false;instances.setTransformAt(0,[-.8,0,0],[0,.5,0,.866],[.7,.5,1]);
    instances.setTransformAt(1,[.8,0,0],[.3,0,0,.954],[.45,.8,1]);scene.addChild(instances);
    const world=createPortableWorld3D(()=>({scene,camera}),{...opts,composableBillboards:true});
    const {save,profile}=surfaceProfile(dir,'billboard-instance',world);profiles.push(profile);
    save('initial');camera.setRotation(0,0,.45);save('camera-roll',{changedFrom:'initial',zeroUpload:true,zeroInstanceUpload:true,recover:true});
    material.billboard=false;
    for(let i=0;i<2;i++)instances.setMatrixAt(i,billboardMatrix(instances.instanceMatrices.slice(i*16,i*16+16),camera,material.rotation,true));
    save('authored-reference',{sameAs:'camera-roll',zeroUpload:true});
  }
  {
    const camera=createPerspectiveCamera3D({aspect:width/height,fov:52,near:.1,far:30}).setPosition(0,3,6).lookAt(0,0,0);
    camera.layerMask=3;const scene=flatScene(camera);scene.addChild(createAmbientLight3D({intensity:.12}));
    const mirror=new PlanarReflection3D({width:width,height:height});mirror.toneMapping='none';mirror.layerMask=2;mirror.shadows=false;mirror.interval=1;
    const groundMaterial=createStandardMaterial3D({side:'double',metallic:1,roughness:1});groundMaterial.reflectionMap=mirror.texture;groundMaterial.reflectionStrength=1;
    const ground=new Mesh3D(createPlaneGeometry3D({width:10,height:10}),groundMaterial).setRotation(-Math.PI/2,0,0);
    ground.layers=1;ground.castShadow=false;scene.addChild(ground);
    const sprite=createSprite3D({color:[1,0,0],alphaMode:'opaque',rotation:.2});sprite.setPosition(0,1,0).setScale(1.6,.8,1);
    sprite.layers=2;scene.addChild(sprite);
    // Occlude the direct view without entering the mirror's selected layers.
    const blocker=new Mesh3D(createPlaneGeometry3D({width:1.5,height:1.0}),createUnlitMaterial3D({side:'double',color:[.04,.04,.04]}))
      .setPosition(0,1.9,2.7).lookAt(0,3,6);blocker.layers=1;blocker.castShadow=false;scene.addChild(blocker);
    const reflection={mirror,plane:[0,1,0,0],hidden:[ground]};
    const world=createPortableWorld3D(()=>({scene,camera,reflection}),{...opts,composableBillboards:true,composableReflection:true});
    const {save,profile}=surfaceProfile(dir,'billboard-mirror',world);profiles.push(profile);
    groundMaterial.reflectionStrength=0;save('disabled');
    groundMaterial.reflectionStrength=1;const actual=save('actual',{changedFrom:'disabled',recover:true});
    const v=new DataView(actual.buffer,actual.byteOffset,actual.byteLength),aux=v.getUint32(16,true)>>>16,start=actual.byteLength-v.getUint32(8,true)-aux;
    let reflected,billboards;for(let at=start+16;at<start+aux;){const kind=v.getUint32(at,true),size=v.getUint32(at+4,true);
      if(kind===0x31464552)reflected=at+8;if(kind===0x314c4942)billboards=at+8;at+=8+size;}
    assert.ok(reflected&&billboards,'actual mirror and billboard lanes');
    assert.equal(v.getUint32(billboards+8,true),1,'one reflected billboard draw');
    const facingRow=v.getUint32(billboards+88,true),count=v.getUint32(reflected+36,true);
    assert.ok(Array.from({length:count},(_,i)=>v.getUint32(reflected+128+4*i,true)).includes(facingRow),'mirror actually submits billboard row');
    sprite.material.billboard=false;sprite.updateWorldMatrix();
    sprite.setMatrix(billboardMatrix(sprite.matrixWorld,mirror.camera,sprite.material.rotation,true));
    save('authored-reference',{sameAs:'actual',zeroUpload:true});
    mirror.dispose();
  }
  writeFileSync(join(dir,'world-surface-extensions.json'),JSON.stringify({width,height,profiles}));
}
