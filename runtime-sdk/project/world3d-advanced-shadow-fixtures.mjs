// SPDX-License-Identifier: Apache-2.0
// The same scene and immutable packets drive native GLES and Metal. Casters
// hidden from color isolate the atlas's real contribution to the final image.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Attribute3D,Bone3D,InstancedMesh3D,Mesh3D,PlanarReflection3D,Scene3D,Skeleton3D,Texture3D,
  createAmbientLight3D,createBoxGeometry3D,createDirectionalLight3D,createPointLight3D,
  createPerspectiveCamera3D,createPlaneGeometry3D,createStandardMaterial3D,createUnlitMaterial3D}
  from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';

const SHD2=0x32444853,LIT1=0x3154494c,WFX1=0x31584657;
const width=192,height=128;
const countMask=value=>[1,2,4,8].filter(bit=>value&bit).length;
function profileOf(packet){
  const v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength),word=at=>v.getUint32(at,true);
  const size=word(16)>>>16,start=packet.length-word(8)-size,drawCount=word(16)&0xffff;
  let shadow,legacy;
  if(size&&word(start)===WFX1){
    for(let at=start+16;at<start+size;){
      const kind=word(at),length=word(at+4);
      if(kind===SHD2)shadow=at+8;
      if(kind===LIT1)legacy=at+8;
      at+=8+length;
    }
  }else if(size&&word(start)===LIT1)legacy=start;
  if(shadow!==undefined){
    const atlasSize=word(shadow+8),tiles=word(shadow+12),kind=word(shadow+16);
    assert.equal(word(shadow+32),drawCount);
    const rows=Array.from({length:drawCount},(_,i)=>word(shadow+80+tiles*80+i*4));
    return {atlasSize,tiles,kind,shadowDraws:rows.reduce((sum,row)=>sum+countMask(row&15),0),
      shadowOnly:rows.filter(row=>row&32).length,mainPoint:word(shadow+20),mirrorPoint:word(shadow+24)};
  }
  const atlasSize=legacy===undefined?0:word(legacy+8),points=legacy===undefined?0:word(legacy+4);
  let shadowDraws=0;
  if(atlasSize)for(let i=0;i<drawCount;i++)shadowDraws+=v.getUint8(legacy+128+28*points+i)&1;
  return {atlasSize,tiles:Number(atlasSize>0),kind:0,shadowDraws,shadowOnly:0};
}

