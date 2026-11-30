// SPDX-License-Identifier: Apache-2.0
// Exercise the complete bounded native combination rather than independent
// single-stage captures. The mirror and final HDR surface have different formats.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {InstancedMesh3D,Mesh3D,Scene3D,Texture3D,PlanarReflection3D,createBoxGeometry3D,createPlaneGeometry3D,
  createPerspectiveCamera3D,createStandardMaterial3D,createUnlitMaterial3D,createAmbientLight3D,createDirectionalLight3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from '../project/portable-world3d.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';

export function writeComposedPipelineFixtures(dir) {
  const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:1.5,fov:55,near:.1,far:50});
  camera.setPosition(0,3.5,6).lookAt(0,0,0);scene.background=[.06,.09,.13];
  scene.addChild(createAmbientLight3D({intensity:.3}));
  const sun=createDirectionalLight3D({intensity:.8});sun.castShadow=true;sun.setPosition(3,6,4).lookAt(0,0,0);scene.addChild(sun);
  scene.fog={kind:'exponential',density:.025,color:[.2,.18,.16]};
  const mirror=new PlanarReflection3D({width:144,height:96});mirror.toneMapping='none';mirror.interval=4;mirror.shadows=true;
  const surface=createStandardMaterial3D({color:[.12,.12,.12],roughness:.2,metallic:.7,side:'double'});
  surface.reflectionMap=mirror.texture;surface.reflectionDistortion=.008;surface.reflectionStrength=.7;
  const ground=new Mesh3D(createPlaneGeometry3D({width:10,height:10}),surface).setRotation(-Math.PI/2,0,0);
  ground.castShadow=false;scene.addChild(ground);
  const image={width:2,height:1,data:new Uint8Array([255,70,20,255,15,180,240,255])};
  const map=new Texture3D(image,{flipY:false,wrapS:'clamp',wrapT:'clamp',anisotropy:2});
  const glow=new Texture3D(image,{flipY:false,wrapS:'mirror',magFilter:'nearest',minFilter:'nearest',mipmaps:false});
  const geometry=createBoxGeometry3D(.9,1.5,.9);
  const props=new InstancedMesh3D(geometry,createStandardMaterial3D({map,emissive:[.6,.6,.6],emissiveMap:glow}),2);
  props.setTransformAt(0,[-1,1,0]);props.setTransformAt(1,[1,1,0]);scene.addChild(props);
  const particles=new InstancedMesh3D(createPlaneGeometry3D({width:.8,height:.8}),
    createUnlitMaterial3D({color:[.2,.7,1],alphaMode:'blend',blending:'additive',depthWrite:false,side:'double'}),2,4);
  particles.castShadow=false;particles.setTransformAt(0,[-.25,1.8,.2]);particles.setTransformAt(1,[.5,1.9,.1]);
  particles.setColorAt(0,1,1,1,.55);particles.setColorAt(1,1,1,1,.35);scene.addChild(particles);
  const reflection={mirror,plane:[0,1,0,0],hidden:[ground],refreshToken:0};
  const post={exposure:1.1,bloom:{threshold:1,knee:.25,intensity:.6,levels:3},fxaa:true,vignette:.15};
  const world=createPortableWorld3D(()=>({scene,camera,shadows:{mapSize:128},reflection,post}),{
    composableWorld3D:true,composableLighting:true,composableShadows:true,composablePbrMaps:true,
    composableParticles:true,composableReflection:true,composablePost:true,composableSamplers:true,
    residentGeometry:true,streamGeometry:true
  });
  const pages=new Map([[image,1]]),materials=[{light:[1,1,1,1],dark:[0,0,0],blend:'normal',filter:'nearest',
    magFilter:'nearest',minFilter:'nearest',addressU:'clamp-to-edge',addressV:'clamp-to-edge',mipLevel:0,maxAnisotropy:1}];
  function hud(id){
    const commands=[{kind:'barrier',reason:'effect-enter',boundaryId:1,effect:{clips:[],blurRadius:0,
      colorMatrix:[0,0,0,0,0,0,0,0,0,0,1,0,0,0,0,0,0,0,1,0]}},
      {kind:'rect',rect:{x:4,y:4,width:8,height:8},fillColor:0xff0000,fillAlpha:1,materialIndex:0,
        opacity:1,matrix:{a:1,b:0,c:0,d:1,tx:0,ty:0},clips:[]},
      {kind:'barrier',reason:'effect-exit',boundaryId:1}];
    return encodeProjectFrame({profile:'egret.shared-frame2d/1',colorRecipe:'egret.linear-srgb-pma/1',
      targetRepresentation:'egret.srgb-pma8-target/1',outputAlpha:'premultiplied',width:144,height:96,
      clearColor:0,clearAlpha:0,pages:[],regions:[],materials,commands},id,new Map());
  }
  writeFileSync(join(dir,'composed-pipeline-atlas.rgba'),image.data);
  const cases=[];
  function save(name,id,refresh,recover=false){
    function write(stem,bytes,update){
      const p=Buffer.from(bytes),n=p.readUInt32LE(168),length=p.readUInt32LE(16)>>>16,
        start=p.length-p.readUInt32LE(8)-length;
      assert.equal(p.toString('ascii',0,4),'E3DB');assert.equal(p.toString('ascii',start,start+4),'WFX1');
      const blocks=new Map();for(let i=start+16;i<start+length;){const size=p.readUInt32LE(i+4);blocks.set(p.toString('ascii',i,i+4),p.subarray(i+8,i+8+size));i+=8+size;}
      assert.deepEqual([...blocks.keys()],['LIT1','REF1','MAT1','PST1','SMP1']);
      assert.equal(blocks.get('REF1').readUInt32LE(28)&1,Number(update));
      assert.ok(blocks.get('SMP1').readUInt32LE(4)>=2);assert.equal(p.toString('ascii',p.length-p.readUInt32LE(8),p.length-p.readUInt32LE(8)+4),'EGR6');
      for(let i=0;i<n;i++)writeFileSync(join(dir,stem+'.batch'+i),world.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),p);return n;
    }
    const batches=write(name,world.encode(hud(id),pages,1,id-1),refresh);
    const recoveryBatches=recover?write(name+'.recover',world.recover(1,id),true):undefined;
    cases.push({name,batches,refresh,recover,recoveryBatches});
  }
  save('composed-initial',1,true);
  save('composed-reuse',2,false);
  particles.setColorAt(0,1,1,1,.1);reflection.refreshToken=1;save('composed-change',3,true,true);
  assert.ok(cases[0].batches>0&&cases[1].batches===0&&cases[2].batches===0&&cases[2].recoveryBatches>0);
  writeFileSync(join(dir,'world-composed-pipeline.json'),JSON.stringify(cases));
}
