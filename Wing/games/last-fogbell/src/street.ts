import {feel} from './sim/catalog.ts';
import {createPlaneGeometry3D,Mesh3D,Object3D,Raycaster3D,Texture3D,loadTexture3D,createGeometry3D,createDecal3D,createPhysicsWorld3D,createPointLight3D,createRagdoll3D,createRingGeometry3D,createUnlitMaterial3D} from '@egret/3d';
import type {Play3DGame,PlayThing3D,Material3D,Ragdoll3D} from '@egret/3d';
import type {WingContext} from '@egret/wing/runtime';
import {worldLook,type ModelKind} from './kit/model3d.ts';
import {streetFraming} from './sim/framing.ts';
import {salvageMotion} from './sim/presentation.ts';
import {demoWatchGate} from './autoplay.ts';
import {fogSight} from './sim/fogSight.ts';
import {visible} from './sim/geometry.ts';
import {strikeOutline} from './sim/strikes.ts';
import {bellSeconds,boardSeconds,introDrawer,timetable} from './sim/ferries.ts';
import {content,enemyKind} from './data.ts';
import {state,type SimEvent} from './state.ts';
import {routeRail,shiftFlags,keyGate,oilBarge,tideGauge,saltYard,deck,stoneQuay,quayWall,spool,drawer,locker,strongbox,bundle,remains,weighHouse,ticketHouse,berthHouse,ferry,clockHammer,lampPost,markings,dialPlate,pinGun,dockCrane} from './models.ts';
import {makeFoldlamp} from './rainGear.ts';
import {makeWatch,warningLift,type WatchPose} from './patrolArt.ts';
import {bellSpire} from './bellSpire.ts';
import {dockWeather,poolGeometry,freeDistance} from './dockfx.ts';
import {softLights} from './softLight.ts';
import {connectStreetQueries} from './nativeStreet.ts';
import {createStreetAudio} from './sound.ts';

import {foundryPaving,foundryHouses,motherWeight,reedGun,dialGun,marketPaving,marketHouses} from './marketModels.ts';

const degrees=180/Math.PI;
function imprint(boot:boolean){
  const n=32,data=new Uint8Array(n*n*4);
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
    const x=(i+.5)/n*2-1,y=(j+.5)/n*2-1,k=(j*n+i)*4,dist=Math.hypot(x,y);
    const alpha=boot?(x*x*1.55+y*y*.98<.83 && (y<-.31 || y>-.13 && (Math.floor((y+Math.abs(x)*.52)*16)%4!==0))?.78:0):Math.max(0,1-dist)*(.62+.38*Math.sin(Math.atan2(y,x)*5+dist*13));
    data[k]=data[k+1]=data[k+2]=255;data[k+3]=Math.round(alpha*255);
  }
  return new Texture3D({width:n,height:n,data});
}

