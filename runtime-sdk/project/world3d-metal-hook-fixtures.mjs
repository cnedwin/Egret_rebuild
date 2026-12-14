// SPDX-License-Identifier: Apache-2.0
// Actual original-engine descriptors, not an MSL translation. Every relation
// compares real native pixels to an independently authored scene or formula.
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {Attribute3D,Scene3D,Mesh3D,InstancedMesh3D,createBoxGeometry3D,createPlaneGeometry3D,
  createOrthographicCamera3D,createPerspectiveCamera3D,createAmbientLight3D,
  createDirectionalLight3D,createHemisphereLight3D,createUnlitMaterial3D,
  createStandardMaterial3D,createCustomShader3D} from '@egret/engine/world3d';
import {createPortableWorld3D} from './portable-world3d.mjs';
import {createCustomPost3D} from './native-world3d-helpers.mjs';

const width=144,height=96,black=[0,0,0],red=[232,0,0],green=[0,232,0],blue=[0,0,232];
const opts={composableWorld3D:true,residentGeometry:true,streamGeometry:true};
const probe=(x,y,c,t=2)=>[x,y,...c,t];
const linearByte=x=>{const a=Math.min(1,Math.max(0,x*(2.51*x+.03)/(x*(2.43*x+.59)+.14)));
  return Math.round(255*(a<=.0031308?a*12.92:1.055*a**(1/2.4)-.055));};
const vertex='float3 customVertex(float3 position,float3 localPosition,float3 localNormal,float2 uv,float4 vertexColor,constant float4* parameters){return position+parameters[0].xyz;}';
const fragment='float4 customFragment(float4 color,float3 position,float3 normal,float2 uv,constant float4* parameters){if(uv.x<parameters[2].x)discard_fragment();return float4(parameters[1].rgb,color.a);}';
const normal='float3 customNormal(float3 normal,float3 position,float2 uv,constant float4* parameters){return parameters[0].xyz;}';
const postSource='float3 customPost(float3 color,float2 uv,constant float4* parameters,texture2d<float> scene,depth2d<float> depth,constant float4x4& inverseProjection){float d=sceneDepth(depth,uv,inverseProjection);if(d>20.0f)return sceneColor(scene,uv);return float3(d*.1f*parameters[0].x,sceneColor(scene,uv).g,.05f);}';

// Include one authored caster and depth post in offline tests. The other
// declarations still exercise exact-source fallback in the same bundle.
export const fixtureMetalPlan={materials:[{shader:{key:'metal-vertex-shadow',mslVertex:vertex}}],post:postSource};

