import {createGeometry3D,createUnlitMaterial3D,Mesh3D,Texture3D} from '@egret/3d';
import {localClearance,mistRefill} from './sim/mist.ts';
import type {Spot} from './state.ts';

const clamp=(x:number)=>Math.min(1,Math.max(0,x));

/** Each sample belongs to a paving coordinate. Walking or turning cannot drag the cleared patch along. */
export function streetFogBank(low:boolean){
  const side=low?105:145,spacing=low?.38:.31,half=(side-1)/2,total=side*side;
  // 把世界采样写成一张双线性滤波的雾密度图。每个像素在相邻采样间平滑过渡，
  // 低档也不会暴露街面三角形的阶梯；近处起伏由卷雾曲面承担。
  const size=side*spacing*.5;
  const coords=[-75,-size,size,75],bounds=[0,0,1,1],positions:number[]=[],uvs:number[]=[],indices:number[]=[];
  for(let row=0;row<4;row++)for(let col=0;col<4;col++){
    positions.push(coords[col],.33,coords[row]);uvs.push(bounds[col],bounds[row]);
    if(row&&col){const k=row*4+col;indices.push(k-5,k,k-4,k-5,k-1,k);}
  }
  const geo=createGeometry3D({positions,uvs,indices});
  const pixels=new Uint8Array(total*4);
  const density=new Texture3D({width:side,height:side,data:pixels},{flipY:false,mipmaps:false,
    magFilter:'linear',minFilter:'linear',wrapS:'clamp',wrapT:'clamp',colorSpace:'linear'});
  const ink=createUnlitMaterial3D({map:density,alphaMode:'blend',side:'double',depthWrite:false,fog:false});
  const mesh=new Mesh3D(geo,ink);mesh.frustumCulled=false;mesh.renderOrder=1;
  const clearance=new Float32Array(total),cellX=new Int32Array(total),cellZ=new Int32Array(total);
  const mod=(n:number)=>(n%side+side)%side;
  let previous=-1;
  function update(time:number,x:number,z:number,angle:number,halfAngle:number,ends:readonly number[],objective?:Spot,reduced=false){
    if(previous>=0 && time-previous<1/36)return;
    const cx=Math.round(x/spacing),cz=Math.round(z/spacing),fx=Math.sin(angle),fz=Math.cos(angle);
    const tangent=Math.tan(halfAngle),dt=previous<0?mistRefill():Math.max(0,time-previous);
    previous=time;mesh.setPosition(cx*spacing,0,cz*spacing);
    for(let row=0;row<side;row++)for(let col=0;col<side;col++){
      const i=row*side+col,gx=cx+col-half,gz=cz+row-half,px=gx*spacing,pz=gz*spacing;
      const dx=px-x,dz=pz-z,d=Math.sqrt(dx*dx+dz*dz),along=dx*fx+dz*fz,cross=dx*fz-dz*fx;
      const wave=reduced?.5:.5+.28*Math.sin(px*.73+pz*.32-time*.53)+.22*Math.sin(pz*.93-px*.27+time*.37);
      let light=0;
      if(along>0 && Math.abs(cross)<along*tangent+1.4){
        const k=clamp(.5+.5*Math.atan2(cross,along)/halfAngle)*(ends.length-1);
        const a=Math.floor(k),b=Math.min(a+1,ends.length-1);
        const end=ends[a]+(ends[b]-ends[a])*(k-a);
        const penumbra=.82+Math.min(.62,along*.045);
        const edge=clamp(.5+(along*tangent-Math.abs(cross)+(wave-.5)*.24)/(2*penumbra));
        light=edge*edge*(3-2*edge)*clamp((end-d)/1.65);
      }
      const slot=mod(gz)*side+mod(gx);
      const prior=cellX[slot]===gx && cellZ[slot]===gz?clearance[slot]:0;
      const wake=reduced?light:localClearance(light,prior,dt);
      clearance[slot]=wake;cellX[slot]=gx;cellZ[slot]=gz;
      const foot=clamp((2.5-d)/1.22);
      const pool=objective?clamp((2.08-Math.hypot(px-objective.x,pz-objective.z))/.93):0;
      const open=Math.max(wake,foot,pool);
      const fringe=3.2*light*(1-light)*clamp((d-1.6)/2);
      const bankDepth=clamp((d-2.5)/10)*wave;
      pixels[i*4]=Math.round(255*(.021+.085*bankDepth+fringe*.135));
      pixels[i*4+1]=Math.round(255*(.049+.145*bankDepth+fringe*.091));
      pixels[i*4+2]=Math.round(255*(.050+.127*bankDepth+fringe*.038));
      pixels[i*4+3]=Math.round(255*(1-open)*(.44+.28*wave));
    }
    density.touch();
  }
  return {mesh,update,dispose(){mesh.removeFromParent();geo.dispose();ink.dispose();density.dispose();}};
}
