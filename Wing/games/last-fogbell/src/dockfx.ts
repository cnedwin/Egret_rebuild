import {createGeometry3D,createQuadGeometry3D,createSpotLight3D,createUnlitMaterial3D,createVolumetricFog3D,Mesh3D,Texture3D} from '@egret/3d';
import type {Play3DGame} from '@egret/3d';
import {mistCurl,mistRefill} from './sim/mist.ts';
import {streetFogBank} from './fogBank.ts';
import type {Spot} from './state.ts';

interface Bulkhead {x:number;z:number;w:number;d:number}
export function freeDistance(x:number,z:number,dx:number,dz:number,walls:readonly Bulkhead[],range:number){
  let distance=range;
  for(const wall of walls){
    const a=wall.x-wall.w/2,b=wall.x+wall.w/2,c=wall.z-wall.d/2,d=wall.z+wall.d/2;
    if(Math.abs(dx)<1e-7 && (x<a||x>b) || Math.abs(dz)<1e-7 && (z<c||z>d))continue;
    const xa=dx?(a-x)/dx:-Infinity,xb=dx?(b-x)/dx:Infinity;
    const za=dz?(c-z)/dz:-Infinity,zb=dz?(d-z)/dz:Infinity;
    const enter=Math.max(0,Math.min(xa,xb),Math.min(za,zb));
    if(enter<=Math.min(Math.max(xa,xb),Math.max(za,zb)))distance=Math.min(distance,enter);
  }
  return distance;
}
const tau=Math.PI*2;
/** Light and fog throw no shadow. A mesh does unless it is told not to, and the clear patches of a bank of fog would then
 * stand on the deck as bright discs. */
export function shadowless<T extends Mesh3D>(mesh:T){mesh.castShadow=mesh.receiveShadow=false;return mesh;}
function mistTexture(){
  const width=96,height=64,data=new Uint8Array(width*height*4);
  function hash(x:number,y:number){const n=Math.sin(x*127.1+y*311.7)*43758.5453;return n-Math.floor(n);}
  function noise(x:number,y:number){const i=Math.floor(x),j=Math.floor(y);let a=x-i,b=y-j;a=a*a*(3-2*a);b=b*b*(3-2*b);return (hash(i,j)*(1-a)+hash(i+1,j)*a)*(1-b)+(hash(i,j+1)*(1-a)+hash(i+1,j+1)*a)*b;}
  for(let j=0;j<height;j++)for(let i=0;i<width;i++){
    const u=(i+.5)/width,v=(j+.5)/height,edge=Math.max(0,1-Math.hypot(2*u-1,2*v-1));
    const turn=noise(u*3+.7,v*3+4)*2;
    const fold=noise(u*6+turn,v*4-turn)*.58+noise(u*14+turn,v*9+turn)*.29+noise(u*29,v*18)*.13;
    const k=(j*width+i)*4;data[k]=data[k+1]=data[k+2]=255;
    // Thins out all the way from the middle, so that a bank of fog has no rim on the boards.
    data[k+3]=Math.round(255*edge*edge*(3-2*edge)*Math.max(0,(fold-.17)*1.5));
  }
  return new Texture3D({width,height,data});
}

// 一片卷雾从狭长尾端渐宽，弯过光束外沿再折回；纹理沿弯面展开，端点自然消散。
function curledMist(){
  const positions:number[]=[],uvs:number[]=[],indices:number[]=[];
  const count=19;
  function line(u:number){
    const a=(-.9+1.70*u)*Math.PI,rad=.17+.39*u;
    return {x:.27*u+rad*Math.cos(a),z:(u-.5)*1.57+rad*Math.sin(a)};
  }
  for(let i=0;i<count;i++){
    const u=i/(count-1),p=line(u),next=line(u+.002);
    const dx=next.x-p.x,dz=next.z-p.z,norm=Math.hypot(dx,dz);
    const spread=.018+.33*Math.pow(Math.sin(Math.PI*u),.74)*(.72+.28*u);
    for(let j=0;j<5;j++){
      const v=j/4,cross=(v*2-1)*spread;
      positions.push(p.x+dz/norm*cross,.08+.24*u+.19*Math.sin(u*Math.PI*1.65)+.11*Math.sin(v*Math.PI),p.z-dx/norm*cross);
      uvs.push(u,v);
      if(i&&j){const k=i*5+j;indices.push(k-6,k-1,k,k-6,k,k-5);}
    }
  }
  return createGeometry3D({positions,uvs,indices});
}