function profileWriter(dir,kind,initial){
  let current=initial,next=1;
  const cases=[],profile={kind,pages:[],cases};
  function save(suffix,{sameAs,changedFrom,brighterThan,darkerThan,probes=[],zeroUpload=false,
      zeroInstanceUpload=false,instancedDraws,recover=false,refuse=false,shadowMap,world}={}){
    if(world){current=world;next=1;}
    const name=kind+'-'+suffix,id=next++,hud=new Uint8Array(24),hdr=new DataView(hud.buffer);
    [0x32524745,id,width,height,0,0].forEach((n,i)=>hdr.setUint32(i*4,n,true));
    function write(stem,bytes){
      const packet=Buffer.from(bytes),v=new DataView(packet.buffer,packet.byteOffset,packet.byteLength);
      assert.equal(packet.toString('ascii',0,4),'E3DB');
      // A caster fixture is meaningful only when the view actually requests
      // shadows. Verify the emitted lane before any pixels are compared.
      if(shadowMap!==undefined){
        const length=v.getUint32(16,true)>>>16,start=packet.length-v.getUint32(8,true)-length;
        let edge=0;
        for(let at=start+16;at<start+length;){
          const kind=v.getUint32(at,true),bytes=v.getUint32(at+4,true);
          if(kind===0x3154494c){edge=v.getUint32(at+16,true);break;}
          at+=8+bytes;
        }
        assert.equal(edge,shadowMap,stem+' authored shadow target');
      }
      const batches=v.getUint32(168,true);
      for(let i=0;i<batches;i++)writeFileSync(join(dir,stem+'.batch'+i),current.geometryBatch(1,id,i));
      writeFileSync(join(dir,stem+'.bin'),packet);return batches;
    }
    const batches=write(name,current.encode(hud,new Map(),1,id-1));
    if(zeroUpload)assert.equal(batches,0);
    const recoveryBatches=recover?write(name+'.recover',current.recover(1,id)):undefined;
    cases.push({name,id,batches,recover,recoveryBatches,probes,zeroUpload,zeroInstanceUpload,instancedDraws,refuse,
      sameAs:sameAs&&kind+'-'+sameAs,changedFrom:changedFrom&&kind+'-'+changedFrom,
      brighterThan:brighterThan&&kind+'-'+brighterThan,darkerThan:darkerThan&&kind+'-'+darkerThan});
  }
  return {save,profile};
}
function view(){
  const scene=new Scene3D(),camera=createOrthographicCamera3D({height:4,aspect:width/height,near:.1,far:40}).setPosition(0,0,6);
  scene.background=black;scene.addChild(camera);return {scene,camera};
}
export function writeMetalHookFixtures(dir){
  const profiles=[];
  {
    const {scene,camera}=view(),shader=createCustomShader3D({key:'metal-move-fragment',msl:fragment,mslVertex:vertex});
    const material=createUnlitMaterial3D({color:[0,1,0]});
    const mesh=new Mesh3D(createPlaneGeometry3D({width:2,height:2}),material);scene.addChild(mesh);
    const world=createPortableWorld3D(()=>({scene,camera}),{...opts,composableMetalHooks:[{shader,variants:[0]}]});
    const {save,profile}=profileWriter(dir,'metal-fragment-rigid',world);profiles.push(profile);
    save('authored',{probes:[probe(72,48,green),probe(60,48,green),probe(100,48,black)]});
    mesh.setPosition(-1,0,0);material.shader=shader;
    shader.uniforms[0]=1;shader.uniforms[5]=1;
    save('hook',{sameAs:'authored',zeroUpload:true,probes:[probe(72,48,green)],recover:true});
    shader.uniforms[4]=1;shader.uniforms[5]=0;shader.uniforms[8]=.5;
    save('half-discard',{changedFrom:'hook',zeroUpload:true,probes:[probe(62,48,black),probe(82,48,red),probe(104,48,black)],recover:true});
    material.shader=undefined;mesh.setPosition(0,0,0);save('disable',{sameAs:'authored',zeroUpload:true});
  }
  {
    const {scene,camera}=view(),shader=createCustomShader3D({key:'metal-instance',msl:fragment,mslVertex:vertex});
    const material=createUnlitMaterial3D({color:[0,1,0]});
    const mesh=new InstancedMesh3D(createPlaneGeometry3D({width:1,height:1}),material,2);
    mesh.setTransformAt(0,[-.5,0,0]);mesh.setTransformAt(1,[1.5,0,0]);scene.addChild(mesh);
    const world=createPortableWorld3D(()=>({scene,camera}),{...opts,composableMetalHooks:[{shader,variants:[2]}]});
    const {save,profile}=profileWriter(dir,'metal-fragment-instance',world);profiles.push(profile);
    const points=[probe(60,48,green),probe(108,48,green),probe(84,48,black)];
    save('authored',{probes:points,instancedDraws:1});
    mesh.setTransformAt(0,[-1,0,0]);mesh.setTransformAt(1,[1,0,0]);
    material.shader=shader;shader.uniforms[0]=.5;shader.uniforms[5]=1;
    save('hook',{sameAs:'authored',probes:points,zeroUpload:true,instancedDraws:1,recover:true});
    shader.uniforms[4]=1;shader.uniforms[5]=0;
    save('uniform',{changedFrom:'hook',zeroUpload:true,zeroInstanceUpload:true,instancedDraws:1,
      probes:[probe(60,48,red),probe(108,48,red)]});
  }
  {
    // Black albedo strips the shaded RGB. Only the unlit vertex x instance
    // tint and the current camera, independent of the draw parameters, can
    // produce these channels. Orthographic coverage survives the eye move.
    const {scene,camera}=view();
    const msl='float4 customSurface(float4 c,float3 p,float3 n,float2 uv,float4 tint,float3 eye,constant float4* parameters){return float4(tint.rg,eye.z*parameters[3].x,c.a);}';
    const shader=createCustomShader3D({key:'metal-surface',msl:msl.padEnd(16384)});
    shader.uniforms[12]=1/12;
    const material=createUnlitMaterial3D({color:black,vertexColors:true});
    material.shader=shader;
    const geometry=createPlaneGeometry3D({width:1,height:1});
    const colors=new Float32Array(geometry.getAttribute('position').count*4);
    for(let i=0;i<colors.length;i+=4)colors.set([.25,.5,0,1],i);
    geometry.setAttribute('color',new Attribute3D(colors,4));
    scene.addChild(new Mesh3D(geometry,material));
    const mesh=new InstancedMesh3D(geometry,material,2);
    mesh.setTransformAt(0,[-1,0,0]);mesh.setTransformAt(1,[1,0,0]);
    mesh.setColorAt(0,1,0,1);mesh.setColorAt(1,0,1,1);scene.addChild(mesh);
    // Exercise the final material ID of a packed catalog, including a
    // surface over the legacy stage limit. Unseen materials stay unbound.
    const hooks=Array.from({length:27},(_,i)=>({
      shader:createCustomShader3D({key:'surface-extra-'+i,msl:fragment.replace('parameters[1].rgb','float3('+i+'.0f)')}),
      variants:[0]
    }));
    hooks.push({shader,variants:[0,2]});
    const world=createPortableWorld3D(()=>({scene,camera}),{...opts,composableMetalHooks:hooks});
    const {save,profile}=profileWriter(dir,'metal-surface',world);profiles.push(profile);
    const points=z=>[probe(48,48,[linearByte(.25),0,linearByte(z)]),
      probe(72,48,[linearByte(.25),linearByte(.5),linearByte(z)]),probe(96,48,[0,linearByte(.5),linearByte(z)])];
    save('tint',{probes:points(.5),instancedDraws:1});
    camera.setPosition(0,0,12);
    save('eye',{probes:points(1),instancedDraws:1,changedFrom:'tint',zeroUpload:true,zeroInstanceUpload:true,recover:true});
  }
  {
    const {scene,camera}=view(),shader=createCustomShader3D({key:'metal-normal',mslNormal:normal});
    scene.addChild(createHemisphereLight3D({color:[1,1,1],groundColor:[0,0,0],intensity:1}));
    const material=createStandardMaterial3D({color:[1,1,1],metallic:0,roughness:1});
    const geometry=createPlaneGeometry3D({width:2,height:2}),mesh=new Mesh3D(geometry,material);scene.addChild(mesh);
    const world=createPortableWorld3D(()=>({scene,camera}),{...opts,composableLighting:true,composableMetalHooks:[{shader}]});
    const {save,profile}=profileWriter(dir,'metal-normal',world);profiles.push(profile);
    save('unmodified',{probes:[probe(72,48,[linearByte(.5),linearByte(.5),linearByte(.5)])]});
    material.shader=shader;shader.uniforms[1]=1;
    save('up',{brighterThan:'unmodified',zeroUpload:true,probes:[probe(72,48,[232,232,232])],recover:true});
    shader.uniforms[1]=-1;
    save('down',{darkerThan:'up',zeroUpload:true,probes:[probe(72,48,black)]});
    material.shader=undefined;save('disable',{sameAs:'unmodified',zeroUpload:true});
  }
  {
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:width/height,fov:55,near:.1,far:30})
      .setPosition(0,5,7).lookAt(0,0,0);
    scene.background=black;scene.addChild(camera);scene.addChild(createAmbientLight3D({intensity:.18}));
    const sun=createDirectionalLight3D({intensity:2,castShadow:true}).setPosition(3,6,4).lookAt(0,0,0);
    Object.assign(sun.shadow,{mapSize:256,extent:6,near:.1,far:20,normalBias:.02,bias:.001,radius:1});
    scene.addChild(sun);
    const ground=new Mesh3D(createPlaneGeometry3D({width:12,height:12}),createStandardMaterial3D({color:[.65,.65,.65],side:'double'}))
      .setRotation(-Math.PI/2,0,0);ground.castShadow=false;ground.receiveShadow=true;scene.addChild(ground);
    const shader=createCustomShader3D({key:'metal-vertex-shadow',mslVertex:vertex});
    const material=createStandardMaterial3D({color:[.15,.2,.3]});
    const caster=new Mesh3D(createBoxGeometry3D({width:1,height:2,depth:1}),material).setPosition(1,1,0);
    caster.castShadow=true;caster.receiveShadow=false;scene.addChild(caster);
    const world=createPortableWorld3D(()=>({scene,camera,shadows:{mapSize:256}}),{...opts,composableLighting:true,composableShadows:true,composableMetalHooks:[{shader}]});
    const {save,profile}=profileWriter(dir,'metal-vertex-shadow',world);profiles.push(profile);
    save('authored',{shadowMap:256});caster.setPosition(0,1,0);material.shader=shader;shader.uniforms[0]=1;
    save('hook',{sameAs:'authored',zeroUpload:true,recover:true,shadowMap:256});
    sun.castShadow=false;save('no-shadow',{brighterThan:'hook',zeroUpload:true,shadowMap:0});
  }
  {
    const scene=new Scene3D(),camera=createPerspectiveCamera3D({aspect:width/height,fov:60,near:.1,far:40}).setPosition(0,0,6);
    scene.background=[0,0,1];
    const material=createUnlitMaterial3D({color:[.2,.2,.2]});
    scene.addChild(new Mesh3D(createPlaneGeometry3D({width:6,height:3.5}),material));
    scene.addChild(new Mesh3D(createPlaneGeometry3D({width:1.8,height:1.8}),material)).setPosition(0,0,2);
    const custom=createCustomPost3D({key:'metal-depth',msl:postSource,uniforms:[1]});let post={custom};
    const world=createPortableWorld3D(()=>({scene,camera,post}),{...opts,composablePost:true,composableMetalPost:true});
    const {save,profile}=profileWriter(dir,'metal-depth-post',world);profiles.push(profile);
    const points=scale=>[probe(44,48,[linearByte(.6*scale),linearByte(.2),linearByte(.05)],3),
      probe(72,48,[linearByte(.4*scale),linearByte(.2),linearByte(.05)],3),probe(5,5,blue)];
    save('depth',{probes:points(1),recover:true});
    custom.uniforms[0]=.5;save('parameters',{changedFrom:'depth',zeroUpload:true,probes:points(.5)});
    post={custom,fxaa:true};save('with-fxaa',{zeroUpload:true,probes:points(.5),recover:true});
    post={};save('disable',{zeroUpload:true,changedFrom:'parameters',
      probes:[probe(72,48,[linearByte(.2),linearByte(.2),linearByte(.2)]),probe(5,5,blue)],recover:true});
  }
  {
    // A structurally valid source may still fail compilation. The real Metal
    // renderer must refuse it, never publish/retain its candidate pipelines,
    // and accept an unrelated valid reset on the same owner afterward.
    const {scene,camera}=view(),material=createUnlitMaterial3D({color:[0,1,0]});
    const mesh=new Mesh3D(createPlaneGeometry3D({width:2,height:2}),material);scene.addChild(mesh);
    const broken=createCustomShader3D({key:'broken-metal',msl:'float4 customFragment(float4 c,float3 p,float3 n,float2 uv,constant float4* parameters){return missingEgretFixtureFunction(c);}'});
    material.shader=broken;
    const bad=createPortableWorld3D(()=>({scene,camera}),{...opts,composableMetalHooks:[{shader:broken}]});
    const {save,profile}=profileWriter(dir,'metal-compile-refusal',bad);profiles.push(profile);
    save('refused',{refuse:true});
    const valid=createCustomShader3D({key:'valid-metal',msl:'float4 customFragment(float4 c,float3 p,float3 n,float2 uv,constant float4* parameters){return c;}'});
    material.shader=valid;
    const repaired=createPortableWorld3D(()=>({scene,camera}),{...opts,composableMetalHooks:[{shader:valid}]});
    save('same-owner-retry',{world:repaired,probes:[probe(72,48,green)],recover:true});
  }
  writeFileSync(join(dir,'world-metal-hooks.json'),JSON.stringify({width,height,profiles}));
}
