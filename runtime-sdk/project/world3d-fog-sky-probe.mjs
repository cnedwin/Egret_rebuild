// SPDX-License-Identifier: Apache-2.0
// Host-neutral original analytical environment scene, reused by device and GPU QA.
import {Scene3D,CubeTexture3D,Mesh3D,createPlaneGeometry3D,createOrthographicCamera3D,createUnlitMaterial3D,createStandardMaterial3D,PlanarReflection3D} from '@egret/engine/world3d';

export function createFogSkyProbeScenario(){
  const width=144,height=96,edge=4,scene=new Scene3D(),camera=createOrthographicCamera3D({aspect:1.5,height:6,near:.1,far:40}).setPosition(0,0,6);
  const faceColors=[[128,72,34],[60,150,78],[30,74,156],[164,56,130],[88,136,188],[192,136,76]];
  const rgba=color=>Uint8Array.from(Array.from({length:edge*edge},()=>[...color,255]).flat());
  const faces=faceColors.map(color=>({width:edge,height:edge,data:rgba(color)}));
  const cube=new CubeTexture3D(faces,{colorSpace:'srgb',mipmaps:false,magFilter:'nearest',minFilter:'nearest'});
  scene.environment=scene.background=cube;scene.environmentIntensity=.53;
  scene.fog={kind:'linear',near:4,far:12,color:[.07,.21,.5]};
  const geom=createPlaneGeometry3D({width:2,height:2}),base=[.65,.15,.24];
  const nearMaterial=createUnlitMaterial3D({color:base}),farMaterial=createUnlitMaterial3D({color:base}),
    exemptMaterial=createUnlitMaterial3D({color:base,fog:false});
  const near=new Mesh3D(geom,nearMaterial).setPosition(-2.5,0,1),far=new Mesh3D(geom,farMaterial).setPosition(0,0,-4),
    exempt=new Mesh3D(geom,exemptMaterial).setPosition(2.5,0,-4);
  for(const node of [near,far,exempt])scene.addChild(node);
  const overlayMaterial=createUnlitMaterial3D({color:[.05,.7,.2],alphaMode:'blend',opacity:.5,fog:false});
  const overlay=new Mesh3D(geom,overlayMaterial).setPosition(0,2,1);scene.addChild(overlay);overlay.visible=false;overlay.castShadow=false;
  let reflection,post,special;

  const mirror=new PlanarReflection3D({width:72,height:48});mirror.interval=3;mirror.toneMapping='none';
  const material=createStandardMaterial3D({color:[1,1,1],metallic:1,roughness:0,environmentIntensity:0,reflectionStrength:1,reflectionDistortion:0,reflectionMap:mirror.texture});
  material.environmentIntensity=0;material.reflectionStrength=1;material.reflectionDistortion=0;material.reflectionMap=mirror.texture;
  const receiver=new Mesh3D(geom,material).setPosition(0,0,-3);scene.addChild(receiver);receiver.visible=false;
  const descriptor={mirror,plane:[0,0,1,3],hidden:[receiver]};

  const decode=v=>v/255<=.04045?v/255/12.92:((v/255+.055)/1.055)**2.4;
  const aces=t=>Math.min(1,Math.max(0,t*(2.51*t+.03)/(t*(2.43*t+.59)+.14)));
  const srgb=t=>Math.round(255*(t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055));
  const skyLinear=()=>faceColors[5].map(v=>aces(decode(v)*scene.backgroundIntensity));
  const fogged=(x,y,z,material)=>{
    if(!scene.fog||!material.fog)return material.color.map(aces);
    const d=Math.hypot((x+.5-width/2)/16,(height/2-y-.5)/16,6-z);
    let visibility;
    if(scene.fog.kind==='linear'){const t=Math.min(1,Math.max(0,(d-scene.fog.near)/(scene.fog.far-scene.fog.near)));visibility=1-t*t*(3-2*t);}
    else visibility=Math.exp(-((d*scene.fog.density)**2));
    return material.color.map((v,i)=>aces(scene.fog.color[i]*(1-visibility)+v*visibility));
  };
  function expected(){
    const probe=(x,y,values,tolerance=3)=>[x,y,...values.map(srgb),tolerance];
    const bg=Array.isArray(scene.background)?scene.background:skyLinear();
    return [probe(8,8,bg),probe(135,88,bg),probe(32,48,fogged(32,48,1,nearMaterial)),
      probe(72,48,fogged(72,48,-4,farMaterial)),probe(112,48,fogged(112,48,-4,exemptMaterial)),
      probe(72,16,overlay.visible?overlayMaterial.color.map((v,i)=>.5*aces(v)+.5*bg[i]):bg,5)];
  }

  const directSky=faceColors[5].map(v=>srgb(aces(decode(v))));
  const names=['fog-sky','rally-distances','sky-before-transparent','restore-legacy-fog','mirror-refresh','mirror-reuse','hdr-mirror-reuse','release-shared-cube'];
  function step(id){
    if(id===2){scene.fog={kind:'linear',near:220,far:1320,color:[.477,.624,.68]};scene.backgroundIntensity=.5;}
    else if(id===3){scene.fog=undefined;overlay.visible=true;}
    else if(id===4){overlay.visible=false;scene.background=[0,0,0];scene.environment=undefined;scene.fog={kind:'exponential',density:.1,color:[.07,.21,.5]};}
    else if(id===5){
      // Vertical mirror reverses the camera's primary ray. The receiver is
      // hidden from the mirror, leaving only its +Z cube face as reflection.
      for(const node of [near,far,exempt])node.visible=false;
      scene.fog=undefined;scene.background=scene.environment=cube;scene.backgroundIntensity=1;receiver.visible=true;reflection=descriptor;
      special={expected:[[8,8,...directSky,3],[72,48,...faceColors[4],6]],worldDraws:3,skyDraws:2};
    }else if(id===6)special={...special,worldDraws:2,skyDraws:1};
    else if(id===7){post={exposure:2};special={expected:[[8,8,...faceColors[5].map(v=>srgb(aces(2*decode(v)))),3],[72,48,...faceColors[4].map(v=>srgb(aces(2*decode(v)))),6]],worldDraws:2,skyDraws:1};}
    else if(id===8){scene.background=[0,0,0];scene.environment=undefined;reflection=undefined;post=undefined;receiver.visible=false;special={expected:[[8,8,0,0,0,1],[72,48,0,0,0,1]],worldDraws:0,skyDraws:0};}
    return {id,name:names[id-1],expected:special?.expected??expected(),worldDraws:special?.worldDraws??(3+Number(scene.background===cube)+Number(overlay.visible)),
      skyDraws:special?.skyDraws??Number(scene.background===cube),recoverySkyDraws:reflection?2:Number(scene.background===cube),
      cube:scene.environment===cube,cubeBytes:scene.environment===cube?6*edge*edge*4:0};
  }
  return {width,height,edge,scene,camera,step,stepCount:names.length,view:()=>({scene,camera,reflection,post}),close:()=>{mirror.dispose();cube.dispose();}};
}