function sceneSetup(kind){
  const scene=new Scene3D();scene.background=[.03,.04,.055];
  const camera=createPerspectiveCamera3D({aspect:width/height,fov:65,near:.5,far:55})
    .setPosition(0,6,11).lookAt(0,0,-6);
  camera.layerMask=1;scene.addChild(camera);
  scene.addChild(createAmbientLight3D({intensity:.18,color:[1,1,1]}));
  const groundMaterial=createStandardMaterial3D({color:[.65,.65,.65],roughness:.8,metallic:0,side:'double'});
  const ground=new Mesh3D(createPlaneGeometry3D({width:20,height:42}),groundMaterial)
    .setRotation(-Math.PI/2,0,0).setPosition(0,0,-8);
  ground.castShadow=false;ground.receiveShadow=true;ground.layers=1;scene.addChild(ground);
  const wallMaterial=createStandardMaterial3D({color:[.55,.47,.42],roughness:.75});
  // Visible receiving boxes share the instanced caster geometry; the
  // camera never sees the hidden layer's caster color.
  const geometry=createBoxGeometry3D({width:1.8,height:2.4,depth:1.8});
  for(const xyz of [[-2,1.2,-1],[2,1.2,-9],[0,1.2,-16]]){
    const mesh=new Mesh3D(geometry,wallMaterial).setPosition(...xyz);
    mesh.castShadow=false;mesh.receiveShadow=true;mesh.layers=1;scene.addChild(mesh);
  }
  const blocker=new InstancedMesh3D(geometry,createStandardMaterial3D({color:[.08,.08,.08]}),3);
  blocker.layers=2;blocker.castShadow=true;blocker.receiveShadow=false;
  [[-1.8,2.7,-3],[2.2,2.7,-7],[0,2.7,-17]].forEach((p,i)=>blocker.setTransformAt(i,p));
  scene.addChild(blocker);
  const alphaPixels=new Uint8Array([255,255,255,192,255,255,255,192,255,255,255,192,255,255,255,192]);
  const alphaSource={width:2,height:2,data:alphaPixels},map=new Texture3D(alphaSource,{flipY:false});
  const cutoutMaterial=createUnlitMaterial3D({color:[1,1,1],map,alphaMode:'mask',alphaCutoff:.5,side:'double'});
  const cutoutGeometry=createPlaneGeometry3D({width:3,height:3});
  const positions=cutoutGeometry.getAttribute('position'),joints=new Uint16Array(positions.count*4),
    weights=new Float32Array(positions.count*4);
  for(let i=0;i<positions.count;i++){
    joints[i*4]=Number(positions.data[i*3]>0);weights[i*4]=1;
  }
  cutoutGeometry.setAttribute('joints',new Attribute3D(joints,4)).setAttribute('weights',new Attribute3D(weights,4));
  const cutout=new Mesh3D(cutoutGeometry,cutoutMaterial)
    .setRotation(-Math.PI/2,0,0).setPosition(0,2.5,-3);
  cutout.castShadow=true;cutout.receiveShadow=false;cutout.layers=2;scene.addChild(cutout);
  const leftBone=scene.addChild(new Bone3D()).setPosition(-1,2.5,-3);
  const rightBone=scene.addChild(new Bone3D()).setPosition(1,2.5,-3);
  cutout.bind(new Skeleton3D([leftBone,rightBone]));
  let light,mirror;
  if(kind==='cascade'){
    light=createDirectionalLight3D({intensity:1.8,castShadow:false}).setPosition(5,9,4).lookAt(0,0,-4);
    Object.assign(light.shadow,{cascades:4,cascadeDistance:45,cascadeLambda:.45,extent:24,near:.2,far:70,
      normalBias:.015,bias:.001,radius:1});
  }else{
    // A different direct point remains unshadowed; the atlas belongs only
    // to the explicitly selected second light, not the sun or all points.
    scene.addChild(createPointLight3D({range:24,intensity:3,color:[.2,.3,.8]}).setPosition(-6,3,-6));
    light=createPointLight3D({range:42,intensity:85,castShadow:false,color:[1,.9,.75]}).setPosition(0,7,-1);
    Object.assign(light.shadow,{near:.2,far:42,normalBias:.012,bias:.001,radius:1});
    mirror=new PlanarReflection3D({width:96,height:64});mirror.toneMapping='none';mirror.layerMask=1;mirror.interval=1;
    groundMaterial.reflectionMap=mirror.texture;groundMaterial.reflectionDistortion=0;groundMaterial.reflectionStrength=0;
  }
  scene.addChild(light);
  return {scene,camera,light,ground,groundMaterial,mirror,blocker,cutout,cutoutMaterial,alphaSource,rightBone};
}

