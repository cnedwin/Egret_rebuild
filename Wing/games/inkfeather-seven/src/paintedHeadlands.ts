import { Mesh3D, createGeometry3D, createUnlitMaterial3D, type Object3D, type Texture3D } from '@egret/3d';
import { mountainWashes } from './landPigment.ts';

/** Three layered ink silhouettes share one transparent painting. Register
 * the brushwork in world metres to preserve its proportions during a pan. */
export function paintedHeadlands(landscape:Object3D, texture:Texture3D, north:number, upland:boolean) {
  const pieces=mountainWashes.map((range,index)=>{
    const positions:number[]=[], uvs:number[]=[], indices:number[]=[], colors:number[]=[];
    const height=(upland ? [20,13.2,9.2] : [16.8,11.8,8.1])[index];
    const span=height*[5.6,5.0,6.4][index];
    const shift=(upland ? [.26,.92,1.7] : [.77,.21,1.12])[index];
    for(let k=0;k<=48;k++) {
      const angle=(k/48-.5)*2.57;
      const x=125*Math.sin(angle), z=north-range.distance*Math.cos(angle);
      const foot=-1.15+.42*Math.sin(angle*4+index);
      // The valley opens behind the player. Tall flanking spurs frame it as
      // the camera crosses the shore; near cliffs have cooler, deeper ink.
      const valley=.72+.32*Math.min(1,Math.abs(x+9-index*9)/36)+.09*Math.sin(x*.065+index);
      positions.push(x,foot,z,x,foot+height*valley,z);
      const pigment=[.96,.72,.44][index];
      colors.push(.91,.94,.94,pigment*.95,pigment*1.015,pigment*1.025);
      const sample=(index===1?-x:x)/span+shift;
      uvs.push(sample,0,sample,1);
      if(k) { const j=2*k; indices.push(j-2,j,j-1,j-1,j,j+1); }
    }
    const geometry=createGeometry3D({positions,uvs,indices,colors});
    const material=createUnlitMaterial3D({map:texture,side:'double',fog:false,vertexColors:true,
      alphaMode:'blend',opacity:[.38,.72,.96][index],depthWrite:false});
    const mesh=new Mesh3D(geometry,material);
    mesh.renderOrder=1+index;
    mesh.name='松石长卷 · '+(index+1);
    mesh.castShadow=mesh.receiveShadow=mesh.pickable=false;
    landscape.addChild(mesh);
    return ()=>{mesh.removeFromParent();geometry.dispose();material.dispose();};
  });
  return ()=>{for(const release of pieces)release();};
}
