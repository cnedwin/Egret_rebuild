import { Mesh3D, Object3D, ParticleEmitter3D, createGeometry3D, createStandardMaterial3D, type Material3D, type Play3DGame } from '@egret/3d';
import { arenaFor, floodForBoss } from './data.ts';
import { smoothNormals } from './kit/model3d.ts';
import { floodGeometry, lakeFrame } from './phase.ts';
import type { GameState } from './state.ts';
import { dangerEdge, iceInk, type IcePoint, type IceStroke } from './lakeInk.ts';

const clampWaveFraction=(n:number)=>Math.max(0,Math.min(1,n));
const smoothWave=(n:number)=>{const t=clampWaveFraction(n);return t*t*(3-2*t);};
type V=[number,number,number];
const linearWaterColor=(hex:number)=>[hex>>16,(hex>>8)&255,hex&255].map(n=>{const x=n/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});

/** 四道相连的受光深水网格带组成水坡、峰线、飞沫白浪与回水，实时计算平滑曲面法线以承接破晓高光。 */
function waveSkin(g:Play3DGame,name:string,segments:number){
  const rows=5,verts=(segments+1)*rows,positions=new Float32Array(verts*3),colors=new Float32Array(verts*3),normals=new Float32Array(verts*3),indices:number[]=[];
  const paints=[0x11364a,0x2b7a8e,0xf0fdfb,0x52a8b5,0x1a4d63];
  for(let n=0;n<=segments;n++)for(let j=0;j<rows;j++){
    const index=n*rows+j,foam=j===2&&((n*7)%11<3);
    colors.set(linearWaterColor(foam?0x9ce3e0:paints[j]),index*3);
    normals[index*3+1]=1;
    if(n<segments&&j<rows-1)indices.push(index,index+rows,index+1,index+1,index+rows,index+rows+1);
  }
  const geometry=createGeometry3D({positions,colors,indices,normals});
  const mat=createStandardMaterial3D({
    vertexColors:true,side:'double',alphaMode:'blend',depthWrite:true,fog:true,
    opacity:.93,roughness:.16,metallic:.08
  });
  const mesh=new Mesh3D(geometry,mat);mesh.name=name;mesh.visible=false;mesh.frustumCulled=false;mesh.receiveShadow=true;g.scene.addChild(mesh);
  const attr=geometry.getAttribute('position')!;attr.dynamic=true;
  const normAttr=geometry.getAttribute('normal')!;normAttr.dynamic=true;
  return {mesh,mat,update(shape:(u:number,row:number)=>V){
    mesh.visible=true;
    const pos=attr.data,nrm=normAttr.data;
    for(let n=0;n<=segments;n++)for(let j=0;j<rows;j++)pos.set(shape(n/segments,j),(n*rows+j)*3);
    for(let n=0;n<=segments;n++){
      const nPrev=Math.max(0,n-1),nNext=Math.min(segments,n+1);
      for(let j=0;j<rows;j++){
        const jPrev=Math.max(0,j-1),jNext=Math.min(rows-1,j+1);
        const u0=(nPrev*rows+j)*3,u1=(nNext*rows+j)*3;
        const v0=(n*rows+jPrev)*3,v1=(n*rows+jNext)*3;
        const ux=pos[u1]-pos[u0],uy=pos[u1+1]-pos[u0+1],uz=pos[u1+2]-pos[u0+2];
        const vx=pos[v1]-pos[v0],vy=pos[v1+1]-pos[v0+1],vz=pos[v1+2]-pos[v0+2];
        let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
        if(ny<0){nx=-nx;ny=-ny;nz=-nz;}
        const inv=1/(Math.hypot(nx,ny,nz)||1);
        const o=(n*rows+j)*3;
        nrm[o]=nx*inv;nrm[o+1]=ny*inv;nrm[o+2]=nz*inv;
      }
    }
    attr.touch();normAttr.touch();
  },dispose(){mesh.removeFromParent();mat.dispose();geometry.dispose();}};
}