export function writeAdvancedShadowFixtures(dir){
  const profiles=[];
  for(const kind of ['cascade','point']){
    const f=sceneSetup(kind),{scene,camera,light,ground,groundMaterial,mirror,cutoutMaterial,alphaSource,rightBone}=f;
    const pages=new Map([[alphaSource,1]]);let atlasSize=512;
    const reflection=mirror?{mirror,plane:[0,1,0,0],hidden:[ground]}:undefined;
    const world=createPortableWorld3D(()=>({scene,camera,shadows:{mapSize:atlasSize},reflection}),{
      composableWorld3D:true,composableLighting:true,composableShadows:true,composableAdvancedShadows:true,
      composableReflection:Boolean(mirror),skinning:true,residentGeometry:true,streamGeometry:true
    });
    const page={slot:1,width:2,height:2,worldColor:true,worldData:false,file:'advanced-shadow-alpha.rgba'};
    writeFileSync(join(dir,page.file),alphaSource.data);
    const cases=[];
    function save(suffix,{recover=false,sameAs,darkerThan,brighterThan,changedFrom,allocatesAtlas}={}){
      const name='advanced-'+kind+'-'+suffix,id=cases.length+1;
      const hud=new Uint8Array(24),v=new DataView(hud.buffer);
      [0x32524745,id,width,height,0,0].forEach((word,i)=>v.setUint32(i*4,word,true));
      function write(stem,bytes){
        const packet=Buffer.from(bytes);assert.equal(packet.toString('ascii',0,4),'E3DB');
        const batches=packet.readUInt32LE(168);
        for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
        writeFileSync(join(dir,stem+'.bin'),packet);return {batches,...profileOf(packet)};
      }
      const state=write(name,world.encode(hud,pages,1,id-1));
      const recoveryBatches=recover?write(name+'.recover',world.recover(1,id)).batches:undefined;
      cases.push({name,id,...state,recover,recoveryBatches,
        sameAs:sameAs?'advanced-'+kind+'-'+sameAs:undefined,
        darkerThan:darkerThan?'advanced-'+kind+'-'+darkerThan:undefined,
        brighterThan:brighterThan?'advanced-'+kind+'-'+brighterThan:undefined,
        changedFrom:changedFrom?'advanced-'+kind+'-'+changedFrom:undefined,allocatesAtlas});
      return state;
    }
    if(kind==='cascade'){
      save('off',{allocatesAtlas:false});
      light.castShadow=true;
      const on=save('four',{darkerThan:'off',allocatesAtlas:true,recover:true});
      assert.equal(on.tiles,4);assert.equal(on.kind,1);assert.ok(on.shadowOnly>=2&&on.shadowDraws>=2);
      save('repeat',{sameAs:'four',allocatesAtlas:false});
      light.shadow.cascades=2;
      const two=save('two',{darkerThan:'off',allocatesAtlas:false});
      assert.equal(two.tiles,2);
      // This palette-only motion must deform the hidden depth caster without
      // uploading geometry or moving any color-pass object.
      rightBone.setPosition(3,2.5,-3);
      save('bone-motion',{changedFrom:'two',allocatesAtlas:false,recover:true});
      cutoutMaterial.alphaCutoff=.9;
      save('cutout-discard',{brighterThan:'bone-motion',allocatesAtlas:false});
      atlasSize=256;
      save('resize',{darkerThan:'off',allocatesAtlas:true,recover:true});
      light.castShadow=false;save('clear',{sameAs:'off',allocatesAtlas:false});
      light.castShadow=true;light.shadow.cascades=1;
      const single=save('legacy',{darkerThan:'off',allocatesAtlas:true,recover:true});
      assert.equal(single.kind,0);assert.equal(single.tiles,1);
      light.castShadow=false;save('final-clear',{sameAs:'off',allocatesAtlas:false});
    }else{
      save('off',{allocatesAtlas:false});
      light.castShadow=true;
      const on=save('on',{darkerThan:'off',allocatesAtlas:true,recover:true});
      assert.equal(on.kind,2);assert.equal(on.tiles,4);assert.equal(on.mainPoint,1);
      save('repeat',{sameAs:'on',allocatesAtlas:false});
      rightBone.setPosition(3,2.5,-3);
      save('bone-motion',{changedFrom:'on',allocatesAtlas:false,recover:true});
      cutoutMaterial.alphaCutoff=.9;
      save('cutout-discard',{brighterThan:'bone-motion',allocatesAtlas:false});
      groundMaterial.reflectionStrength=.8;mirror.shadows=false;
      save('mirror-no-shadow',{allocatesAtlas:false});
      mirror.shadows=true;
      const reflected=save('mirror-shadow',{allocatesAtlas:false,changedFrom:'mirror-no-shadow',recover:true});
      assert.equal(reflected.mirrorPoint,1);
      groundMaterial.reflectionStrength=0;
      save('mirror-clear',{sameAs:'cutout-discard',allocatesAtlas:false});
      light.castShadow=false;save('final-clear',{sameAs:'off',allocatesAtlas:false});
    }
    profiles.push({kind,pages:[page],cases});
  }
  writeFileSync(join(dir,'world-advanced-shadow.json'),JSON.stringify({width,height,profiles}));
}
