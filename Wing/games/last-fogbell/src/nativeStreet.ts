import {createCharacterMotor3D,createNavMesh3D,createPhysicsWorld3D} from '@egret/3d';
import {content} from './data.ts';
import {free,setStreetQueries} from './sim/geometry.ts';
import type {Spot} from './state.ts';

/** 原生适配器在城区场景加载时装配。离场清除引用；Node 规则测试沿相同轮廓的纯几何路径运行。 */
export function connectStreetQueries(){
  const map=content.map,walls=map.walls,b=map.bounds;
  const world=createPhysicsWorld3D();
  world.createBody({type:'static',shape:{type:'plane'},layer:2});
  for(const w of walls)world.createBody({type:'static',shape:{type:'box',halfExtents:[w.w/2,2,w.d/2]},position:[w.x,2,w.z],layer:1});
  world.step(1/30);
  // 边线取自障碍膨胀后的四边。每个矩形格再剖成两个三角形，通道与墙角沿边精确焊接。
  const clearance=.48;
  const xs=Array.from(new Set([b.left+clearance,b.right-clearance,...walls.flatMap(w=>[w.x-w.w/2-clearance,w.x+w.w/2+clearance])])).sort((a,b)=>a-b);
  const zs=Array.from(new Set([b.top+clearance,b.bottom-clearance,...walls.flatMap(w=>[w.z-w.d/2-clearance,w.z+w.d/2+clearance])])).sort((a,b)=>a-b);
  const positions:number[]=[],indices:number[]=[];
  for(const z of zs)for(const x of xs)positions.push(x,0,z);
  for(let iz=0;iz<zs.length-1;iz++)for(let ix=0;ix<xs.length-1;ix++){
    const x=(xs[ix]+xs[ix+1])*.5,z=(zs[iz]+zs[iz+1])*.5;
    if(!free(x,z,clearance))continue;
    const tl=iz*xs.length+ix,bl=tl+xs.length;indices.push(tl,bl,tl+1,tl+1,bl,bl+1);
  }
  const nav=createNavMesh3D({positions,indices});
  const motors=new Map<number,ReturnType<typeof createCharacterMotor3D>>();
  function move(p:Spot,dx:number,dz:number,r:number){
    let motor=motors.get(r);
    if(!motor){
      motor=createCharacterMotor3D(world,{radius:r,height:1.7,stepHeight:0,skin:.001,mask:3});
      motors.set(r,motor);
    }
    // 规则已经积分出站、蹲和翻滚的位移，此处复用 motor 的胶囊做接触与滑墙，不再叠加第二次加速度。
    motor.teleport(p.x,.855,p.z);
    motor.controller.move(dx,-.012,dz);
    const position=motor.position;
    const nx=Math.max(b.left+r,Math.min(b.right-r,position[0])),nz=Math.max(b.top+r,Math.min(b.bottom-r,position[2]));
    if(!Number.isFinite(nx+nz))return false;
    p.x=nx;p.z=nz;return true;
  }
  function heading(a:Spot,b:Spot){
    const result=nav.findPath([a.x,0,a.z],[b.x,0,b.z],{snapDistance:1.15});
    if(!result?.complete)return;
    for(const [x,,z] of result.points){
      const d=Math.hypot(x-a.x,z-a.z);if(d>.085)return {x:(x-a.x)/d,z:(z-a.z)/d};
    }
  }
  function routeLength(a:Spot,b:Spot){
    const result=nav.findPath([a.x,0,a.z],[b.x,0,b.z],{snapDistance:1.15});
    if(!result?.complete)return Infinity;
    let x=a.x,z=a.z,length=0;
    for(const [nx,,nz] of result.points){
      length+=Math.hypot(nx-x,nz-z);x=nx;z=nz;
    }
    return length+Math.hypot(b.x-x,b.z-z);
  }
  setStreetQueries({move,heading,routeLength,ray:(a,ang,d)=>world.raycast([a.x,.9,a.z],[Math.sin(ang),0,Math.cos(ang)],d,1)?.distance??d});
  return ()=>setStreetQueries(null);
}