function waterMark(g:Play3DGame,r:number,inner:number,side:number){
  const z=Math.sqrt(Math.max(0,r*r-inner*inner)),a=Math.acos(inner/r),lines:IceStroke[]=[];
  const edge:Array<IcePoint>=[];
  for(let j=0;j<=32;j++){const t=-a+2*a*j/32;edge.push([side*Math.cos(t)*r,Math.sin(t)*r]);}
  lines.push(...dangerEdge(edge,0xbef2e2),...dangerEdge([[side*inner,-z],[side*inner,z]],0xbef2e2));
  for(let k=-2;k<=2;k++){
    const zz=z*k*.33,xmax=Math.sqrt(Math.max(0,r*r-zz*zz)),tip=inner+.17;
    if(xmax-tip<.22)continue;
    const root=tip+Math.min(.50,xmax-tip-.03);
    lines.push({path:[[side*root,zz-.18],[side*tip,zz],[side*root,zz+.18]],width:.038,color:0xf1d59b});
  }
  const mark=iceInk(side<0?'左岸 · 潮线':'右岸 · 潮线',lines,.065);g.scene.addChild(mark.mesh);mark.mesh.visible=false;return mark;
}

type Area=ReturnType<typeof arenaFor>;
type Tide=ReturnType<typeof floodGeometry>;
function span(a:Area,axis:'x'|'z',coord:number){
 const across=axis==='x'?a.halfX:a.halfZ,along=axis==='x'?a.halfZ:a.halfX;
 return a.shape==='rect'?along:along*Math.sqrt(Math.max(0,1-(coord/across)**2));
}
function footprint(g:Play3DGame,a:Area,f:Tide){
 const lines:IceStroke[]=[],line=(path:IcePoint[],width=.045,color=0xbdf4e9)=>lines.push({path,width,color});
 const ring=(r:number)=>Array.from({length:65},(_,i):IcePoint=>[f.x+Math.sin(i*Math.PI/32)*r,f.z+Math.cos(i*Math.PI/32)*r]);
 if(f.shape==='edge'&&a.shape==='circle')return waterMark(g,a.radius,f.inner,f.side);
 if(f.shape==='ring'||f.shape==='corners'){
   for(const r of f.shape==='ring'?[f.radius-f.width/2,f.radius+f.width/2]:[f.radius])lines.push(...dangerEdge(ring(r),0xbdf4e9));
   for(let i=0;i<8;i++){const t=i*Math.PI/4,r=f.radius-(f.shape==='corners'?.22:0),x=Math.sin(t),z=Math.cos(t);
     line([[f.x+x*(r-.17)-z*.14,f.z+z*(r-.17)+x*.14],[f.x+x*r,f.z+z*r],[f.x+x*(r-.17)+z*.14,f.z+z*(r-.17)-x*.14]],.039,0xf0cf92);}
 }else{
   const aX=f.axis==='x',center=f.shape==='edge'?f.side*(f.inner+f.outer)/2:aX?f.x:f.z;
   for(const k of [-1,1]){const c=center+k*f.width/2,reach=span(a,f.axis,c);
     lines.push(...dangerEdge(aX?[[c,-reach],[c,reach]]:[[-reach,c],[reach,c]],0xbdf4e9));}
   if(f.shape==='lineX'){
     const edge=center-f.width/2,reach=Math.floor(span(a,'x',Math.abs(center)+f.width/2));
     for(let n=-reach;n<=reach;n++){
       line([[edge,n],[edge+f.width*(n%2===0?.44:.23),n]],.025,0xead8ad);
     }
   }
   for(let j=-2;j<=2;j++){const t=j*span(a,f.axis,center)*.37;
     line(aX?[[center-.18,t-.19],[center+.12,t],[center-.18,t+.19]]:[[t-.19,center-.18],[t,center+.12],[t+.19,center-.18]],.034,0xeac48c);}
 }
 const mark=iceInk('水势 · 水边界',lines,.071);g.scene.addChild(mark.mesh);mark.mesh.visible=false;return mark;
}function iceSplinters(g:Play3DGame){
  const verts=[-.12,0,0,.09,.015,-.035,.06,.28,.01, -.12,0,0,.06,.28,.01,-.02,.04,.07, .09,.015,-.035,-.02,.04,.07,.06,.28,.01];
  const colors:number[]=[];for(let i=0;i<9;i++)colors.push(...linearWaterColor([0xb9eef5,0x64acc0,0xddf6f8][Math.floor(i/3)]));
  const geom=createGeometry3D({positions:verts,colors,normals:smoothNormals(verts,0.5)}),mat=createStandardMaterial3D({vertexColors:true,side:'double',roughness:.15,metallic:.08});
  const root=new Object3D();root.name='崩冰 · 翻起碎片';root.visible=false;g.scene.addChild(root);
  const fragments=Array.from({length:26},(_,i)=>{
    const mesh=new Mesh3D(geom,mat);root.addChild(mesh);
    const angle=i*2.399963,r=.85+Math.sqrt((i+.6)/26)*4.6;
    return {mesh,sx:Math.sin(angle)*r,sz:Math.cos(angle)*r,angle,delay:i%7,spread:.45+(i%5)*.12,size:.6+((i*7)%9)*.15};
  });
  function draw(frame:number,bx:number,bz:number,under:boolean,quiet:boolean){
    root.visible=under&&!quiet&&frame>6&&frame<74;if(!root.visible)return;
    for(const f of fragments){
      const u=clampWaveFraction((frame-7-f.delay)/52),lift=Math.sin(u*Math.PI);
      f.mesh.visible=u>0&&u<1;
      f.mesh.setPosition(bx+f.sx+Math.sin(f.angle)*u*f.spread,lift*(.36+f.size*.53),bz+f.sz+Math.cos(f.angle)*u*f.spread);
      f.mesh.setScale(f.size*(1-.25*u));f.mesh.setRotation(u*4+f.angle,f.angle+u*2,u*5);
    }
  }
  return {draw,dispose(){root.removeFromParent();geom.dispose();mat.dispose();}};
}