/** 原生阴影聚光灯参与高度雾的体散射。另加贴地的散射截面，让低画质仍能读出光束的方向和墙面闭塞。 */
export function dockWeather(game:Play3DGame,walls:readonly Bulkhead[],distance:number,fullAngle:number,fogDensity:number,lampIntensity:number,title=false){
  const fog=createVolumetricFog3D({color:0x6895bd,density:fogDensity,height:.2,falloff:.28,distance:title?37:30,anisotropy:.22,sunStrength:.22,ambientStrength:.20,lightStrength:.53});
  game.scene.addChild(fog);
  const light=createSpotLight3D({color:0xffd488,intensity:lampIntensity,range:distance,angle:fullAngle*Math.PI/360,penumbra:.94,castShadow:true});
  game.scene.addChild(light);
  const count=41,radii=[.01,.08,.17,.31,.48,.64,.79,.91,1];
  const falloff=[.52,.83,.87,.73,.54,.33,.15,.042,0];
  const positions:number[]=[],colors:number[]=[],indices:number[]=[];
  for(let row=0;row<radii.length;row++)for(let k=0;k<count;k++){
    positions.push(0,.02,radii[row]);
    const toward=1-Math.abs(k/(count-1)*2-1),intensity=toward*toward*(3-2*toward)*falloff[row];
    colors.push(intensity,intensity*.69,intensity*.31);
    if(row>0&&k>0){const p=row*count+k;indices.push(p,p-1,p-count,p-count,p-1,p-count-1);}
  }
  const geom=createGeometry3D({positions,colors,indices});
  const beamMat=createUnlitMaterial3D({vertexColors:true,blending:'additive',side:'double',depthWrite:false,opacity:.52,fog:false});
  const beam=shadowless(new Mesh3D(geom,beamMat));beam.frustumCulled=false;beam.renderOrder=2;game.scene.addChild(beam);
  const coords=geom.getAttribute('position')!;coords.dynamic=true;
  // A shallow bank of fog covers deck seams beyond the lamp even without volumetric post-processing.
  // The inner edge follows the lamp aperture. Interpolated texture alpha leaves the near footing clear.
  const veilPositions:number[]=[],veilUvs:number[]=[],veilIndices:number[]=[];
  const segments=96;
  for(let i=0;i<=segments;i++){
    const a=(i/segments*2-1)*Math.PI;
    const feather=Math.max(0,1-Math.abs(a)/(fullAngle*Math.PI/360));
    const opening=1.5+distance*Math.min(1,feather*2)*.78;
    for(const [r,u] of [[opening,0],[opening+2.8,1],[45,1],[60,0]]){
      veilPositions.push(Math.sin(a)*r,0,Math.cos(a)*r);veilUvs.push(.25+.5*u,.5);
    }
    if(i)for(let j=0;j<3;j++){const v=i*4+j;veilIndices.push(v-4,v,v+1,v-4,v+1,v-3);}
  }
  const veilGeo=createGeometry3D({positions:veilPositions,uvs:veilUvs,indices:veilIndices});
  const veilCoords=veilGeo.getAttribute('position')!;veilCoords.dynamic=true;
  const aperture=Array.from({length:segments+1},(_,i)=>{
    const a=(i/segments*2-1)*Math.PI;
    const feather=1-Math.abs(a)/(fullAngle*Math.PI/360);
    return {i,a,dx:Math.sin(a),dz:Math.cos(a),reach:1.5+distance*Math.min(1,feather*2)*.78,feather};
  }).filter(ray=>ray.feather>0);
  const ramp=new Texture3D({width:2,height:1,data:new Uint8Array([255,255,255,0,255,255,255,255])},{wrapS:'clamp',wrapT:'clamp',mipmaps:false});
  const veilInk=createUnlitMaterial3D({map:ramp,color:0x1b3a5d,opacity:.68,alphaMode:'blend',side:'double',depthWrite:false,fog:false});
  const veil=shadowless(new Mesh3D(veilGeo,veilInk));veil.renderOrder=-1;game.scene.addChild(veil);
  const bank=title?undefined:streetFogBank(game.app.quality==='low');
  if(bank){veil.visible=false;game.scene.addChild(shadowless(bank.mesh));}
  const ends=new Array<number>(count);
  const smokeTex=mistTexture(),quad=createQuadGeometry3D(),curlGeo=curledMist();
  const pairs=game.app.quality==='low'?5:8;
  const clouds=Array.from({length:pairs*2+9},(_,index)=>{
    const warm=index<pairs*2;
    const mat=createUnlitMaterial3D({color:warm?0xe9c285:0x94b7b1,map:smokeTex,side:'double',depthWrite:false,blending:'additive',opacity:warm?.23:.12});
    const node=shadowless(new Mesh3D(warm?curlGeo:quad,mat));node.renderOrder=3;game.scene.addChild(node);return {node,mat};
  });
  const births=Array.from({length:pairs*2},()=>({at:-1,x:0,z:0,angle:0,d:0,sweep:0,side:1,seed:0,roll:0}));
  let lastAngle=0,lastTime=-1,lastPair=-1;
  function update(t:number,x:number,z:number,angle:number,height:number,objective?:Spot){
    const fx=Math.sin(angle),fz=Math.cos(angle),h=height;
    veil.setPosition(x,.045,z);veil.setRotation(0,angle,0);
    if(title)for(const ray of aperture){
      const opening=freeDistance(x,z,Math.sin(ray.a+angle),Math.cos(ray.a+angle),walls,ray.reach);
      for(let j=0;j<2;j++){
        const radius=opening+j*2.8,offset=(ray.i*4+j)*3;
        veilCoords.data[offset]=ray.dx*radius;veilCoords.data[offset+2]=ray.dz*radius;
      }
    }
    veilCoords.touch();
    light.setPosition(x,h,z);light.lookAt(x+fx*distance,h-2.15,z+fz*distance);
    // 每条扇形采样线分别截到墙体，转弯时光沿墙缘滑动，不会整块弹出。
    for(let k=0;k<count;k++){
      const a=angle+((k/(count-1))-.5)*fullAngle*Math.PI/180,sx=Math.sin(a),sz=Math.cos(a);
      const end=freeDistance(x,z,sx,sz,walls,distance);
      ends[k]=end;
      for(let row=0;row<radii.length;row++){
        const d=end*radii[row],v=(row*count+k)*3;coords.data[v]=x+sx*d;coords.data[v+1]=Math.max(.055,h-.20*d);coords.data[v+2]=z+sz*d;
      }
    }
    coords.touch();geom.invalidateBounds();
    bank?.update(t,x,z,angle,fullAngle*Math.PI/360,ends,objective,game.reducedMotion);
    const dt=t-lastTime;
    const sweep=lastTime<0||dt<=0?0:Math.atan2(Math.sin(angle-lastAngle),Math.cos(angle-lastAngle))/dt;
    const pair=Math.floor(t*pairs/mistRefill());
    if(!game.reducedMotion && pair!==lastPair){
      // Two layers sample separate sides of the aperture. Their origins never follow the player.
      for(let j=0;j<2;j++){
        const code=pair*2+j+1,hash=(v:number)=>{const n=Math.sin(code*v)*15347.64;return n-Math.floor(n);};
        const seed=hash(12.1),roll=hash(3.23);
        const side=j*2-1,bearing=angle+side*fullAngle*Math.PI/360*(.62+.38*seed);
        const dx=Math.sin(bearing),dz=Math.cos(bearing);
        const end=freeDistance(x,z,dx,dz,walls,distance);
        const scatter=hash(6.81);
        const d=.72+(scatter*scatter)*Math.min(10,distance*.72);
        births[(pair%pairs)*2+j]={at:d+.55<end?t:-1,x:x+dx*d,z:z+dz*d,angle:bearing,d,sweep,side,seed,roll};
      }
      lastPair=pair;
    }
    lastAngle=angle;lastTime=t;
    clouds.forEach(({node,mat},i)=>{
      if(game.reducedMotion){node.visible=false;return;}
      node.visible=true;
      if(i<births.length){
        const b=births[i],age=t-b.at;
        node.visible=b.at>=0&&age<mistRefill();
        if(!node.visible)return;
        const curl=mistCurl(age,b.side,b.sweep),dx=Math.sin(b.angle),dz=Math.cos(b.angle);
        const px=b.x+dx*curl.along+dz*curl.cross,pz=b.z+dz*curl.along-dx*curl.cross;
        const meters=Math.hypot(px-x,pz-z);
        if(meters>.001 && freeDistance(x,z,(px-x)/meters,(pz-z)/meters,walls,meters)<meters-.001){node.visible=false;return;}
        const spread=(.52+b.d*.048)*(.50+b.seed*.81),turn=Math.min(1,Math.abs(b.sweep)/2.8);
        node.setPosition(px,.24+curl.rise+b.d*.028,pz);
        node.setScale(b.side*spread*(.68+age*.65+turn*.45),.49+turn*.37,spread*(1.17+b.roll*.83+age*.58));
        node.setRotation(0,b.angle+curl.tilt*.76+(b.roll-.5)*1.75+Math.max(-.45,Math.min(.45,b.sweep*.15)),0);
        mat.opacity=curl.alpha*(.20+turn*.37)*(.45+.58*b.roll);
      }else{
        const n=i-births.length,ix=Math.round(x/10)+n%3-1,iz=Math.round(z/10)+Math.floor(n/3)-1;
        const phase=ix*2.39+iz*4.71,eddy=phase+Math.sin(phase*1.83);
        const px=ix*10+2.8*Math.cos(eddy)+Math.sin(t*.15+phase)*1.3;
        const pz=iz*10+2.6*Math.sin(eddy)+Math.cos(t*.11+phase)*1.1;
        const dx=px-x,dz=pz-z,r=Math.hypot(dx,dz);
        const lit=r<distance && fx*dx+fz*dz>r*Math.cos(fullAngle*Math.PI/360);
        node.setPosition(px,.58+.25*Math.sin(t*.3+phase),pz);node.setScale(3.6+1.3*Math.cos(eddy),2.5+.8*Math.sin(phase),1);
        node.setRotation(-1.18,eddy+t*.043,Math.cos(phase)*.38);mat.opacity=(lit?.022:.105)*Math.max(0,Math.min(1,(15-r)/4));
      }
    });
  }
  return {update,dispose(){bank?.dispose();for(const {node,mat} of clouds){node.removeFromParent();mat.dispose();}veil.removeFromParent();veilGeo.dispose();veilInk.dispose();ramp.dispose();beam.removeFromParent();light.removeFromParent();fog.removeFromParent();fog.dispose();beamMat.dispose();geom.dispose();quad.dispose();curlGeo.dispose();smokeTex.dispose();}};
}

/** 水平软边光斑保留甲板接缝与钉头的可读性，由中心到边缘平滑变暗。只用于脚边、眼灯、选中和登舱提示。 */
export function poolGeometry(){
  const vertices:number[]=[],colors:number[]=[],indices:number[]=[];
  const rings=[0,.16,.3,.44,.58,.72,.86,1],turns=32;
  rings.forEach((r,row)=>{
    const level=(1-r*r)**2;
    for(let i=0;i<=turns;i++){
      const a=i/turns*tau;vertices.push(Math.sin(a)*r,0,Math.cos(a)*r);colors.push(level,level,level);
      if(row&&i){const k=row*(turns+1)+i;indices.push(k-turns-2,k-1,k,k-turns-2,k,k-turns-1);}
    }
  });
  return createGeometry3D({positions:vertices,colors,indices});
}