/** 场景只读规则状态。实例位置与障碍来自同一张城区表；成败和物品交割由规则步确定。 */
export function createStreet(game:Play3DGame,wing:WingContext<Play3DGame>,title=false,frontPose?:{x:number;z:number;angle:number}){
  const things:PlayThing3D[]=[],extra:Object3D[]=[],materials:Material3D[]=[];
  const structures:{body:PlayThing3D;x:number;z:number;ground:boolean;half?:number}[]=[];
  function opts(model:ModelKind,x:number,z:number,y=0){
    const [width,height,depth]=model.size;return {width,height,depth,fallback:()=>model.add(game,{x,y,z})};
  }
  function place(body:PlayThing3D,x:number,z:number,y=0){things.push(body);body.x=x;body.z=z;body.y=y;return body;}
  function own<T extends Object3D>(node:T){
    // What is added here is light or a mark on the deck. A mesh casts a shadow unless told not to, and light has none.
    if(node instanceof Mesh3D)node.castShadow=node.receiveShadow=false;
    extra.push(node);game.scene.addChild(node);return node;
  }
  const floor=.022;
  // A window narrower than the design keeps the width of the street in view; a wider one shows more of it on both sides.
  game.camera.keepWidthBelow=960/540;
  const lights=softLights(game);
  const map=title?content.maps[0]:content.map,quay=map.id==='quay';
  game.follow();game.look({
    background:0x324b70,sky:0xc3ddff,ground:0x465781,light:title?.87:.83,
    sun:0xffe6bc,sunIntensity:title?1.22:1.14,sunFrom:[-11,8,6],fog:title?.021:.036
  });
  const post=game.app.renderer.postProcess;
  const low=game.app.quality==='low';
  Object.assign(post,{enabled:true,bloom:true,bloomLevels:low?2:3,ssao:!low,ssaoRadius:.56,fxaa:true});
  worldLook(game,{exposure:title?1.14:1.18,bloom:.10,occlusion:low?0:.26,vignette:.09,contrast:1.13,saturation:.98});
  const sea=game.ground(520,0x112541,-.9);things.push(sea);
  // 近港沿用八米细甲板，远街以大块石岸打底，两环用连续的黄铜轨线标出。
  const paving=map.id==='foundry'?foundryPaving:quay?stoneQuay:marketPaving;
  const inspectionRoute=map.patrols.find(p=>p.kind==='warden')?.route??[];
  const stops=[map.spawn,...map.crates,...inspectionRoute,...timetable(map.id)];
  for(let z=map.bounds.top;z<map.bounds.bottom;z+=32){
    for(let x=map.bounds.left;x<map.bounds.right;x+=32){
      const nearWorksite=stops.some(p=>Math.abs(p.x-x-16)<24 && Math.abs(p.z-z-16)<24);
      const size=quay?32:nearWorksite?8:16;
      for(let dz=size/2;dz<32;dz+=size)for(let dx=size/2;dx<32;dx+=size){
        const cx=x+dx,cz=z+dz;
        const tile=place(wing.slot3d(map.model,opts(paving,cx,cz)),cx,cz,quay?-.26:-.18);
        tile.scaleX=tile.scaleZ=size/8;
        structures.push({body:tile,x:cx,z:cz,ground:true,half:size/2});
      }
    }
  }
  if(quay)for(let z=-36;z<21;z+=8)for(let x=-28;x<37;x+=8){
    const model=Math.abs(x)<=5||z>=-6&&z<=0?deck:stoneQuay;
    const tile=place(wing.slot3d('ground-quay',opts(model,x,z)),x,z,-.20);
    if(((x+28+z+36)/8)%2===1)tile.rotationY=180;
    structures.unshift({body:tile,x,z,ground:true});
  }
  for(const loop of map.streets)for(let i=1;i<loop.length;i++){
    const a=loop[i-1],b=loop[i],dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);
    const x=(a.x+b.x)/2,z=(a.z+b.z)/2;
    const rail=place(wing.slot3d('quay-route-rail',opts(routeRail,x,z)),x,z,.018);
    rail.scaleZ=length;rail.rotationY=Math.atan2(dx,dz)*degrees;
  }
  let clockX=2,clockZ=-29,clockScale=1;
  for(const w of map.walls){
    let body:PlayThing3D;
    if(w.kind==='tower'){
      body=wing.slot3d('city-belltower',opts(bellSpire,w.x,w.z));
      clockX=w.x;clockZ=w.z;clockScale=w.w/3.36;
      body.scale=clockScale;
      body.scaleY=clockScale*1.22;
    }else if(map.id==='foundry' && foundryHouses[w.kind]){
      body=wing.slot3d('landmark-'+w.kind,opts(foundryHouses[w.kind],w.x,w.z));
      body.scaleX=w.w/6;body.scaleZ=w.d/3.8;body.scaleY=1.6;
    }else if(marketHouses[w.kind]){
      body=wing.slot3d('landmark-'+w.kind,opts(marketHouses[w.kind],w.x,w.z));
      body.scaleX=w.w/6;body.scaleZ=w.d/3.8;
    }else if(w.kind==='shed'){
      body=wing.slot3d('landmark-yard',opts(saltYard,w.x,w.z));
      body.scaleX=w.w/6;body.scaleZ=w.d/4;body.scaleY=1.45;
    }else if(w.kind==='gauge'){
      body=wing.slot3d('landmark-gaugebridge',opts(tideGauge,w.x,w.z));
      body.scaleX=w.w/2.8;body.scaleZ=w.d/3;
    }else if(w.kind==='spool'){
      body=wing.slot3d('cover-spool',opts(spool,w.x,w.z));
      body.scale=Math.min(w.w,w.d)/1.61;
    }else if(w.kind==='wall'){
      body=wing.slot3d('wall-segment',opts(quayWall,w.x,w.z));
      body.scaleX=w.w/3;body.scaleZ=w.d/1.05;
    }else if(w.kind==='ticket'||w.kind==='berth'){
      const model=w.kind==='ticket'?ticketHouse:berthHouse;
      body=wing.slot3d('landmark-'+w.kind,opts(model,w.x,w.z));
      body.scaleX=w.w/4.10;body.scaleZ=w.d/2.85;body.scaleY=1.22;
    }else{
      body=wing.slot3d('landmark-scale',opts(weighHouse,w.x,w.z));
      body.scaleX=w.w/4.10;body.scaleZ=w.d/2.85;body.scaleY=w.kind==='ticket'?1.36:1.15;
    }
    wing.tag(body,{id:map.id+'-'+w.id,kind:w.kind});
    place(body,w.x,w.z,floor);structures.push({body,x:w.x,z:w.z,ground:false});
  }
  const hammer=place(wing.slot3d('clock-hammer',opts(clockHammer,clockX,clockZ)),clockX+.70*clockScale,clockZ+.72*clockScale,4.59*clockScale*1.22);
  hammer.scale=clockScale;
  // 远景排在各自边界外，同类建筑共用网格，炉烟道和廊市连续檐线在暗雾里仍能分辨。
  const edge=map.bounds;
  for(const [u,v,s] of [[-.08,.22,1.8],[-.10,.56,2.1],[.17,-.10,2.5],[.58,-.11,1.9],[1.08,.24,2.05],[-.09,.81,1.8]]){
    const x=edge.left+u*(edge.right-edge.left),z=edge.top+v*(edge.bottom-edge.top);
    const background=quay?wing.slot3d('landmark-scale',opts(weighHouse,x,z))
      :map.id==='arcade'?wing.slot3d('landmark-cloth',opts(marketHouses.cloth,x,z))
      :wing.slot3d('landmark-coal',opts(foundryHouses.coal,x,z));
    const house=place(background,x,z,-.5);
    house.scaleX=s*1.5;house.scaleY=s;house.scaleZ=s*1.3;
  }
  const lamps:[number,number,number][]=!quay?[...map.crates.filter(c=>c.kind==='locker').map(c=>[c.x+1.1,c.z+.9,0] as [number,number,number]),...timetable(map.id).map(e=>[e.x-2.6,e.z+.5,180] as [number,number,number])]:map.lamps as [number,number,number][];
  // 炉庭的检钟工位把校准盘和侧灯留在固定的地脚上。
  if(inspectionRoute.length){
    const [first,next=first]=inspectionRoute;
    const anchor={x:(first.x+next.x)/2-1,z:(first.z+next.z)/2+1};
    place(wing.slot3d('quay-marking',opts(dialPlate,anchor.x,anchor.z)),anchor.x,anchor.z,floor);
    lamps.push([anchor.x-3.1,anchor.z+1.8,30]);
  }
  const spotGeo=poolGeometry();
  function pool(x:number,z:number,r:number,col:number,alpha:number,y=.041){
    const mat=createUnlitMaterial3D({color:col,vertexColors:true,side:'double',depthWrite:false,blending:'additive',opacity:alpha,fog:false});
    materials.push(mat);const node=own(new Mesh3D(spotGeo,mat));node.setScale(r,1,r);node.setPosition(x,y,z);node.renderOrder=1;return node;
  }
  // The lit glass hangs from the swan neck, on the side the post is turned to.
  const glasses=lamps.map(([x,z,turn])=>{
    const lamp=place(wing.slot3d('quay-lamppost',opts(lampPost,x,z)),x,z);lamp.rotationY=turn;
    return {x:x+.73*Math.cos(turn/degrees),y:3.1,z:z-.73*Math.sin(turn/degrees)};
  });
  for(const [x,z] of [lamps[0],lamps[1],lamps[4]]){
    // 街头灯留一圈低亮度灯脚；出勤时把暖色高光留给折灯与登舱信号。
    if(!title && x===lamps[0][0] && z===lamps[0][1])continue;
    const light=own(createPointLight3D({color:0xffbf70,intensity:title?13:3,range:title?7:4}));
    light.setPosition(x+.6,2.88,z);
  }
  // 首个巡逻岗的桁架吊车锚在缆盘基座，勾索朝向路口。远岸的高低吊臂围出钟楼轮廓。
  if(quay)for(const [x,z,y,s,rot] of [[7,-6,.52,1.21,-18],[-7.25,1.4,2.3,.92,187],[152,-89,2.4,2.5,-18],[91,-64,1.25,1.55,183]]){
    const crane=place(wing.slot3d('landmark-crane',opts(dockCrane,x,z)),x,z,y);
    crane.scale=s;crane.rotationY=rot;
  }
  if(quay){
  const lampScale=place(wing.slot3d('quay-marking',opts(markings,-3.8,3.4)),-3.8,3.4,floor);
  lampScale.rotationY=-5;
  for(const [x,z] of [[1,9],[8,-18],[-13,-8],[-2,-17.5],[21,-6]]){
    const dial=place(wing.slot3d('quay-marking',opts(dialPlate,x,z)),x,z,floor);
    dial.rotationY=x*8;
  }
  for(const [x,z] of [[.4,-8.2],[14.2,4.1],[-18,-15]]){
    place(wing.slot3d('quay-marking',opts(markings,x,z)),x,z,floor);
  }
  }
  // 替换资产仍由原槽位选择。只有代码分支创建关节，避免重复挂载。
  let rain:ReturnType<typeof makeFoldlamp>|undefined;
  const salvage=title?undefined:salvageMotion();
  const player=place(wing.slot3d(content.salvager.model,{
    width:1.16,height:1.85,depth:1.43,
    fallback:()=>{
      rain=makeFoldlamp();
      return game.add(rain.node,{x:map.spawn.x,y:0,z:map.spawn.z});
    }
  }),0,6);
  const gunType=title?content.weapons[0]:content.weapon;
  const gun=place(wing.slot3d(gunType.model,opts(gunType.model==='gun-reed'?reedGun:gunType.model==='gun-dial'?dialGun:pinGun,0,6)),0,6);
  const playerPool=pool(0,6,1.15,0xffc87c,.22);
  const ringGeo=createRingGeometry3D({innerRadius:.93,outerRadius:1,thetaSegments:48});
  function groundRing(x:number,z:number,size:number,color:number,opacity:number,y=.071){
    const mat=createUnlitMaterial3D({color,side:'double',depthWrite:false,blending:'additive',opacity});
    materials.push(mat);const node=own(new Mesh3D(ringGeo,mat));node.setPosition(x,y,z);node.setRotation(-Math.PI/2,0,0);node.setScale(size);return node;
  }
  const heroRing=groundRing(0,6,.57,0x8edfff,.76);
  // Guide only the first search. Keep the floor clear when a player chooses a different route.
  const route=Array.from({length:4},()=>groundRing(0,0,.09,0x83eeff,.86,.084));
  // One set of ten brass dial marks follows the single ferry called by the tower.
  const tickGeo=createRingGeometry3D({innerRadius:1.03,outerRadius:1.13,thetaLength:Math.PI*.147,thetaSegments:6});
  const tickInk=createUnlitMaterial3D({color:0xffcc79,side:'double',blending:'additive',depthWrite:false});
  materials.push(tickInk);
  const dialTicks=Array.from({length:bellSeconds()},(_,i)=>{
    const mark=own(new Mesh3D(tickGeo,tickInk));
    mark.setRotation(-Math.PI/2,0,Math.PI/2-i*2*Math.PI/bellSeconds());
    return mark;
  });
  // 开口的薄光幕从脚边向上渐隐。两道亮边勾出舱口，中央留透，能从光柱里看见追兵。
  const shaftPositions:number[]=[],shaftColors:number[]=[],shaftIndices:number[]=[];
  for(let row=0;row<4;row++)for(let i=0;i<=48;i++){
    const a=i*Math.PI/24,y=[0,.16,2.9,5.5][row];
    const rim=Math.pow(Math.abs(Math.sin(a)),10),level=[.83,.58,.30,0][row]*(.10+.90*rim);
    shaftPositions.push(Math.sin(a),y,Math.cos(a));shaftColors.push(level*.37,level,level*.79);
    if(row&&i){const k=row*49+i;shaftIndices.push(k-50,k-1,k,k-50,k,k-49);}
  }
  const shaftGeo=createGeometry3D({positions:shaftPositions,colors:shaftColors,indices:shaftIndices});
  const boardingLight=own(createPointLight3D({color:0xb9f7d8,intensity:13,range:22}));
  boardingLight.visible=false;
  const gates=timetable(map.id).map(exit=>{
    const body=place(exit.fee==='key'?wing.slot3d('ferry-key',opts(keyGate,exit.x,exit.z)):exit.fee==='cell'?wing.slot3d('ferry-barge',opts(oilBarge,exit.x,exit.z)):wing.slot3d('ferry-hoist',opts(ferry,exit.x,exit.z)),exit.x,exit.z);
    const flag=shiftFlags[(exit.shift-1)%shiftFlags.length],postX=exit.x-2.1,postZ=exit.z+.55;
    place(wing.slot3d('shift-flag-'+exit.shift,opts(flag,postX,postZ)),postX,postZ);
    const pad=pool(exit.x,exit.z,exit.radius,0x89dfcc,.34,.342);
    const rim=groundRing(exit.x,exit.z,exit.radius,0xa2f6db,.30,.34);
    const columnInk=createUnlitMaterial3D({vertexColors:true,blending:'additive',side:'double',depthWrite:false,fog:false});
    materials.push(columnInk);
    const column=own(new Mesh3D(shaftGeo,columnInk));column.setPosition(exit.x,.34,exit.z);column.visible=false;column.renderOrder=3;
    return {body,pad,rim,column,columnInk,exit};
  });
  // A single reusable line runs from the harness to the active ferry's
  // drum. The ferrule rides up the line as the real remaining length falls.
  const tow=title?undefined:{
    line:place(game.box(.078,.078,1,0xffbe62),0,0),
    ferrule:place(game.box(.13,.13,.24,0xfff1c4),0,0),
    wakes:[-1,1].map(side=>({side,trail:place(game.box(.055,.018,1,0x99efff),0,0)}))
  };
  if(tow){
    tow.line.glow=.68;tow.ferrule.glow=1.2;
    for(const {trail} of tow.wakes){trail.glow=.4;trail.opacity=.64;}
  }
  const crateBodies=new Map<string,PlayThing3D>(),guardBodies=new Map<string,PlayThing3D>();
  const fixedCrates=title?map.crates:state.crates.filter(c=>!c.carrierId && c.kind!=='fallen' && c.kind!=='groundBundle');
  for(const c of fixedCrates){
    const b=c.kind==='strongbox'?wing.slot3d('prop-strongbox',opts(strongbox,c.x,c.z)):c.kind==='locker'?wing.slot3d('prop-locker',opts(locker,c.x,c.z)):c.kind==='husk'?wing.slot3d('prop-husk',opts(remains,c.x,c.z)):wing.slot3d('prop-drawer',opts(drawer,c.x,c.z));
    crateBodies.set(c.id,place(b,c.x,c.z));
  }
  const cargoOutline=createRingGeometry3D({innerRadius:.94,outerRadius:1,thetaSegments:4});
  const cargoInk=createUnlitMaterial3D({color:0xffbe61,side:'double',depthWrite:false,opacity:.9});
  materials.push(cargoInk);
  const marker=own(new Mesh3D(cargoOutline,cargoInk));marker.setRotation(-Math.PI/2,0,0);
  const weightBody=!title && map.id==='foundry'?place(wing.slot3d('prop-heart',opts(motherWeight,0,0)),0,0):undefined;
  const drawerPool=pool(2,2,1.15,0xffb45b,.40);
  const alarmGeo=createGeometry3D({
    positions:[-.48,0,-.25, .48,0,-.25, .64,0,0, .48,0,.25, -.48,0,.25, -.64,0,0],
    indices:[0,1,2,0,2,3,0,3,4,0,4,5]
  });
  const alarmInk=createUnlitMaterial3D({color:0xff6054,side:'double',fog:false});
  const alarmCores=new Map<string,Mesh3D[]>();
  materials.push(alarmInk);
  const eyePairs=new Map<string,[Mesh3D,Mesh3D]>();
  const stares:{x:number;y:number;z:number;width:number;strength:number}[]=[];
  const guards=title?map.patrols.map(g=>({id:g.id,kind:g.kind,...g.route[0]})):state.guards;
  const watchPoses=new Map<string,WatchPose>();
  const sectors=new Map<string,Mesh3D>();
  const skins=new Map<string,Map<Material3D,Material3D>>();
  function showGuard(id:string,actor:PlayThing3D,opacity:number){
    actor.visible=opacity>.02;
    if(!actor.visible)return;
    for(const [base,skin] of skins.get(id)??[]){
      const alpha=base.opacity*opacity;
      if(Math.abs(skin.opacity-alpha)<.008 && (opacity<1 || skin.alphaMode===base.alphaMode))continue;
      skin.opacity=alpha;skin.alphaMode=opacity<1?'blend':base.alphaMode;
      skin.depthWrite=opacity>=1 && base.depthWrite;skin.touch();
    }
  }
  const sectorInk=createUnlitMaterial3D({color:0xffad68,opacity:.57,side:'double',depthWrite:false,blending:'additive'});
  materials.push(sectorInk);
  function clearSector(id:string){
    const mesh=sectors.get(id);if(!mesh)return;
    mesh.removeFromParent();mesh.geometry.dispose();sectors.delete(id);
  }
  const tellLines=new Map<string,PlayThing3D>();
  for(const guard of guards){
    const slot=enemyKind(guard.kind).model;
    const actor=place(wing.slot3d(slot,{
      width:1.26,height:enemyKind(guard.kind).eyeHeight+.42,depth:1.17,
      fallback:()=>{
        const rig=makeWatch(slot.slice(6));
        watchPoses.set(guard.id,rig.pose);
        return game.add(rig.node,{x:guard.x,y:0,z:guard.z});
      }
    }),guard.x,guard.z);
    guardBodies.set(guard.id,actor);
    // Meshes remain shared. Each guard's fog fade owns its material instances.
    const skin=new Map<Material3D,Material3D>();skins.set(guard.id,skin);
    function ownSkin(base:Material3D){
      let copy=skin.get(base);
      if(!copy){copy=base.clone();skin.set(base,copy);materials.push(copy);}
      return copy;
    }
    actor.node.traverse(node=>{
      if(node instanceof Mesh3D)node.material=Array.isArray(node.material)?node.material.map(ownSkin):ownSkin(node.material);
    });
    if(enemyKind(guard.kind).aimWidth){
      const line=game.box(.038,.026,1,0xff9962);line.glow=1.5;line.visible=false;
      things.push(line);tellLines.set(guard.id,line);
    }
    const cores=[0,1].map(()=>{const core=own(new Mesh3D(alarmGeo,alarmInk));core.visible=false;core.renderOrder=2;return core;});
    alarmCores.set(guard.id,cores);
    const color=0xff6552;
    eyePairs.set(guard.id,[pool(guard.x,guard.z,.1,color,.90),pool(guard.x,guard.z,.1,color,.90)]);
  }
  const weather=dockWeather(game,map.walls,content.salvager.lightRange,content.salvager.lightAngle,feel('fogDensity'),feel('lampIntensity'),title);
  const audio=createStreetAudio(game,wing);
  const disconnectQueries=title?undefined:connectStreetQueries();
  const ray=new Raycaster3D();
  const textures=[imprint(true),imprint(false)];
  const inks=textures.map((tex,i)=>createUnlitMaterial3D({map:tex,color:i?0x342c26:0xb3bcb0,opacity:i?.86:.34,alphaMode:'blend',depthWrite:false,side:'double'}));
  // The painted far quay stays behind the real crane, tower and moving light.
  // A late decode belongs to this visit only, just like the street decals.
  const horizon=title ? createPlaneGeometry3D({width:236,height:132.75}) : null;
  if(horizon){
    const sky=wing.asset('bg-front')??new URL('../assets/bg-front.jpg',import.meta.url).href;
    void loadTexture3D(sky).then(map=>{
      if(dead){map.dispose();return;}
      textures.push(map);
      const night=createUnlitMaterial3D({map,color:0xf0f5ff,opacity:.76,alphaMode:'blend',depthWrite:false,fog:false,side:'double'});
      materials.push(night);
      const backdrop=own(new Mesh3D(horizon,night));
      backdrop.setPosition(10,-3,-66);
      backdrop.pickable=backdrop.castShadow=backdrop.receiveShadow=false;
    }).catch(()=>{ /* Keep the storm-blue sky on a failed custom image. */ });
  }
  const stamps=[
    wing.asset('decal-step')??new URL('../assets/decal-step.png',import.meta.url).href,
    wing.asset('decal-hole')??new URL('../assets/decal-hole.png',import.meta.url).href
  ];
  // 图槽异步到达前使用同一纹样的轻量材质；离开城区的晚到纹理直接回收。
  stamps.forEach((url,i)=>{void loadTexture3D(url).then(tex=>{
    if(dead){tex.dispose();return;}
    textures[i].dispose();textures[i]=tex;inks[i].map=tex;inks[i].touch();
  }).catch(()=>{});});
  const decals:{node:Mesh3D;boot:boolean}[]=[];
  let foot=0;
  function decal(mesh:Mesh3D,p:readonly number[],n:readonly number[],boot:boolean,rot:number){
    const d=createDecal3D(mesh,inks[boot?0:1],{position:p,normal:n,width:boot?.18:.23,height:boot?.34:.23,depth:.36,rotation:rot,offset:.009});
    if(!d)return;
    // 引擎按命中网格的局部空间剪裁贴花；网格保留在原父节点下面，伸缩的墙也能正确贴合。
    if(!d.parent)mesh.addChild(d);
    decals.push({node:d,boot});
    if(decals.filter(e=>e.boot===boot).length>(boot?72:48)){
      const i=decals.findIndex(e=>e.boot===boot);const old=decals.splice(i,1)[0].node;old.removeFromParent();old.geometry.dispose();
    }
  }
  function bootPrint(x:number,z:number,angle:number){
    foot=1-foot;const side=foot?.115:-.115;
    x+=Math.cos(angle)*side;z-=Math.sin(angle)*side;
    const tile=structures.find(o=>o.ground&&Math.abs(o.x-x)<=(o.half??4)&&Math.abs(o.z-z)<=(o.half??4));
    if(!tile)return;
    ray.set([x,.65,z],[0,-1,0]);const hit=ray.intersect(tile.body.node,{firstHitOnly:true,far:1})[0];if(hit)decal(hit.object,hit.point,[0,1,0],true,angle);
  }
  const dynamics=createPhysicsWorld3D({gravity:[0,-12,0]});
  dynamics.createBody({type:'static',shape:{type:'plane'},position:[0,.025,0]});
  const corpses=new Map<string,{rag:Ragdoll3D;holder:Object3D;trunk:Object3D;age:number}>();
  function fall(id:string){
    const actor=guardBodies.get(id);if(!actor||corpses.has(id))return;
    actor.glow=0;showGuard(id,actor,1);wing.act(actor,'die');
    // 后备刚体没有外部骨架：躯干、肩和头共用与模型同尺度的骨节点，让击倒方向服从末速度。
    const holder=own(new Object3D()),trunk=holder.addChild(new Object3D());trunk.setPosition(actor.x,.88,actor.z);trunk.setRotation(0,actor.rotationY/degrees,0);
    const head=trunk.addChild(new Object3D());head.setPosition(0,.64,0);
    const shoulder=trunk.addChild(new Object3D());shoulder.setPosition(.30,.25,0);
    const rag=createRagdoll3D(dynamics,holder,[
      {bone:trunk,shape:{type:'box',halfExtents:[.25,.48,.16]},mass:3},
      {bone:head,parent:0,shape:{type:'sphere',radius:.18},mass:.6},
      {bone:shoulder,parent:0,shape:{type:'capsule',radius:.09,halfHeight:.18},mass:.45}
    ]);
    const a=state.player.angle;rag.activate([Math.sin(a)*1.5,.18,Math.cos(a)*1.5],[Math.cos(a)*3.4,.3,-Math.sin(a)*3.4]);
    corpses.set(id,{rag,holder,trunk,age:0});
  }
  const flashes=new Map<string,number>();
  let recoil=0,stanceHeight=1;
  const lockRing=groundRing(0,0,.56,0xffc66b,.86,.095);lockRing.visible=false;
  let now=0,shotUntil=0,bellAt=-20,firstChime=-20,filmedGate='',dead=false,lookX=0,lookZ=6,first=true,displayAngle=0;
  let pulsedDrawer='',pulseUntil=0;
  let framedX=0,framedZ=0,framedHeight=13;
  const muzzle=game.sphere(.15,0xffeb9b);things.push(muzzle);muzzle.glow=3.5;muzzle.visible=false;
  const tracer=game.box(.025,.025,1,0xffdf99);things.push(tracer);tracer.glow=1.3;tracer.opacity=.58;tracer.visible=false;
  const sparks=game.sphere(.26,0xf6f4df);things.push(sparks);sparks.glow=2;sparks.opacity=.75;sparks.visible=false;
  const shells=Array.from({length:6},()=>{
    const body=game.cylinder(.027,.115,0xdeab58);things.push(body);body.visible=false;
    return {body,age:1,vx:0,vz:0,vy:0};
  });
  let nextShell=0;
  const guardStrides=new Map<string,number>();
  let lastFootfall=-1;
  function effect(e:SimEvent){
    if(dead)return;
    if(wing.autoplay && (e.type==='step'||e.type==='softstep')){
      if(now-lastFootfall<.16)return;
      lastFootfall=now;
    }
    audio.play(e);
    salvage?.effect(state,e);
    if(e.type==='step'||e.type==='softstep'){bootPrint(e.x,e.z,Math.atan2(state.vx,state.vz));return;}
    if(e.type==='shot'){
      const a=state.player.angle,sx=Math.sin(a),sz=Math.cos(a);
      const reach=e.reach??content.weapon.range,tip=Math.min(.65,reach);
      const x=e.x+sx*tip,z=e.z+sz*tip,muzzleHeight=state.stance==='crouch'?.77:1.05;
      const end=Math.max(.001,reach-tip);
      wing.act(player,'attack');recoil=1;shotUntil=now+.055;muzzle.visible=true;
      muzzle.x=x;muzzle.y=muzzleHeight;muzzle.z=z;
      tracer.x=x+sx*end*.5;tracer.y=muzzleHeight;tracer.z=z+sz*end*.5;tracer.rotationY=a*degrees;tracer.scaleZ=end;tracer.visible=true;
      game.burst(x,muzzleHeight,z,{color:0xeab45a,count:3,speed:1.8,gravity:6,life:.38,size:.044});
      if(!game.reducedMotion){
        lights.flash(x,muzzleHeight,z,1.9,0xffd08a,.95,.1);
        lights.flash(x,.06,z,4.4,0xffb86a,.42,.12,true);
      }
      const shell=shells[nextShell++%shells.length];shell.age=0;shell.vx=sz*1.7+sx*.2;shell.vz=-sx*1.7+sz*.2;shell.vy=2.05;
      shell.body.visible=true;shell.body.x=x;shell.body.y=muzzleHeight;shell.body.z=z;
    }
    if(e.type==='wall'||e.type==='hit'){
      // 以规则返回的首个实体为终点。命中守卫时不会给后墙贴弹孔，射线也不会贯穿目标。
      const dx=e.x-muzzle.x,dz=e.z-muzzle.z,span=Math.max(.001,Math.hypot(dx,dz));
      tracer.scaleZ=span;tracer.rotationY=Math.atan2(dx,dz)*degrees;
      tracer.x=(muzzle.x+e.x)*.5;tracer.z=(muzzle.z+e.z)*.5;
      if(e.type==='wall'){
        game.burst(e.x,muzzle.y,e.z,{color:0xeac68c,count:5,speed:1.7,gravity:5,life:.19,size:.044});
        ray.set([muzzle.x,muzzle.y,muzzle.z],[dx/span,0,dz/span]);
        const nearest=structures.filter(s=>!s.ground).map(s=>ray.intersect(s.body.node,{firstHitOnly:true,far:span+1.1})[0]).filter(Boolean).sort((a,b)=>a.distance-b.distance)[0];
        if(nearest){
          const wall=map.walls.reduce((best,w)=>{const d=Math.abs(Math.max(Math.abs(e.x-w.x)-w.w/2,Math.abs(e.z-w.z)-w.d/2));return d<best.d?{w,d}:best;},{w:map.walls[0],d:Infinity}).w;
          const nx=Math.abs(Math.abs(e.x-wall.x)-wall.w/2)<Math.abs(Math.abs(e.z-wall.z)-wall.d/2);
          decal(nearest.object,nearest.point,nx?[Math.sign(e.x-wall.x),0,0]:[0,0,Math.sign(e.z-wall.z)],false,0);
        }
      }
    }
    if(e.type==='hit'){
      const actor=guardBodies.get(e.id||'');if(actor)wing.act(actor,'hit');
      flashes.set(e.id||'',now+.085);sparks.x=e.x;sparks.z=e.z;sparks.y=.99;sparks.visible=true;
      game.burst(e.x,.95,e.z,{color:0xfff3d4,count:7,speed:2.7,gravity:5,life:.25,size:.046});
      if(!game.reducedMotion)lights.flash(e.x,1,e.z,1.35,0xfff0cf,.75,.16);
    }
    if(e.type==='enemyshot'){
      game.burst(e.x,1.8,e.z,{color:0xffa75c,count:5,speed:2,gravity:4,life:.14,size:.055});
      if(!game.reducedMotion)lights.flash(e.x,1.8,e.z,1.7,0xff9c58,.8,.14);
    }
    if(e.type==='call')game.burst(e.x,1.6,e.z,{color:0xe4b852,count:4,speed:1.4,gravity:1,life:.30,size:.075});
    if(e.type==='fall'&&e.id)fall(e.id);
    if(e.type==='pulse'&&!game.reducedMotion){const d=Math.hypot(e.x-state.player.x,e.z-state.player.z),keeper=state.guards.find(g=>g.id===e.id);if(d<10)game.shake(.13,.18);if(keeper&&d<=enemyKind(keeper.kind).pulseRange)game.hitStop(.045);}
    if(e.type==='tell'&&e.id){clearSector(e.id);const actor=guardBodies.get(e.id);if(actor)wing.act(actor,'attack');}
    if(e.type==='hurt'){wing.act(player,'hit');game.flash(0xa13f31,.085);if(!game.reducedMotion)game.shake(feel('hurtShake'),.17);}
    if(e.type==='cable'&&!game.reducedMotion)
      game.burst(e.x,.11,e.z,{color:0xb7f3ff,count:7,speed:1.65,gravity:7,life:.28,size:.055});
    if(e.type==='roll')wing.act(player,'jump');
    if(e.type==='bell'){
      bellAt=now;
      if(!game.reducedMotion)lights.flash(clockX,6.59*clockScale*1.22,clockZ+1.4*clockScale,9*clockScale,0xffe3a4,.34,.9);
      if(filmedGate!==state.rallyExitId){filmedGate=state.rallyExitId;firstChime=now;}
    }
    if(e.type==='win'){
      audio.play({type:'lift',x:e.x,z:e.z});
      wing.act(player,'cheer');
    }
    if(e.type==='loss'&&state.reason==='health')wing.act(player,'die');
  }
  function aimAt(x:number,y:number){
    // 鼠标/触屏转换到归一化设备坐标，射线与角色脚下平面相交，得到规则使用的世界方位角。
    // The camera fills the window, which reaches past the design on a long phone: count from the window's own corner.
    const shown=game.screen;
    ray.setFromCamera((x-shown.x)/shown.width*2-1,1-(y-shown.y)/shown.height*2,game.camera.node);
    const r=ray.direction,origin=ray.origin;if(Math.abs(r[1])<.001)return displayAngle;
    const far=-origin[1]/r[1];return Math.atan2(origin[0]+r[0]*far-player.x,origin[2]+r[2]*far-player.z);
  }
  /** Every halo, pool and reflection of a frame. A lamp far off in the fog loses its core and keeps a wide, faint glow. */
  function shine(dt:number,hand:{x:number;z:number;fx:number;fz:number;height:number;held:boolean},signal?:{x:number;z:number;radius:number}){
    const view=game.camera,reach=title?52:27,still=game.reducedMotion;
    lights.begin(title?{x:view.x,y:view.y,z:view.z,tx:hand.x-1.32,ty:2.55,tz:hand.z-3.8}
      :{x:framedX,y:framedHeight,z:view.z,tx:framedX,ty:.28,tz:framedZ});
    for(const lamp of glasses){
      if(!lights.near(lamp.x,lamp.z,reach))continue;
      const away=Math.max(0,Math.min(1,(Math.hypot(lamp.x-hand.x,lamp.z-hand.z)-5)/15));
      lights.halo(lamp.x,lamp.y,lamp.z,1.5+1.4*away,0xffcf8f,.74-.34*away);
      lights.halo(lamp.x,lamp.y,lamp.z,4.8+2.2*away,0xf2a45a,.14);
      lights.pool(lamp.x,lamp.z,title?5.8:4.8,0xffb465,title?.28:.19);
      lights.sheen(lamp.x,lamp.z,1.5,4.4,0xffc987,title?.22:.1);
    }
    if(lights.near(clockX,clockZ,reach+12)){
      const rise=clockScale*1.22;
      lights.halo(clockX,6.59*rise,clockZ+1.4*clockScale,5.2*clockScale,0xffdf9c,.3);
      lights.halo(clockX,2.48*rise,clockZ+1.3*clockScale,3.4*clockScale,0xffb661,.2);
    }
    if(hand.held){
      const {x,z,fx,fz,height}=hand,flame=still?1:1+.05*Math.sin(now*11.3)+.03*Math.sin(now*23.7);
      const mx=x+.43*fz+fx*.74,mz=z-.43*fx+fz*.74,open=.5+.5*fz;
      lights.halo(mx,height,mz,.42,0xfff3d2,.95*flame,.2);
      lights.halo(mx,height,mz,1.15+.55*open,0xffce84,(.46+.34*open)*flame,.2);
      // The beam thins out with distance: three soft bodies of lit fog, cut off by the first wall.
      const end=freeDistance(mx,mz,fx,fz,map.walls,content.salvager.lightRange);
      for(const [d,width,strength] of [[1.5,1.8,.2],[3.2,3,.13],[5.6,4.6,.085]])
        if(d<end)lights.halo(mx+fx*d,Math.max(.4,height-.17*d),mz+fz*d,width,0xffc77a,strength*flame,.1);
      const landing=Math.min(end-.4,6.6);
      if(landing>1)lights.pool(mx+fx*landing,mz+fz*landing,5.4,0xffc171,.16*flame);
    }
    for(const eye of stares){
      lights.halo(eye.x,eye.y,eye.z,eye.width,0xff5a45,eye.strength,.3);
      lights.sheen(eye.x,eye.z,.42,1.9,0xff5a45,.12);
    }
    stares.length=0;
    if(signal){
      const pulse=still?.5:.5+.5*Math.sin(now*2.9);
      lights.halo(signal.x,3.5,signal.z-1,4.2,0xa9f5d3,.24+.1*pulse);
      lights.pool(signal.x,signal.z,signal.radius*3.8,0x7fe6c4,.15+.07*pulse,.36);
      lights.sheen(signal.x,signal.z+signal.radius*.7,1.5,6.4,0xa2f6db,.15+.06*pulse,.066);
    }
    lights.end(dt);
  }
  function update(seconds:number,extractionProgress=0,covered=false){
    if(dead)return;const dt=Math.min(.15,Math.max(0,seconds));now+=dt;
    const hero=title?frontPose??{...map.spawn,angle:Math.PI}:state.player;
    const calling=title?undefined:gates.find(g=>g.exit.id===state.rallyExitId);
    boardingLight.visible=!!calling;
    if(calling)boardingLight.setPosition(calling.exit.x,3.8,calling.exit.z);
    const x=hero.x,z=hero.z;
    const a=title&&Math.abs(hero.angle-Math.PI)<.001?Math.PI*.73+.30*Math.sin(now*.69):hero.angle;
    displayAngle=a;
    const fx=Math.sin(a),fz=Math.cos(a),crouch=!title&&state.stance==='crouch';
    const stride=!title&&Math.hypot(state.vx,state.vz)>.18;
    const bodyY= floor+(stride?Math.abs(Math.sin(now*12))*.048:Math.sin(now*2.25)*.012)+extractionProgress*1.25;
    const roll=!title&&state.stance==='roll';
    player.x=x;player.z=z;player.y=bodyY;player.rotationY=(roll?Math.atan2(state.rollDir.x,state.rollDir.z):a)*degrees;
    stanceHeight+=((crouch?.73:1)-stanceHeight)*(1-Math.exp(-dt*18));player.scaleX=player.scaleZ=1.14;player.scaleY=stanceHeight*1.14;
    const rollPhase=roll?Math.min(1,state.rollAge/content.salvager.rollSeconds):0;
    player.rotationX=rain && player.node.visible?0:rollPhase*360;
    recoil=Math.max(0,recoil-dt*8);
    if(tow){
      const exit=calling && calling.exit.id===state.cableExitId && state.active?calling.exit:undefined;
      tow.line.visible=tow.ferrule.visible=!!exit;
      for(const {trail} of tow.wakes)trail.visible=!!exit&&!game.reducedMotion;
      player.rotationZ=0;
      if(exit){
        const dx=exit.x-x,dz=exit.z-z,span=Math.max(.001,Math.hypot(dx,dz)),ux=dx/span,uz=dz/span;
        const anchorZ=exit.z-(exit.fee?1.14:1.28),anchorY=exit.fee==='cell'?1.13:exit.fee==='key'?3.7:4;
        const waist=bodyY+stanceHeight*.98,runZ=anchorZ-z,rise=anchorY-waist;
        const {line,ferrule}=tow;
        line.x=x+dx*.5;line.y=waist+rise*.5;line.z=z+runZ*.5;
        line.scaleZ=Math.hypot(dx,rise,runZ);line.node.lookAt(exit.x,anchorY,anchorZ);
        const t=game.reducedMotion?.22:Math.max(.16,.88-(span-exit.radius)*.24);
        ferrule.x=x+dx*t;ferrule.y=waist+rise*t;ferrule.z=z+runZ*t;
        ferrule.node.lookAt(exit.x,anchorY,anchorZ);
        if(!game.reducedMotion){
          player.rotationX=-13*(fx*ux+fz*uz);player.rotationZ=13*(fz*ux-fx*uz);
          for(const {side,trail} of tow.wakes){
            const length=.85+.18*Math.sin(now*24+side);
            trail.x=x-ux*length*.6+side*uz*.25;trail.z=z-uz*length*.6-side*ux*.25;
            trail.y=.085;trail.rotationY=Math.atan2(ux,uz)*degrees-side*9;trail.scaleZ=length;
          }
        }
      }
    }
    const handling=salvage?.update(state,dt,covered,game.reducedMotion);
    if(rain && player.node.visible){
      const vx=title?0:state.vx,vz=title?0:state.vz;
      rain.pose({dt,time:now,angle:a,across:vx*fz-vz*fx,along:vx*fx+vz*fz,
        load:title?0:state.carriedGrams/Math.max(1,state.fieldGear.capacity),
        salvage:handling,
        crouch,roll:rollPhase,tow:!!tow?.line.visible,
        lift:extractionProgress,bob:(bodyY-floor-extractionProgress*1.25)/player.scaleY,
        reduced:game.reducedMotion});
    }
    const reload=title||!state.reloadLeft?0:Math.sin(Math.PI*state.reloadLeft/content.weapon.reload);
    const reach=.34-.18*recoil-.12*reload;
    gun.rotationY=a*degrees;gun.rotationX=-recoil*12+reload*35;gun.rotationZ=reload*28;
    gun.x=x+.32*fz+fx*reach;gun.z=z-.32*fx+fz*reach;gun.y=bodyY+1.04-(1-stanceHeight)-reload*.15;
    gun.visible=!roll;
    const lit=!title&&state.guards.find(enemy=>enemy.hp>0&&enemy.id===state.litThreatId&&visible(state.player,enemy));
    lockRing.visible=!!lit;if(lit){lockRing.setPosition(lit.x,.095,lit.z);lockRing.setScale(lit.windup>0&&!game.reducedMotion?.60+.10*Math.sin(now*22):.53);}

    heroRing.setPosition(x,.078,z);playerPool.setPosition(x,.06,z);
    audio.update();
    for(const shell of shells){
      if(shell.age>=.74)continue;
      shell.age+=dt;const b=shell.body;b.x+=shell.vx*dt;b.z+=shell.vz*dt;shell.vy-=9.8*dt;b.y+=shell.vy*dt;
      if(b.y<.07){
        if(shell.vy< -2.1)audio.play({type:'shell',x:b.x,z:b.z});
        b.y=.07;shell.vy=Math.abs(shell.vy)*.29;shell.vx*=.70;shell.vz*=.70;
      }
      b.rotationX+=dt*490;b.rotationZ+=dt*720;b.visible=shell.age<.74;
    }
    if(title){
      game.camera.fov=53;game.camera.x=x-1.24;game.camera.y=4.15+Math.sin(now*.22)*.08;game.camera.z=z+7.70;
      game.camera.lookAt(x-1.32,2.55,z-3.8);
    }else{
      const aheadX=x+fx*1.35,aheadZ=z+fz*1.60;
      if(first){lookX=aheadX;lookZ=aheadZ;}else{const smooth=1-Math.exp(-dt*8);lookX+=(aheadX-lookX)*smooth;lookZ+=(aheadZ-lookZ)*smooth;}
      const boarded=state.outcome==='won'?gates.find(g=>g.exit.id===state.openExitId)?.exit:undefined;
      const watched=boarded??(wing.autoplay?demoWatchGate(state):undefined);
      const shot=streetFraming(state,{x:lookX,z:lookZ},now-firstChime,extractionProgress,watched,game.reducedMotion);
      const follow=first||!state.rallyExitId&&!watched?1:1-Math.exp(-dt*(extractionProgress?32:7));
      framedX+=(shot.x-framedX)*follow;framedZ+=(shot.focusZ-framedZ)*follow;
      framedHeight+=(shot.y-framedHeight)*follow;
      game.camera.fov=shot.fov;
      game.camera.x=framedX;game.camera.y=framedHeight;game.camera.z=framedZ+shot.z-shot.focusZ;
      game.camera.lookAt(framedX,.28,framedZ);
    }
    first=false;
    if(now>=shotUntil){muzzle.visible=false;tracer.visible=false;}
    if(!Array.from(flashes.values()).some(end=>end>now))sparks.visible=false;
    if(corpses.size)dynamics.step(dt);
    for(const [id,g] of guardBodies){
      const guard=state.guards.find(s=>s.id===id);
      const patrol=map.patrols.find(p=>p.id===id);
      if(!guard&&!title)continue;
      if(!title&&guard&&guard.hp<=0)fall(id);
      const tellLine=tellLines.get(id);if(tellLine)tellLine.visible=false;
      if(!guard?.windup || guard.hp<=0)clearSector(id);
      const corpse=corpses.get(id);
      if(corpse){
        for(const eye of [...eyePairs.get(id)!,...alarmCores.get(id)!])eye.visible=false;
        if(corpse.age<1.35){corpse.rag.update();const trunk=corpse.trunk;const p=trunk.position;
          const q=trunk.quaternion,ux=2*(q[0]*q[1]-q[3]*q[2]),uy=1-2*(q[0]*q[0]+q[2]*q[2]),uz=2*(q[1]*q[2]+q[3]*q[0]);
          g.x=p[0]-.83*ux;g.z=p[2]-.83*uz;g.y=Math.max(.025,p[1]-.83*uy);
          g.node.setQuaternion(q[0],q[1],q[2],q[3]);
          corpse.age+=dt;if(corpse.age>=1.35)corpse.rag.deactivate();
        }continue;
      }
      const b=patrol?.route[0];
      const moved=!title&&guard?Math.hypot(guard.x-g.x,guard.z-g.z):0;
      if(!title&&guard){
        const travel=(guardStrides.get(id)??0)+moved;
        if(travel>=content.salvager.stepMeters&&Math.hypot(guard.x-x,guard.z-z)<22){
          audio.play({type:'guardstep',kind:guard.kind,x:guard.x,z:guard.z});
        }
        guardStrides.set(id,travel%content.salvager.stepMeters);
      }
      g.x=title&&b?b.x+Math.sin(now*.48)*.34:guard!.x;
      g.z=title&&b?b.z:guard!.z;
      if(extractionProgress>0&&guard?.mode==='rally'){
        // 交割已经提交。只延续演员最后半步，镜头中的追兵不会在入光时突然定格。
        const dx=Math.sin(guard.angle),dz=Math.cos(guard.angle);
        const stride=enemyKind(guard.kind).speed*feel('liftSpeed')*feel('liftSeconds')*extractionProgress;
        const clear=Math.max(0,freeDistance(guard.x,guard.z,dx,dz,map.walls,stride+.34)-.34);
        g.x+=dx*clear;g.z+=dz*clear;
      }
      g.rotationY=title?-24+Math.sin(now*.45)*32:guard!.angle*degrees;
      g.y=guard?.kind==='mite'?0:.016+.018*Math.abs(Math.sin(now*5+g.x));
      const warning=!title&&guard&&guard.windup>0;
      const flash=Math.max(0,Math.min(1,((flashes.get(id)??0)-now)/.08));
      const articulate=g.node.visible?watchPoses.get(id):undefined;
      g.glow=flash*2.8+(warning && guard.kind==='mantle'?.36*(1+Math.sin(now*19)):0);
      // 分件起手不歪斜整具机身，红眼仍落在原标高和前缘。
      g.rotationX=warning&&!articulate?-13:flash*11;
      g.scaleY=warning&&!articulate?1.055:1;
      const distance=Math.hypot(g.x-x,g.z-z);
      const clear=title?distance<.001||freeDistance(x,z,(g.x-x)/distance,(g.z-z)/distance,map.walls,distance)>=distance-.0001:visible(hero,g);
      const bearing=g.rotationY/degrees,gx=Math.sin(bearing),gz=Math.cos(bearing);
      const kind=patrol?.kind??guard?.kind;
      const eyeHeight=enemyKind(kind).eyeHeight;
      const eyeFront=enemyKind(kind).eyeFront;
      const inBeam=distance<=content.salvager.lightRange && (fx*(g.x-x)+fz*(g.z-z))>=distance*Math.cos(content.salvager.lightAngle*Math.PI/360);
      const fog=fogSight(distance,clear,inBeam,content.salvager.lightRange,guard?.mode==='rally');
      const beacon=calling && guard?.mode==='rally'?Math.max(0,Math.min(1,(23-Math.hypot(g.x-calling.exit.x,g.z-calling.exit.z))/5.5)):0;
      // 末班旋灯逆照进路上的实体，隔墙不透；远岗先露眼，靠近泊位后才见外轮廓。
      const opacity=clear?Math.max(fog.body,flash,beacon):0;
      if(beacon && clear)g.glow+=beacon*.12;
      showGuard(id,g,opacity);
      if(articulate && g.visible){
        const spec=enemyKind(kind),pulse=!!(!title && guard?.pulse);
        const duration=pulse?(spec.pulseTell??spec.windup):spec.windup;
        const raised=warning?warningLift(guard.windup,duration):0;
        const after=!title && guard?spec.cooldown-duration-guard.cooldown:1;
        const release=!warning && after>=0 && after<.27?1-after/.27:0;
        const advance=moved>.001&&!warning?Math.sin((guardStrides.get(id)??0)*Math.PI*2/content.salvager.stepMeters):0;
        articulate(now,advance,raised,release,pulse,game.reducedMotion);
      }
      if(warning && enemyKind(guard.kind).strikeArc){
        const old=sectors.get(id);
        if(old && (old.position[0]!==Math.fround(guard.x) || old.position[2]!==Math.fround(guard.z)))clearSector(id);
        let sector=sectors.get(id);
        if(!sector){
          const rim=strikeOutline(guard),positions=[0,0,0],indices:number[]=[];
          rim.forEach((v,i)=>{positions.push(v.x,0,v.z);if(i)indices.push(0,i,i+1);});
          sector=new Mesh3D(createGeometry3D({positions,indices}),sectorInk);
          sector.setPosition(guard.x,.096,guard.z);sector.renderOrder=3;sector.castShadow=false;
          game.scene.addChild(sector);sectors.set(id,sector);
        }
        sector.visible=clear;
      }
      if(tellLine && guard?.windup && clear){
        const angle=guard.aimAngle??guard.angle,dx=Math.sin(angle),dz=Math.cos(angle);
        const len=freeDistance(g.x,g.z,dx,dz,map.walls,enemyKind(guard.kind).range);
        tellLine.visible=true;tellLine.scaleZ=len;tellLine.rotationY=angle*degrees;
        tellLine.x=g.x+dx*len/2;tellLine.y=kind==='mantle'?.09:.91;tellLine.z=g.z+dz*len/2;
      }
      if(!title && guard?.mode==='investigate' && kind==='cup')g.rotationZ=Math.sin(now*9)*8;
      else g.rotationZ=0;
      eyePairs.get(id)!.forEach((eye,j)=>{
        const bellEyes=guard?.mode==='rally' && distance<=content.streetRules.rallyEyeRange;
        const eyeOnly=fog.body<.25;
        const side=(j===0?-1:1)*(eyeOnly?.24:kind==='mite'?.10:.18);
        const glint=fog.eyes || (inBeam && clear);
        eye.visible=glint;
        eye.setPosition(g.x+gx*eyeFront+(eyeOnly?1:gz)*side,eyeHeight+g.y,g.z+gz*eyeFront-(eyeOnly?0:gx)*side);
        const core=alarmCores.get(id)![j];
        core.visible=glint;
        if(core.visible){
          core.setPosition(eye.position[0],eye.position[1]+.08,eye.position[2]+.035);
          const narrow=(warning && articulate && kind==='ticker' && !eyeOnly) ? .62 : 1;
          core.setRotation(.59,0,0);core.setScale(eyeOnly||bellEyes?.19:.13,1,(eyeOnly||bellEyes?.25:.17)*narrow);
        }
        eye.setRotation(.59,0,0);
        const flare=(inBeam?1.23:1)*(bellEyes?1.12+(game.reducedMotion?0:.10*Math.cos(now*5)):1);
        eye.setScale((eyeOnly||bellEyes?.29:.18)*flare,1,(eyeOnly||bellEyes?.22:.15)*flare);
        // Out in the fog two eyes are all there is of a guard: a wide glow, and less of one once its body shows.
        if(glint)stares.push({x:eye.position[0],y:eye.position[1]+.05,z:eye.position[2],width:(eyeOnly?1.25:.72)*flare,strength:eyeOnly?.62:.42});
      });
    }
    if(weightBody){
      const clasp=state.crates.find(c=>c.carrierId);
      weightBody.visible=!!clasp?.carrierId && !!guardBodies.get(clasp.carrierId)?.visible;
      if(clasp){
        weightBody.x=clasp.x;weightBody.z=clasp.z;weightBody.y=1.18;
        weightBody.rotationY=(state.guards.find(g=>g.id===clasp.carrierId)?.angle??0)*degrees;
      }
    }
    const near=handling?.nearby;
    const pulsed=now<pulseUntil && state.crates.find(c=>c.id===pulsedDrawer);
    const objective=title?map.crates[0]:introDrawer(state);
    const tracked=handling?.search ? near : pulsed || near || objective ||
      state.crates.find(c=>!c.opened && Math.hypot(c.x-x,c.z-z)<8);
    // The distant diamond is a landmark. Only an unobstructed approach gets
    // the true interaction radius, and only the selected crate can light up.
    const range=content.salvager.interactRange;
    const spanToCrate=tracked?Math.hypot(tracked.x-x,tracked.z-z):Infinity;
    const showRange=!title && tracked && 'opened' in tracked && !tracked.opened &&
      (tracked===near || (spanToCrate>range && spanToCrate<range+2.5 && visible(state.player,tracked)));
    const ready=!!near && tracked===near && handling?.target===near;
    const guide=pulsed||objective;
    const span=guide?Math.hypot(guide.x-x,guide.z-z):0;
    route.forEach((dot,i)=>{
      dot.visible=!!guide && span>1.8 && span<9 && (title || visible(state.player,guide));
      if(!dot.visible || !guide)return;
      const along=(.68+(span-1.43)*(i+.5)/route.length)/span;
      dot.setPosition(x+(guide.x-x)*along,.084,z+(guide.z-z)*along);
      dot.setScale(game.reducedMotion?.085:.088+.044*Math.cos(now*5-i*1.32));
    });
    weather.update(now,x+.26*fz+fx*.39,z-.26*fx+fz*.39,a,bodyY+(crouch?.83:1.18),tracked);
    marker.visible=!!tracked;drawerPool.visible=!!tracked;
    if(tracked){
      const wave=.5+.5*Math.cos((pulseUntil-now)*11);
      marker.geometry=showRange?ringGeo:cargoOutline;
      cargoInk.opacity=showRange ? (ready ? .72 : .28) : .9;
      marker.setPosition(tracked.x,.074,tracked.z);
      const landmarkSize=pulsed ? 1.28+.5*wave : 1.28+.055*Math.sin(now*2.9);
      marker.setScale(showRange ? range : landmarkSize);
      drawerPool.setPosition(tracked.x,.054,tracked.z);drawerPool.setScale(pulsed?1.5+wave:1.28,1,pulsed?1.5+wave:1.28);
    }
    for(const c of state.crates){
      let b=crateBodies.get(c.id);
      if(!title&&c.kind==='groundBundle'&&!b){b=place(wing.slot3d('prop-bundle',opts(bundle,c.x,c.z)),c.x,c.z,floor);crateBodies.set(c.id,b);}
      if(b&&c.opened&&c.kind!=='groundBundle')b.scaleY=.77;
    }
    for(const [id,b] of crateBodies)if(id.startsWith('bundle-')&&!state.crates.some(c=>c.id===id)){
      crateBodies.delete(id);things.splice(things.indexOf(b),1);game.remove(b);
    }
    const ringing=!title&&gates.find(g=>g.exit.id===state.rallyExitId);
    dialTicks.forEach((mark,i)=>{
      mark.visible=!!ringing && i<Math.ceil(ringing.exit.end-state.elapsed-.00001);
      if(mark.visible&&ringing){mark.setPosition(ringing.exit.x,.36,ringing.exit.z);mark.setScale(ringing.exit.radius);}
    });
    for(const gate of gates){
      const live=!title&&gate.exit.id===state.openExitId,final=live&&gate.exit.end-state.elapsed<=boardSeconds()+.00001;
      const pulse=game.reducedMotion?.5:.5+.5*Math.sin(now*(final?5.5:2.9));gate.column.visible=live;
      const radius=final?gate.exit.radius:gate.exit.radius*.68;
      gate.column.setScale(radius,final?1+pulse*.09+extractionProgress*.5:.54+.26*pulse,radius);
      gate.columnInk.opacity=final?.75+pulse*.14:.41+pulse*.09;
      (gate.pad.material as Material3D).opacity=final?.48:live?.29:.085;
      gate.rim.setScale(gate.exit.radius);
      (gate.rim.material as Material3D).opacity=final?.94:live?.65:.13;
      gate.body.y=gate.exit.id===state.openExitId?floor+extractionProgress*1.25:floor;
    }
    shine(dt,{x,z,fx,fz,height:bodyY+1.3*stanceHeight,held:!roll},calling?.exit);
    const since=now-bellAt;hammer.rotationZ=game.reducedMotion?0:since<2.5?Math.sin(since*10)*47*Math.exp(-since*1.25):Math.sin(now*1.15)*3;
  }
  update(0);
  return {update,effect,aimAt,pauseAudio:audio.pause,pulseDrawer(id:string){pulsedDrawer=id;pulseUntil=now+1.15;},dispose(){
    if(dead)return;dead=true;disconnectQueries?.();audio.dispose();weather.dispose();lights.dispose();
    for(const id of sectors.keys())clearSector(id);
    for(const c of corpses.values())c.rag.dispose();
    for(const d of decals){d.node.removeFromParent();d.node.geometry.dispose();}
    for(const tex of textures)tex.dispose();
    for(const m of [...materials,...inks])m.dispose();
    for(const node of extra)node.removeFromParent();
    for(const body of things)if(!body.removed)game.remove(body);
    horizon?.dispose();spotGeo.dispose();ringGeo.dispose();tickGeo.dispose();shaftGeo.dispose();cargoOutline.dispose();alarmGeo.dispose();
  }};
}