export function surgingWaters(game:Play3DGame,arena:Area){
  const crest=waveSkin(game,'换相 · 涌泉水壁',56),outer=waveSkin(game,'换相 · 扩散的浪脊',61),tide=waveSkin(game,'临岸实浪',42);
  const row=floodForBoss(arena.bossId),marks=row.zones.map((zone,index)=>footprint(game,arena,floodGeometry({bossId:arena.bossId,bossPhase:2,floodIndex:index,activeFloodZone:zone} as GameState)));
  const chips=iceSplinters(game);
  const drops=new ParticleEmitter3D({capacity:35,rate:0,lifetime:[.30,.75],speed:[.65,2.6],direction:[0,1,0],spread:1.5,
    gravity:[0,-6,0],drag:.5,startSize:.056,endSize:.009,startColor:0xb7e2df,endColor:0x64aebc,space:'world',seed:71});
  drops.name='篙衣 · 离水水珠';drops.visible=false;game.scene.addChild(drops);
  let last=-1;
  function draw(s:GameState,dt:number,quiet:boolean,title:boolean,bx=s.bossX,bz=s.bossZ){
    const under=!title&&s.bossStage==='submerged',f=under?lakeFrame(s):-1;
    chips.draw(f,bx,bz,under,quiet);
    crest.mesh.visible=outer.mesh.visible=false;
    if(under&&f>8&&f<94){
      const u=clampWaveFraction((f-8)/86),spin=quiet?0:u*.68,scale=quiet?.46:1;
      const first=Math.sin(Math.PI*clampWaveFraction((f-8)/50)),second=Math.sin(Math.PI*clampWaveFraction((f-48)/45));
      const power=Math.max(first*.98,second*.94);
      const radial=[-.63,-.31,-.04,.095,.69],height=[-.05,.30,1,.85,-.045];
      crest.update((t,j)=>{
        const a=t*Math.PI*2,rag=Math.sin(a*7+spin)*.11+Math.sin(a*11-spin*2)*.05;
        const lip=.97+.17*Math.sin(a*4-u*6)+.09*Math.cos(a*7+u*5)+.05*Math.sin(a*11-u*12);
        const r=.69+.52*first+.39*second+radial[j]+rag;
        return [bx+Math.cos(a)*r,-.21+power*height[j]*lip*scale,bz+Math.sin(a)*r];
      });
      crest.mat.opacity=.91*Math.min(1,power*4);
      // 第二道白浪从水坑出发穿过冰缝，沿圆周有不齐的波谷，方向与主水壁相反。
      const outward=.95+3.85*u;
      outer.update((t,j)=>{
        const a=t*Math.PI*2,wobble=.17*Math.sin(a*6+u*4)+.10*Math.cos(a*11-u*2);
        const r=outward+radial[j]*.82+wobble;
        const y=-.09+power*(.32+.12*Math.sin(a*8-u*6))*height[j]*scale;
        return [bx+Math.cos(a)*r,y,bz+Math.sin(a)*r];
      });
      outer.mat.opacity=.75*power;
    }
    if(under&&f>=58&&last<58){
      drops.reset();drops.setPosition(bx,.47,bz);drops.updateWorldMatrix();drops.burst(quiet?8:30);
    }
    last=f;drops.update(dt);drops.visible=drops.aliveCount>0;
    const active=!title&&!under&&s.floodStage!=='clear';
    tide.mesh.visible=false;marks.forEach(m=>m.mesh.visible=false);
    if(!active)return;
    const flood=floodGeometry(s),{side,inner,outer:rim}=flood,warning=s.floodStage==='warning',m=marks[Math.max(0,row.zones.indexOf(s.activeFloodZone))]??marks[0];
    const now=warning?clampWaveFraction((s.floodFrame+1)/row.warning):clampWaveFraction((s.floodFrame+1)/row.active);
    m.mesh.visible=true;m.material.opacity=1;
    const breadth=rim-inner,center=warning?rim-.18-.11*now:rim-.11-(breadth-.23)*now;
    const direction=[-.55,-.22,-.03,.08,.39],profile=[0,.33,1,.74,0];
    tide.update((u,j)=>{
      const t=u*2-1,delta=Math.sin(u*13+now*5)*.15;
      const ridge=direction[j]*(warning?.23:.59)+delta*.19;
      const wave=(warning?.14:.63)*(.86+.14*Math.sin(u*16-now*7))*(quiet?.69:1);
      let x=0,z=0,amplitude=wave;
      if(flood.shape==='ring'||flood.shape==='corners'){
        const radius=flood.shape==='ring'?flood.radius+flood.width*(.5-(warning?.13:now)):flood.radius*(warning?.98:.87-.68*now);
        const r=Math.max(.05,radius+ridge),angle=u*Math.PI*2;x=flood.x+Math.sin(angle)*r;z=flood.z+Math.cos(angle)*r;
        if(flood.shape==='corners'&&!warning)amplitude*=1+1.6*Math.sin(Math.PI*now);
      }else if(flood.shape==='edge'){
        const line=Math.max(inner,Math.min(rim-.012,center+ridge));x=side*line;z=t*span(arena,'x',line);amplitude*=Math.sqrt(Math.max(0,1-t*t));
      }else{
        const center=flood.axis==='x'?flood.x:flood.z,coord=center+flood.width*((warning?.36:.46-now*.92))+ridge;
        const along=t*span(arena,flood.axis,coord);x=flood.axis==='x'?coord:along;z=flood.axis==='x'?along:coord;
        amplitude*=.54+.46*Math.sqrt(Math.max(0,1-t*t));
      }
      return [x,.032+amplitude*profile[j],z];    });
    tide.mat.opacity=warning?.55:.95;
  }
  return {draw,onIce:[...marks.map(m=>m.mesh),tide.mesh,crest.mesh,outer.mesh],dispose(){
    crest.dispose();outer.dispose();tide.dispose();marks.forEach(m=>m.dispose());chips.dispose();
    drops.removeFromParent();drops.geometry.dispose();(Array.isArray(drops.material)?drops.material:[drops.material]).forEach((m:Material3D)=>m.dispose());
  }};
}
