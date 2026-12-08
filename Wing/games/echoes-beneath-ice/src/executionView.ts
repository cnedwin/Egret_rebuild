import { InstancedMesh3D,Object3D,createGeometry3D,createStandardMaterial3D,type Play3DGame } from '@egret/3d';

import { iceInk } from './lakeInk.ts';

const ease=(n:number)=>{const t=Math.max(0,Math.min(1,n));return t*t*(3-2*t);};
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
type P=[number,number,number];
/** 单次实例化绘制 96 枚非对称四面体。刀过之前不显形；横截光、背面蓝及白尖由面法线和现场灯共同建立。 */
export function executionView(g:Play3DGame,occluders:readonly {x:number,z:number,r:number}[],blurRadius:number){
 const top:P=[.018,.27,.012],tail:P=[-.035,-.12,-.021],rim:P[]=[[-.062,.02,-.018],[.055,-.01,-.038],[.014,.062,.044]];
 const v:number[]=[],n:number[]=[],c:number[]=[];
 function face(a:P,b:P,d:P,shade:P){
   const u=b.map((x,i)=>x-a[i]),w=d.map((x,i)=>x-a[i]),nx=u[1]*w[2]-u[2]*w[1],ny=u[2]*w[0]-u[0]*w[2],nz=u[0]*w[1]-u[1]*w[0],l=Math.hypot(nx,ny,nz)||1;
   for(const p of [a,b,d]){v.push(...p);n.push(nx/l,ny/l,nz/l);c.push(...shade);}
 }
 for(let i=0;i<3;i++){const shades:P[]=[[.34,.72,.78],[.8,.96,.92],[.85,.69,.41]];face(top,rim[i],rim[(i+1)%3],shades[i]);face(tail,rim[(i+1)%3],rim[i],shades[(i+1)%3]);}
 const geom=createGeometry3D({positions:v,normals:n,colors:c}),mat=createStandardMaterial3D({vertexColors:true,roughness:.22,metallic:.18,side:'double',emissive:0x42626a,emissiveIntensity:.55});
 const shards=new InstancedMesh3D(geom,mat,96);shards.name='断声 · 九十六片飞冰';shards.frustumCulled=false;shards.visible=false;g.scene.addChild(shards);
 const slash=iceInk('断声 · 过刃铜白锋',[
   {path:[[-.94,-.23],[-.55,-.11],[-.19,-.034],[.23,.031],[.94,.09]],width:u=>.008+.053*Math.sin(u*Math.PI),color:0xffeab7},
   {path:[[-.92,-.26],[-.50,-.15],[.12,-.012],[.79,.07]],width:u=>.004+.021*Math.sin(u*Math.PI),color:0xa4f3e9}
 ],0,true);
 slash.mesh.visible=false;g.scene.addChild(slash.mesh);
 const scratch=new Object3D(),post=g.app.renderer.postProcess;
 let active=false,orbit=0,turn=0,stillX=0,stillZ=0,stillRadius=0;
 const saved={dof:post.dof,dofFocus:post.dofFocus,dofRange:post.dofRange,dofRadius:post.dofRadius};
 function finish(){if(active)Object.assign(post,saved);active=false;shards.visible=false;slash.mesh.visible=false;}
 function draw(frame:number,bearing:number,hx:number,hz:number,bx:number,bz:number,quiet:boolean,chest:number,finishing:boolean,edge?:P){
   // 末刀之后仍用同一侧面看守关者跌倒。半血处决则平滑交还锁定镜头。
   if(frame<0){
     if(!active || !finishing){finish();return;}
     frame=87;
   }
   const fx=(hx+bx)*.5,fz=(hz+bz)*.5,cam=g.camera;
   if(!active){
     active=true;orbit=bearing;
     Object.assign(saved,{dof:post.dof,dofFocus:post.dofFocus,dofRange:post.dofRange,dofRadius:post.dofRadius});
     const line=Math.atan2(hx-bx,hz-bz);
     const profile=(sign:number)=>Math.atan2(Math.sin(line+sign*Math.PI/2-orbit),Math.cos(line+sign*Math.PI/2-orbit));
     const score=(arc:number)=>{
       let clearance=3;
       for(const t of [.25,.5,.75,1]){
         const angle=orbit+arc*t,r=mix(Math.hypot(cam.x-fx,cam.z-fz),4.05,t);
         const x=fx+Math.sin(angle)*r,z=fz+Math.cos(angle)*r;
         for(const o of occluders)clearance=Math.min(clearance,Math.hypot(x-o.x,z-o.z)-o.r);
       }
       return clearance-Math.abs(arc)*.55;
     };
     const left=profile(-1),right=profile(1);
     turn=score(left)>score(right)?left:right;
     // 减弱动态以同一个固定机位收完整刀。剑客移步时不跟着推镜或来回变焦。
     stillX=fx;stillZ=fz;stillRadius=5.25+Math.hypot(hx-bx,hz-bz)*.22;
   }
   const enter=ease(frame/26),back=ease((frame-75)/12),weight=finishing?1:1-back;
   const focusX=quiet?stillX:fx,focusZ=quiet?stillZ:fz;
   const angle=orbit+turn*(quiet?1:enter),base=Math.hypot(cam.x-fx,cam.z-fz);
   const r=quiet?stillRadius:mix(base,Math.max(4.05,3.48+Math.hypot(hx-bx,hz-bz)*.48),enter),pose=quiet?1:enter;
   const x=focusX+Math.sin(angle)*r,z=focusZ+Math.cos(angle)*r,y=mix(cam.y,1.70+chest*.34,pose);
   const blend=quiet?1:weight;
   cam.x=mix(cam.x,x,blend);cam.y=mix(cam.y,y,blend);cam.z=mix(cam.z,z,blend);cam.fov=quiet?45:mix(45,48.5,pose*weight);
   const aim=mix(1.42,chest*.83,pose*weight);
   const focusY=quiet?chest*.83:aim;
   cam.lookAt(focusX,focusY,focusZ);
   const dx=focusX-cam.x,dy=focusY-cam.y,dz=focusZ-cam.z,depth=Math.hypot(dx,dy,dz);
   // 景深用相机前向深度；骨骼带动剑移动时，清晰带始终包含刃口。
   const bladeDepth=!quiet&&edge?((edge[0]-cam.x)*dx+(edge[1]-cam.y)*dy+(edge[2]-cam.z)*dz)/Math.max(.01,depth):depth;
   post.dof=blurRadius>0;post.dofFocus=(depth+bladeDepth)*.5;
   post.dofRange=.72+Math.abs(depth-bladeDepth)*.5;
   post.dofRadius=quiet?Math.min(2.6,blurRadius):blurRadius*pose*weight;
   slash.mesh.visible=frame>=28&&frame<42;
   if(slash.mesh.visible){
     const strike=Math.atan2(bx-hx,bz-hz);
     slash.mesh.setPosition(bx+Math.sin(strike)*-.18,chest-.12,bz+Math.cos(strike)*-.18);
     slash.mesh.setRotation(-.34,strike,.22);slash.reveal(Math.min(1,(frame-27)/6));
     slash.material.opacity=(quiet?.42:.94)*(1-ease((frame-34)/8));
   }
   shards.visible=frame>=31&&frame<87;if(!shards.visible)return;
   shards.count=quiet?28:96;
   const u=(frame-31)/56,spread=1-Math.exp(-u*6.3);
   for(let i=0;i<shards.count;i++){
     const a=i*2.399963,r=(.43+Math.sqrt(((i*47)%97)/97)*4.45)*(quiet?.49:1);
     const t=.53+((i*29)%31)/22;
     const travel=quiet?.86+.14*u:.04+.96*spread;
     const flutter=quiet?0:Math.sin(a+u*7)*u*.17;
     const px=bx+Math.sin(a)*r*travel+Math.cos(a)*flutter,pz=bz+Math.cos(a)*r*travel-Math.sin(a)*flutter;
     const py=quiet?chest+.47*t-u*(chest+.50):chest-.12+t*spread-(1.4+t*.68)*u*u;
     const spin=quiet?.12*u:u;
     scratch.setPosition(px,Math.max(.075,py),pz);scratch.setRotation(a+spin*t*2.1,a*.3-spin*2.3,a*.65+spin*1.2);
     const appear=quiet?ease((frame-31)/8):1;
     scratch.setScale((.32+(i%11)*.078)*appear*(1-.79*back));scratch.updateWorldMatrix();shards.setMatrixAt(i,scratch.matrixWorld);
   }
 }
 return {draw,dispose(){finish();slash.dispose();shards.removeFromParent();mat.dispose();geom.dispose();}};
}
