// SPDX-License-Identifier: Apache-2.0
// Host-neutral analytical scene used by desktop and physical native QA.
import {
  CubeTexture3D,InstancedMesh3D,Mesh3D,Scene3D,PlanarReflection3D,
  createGeometry3D,createOrthographicCamera3D,createStandardMaterial3D,createUnlitMaterial3D
} from '@egret/engine/world3d';
/** Reusable real scene/controls for physical Android and analytical native probes.
 * Scenario indices are sequential; normal page publication is the default.
 */
export function createIblProbeScenario(){
  const width=144,height=96,edge=4,scene=new Scene3D();
  scene.background=[0,0,0];
  const camera=createOrthographicCamera3D({aspect:width/height,height:6,near:.1,far:30}).setPosition(0,0,6);
  const normals=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  const probePoints=[[24,24],[72,24],[120,24],[24,72],[72,72],[120,72]];
  const positions=[[-3,1.5,0],[0,1.5,0],[3,1.5,0],[-3,-1.5,0],[0,-1.5,0],[3,-1.5,0]];
  const albedo=[.5,.35,.2],roughness=.55;
  const materials=normals.map((_,i)=>createStandardMaterial3D({color:albedo,metallic:i===4?1:0,roughness}));
  const meshes=positions.map((position,i)=>{
    const geometry=createGeometry3D({positions:[-1,-1,0,1,-1,0,1,1,0,-1,1,0],
      normals:Array.from({length:4},()=>normals[i]).flat(),uvs:[0,0,1,0,1,1,0,1],indices:[0,1,2,0,2,3]});
    if(i===0){const group=new InstancedMesh3D(geometry,materials[i],1);group.setTransformAt(0,position);return group;}
    return new Mesh3D(geometry,materials[i]).setPosition(...position);
  });
  meshes.forEach(mesh=>scene.addChild(mesh));
  let colors=[[128,72,34],[60,150,78],[30,74,156],[164,56,130],[88,136,188],[192,136,76]];
  const rgba=color=>Uint8Array.from(Array.from({length:edge*edge},()=>[...color,255]).flat());
  const faces=colors.map(color=>({width:edge,height:edge,data:rgba(color)}));
  const cube=new CubeTexture3D(faces,{colorSpace:'srgb',mipmaps:false,magFilter:'nearest',minFilter:'nearest'});
  scene.environment=cube;scene.environmentIntensity=.8;
  const mirror=new PlanarReflection3D({width:8,height:8});
  const nearRows=[32,64,220],farRows=[188,76,48];
  let asymmetric=false,lastStep=0;
  const decode=value=>value/255<=.04045?value/255/12.92:((value/255+.055)/1.055)**2.4;
  const aces=t=>Math.max(0,Math.min(1,t*(2.51*t+.03)/(t*(2.43*t+.59)+.14)));
  const srgb=t=>Math.round(255*(t<=.0031308?12.92*t:1.055*t**(1/2.4)-.055));
  const unit=a=>a.map(v=>v/Math.hypot(...a));
  function faceOf(direction){
    const axis=[0,1,2].sort((a,b)=>Math.abs(direction[b])-Math.abs(direction[a]))[0];
    return 2*axis+Number(direction[axis]<0);
  }
  // Every probe is well inside one flat plane. Its constant normal selects a
  // known cube face, even though geometry stays camera-facing for readability.
  function analytical(i){
    const [x,y]=probePoints[i],material=meshes[i].material;
    if(material.shading==='unlit')return [x,y,...material.color.map(v=>srgb(aces(v))),3];
    const env=scene.environment,normal=normals[i],scale=env?scene.environmentIntensity*material.environmentIntensity:0;
    if(!env)return [x,y,0,0,0,2];
    const color=value=>env.colorSpace==='srgb'?decode(value):value/255;
    const eye=unit([-(x+.5-width/2)/16,-(height/2-y-.5)/16,6]);
    const facing=normal.reduce((sum,v,j)=>sum+v*eye[j],0),nv=Math.max(0,facing);
    const reflection=eye.map((v,j)=>2*facing*normal[j]-v);
    const R=[-1,-.0275,-.572,.022].map((v,j)=>roughness*v+[1,.0425,1.04,-.04][j]);
    const a004=Math.min(R[0]**2,2**(-9.28*nv))*R[0]+R[1];
    const scaleBias=[-1.04*a004+R[2],1.04*a004+R[3]];
    const diffuse=colors[i],reflectedFace=faceOf(reflection);
    // Layout deliberately puts all off-axis reflected directions away from
    // the central texel boundary. One patterned -Z face checks row orientation.
    const specular=asymmetric&&reflectedFace===5?
      ((-reflection[1]/Math.abs(reflection[2]))*.5+.5<.5?nearRows:farRows):colors[reflectedFace];
    const result=albedo.map((base,j)=>{
      const metal=material.metallic,f0=.04*(1-metal)+base*metal;
      return base*(1-metal)*color(diffuse[j])*scale+
        (material.reflectionMap?0:color(specular[j])*scale*(f0*scaleBias[0]+scaleBias[1]));
    });
    return [x,y,...result.map(v=>srgb(aces(v))),5];
  }
  function step(id,{nativeOnlyReplacement=false}={}){
    if(id!==lastStep+1)throw Error('IBL probe steps must be sequential');lastStep=id;
    const names=['ibl-six-direction-srgb','ibl-same-slot-replacement','ibl-material-controls',
      'ibl-zero-scene-intensity','ibl-clear','ibl-linear-mips','ibl-row-orientation','ibl-final-clear'];
    if(id<1||id>names.length)throw RangeError('Invalid IBL probe step');
    let directReplacement;
    if(id===2){
      colors[0]=[34,102,186];
      if(nativeOnlyReplacement)directReplacement=0;
      else {faces[0].data.set(rgba(colors[0]));cube.touch();}
    }else if(id===3){
      faces[0].data.set(rgba(colors[0]));cube.touch();
      materials[1].environmentIntensity=.25;
      materials[4].reflectionMap=mirror.texture;materials[4].reflectionStrength=0;
      meshes[5].material=createUnlitMaterial3D({color:[.25,.5,.35]});
    }else if(id===4){scene.environmentIntensity=0;}
    else if(id===5){scene.environment=undefined;}
    else if(id===6){
      // Linear role with a nonuniform +X face and a known 1px mip average.
      scene.environmentIntensity=.8;
      const firstA=[16,64,128],firstB=[176,144,64];
      faces[0].data.set(Uint8Array.from(Array.from({length:edge*edge},(_,i)=>[...(i%2?firstA:firstB),255]).flat()));
      colors[0]=firstA.map((v,j)=>(v+firstB[j])/2);
      scene.environment=new CubeTexture3D(faces,{colorSpace:'linear',mipmaps:true,magFilter:'nearest',minFilter:'nearest'});
    }else if(id===7){
      // The same ordinary RGBA source row ordering, no mip filtering.
      asymmetric=true;
      faces[0].data.set(rgba(colors[0]));
      faces[5].data.set(Uint8Array.from(Array.from({length:edge*edge},(_,i)=>[...(i<8?nearRows:farRows),255]).flat()));
      scene.environment=new CubeTexture3D(faces,{colorSpace:'linear',mipmaps:false,magFilter:'nearest',minFilter:'nearest'});
    }else if(id===8){scene.environment=undefined;}
    const hasCube=scene.environment!==undefined;
    const cubeBytes=hasCube?6*4*(scene.environment.mipmaps?edge*edge+(edge/2)**2+1:edge*edge):0;
    return {name:names[id-1],id,cube:hasCube,cubeBytes,allocatesCube:[1,2,3,6,7].includes(id),
      expected:normals.map((_,i)=>analytical(i)),directReplacement,recover:[2,6,7].includes(id)};
  }
  return {width,height,edge,scene,camera,faces,colors:()=>colors.map(c=>[...c]),rgba,step,stepCount:8};
}
