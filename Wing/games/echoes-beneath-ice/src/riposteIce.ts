import { Object3D, ParticleEmitter3D, type Material3D, type Play3DGame } from '@egret/3d';
import type { RiposteCue } from './duelGuide.ts';
import type { GameState } from './state.ts';
import { direction } from './footwork.ts';
import { bow, clamp01, iceInk, type IcePoint, type IceStroke } from './lakeInk.ts';

const arcPoint=(x:number,z:number):IcePoint=>[x,z+.17];
const arc=bow(1.12,-1.25,1.25,46).map(([x,z])=>arcPoint(x,z)); // 1.12 × 2.50 弧度 = 2.80 m。
const curved=(radius:number,lo:number,hi:number)=>bow(radius,lo,hi,29).map(([x,z])=>arcPoint(x,z));
const crackPaths:IcePoint[][]=[
  [[0,0],[-.35,.23],[-.61,.17],[-.94,.54],[-1.28,.52],[-1.65,.85],[-2.09,.78],[-2.30,1.03],[-2.85,1.20]],
  [[0,0],[.13,.32],[.01,.64],[.29,.90],[.16,1.28],[.45,1.69],[.32,1.99],[.71,2.32],[.63,2.65]],
  [[0,0],[.32,-.085],[.60,.14],[.86,.08],[1.14,.37],[1.55,.29],[1.89,.62],[2.22,.49],[2.73,.70]],
];
function fractures(layer:'split'|'wall'|'lip'):IceStroke[]{
  const strokes:IceStroke[]=[];
  for(const [n,path] of crackPaths.entries()){
    const half=(u:number)=>.16*(1-u)**.63+.012;
    const pts=path.map(([x,z],i):IcePoint=>{
      const a=path[Math.max(0,i-1)],b=path[Math.min(path.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],length=Math.hypot(dx,dz)||1;
      const offset=layer==='lip'?half(i/(path.length-1)):layer==='wall'?half(i/(path.length-1))*.59:0;
      return [x-dz/length*offset,z+dx/length*offset];
    });
    const lineColor=layer==='lip'?0xebffed:layer==='wall'?0x61bdc9:0x0b1f2e;
    strokes.push({path:pts,color:lineColor,width:u=>half(u)*(layer==='lip'?.23:layer==='wall'?.39:1),begin:n*.053,end:.72+n*.13});
    for(const index of [3,6]){
      const [x,z]=pts[index],sign=n===1?-1:1;
      const branch:IcePoint[]=[[x,z],[x+sign*.09,z+.22],[x+sign*.33,z+.31],[x+sign*.27,z+.54],[x+sign*.51,z+.64]];
      strokes.push({path:branch,color:lineColor,width:u=>(.066*(1-u)+.008)*(layer==='lip'?.40:layer==='wall'?.7:1),begin:index===3?.32+n*.04:.65+n*.035,end:1});
    }
  }
  return strokes;
}

// 两道铜锋的间隔随缺口收窄；进入剑距时合成一枚穿心冰菱。深色底笔在雪地倒影上也能读出轮廓。
function stepEcho(game:Play3DGame){
  const ink=(path:IcePoint[],color:number,width:number):IceStroke[]=>[
    {path,color:0x0b2335,width:width+.042,joined:true},{path,color,width,joined:true}
  ];
  const chevron:IcePoint[]=[[-.64,-.19],[0,.16],[.64,-.19]];
  const wake=iceInk('踏声 · 后锋',ink(chevron,0xffb658,.053),.096);
  const point=iceInk('踏声 · 引步',[
    ...ink(chevron,0xffdc87,.075),
    {path:[[-.39,-.042],[0,.17],[.39,-.042]],width:.027,color:0xfffae4,joined:true}
  ],.097);
  const seal=iceInk('踏声 · 合刃',[
    ...ink([[-.74,0],[0,.4],[.74,0],[0,-.4],[-.74,0]],0x60f6ee,.066),
    ...ink([[0,-.52],[0,.56]],0xf4ffe9,.054),
    {path:[[-.29,0],[0,.14],[.29,0],[0,-.14],[-.29,0]],color:0xf4ffe9,width:.054,joined:true}
  ],.099);
  const marks=[wake,point,seal];
  for(const mark of marks){
    mark.mesh.renderOrder=7;mark.mesh.visible=false;game.scene.addChild(mark.mesh);
  }
  let age=0,previous:RiposteCue['kind']|undefined;
  function draw(s:GameState,cue:RiposteCue|undefined,dt:number,quiet:boolean){
    age=previous===cue?.kind?age+dt:0;
    previous=cue?.kind;
    wake.mesh.visible=point.mesh.visible=cue?.kind==='step';
    seal.mesh.visible=cue?.kind==='ready';
    if(!cue||cue.kind==='rest')return;
    const a=direction(s),yaw=Math.atan2(a.x,a.z),middle=a.distance*.5;
    function place(mark:typeof point,along:number,scale:number){
      mark.mesh.setPosition(s.heroX+a.x*along,0,s.heroZ+a.z*along);
      mark.mesh.setRotation(0,yaw,0);
      mark.mesh.setScale(scale,1,scale);
    }
    if(cue.kind==='ready'){
      const strike=quiet?0:1-clamp01(age/.17);
      place(seal,middle,Math.min(1,middle/.7)*(1+.22*strike*strike));
    }else{
      // 两锋始终朝着世界中的对手，镜头转动不改落点。末段短促地踏向前锋。
      const spread=Math.min(middle*.55,.2+cue.gap*.5);
      const step=quiet?0:Math.sin(Math.PI*clamp01(age/.32));
      place(wake,middle-spread+.13*step,.81);
      place(point,middle+spread,1);
    }
  }
  return {marks,draw};
}

export function riposteIce(game:Play3DGame,slowTime:number){
  const echo=stepEcho(game);
  const arcShine=iceInk('弹反 · 冰上留弧',[
    {path:arc,color:0x16788c,width:u=>.127*Math.sin(Math.PI*u)**.65+.004},
    {path:arc,color:0x5fe9ee,width:u=>.061*Math.sin(Math.PI*u)**.75+.003},
    {path:arc,color:0xe3ffef,width:u=>.026*Math.sin(Math.PI*u)**.7+.002},
    {path:curved(1.25,-1.01,1.14),color:0x6fcfd2,width:u=>.016*Math.sin(u*Math.PI)+.003,begin:.18},
    {path:curved(1.03,-.94,.45),color:0xa3f8ea,width:.009,begin:.13,end:.85}
  ],.085,true);
  const nib=iceInk('弹反 · 冰上行锋',[
    {path:[[-.11,0],[0,0],[.11,0]],width:u=>.004+.035*Math.sin(u*Math.PI),color:0xffffda},
    {path:[[0,-.071],[0,0],[0,.071]],width:u=>.003+.019*Math.sin(u*Math.PI),color:0xb5ffed}
  ],.087,true);
  arcShine.mesh.addChild(nib.mesh);
  const darkCracks=iceInk('弹反 · 脚底三岔',fractures('split'),.059);
  const walls=iceInk('弹反 · 露出蓝冰断面',fractures('wall'),.067);
  const rims=iceInk('弹反 · 裂纹水光',fractures('lip'),.074);
  darkCracks.mesh.renderOrder=3;walls.mesh.renderOrder=4;rims.mesh.renderOrder=5;arcShine.mesh.renderOrder=6;
  const traces=[darkCracks,walls,rims,arcShine];
  const onIce=[...traces,...echo.marks];
  for(const item of traces){item.mesh.visible=false;game.scene.addChild(item.mesh);}
  // 在世界空间发出铜星，角色退开后星点仍从原接触点散开。停格仅减慢粒子的物理时间。
  const sparks=new ParticleEmitter3D({capacity:24,rate:0,lifetime:[.32,.68],speed:[1.15,4.8],direction:[0,1,0],spread:1.6,
    gravity:[0,-5,0],drag:1.25,startSize:.052,endSize:.008,startColor:0xffe5a6,endColor:0xf08637,startOpacity:1,endOpacity:0,
    space:'world',blending:'additive',seed:143});
  sparks.name='弹反 · 二十四铜星';game.scene.addChild(sparks);sparks.visible=false;
  const star=iceInk('弹反 · 刃尖铜光',Array.from({length:11},(_,i)=>{
    const a=i*2.39996,span=[.57,.29,.41,.24,.70][i%5];
    const c=Math.cos(a),s=Math.sin(a);
    return {path:[[.025*c,.025*s],[span*.47*c,span*.47*s],[span*c,span*s]] as IcePoint[],
      width:(u:number)=>(1-u)*(.024+(i%3)*.008)+.003,color:i%3===0?0xfff4b9:0xffb552};
  }),0,true);
  const copperStar=new Object3D();copperStar.name='弹反 · 刃碰星芒';copperStar.visible=false;
  copperStar.addChild(star.mesh);star.mesh.setRotation(-Math.PI/2,0,0);game.scene.addChild(copperStar);
  const fire=game.lamp(0xffbe6a,{x:0,y:1.22,z:0},{intensity:0,range:4.2});
  const fractureTime=1.65;
  let age=2,quiet=false;
  function clear(){
    age=fractureTime;sparks.reset();sparks.visible=copperStar.visible=fire.visible=false;
    for(const item of onIce)item.mesh.visible=false;
  }
  function start(hx:number,hz:number,yaw:number,bx:number,bz:number,reduced:boolean,contact?:readonly [number,number,number]){
    age=0;quiet=reduced;
    const dx=bx-hx,dz=bz-hz,dist=Math.hypot(dx,dz)||1;
    // 由握剑侧往敌人方向取实际可及的接触点，远程弹反也落在剑手自己的刃前。
    const reach=Math.min(.86,dist*.48);
    const [sx,sy,sz]=contact??[hx+dx/dist*reach,1.25,hz+dz/dist*reach];
    sparks.reset();sparks.setPosition(sx,sy,sz);sparks.updateWorldMatrix();sparks.visible=!quiet;
    if(!quiet)sparks.burst(24);
    copperStar.setPosition(sx,sy,sz);copperStar.visible=!quiet;
    fire.x=sx;fire.y=sy;fire.z=sz;fire.visible=!quiet;fire.intensity=2.8;
    for(const item of traces){
      item.mesh.setPosition(hx,0,hz);item.mesh.setRotation(0,yaw,0);item.mesh.visible=true;
      item.material.opacity=1;item.reveal(quiet?1:.29);
    }
  }
  function update(dt:number,bearing:number,reduced:boolean,state:GameState,cue?:RiposteCue){
    // 引步跟随规则窗口；读档或重放可从留弧演出之后的任意一帧进入。
    echo.draw(state,cue,dt,reduced);
    if(age>=fractureTime&&!sparks.visible)return;
    if(reduced&&!quiet)sparks.reset();
    quiet=reduced;
    age+=dt;
    // 视觉时钟独立于 0.06× 的规则时钟：先看笔锋推进，再留下三道有暗槽和亮边的裂缝。
    const painting=clamp01(age/slowTime),edge=quiet?1:.26+.74*painting;
    arcShine.reveal(edge);
    nib.mesh.visible=!quiet&&painting<1;
    if(nib.mesh.visible){
      const index=edge*(arc.length-1),a=arc[Math.floor(index)],b=arc[Math.ceil(index)],u=index%1;
      nib.mesh.setPosition(a[0]+(b[0]-a[0])*u,0,a[1]+(b[1]-a[1])*u);
    }
    const opening=quiet?1:clamp01(.24+.76*age/.50);
    for(const fracture of [darkCracks,walls,rims])fracture.reveal(opening);
    const arcFade=1-clamp01((age-slowTime-.05)/.32),crackFade=1-clamp01((age-fractureTime*.76)/(fractureTime*.24));
    arcShine.material.opacity=arcFade*(quiet?.62:.97);arcShine.mesh.visible=arcFade>0;
    darkCracks.material.opacity=crackFade;walls.material.opacity=.98*crackFade;rims.material.opacity=(quiet?.68:1)*crackFade;
    darkCracks.mesh.visible=walls.mesh.visible=rims.mesh.visible=age<fractureTime;
    copperStar.visible=!quiet&&age<.26;
    if(copperStar.visible){
      copperStar.setRotation(0,bearing,0);
      copperStar.setScale(.62+.53*clamp01(age/.11));
      star.material.opacity=1-clamp01((age-.065)/.195);
    }
    sparks.update(dt*(age<slowTime?.40:1));sparks.visible=sparks.aliveCount>0;
    fire.intensity=quiet?0:2.8*(1-clamp01(age/.25));fire.visible=fire.intensity>.01;
  }
  return {start,update,clear,onIce:onIce.map(t=>t.mesh),get holding(){return age<slowTime;},dispose(){
    nib.dispose();onIce.forEach(t=>t.dispose());star.dispose();copperStar.removeFromParent();sparks.removeFromParent();sparks.geometry.dispose();
    const materials:Material3D[]=Array.isArray(sparks.material)?sparks.material:[sparks.material];materials.forEach(m=>m.dispose());game.remove(fire);
  }};
}
