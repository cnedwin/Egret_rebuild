import {raceShowcase} from './showcase.ts';
import { type Play3DGame, type PlayThing3D, createTrail3D, createGpuParticles3D, createGeometry3D, createUnlitMaterial3D, type Material3D, Mesh3D, Raycaster3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import {angleDelta, clamp, sampleCourse, type Course} from './course.ts';
import { session } from './session.ts';
import type {LakeLanding} from './race-features.ts';
import {wetSurface,tyreFootprint,featuresFor,sampleBranch,sampleLake,sampleRoute} from './course-features.ts';
import {personalKite,releasedKite,reedClump,personalLivery,barrierModel,forkFlag,prizeTail,wheelTally} from './festival-models.ts';
import type {CarState} from './state.ts';
import {carModel, ferryModel, steerWheelModel, plainModel, finModel, braceModel, driverModel, foldedModel, gateModel, firGate, lanternGate, dockModel, shedModel, firModel, willowModel} from './models.ts';
import {createBanks} from './banks.ts';
import {createLandscape,lakeLevelY} from './landscape.ts';
import {createSilkWake} from './silk-wake.ts';
import {tileGate,shuttleGate,cloudGate,roofKiln,ridgeWinch,inletBeacon} from './dusk-landmarks.ts';

import {worldLook} from './kit/model3d.ts';
import {obscures,framePair,chaseAimHeight,packClearance,underKart,type SceneryBox,type ViewPoint} from './sightline.ts';

const DEG=180/Math.PI;
type Wing=WingContext<Play3DGame>;
/** 车架、可动作的车手和折起的纸鸢分别占槽。锚点跟随车身俯仰，替换外形不用改驾驶规则。 */
export function createKart(game:Play3DGame,wing:Wing,driverId:string,vehicleId=session.data.vehicles[0].id,partId=session.data.parts[0].id,inspection=false,marked=inspection){
  const driverArt=session.data.drivers.find(row=>row.id===driverId)?.art??session.data.drivers[0].art;
  const frameArt=session.data.vehicles.find(row=>row.id===vehicleId)?.art;
  const partArt=session.data.parts.find(row=>row.id===partId)?.art;
  const ferry=frameArt==='ferry';
  const chassis=ferry
    ? wing.slot3d('kart-ferry',{width:2.36,height:.94,depth:2.64,fallback:()=>ferryModel.add(game)})
    : wing.slot3d('kart-stave',{width:2.41,height:.99,depth:2.65,fallback:()=>carModel.add(game)});
  const frontWheels=[-1,1].map(side=>({side,wheel:wing.slot3d('kart-front-wheel',{
    width:.38,height:.64,depth:.64,fallback:()=>steerWheelModel.add(game)
  })}));
  const part=partArt==='fin'
    ? wing.slot3d('part-fin',{width:2.20,height:.88,depth:.36,fallback:()=>finModel.add(game)})
    : partArt==='brace'
      ? wing.slot3d('part-brace',{width:1.88,height:.71,depth:.35,fallback:()=>braceModel.add(game)})
      : wing.slot3d('part-plain',{width:1.92,height:.31,depth:.48,fallback:()=>plainModel.add(game)});
  const driver=wing.slot3d('driver-'+driverArt,{width:.82,height:1.03,depth:.66,fallback:()=>driverModel(driverArt).add(game)});
  const livery=wing.slot3d('livery-'+driverArt,{width:1.86,height:.35,depth:.85,fallback:()=>personalLivery(driverArt).add(game)});
  const kite=wing.slot3d('kite-folded-'+driverArt,{width:1.56,height:1.16,depth:.98,fallback:()=>personalKite(driverArt,false,marked).add(game)});
  const open=wing.slot3d('kite-open-'+driverArt,{width:4.32,height:2.03,depth:2.35,fallback:()=>personalKite(driverArt,true,marked).add(game)});
  open.visible=false;
  const ribbon=session.data.cupRewards.find(r=>r.id===session.profile.equippedRibbon && session.loadout.driverId===driverId);
  const tail=ribbon?wing.slot3d('ribbon-tail-'+ribbon.art,{width:.23,height:.11,depth:.78,fallback:()=>prizeTail(ribbon.id,parseInt(ribbon.color.slice(1),16)).add(game)}):undefined;
  function pose(x:number,y:number,z:number,yaw:number,lean=0,pitch=0,spread=0,steerDeg=0){
    const sx=Math.sin(yaw),cz=Math.cos(yaw);
    chassis.x=x;chassis.y=y;chassis.z=z;chassis.rotationY=yaw*DEG;chassis.rotationZ=lean;chassis.rotationX=pitch;
    function mount(thing:PlayThing3D,along:number,up:number,across=0){
      const tiltedUp=up*Math.cos(lean/DEG)+across*Math.sin(lean/DEG), side=across*Math.cos(lean/DEG)-up*Math.sin(lean/DEG);
      const forward=along*Math.cos(pitch/DEG)+tiltedUp*Math.sin(pitch/DEG);
      thing.x=x+sx*forward+cz*side;thing.z=z+cz*forward-sx*side;
      thing.y=y+tiltedUp*Math.cos(pitch/DEG)-along*Math.sin(pitch/DEG);
      thing.rotationY=yaw*DEG;thing.rotationZ=lean;thing.rotationX=pitch;
    }
    for(const {wheel,side} of frontWheels){
      mount(wheel,.81,0,side*.91);
      wheel.rotationY+=steerDeg;
    }
    mount(driver,-.18,ferry?.625:.72);
    mount(livery,-1.28,ferry?.38:.41);
    mount(kite,-.90,ferry?.80:.88,inspection?.46:.36);
    kite.rotationZ-=inspection?11:14;
    kite.rotationY+=inspection?36:11;
    kite.rotationX-=inspection?14:12;
    open.visible=spread>.01;kite.visible=!open.visible;
    if(open.visible){
      mount(open,-.88,.90+.16*spread,.36*(1-spread));
      open.rotationX=pitch*.3;open.scale=.31+.69*spread;open.rotationZ-=13*(1-spread);
    }
    if(tail)mount(tail,-1.22,.75);
    mount(part,-1.32,ferry?.71:.77);
    if(tally)mount(tally,-1.61,.54);
  }
  const body=[chassis,driver,livery,part,...frontWheels.map(f=>f.wheel)];
  const tally=marked?wing.slot3d('wheel-tally',{
    width:2,height:.54,depth:.42,fallback:()=>wheelTally.add(game)
  }):undefined;
  if(tally)body.push(tally);
  if(tail)body.push(tail);
  const translucent=new Map<Material3D,Material3D>();
  const original=new Map<Mesh3D,Mesh3D["material"]>();
  function ghostMaterial(mat:Material3D){
    let copy=translucent.get(mat);
    if(!copy){copy=mat.clone();copy.alphaMode="blend";copy.depthWrite=false;copy.opacity=.25;translucent.set(mat,copy);}
    return copy;
  }
  const components=[...body,kite,open];
  const raisedParts=[driver,livery,part,kite,open];
  function showSolid(){
    for(const [mesh,material] of original)mesh.material=material;
    original.clear();
  }
  function yieldSight(eye:ViewPoint,targets:ViewPoint[],ray:Raycaster3D,road=false){
    for(const target of targets){
      const dx=target.x-eye.x,dy=target.y-eye.y,dz=target.z-eye.z;
      const far=Math.hypot(dx,dy,dz);
      if(far<.05)continue;
      ray.set([eye.x,eye.y,eye.z],[dx,dy,dz]);
      for(const part of road?raisedParts:components){
        if(!part.visible)continue;
        for(const {object:mesh} of ray.intersect(part.node,{far})){
          if(original.has(mesh))continue;
          original.set(mesh,mesh.material);
          mesh.material=Array.isArray(mesh.material)?mesh.material.map(ghostMaterial):ghostMaterial(mesh.material);
        }
      }
    }
  }
  return {showSolid,yieldSight,chassis,driver,livery,kite,part,open,tail,pose,
    rearTargets(){
      if(!tally)return [];
      const yaw=tally.rotationY/DEG;
      return [-.77,0,.77].map(side=>({x:tally.x+Math.cos(yaw)*side,y:tally.y+.26,z:tally.z-Math.sin(yaw)*side}));
    },
    dispose(){showSolid();for(const mat of translucent.values())mat.dispose();for(const node of components)game.remove(node);}
  };
}

export function createRaceWorld(game:Play3DGame,wing:Wing,course:Course,cars:CarState[]){
  game.look({background:0xf6ab49,sky:0xffedce,ground:0x214954,light:.79,
    sun:0xffcc7b,sunIntensity:2.02,sunFrom:[-.86,.33,.32],fog:.0013});
  worldLook(game,{bloom:.19,occlusion:.46,vignette:.055,saturation:1.08,contrast:1.12});
  game.camera.node.far=595;
  const landscape=createLandscape(game,course);
  const banks=createBanks(game,wing,course,landscape.height);
  const roadBloom=wing.tune('lakeBloom',session.tuning.lakeBloom);
  const props:PlayThing3D[]=[];
  const scenery:{actor:PlayThing3D;box:SceneryBox}[]=[];
  function place(thing:PlayThing3D,station:number,offset:number,turn=0,size=1,atRoad=true){
    const p=sampleCourse(course,station,offset);
    thing.x=-p.x;thing.z=p.z;thing.y=atRoad?p.y:landscape.height(-p.x,p.z);
    thing.rotationY=-(p.yaw+turn)*DEG;thing.scale=size;props.push(thing);
  }
  function guard(actor:PlayThing3D,radius:number,height:number){
    scenery.push({actor,box:{x:actor.x,y:actor.y,z:actor.z,radius:radius*actor.scale,height:height*actor.scale}});
  }
  const gates={'gate-fir':firGate,'gate-lantern':lanternGate,'gate-tile':tileGate,'gate-shuttle':shuttleGate,'gate-cloud':cloudGate};
  const gate=gates[course.track.gateModel]??gateModel;
  for(const f of course.track.gates) {
    const [width,height,depth]=gate.size;
    const arch=wing.slot3d(course.track.gateModel??'gate-sails',{width,height,depth,fallback:()=>gate.add(game)});
    place(arch,f*course.lengthM,0);
  }
  const placements=session.data.shoreScenery;
  const sites=course.track.theme==='town' ? [...placements,...placements.map(p=>({...p,station:(p.station+.034)%1,offset:p.offset+2.3}))] :
    course.track.theme==='hill'?placements.filter((_,i)=>i%3===0):placements;
  const landmarks=session.data.duskSites.filter(site=>site.track===course.track.id);
  const buildings={'roof-kiln':roofKiln,'ridge-winch':ridgeWinch,'inlet-beacon':inletBeacon,'shed-silk':shedModel,'dock-house':dockModel};
  for(const site of landmarks){
    const model=buildings[site.site]??shedModel;
    const [width,height,depth]=model.size;
    const obj=wing.slot3d(site.site,{width,height,depth,fallback:()=>model.add(game)});
    place(obj,site.station*course.lengthM,site.offset,site.angle,site.size,false);
    guard(obj,Math.hypot(width,depth)/2,height);
  }
  if(!landmarks.length)sites.forEach(site=>{
    const obj=site.site==='dock'?wing.slot3d('dock-house',{width:7.45,height:5.14,depth:4.73,fallback:()=>dockModel.add(game)}):
      wing.slot3d('shed-silk',{width:7.45,height:5.14,depth:4.73,fallback:()=>shedModel.add(game)});
    place(obj,site.station*course.lengthM,site.side*site.offset,site.angle,site.size,false);
    guard(obj,4.45,5.14);
  });
  if(!landmarks.length)session.data.groves.filter(row=>row.bank==='outer').forEach(({station:f},i)=>{
    const count=i%3===0?3:4;
    for(let j=0;j<count;j++){
      const willow=course.track.theme==='hill'?i%11===0:i%3===0||i>9;
      const tree=willow?wing.slot3d('tree-willow',{width:3.25,height:3.5,depth:2.7,fallback:()=>willowModel.add(game)}):
        wing.slot3d('tree-fir',{width:2.7,height:5.1,depth:2.7,fallback:()=>firModel.add(game)});
      place(tree,f*course.lengthM+j*2.81,9.8+(i*3+j*5)%12,i+j*.89,.83+(i*7+j*3)%9*.075,false);
      guard(tree,willow?1.85:1.42,willow?3.6:5.2);
    }
  });
  // Low inside-bank willows in the dry reaches leave the open-water section unobstructed.
  for(const {station:f} of session.data.groves.filter(row=>row.bank==='inner')){
    const tree=wing.slot3d('tree-willow',{width:3.25,height:3.5,depth:2.7,fallback:()=>willowModel.add(game)});
    place(tree,f*course.lengthM,-9.2,f*7,.87,false);
    guard(tree,1.85,3.6);
  }
  const layout=featuresFor(course);
  const lip=sampleLake(course,layout.ramp),deckNose=sampleLake(course,layout.landingStart);
  const nosePoint={x:-deckNose.x,y:deckNose.y+.45,z:deckNose.z};
  const pierYaw=Math.atan2(lip.x-deckNose.x,deckNose.z-lip.z);
  for(const delta of [-18,-13,layout.landingStart-layout.ramp+5]){
    for(const side of [-1,1]){
      const reeds=wing.slot3d('reeds-bank',{width:1.3,height:1.64,depth:1.15,fallback:()=>reedClump.add(game)});
      place(reeds,layout.ramp+delta,side*(course.track.widthM/2+4.5),delta*.3,.85,false);
    }
  }
  const obstacles=layout.obstacles.map(o=>{
    const id=o.kind;
    const obj=wing.slot3d('obstacle-'+id,{width:id==='basket'?1.4:2.12,height:id==='basket'?.66:1.1,depth:.72,fallback:()=>barrierModel(id).add(game)});
    const p=(o.branch?sampleBranch:sampleCourse)(course,o.stationM,o.offsetM);
    obj.x=-p.x;obj.y=p.y+.09;obj.z=p.z;obj.rotationY=-p.yaw*DEG;props.push(obj);return obj;
  });
  const reedGate:{flag:PlayThing3D;yaw:number;side:number}[]=[];
  const lakeFlags:{flag:PlayThing3D;y:number}[]=[];
  for(const s of [layout.branchStart,layout.branchEnd,layout.ramp-23,layout.ramp-12]){
    const path=s===layout.branchStart||s===layout.branchEnd?sampleBranch:sampleLake;
    for(const side of [-1,1]){
      const p=path(course,s,side*(path===sampleBranch?2.12:4.8));
      const flag=wing.slot3d('fork-reed',{width:.97,height:2.05,depth:.14,fallback:()=>forkFlag.add(game)});
      flag.x=-p.x;flag.y=p.y;flag.z=p.z;flag.rotationY=-p.yaw*DEG;props.push(flag);
      if(s===layout.branchStart)reedGate.push({flag,yaw:flag.rotationY+(side<0?180:0),side});
      if(path===sampleLake)lakeFlags.push({flag,y:p.y});
    }
  }
  const festival:{kite:PlayThing3D;x:number;y:number;z:number;delay:number;rise:number;bank:number}[]=[];
  const finishEye=sampleCourse(course,-7,-10),finishAim=sampleCourse(course,15,0);
  const riseRate=wing.tune('festivalLift',session.tuning.festivalLift);
  let celebration=0, lakeFraming=0;
  const exhaust=session.data.driftTiers.flatMap(row=>[-1,1].map(wheel=>{
    const color=parseInt(row.color.slice(1),16);
    const trail=createTrail3D({width:.23,endWidth:.035,lifetime:.17,color,endColor:color,opacity:1,endOpacity:.17,blending:'normal'});
    trail.name='wheel-silk-'+wheel+'-'+row.tier;
    game.scene.addChild(trail);
    return {trail,color,tier:row.tier,wheel};
  }));
  const wakeLine=createSilkWake();
  // 世界空间的 GPU 粒子留在生成处。近处每辆车有自己的后轴发射器，远车停发。
  const wheelEffects=cars.map((_,i)=>{
    const mist=Array.from({length:4},()=>createGpuParticles3D({count:i===0?14:6,lifetime:[.15,.5],speed:[1.2,4],direction:[0,1,0],spread:1.2,
      shape:'box',extents:[.12,.02,.10],gravity:[0,-5,0],startSize:[.06,.16],startColor:0xc8f1ef,endColor:0x76aabe,endOpacity:0,space:'world'}));
    const dust=createGpuParticles3D({count:i===0?32:16,lifetime:[.14,.35],speed:[.8,2.2],direction:[0,1,0],spread:1.4,
      shape:'box',extents:[.75,.02,.12],startSize:[.05,.14],startColor:0xdbba7d,endColor:0xb28b71,endOpacity:0,space:'world'});
    mist.forEach((plume,wheel)=>{plume.name="tyre-spray-"+i+"-"+wheel;game.scene.addChild(plume);plume.visible=false;});
    game.scene.addChild(dust);dust.visible=false;
    return {mist,dust};
  });
  const team=cars.map((c,i)=>createKart(game,wing,c.driverId,c.vehicleId,c.partId,false,i===0));
  const sightRay=new Raycaster3D();
  wing.tag(team[0]!.chassis,{id:'player-kart',label:session.data.vehicles.find(row=>row.id===cars[0].vehicleId)?.[wing.language],role:'player',tunableKeys:['chaseFov','cameraDistance']});
  // A feathered contact patch keeps the wheels planted on both shadow-capable and low-quality renderers.
  const positions:number[]=[];
  for(let i=0;i<20;i++){
    const a=i*Math.PI/10,b=(i+1)*Math.PI/10;
    positions.push(0,0,0,Math.cos(a)*1.08,0,Math.sin(a)*1.47,Math.cos(b)*1.08,0,Math.sin(b)*1.47);
  }
  const shadowGeometry=createGeometry3D({positions}),shadowMaterial=createUnlitMaterial3D({color:0x20243a,side:'double',opacity:.24,alphaMode:'blend',depthWrite:false});
  // A hollow landing sight leaves the timber and its centre marks visible through it.
  const sightVertices:number[]=[];
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2,b=(i+1)*Math.PI/2;
    const edge=(angle:number,r:number)=>[Math.cos(angle)*r,0,Math.sin(angle)*r*1.35];
    sightVertices.push(...edge(a,1.05),...edge(b,1.05),...edge(b,.72),...edge(a,1.05),...edge(b,.72),...edge(a,.72));
  }
  const sightGeo=createGeometry3D({positions:sightVertices});
  const sightInk=createUnlitMaterial3D({color:0xffdf76,side:'double'});
  const sight=new Mesh3D(sightGeo,sightInk);sight.castShadow=false;game.scene.addChild(sight);
  const sightBorder=createUnlitMaterial3D({color:0x193940,side:'double'});
  const outline=new Mesh3D(sightGeo,sightBorder);
  outline.castShadow=false;outline.setScale(1.23,1,1.23);outline.setPosition(0,-.022,0);
  sight.addChild(outline);
  const shadows=team.map(()=>{const mesh=new Mesh3D(shadowGeometry,shadowMaterial);mesh.castShadow=false;game.scene.addChild(mesh);return mesh;});
  let packLift=0;
  let fresh=true, cameraYaw=0, fov=54, sparks=0;
  const kick=cars.map(()=>0);
  let seenRelease=cars[0].feature.driftReleased,lastX=cars[0].x,lastZ=cars[0].z;
  const launched=cars.map(c=>c.feature.lastLaunchLap);
  function render(now:CarState[],dt:number,realDt=dt,look=0,landing?:LakeLanding){
    const race=session.race,show=raceShowcase(race,game.reducedMotion);
    const lift=race.rampRaisedAtS===undefined?0:clamp((race.elapsedS-race.rampRaisedAtS)/1.15,0,1);
    const deckY=landscape.raiseRamp(game.reducedMotion?Number(race.rampRaisedAtS!==undefined):lift*lift*(3-2*lift));
    for(const {flag,y} of lakeFlags){flag.y=y+deckY;flag.visible=lift>0;}
    now.forEach((c,i)=>{
      const f=c.feature;
      if(f.gliding&&launched[i]!==f.lastLaunchLap)wing.act(team[i].driver,'jump');
      launched[i]=f.lastLaunchLap;
      const road=f?sampleRoute(course,f,c.stationM):sampleCourse(course,c.stationM);
      // Sample on the same board as the tyres; a look-ahead across the lip would point the nose at the water.
      const behindLip=layout.ramp-(c.stationM%course.lengthM);
      const step=f.lake&&behindLip>=0&&behindLip<.85?-.8:.8;
      const ahead=sampleRoute(course,f,c.stationM+step,c.offsetM);
      const groundHere=sampleRoute(course,f,c.stationM,c.offsetM);
      const slope=Math.atan2((ahead.y-groundHere.y)*Math.sign(step),Math.max(.1,Math.hypot(ahead.x-groundHere.x,ahead.z-groundHere.z)))*DEG;
      const compression=c.wheels.reduce((v,w)=>v+w.compression,0)/Math.max(1,c.wheels.length);
      const lean=f?.chargeS>0 ? Math.sign(c.steer)*Math.min(9,3+6*Math.abs(c.steer)):c.steer*clamp(c.speedMps*.16,0,4.3);
      const bounce=Math.sin(kick[i]!*39)*kick[i]!*.13;
      const y=Math.max(road.y-.05,c.y)+(0.06-compression)*.45+bounce;
      const spin=session.race.items?.seats[i]?.spinS??0;
      const rules=session.data.raceRules[0];
      const fx=wheelEffects[i],near=Math.hypot(c.x-now[0].x,c.z-now[0].z)<34;
      const ground=near&&!f.gliding&&c.speedMps>3&&c.wheels.some(w=>w.grounded);
      const wake=near&&f.gliding&&f.lake&&f.airS>rules.glideKick/rules.glideGravity&&
        c.y-lakeLevelY<3.2&&landscape.height(-c.x,c.z)<lakeLevelY;
      function emit(emitter:typeof fx.dust,active:boolean,x:number,y:number,z:number){
        if(active){
          emitter.setPosition(x,y,z);emitter.setRotation(0,-c.yaw,0);
          if(!emitter.visible)emitter.restart();
          emitter.update(dt);
        }
        emitter.visible=active;
      }
      emit(fx.dust,ground&&c.offRoadS>.08,-c.x+Math.sin(c.yaw)*.96,c.y+.10,c.z-Math.cos(c.yaw)*.96);
      fx.mist.forEach((plume,index)=>{
        if(!ground&&!wake){plume.visible=false;return;}
        const foot=tyreFootprint(index,rules.wheelbase,c.yaw-road.yaw);
        const wet=ground&&!f.lake&&c.wheels[index].grounded&&
          wetSurface(course,c.stationM+foot.along,c.offsetM+foot.across,f.branch);
        const x=c.x+foot.along*road.tx+foot.across*road.rx,z=c.z+foot.along*road.tz+foot.across*road.rz;
        emit(plume,wet||wake&&index>=2,-x,wake?lakeLevelY+.07:c.y+.10,z);
      });
      const pitch=f.gliding?-Math.atan2(rules.glideKick-rules.glideGravity*f.airS,Math.max(1,c.speedMps))*DEG:-slope;
      team[i]!.pose(-c.x,f.gliding?c.y:y,c.z,-c.yaw+(spin>0?spin/rules.itemSpinS*2*Math.PI:0),lean+kick[i]!*Math.sin(kick[i]!*33)*6,pitch,f.wingOpen,-c.steer*c.turn);
      const shade=shadows[i]!;shade.visible=!(f.gliding&&f.lake);shade.setPosition(-c.x,road.y+.055,c.z);shade.setRotation(-slope/DEG,-c.yaw,0);
      kick[i]=Math.max(0,kick[i]!-dt*2.4);
    });
    const c=now[0]!,speed=clamp(c.speedMps/c.top,0,1.15);
    const full=show.speedLines, flying=!!c.feature?.gliding;
    obstacles.forEach((o,i)=>{
      const broken=session.race.brokenObstacles.includes(layout.obstacles[i]!.id);
      if(!fresh&&o.visible&&broken&&Math.hypot(o.x+c.x,o.z-c.z)<40){
        game.burst(o.x,o.y+.53,o.z,{color:0xdca246,count:12,size:.12,speed:3.3,life:.39});
      }
      o.visible=!broken;
    });
    let gateOpen=0;
    for(const kart of now){
      const distance=layout.branchStart-(kart.stationM%course.lengthM);
      if(distance < -7 || distance>18 || kart.finishMs!==null)continue;
      gateOpen=Math.max(gateOpen,clamp((18-distance)/10,0,1)*clamp((distance+7)/5,0,1));
    }
    for(const {flag,yaw,side} of reedGate)flag.rotationY=yaw+side*78*gateOpen;
    const sy=Math.sin(-c.yaw),cy=Math.cos(-c.yaw);
    sparks-=dt;
    const pulse=sparks<=0,charging=c.feature.driftTier;
    const releasing=c.feature.driftBoostS>0?c.feature.lastTier:0;
    const ignition=full&&c.feature.driftReleased!==seenRelease;
    seenRelease=c.feature.driftReleased;
    const moveX=lastX-c.x,moveZ=c.z-lastZ;
    const skipped=Math.hypot(moveX,moveZ)>3.5;
    lastX=c.x;lastZ=c.z;
    if(ignition)for(const side of [-.99,.99]){
      const x=-c.x-sy*1.29+cy*side,z=c.z-cy*1.29-sy*side;
      game.burst(x,c.y+.34,z,{color:0xffe8a4,count:13,size:.16,speed:3.4,life:.21});
    }
    wakeLine.record({x:-c.x,y:c.y,z:c.z,yaw:-c.yaw});
    for(const {trail,color,tier,wheel} of exhaust){
      if(skipped)trail.clear();
      trail.update(dt);
      if(c.finishMs!==null || !(full || tier===(charging||releasing)))continue;
      const rim=wheel*(.76+.16*(tier-1));
      const x=-c.x-sy*1.39+cy*rim,z=c.z-cy*1.39-sy*rim,y=c.y+.29+.043*tier;
      if(full){
        // Feed the entire fan even on the ignition frame or a batched autoplay frame.
        // Keep the three inks separate as they fan out from each tyre.
        trail.clear();trail.width=.29;trail.endWidth=.095;trail.endOpacity=.52;
        const length=3.45+.36*tier;
        for(let j=9;j>=0;j--){
          const t=j/9,side=rim+wheel*(tier-2)*(.54*t)+wheel*.14*t;
          const p=wakeLine.point(1.39+length*t,side,.29+.043*tier+.11*t);
          trail.push(p.x,p.y,p.z);
          if(j)trail.update(trail.lifetime*.89/9);
        }
      }else{
        trail.width=.20;trail.endWidth=.035;trail.endOpacity=.17;
        trail.push(x,y,z);
      }
      if(pulse&&!game.reducedMotion)game.burst(x,y,z,{color,count:full?3:2,life:.18+.04*tier,speed:1.8+.35*tier,size:.075});
    }
    if(pulse&&(charging||releasing))sparks=full?.12:.18;
    if(festival.length){
      celebration+=realDt;
      festival.forEach(({kite,x,y,z,delay,rise,bank},i)=>{
        if(!show.movingKites){
          kite.visible=i%6===0;
          kite.x=x;kite.y=y;kite.z=z;
          kite.node.lookAt(-finishEye.x,finishEye.y+4,finishEye.z);
          kite.node.rotateOnAxis([0,0,1],bank/DEG);
          return;
        }
        const age=celebration-delay;
        kite.visible=age>=0;
        if(age<0)return;
        const lift=1-Math.exp(-age*riseRate);
        kite.y=y-rise*(1-lift)+.12*Math.sin(age*1.4+i);
        kite.x=x+.14*Math.sin(i+age*.8);kite.z=z+.11*Math.sin(age+i*.9);
        // A released sail hangs from its line and rolls in its own plane. Aim the printed face at the finish bank.
        kite.node.lookAt(-finishEye.x,finishEye.y+4,finishEye.z);
        kite.node.rotateOnAxis([0,1,0],.055*Math.sin(age*.93+i));
        kite.node.rotateOnAxis([0,0,1],(bank+(1-lift)*9+3*Math.sin(i+age))/DEG);
      });
    }
    const a=fresh?1:1-Math.exp(-Math.max(0,dt)*10);
    // 从临水侧后方追拍。瞄点沿实际着陆木台插值，给横向修正和水中倒影同时留白。
    const lakeShot=show.finalLake;
    const local=((c.stationM%course.lengthM)+course.lengthM)%course.lengthM;
    const approachingLake=c.finishMs===null && c.completedLaps===session.race.lapGoal-1 && local<layout.ramp;
    const approach=clamp((local-layout.ramp+40)/23,0,1);
    const framing=!show.lakeCamera?0:approachingLake?approach:lakeShot&&(flying||c.feature.lastLaunchLap!==c.completedLaps)?1:0;
    lakeFraming+=(framing-lakeFraming)*(fresh?1:1-Math.exp(-Math.max(0,dt)*5.5));
    const descent=clamp((c.feature.airS-.9)/.75,0,1);
    // Anchor the orbit to the two banks so the curved landing boards never swing it back into the road.
    const others=now.slice(1),warning=!!race.items?.seats[0]?.warnings?.length;
    const desiredLift=packClearance(c,others,warning);
    packLift+=(desiredLift-packLift)*(fresh||skipped?1:1-Math.exp(-dt*(desiredLift>packLift?(warning?14:7):2.5)));
    const crowded=packLift*(1-lakeFraming);
    const route=sampleRoute(course,c.feature,c.stationM+2);
    const chaseHeading=-c.yaw+angleDelta(-route.yaw,-c.yaw)*crowded*.60;
    const heading=chaseHeading+angleDelta(pierYaw,chaseHeading)*lakeFraming;
    cameraYaw+=angleDelta(heading+look*(game.reducedMotion?.35:.78),cameraYaw)*(skipped?1:a);
    // Stay behind the pilot but clear the ramp edge so its boards do not mask the moving reflection.
    const lipReveal=clamp((local-layout.ramp+9)/9,0,1);
    const shoreArm=-(6.4+8*lipReveal)*lakeFraming;
    const pastPier=Math.max(0,(c.x-deckNose.x)*deckNose.tx+(c.z-deckNose.z)*deckNose.tz);
    const distance=wing.tune('cameraDistance',session.tuning.cameraDistance)+(game.reducedMotion?0:.69*speed+(full?1.05:flying?1.1:0))+(3.5+pastPier*.22)*lakeFraming+2.35*crowded;
    const sx=Math.sin(cameraYaw),cz=Math.cos(cameraYaw);
    const eyeX=-c.x-sx*distance+cz*shoreArm;
    const eyeZ=c.z-cz*distance-sx*shoreArm;
    const chaseY=c.y+3.48+.60*speed+4.25*packLift;
    const eyeY=chaseY*(1-lakeFraming)+(c.y+7.4-.6*descent)*lakeFraming;
    // Follow the live chassis through each batched replay step. Damp the orbit above,
    // not the player's world position: the two can advance tens of metres in one update.
    const follow=skipped?1:lakeFraming+a*(1-lakeFraming);
    if(!fresh){game.camera.x+=moveX;game.camera.z+=moveZ;}
    game.camera.x+=(eyeX-game.camera.x)*follow;game.camera.y+=(eyeY-game.camera.y)*follow;game.camera.z+=(eyeZ-game.camera.z)*follow;
    // Lift the boom above a rising bank, including the ground between the eye and the cockpit.
    for(let i=1;i<=6;i++){
      const t=i/6,x=-c.x+(game.camera.x+c.x)*t,z=c.z+(game.camera.z-c.z)*t;
      const floor=landscape.height(x,z)+.45;
      game.camera.y=Math.max(game.camera.y,c.y+1.25+(floor-c.y-1.25)/t);
    }
    const targetFov=wing.tune('chaseFov',session.tuning.chaseFov)+(game.reducedMotion?0:19*clamp(c.speedMps/34,0,1)+(full?10:flying?6:0));
    const framedFov=targetFov+(68-targetFov)*lakeFraming;
    fov+=(framedFov-fov)*a;
    const aimDistance=4.25+speed-2.6*lakeFraming-1.10*crowded;
    const pier=sampleLake(course,layout.landingStart+1.5,clamp(c.offsetM,-2.7,2.7));
    const land=landing?.kind==='deck'?landing:pier;
    const onLip=local<=layout.ramp+session.data.raceRules[0].wheelbase &&
      (local<=layout.ramp || c.wheels.some(wheel=>wheel.grounded));
    sight.visible=lakeShot&&(flying?landing?.kind==='deck':
      c.feature.lastLaunchLap!==c.completedLaps&&local>=layout.ramp-18&&onLip);
    if(sight.visible){
      sight.setPosition(-land.x,land.y+.19,land.z);sight.setRotation(0,-land.yaw,0);
    }
    const deckMix=lakeFraming*Math.min(.40,5/Math.max(1,Math.hypot(c.x-land.x,c.z-land.z)));
    let aimX=(-c.x+sx*aimDistance)*(1-deckMix)-land.x*deckMix;
    const mirrorFraming=lakeFraming*lipReveal;
    let aimY=c.y+1.02-clamp((c.y+.57-lakeLevelY)*.58,0,3.4)*mirrorFraming;
    let aimZ=(c.z+cz*aimDistance)*(1-deckMix)+land.z*deckMix;
    const pilot={x:-c.x,y:c.y+1.4+c.feature.wingOpen*.45,z:c.z};
    // Use the nearer rear corner on turns. Keep the existing lake and finish shots.
    if (c.finishMs === null && lakeFraming < 1) {
      const eye = game.camera;
      const rearX = pilot.x + Math.sin(c.yaw) * 1.54;
      const rearZ = pilot.z - Math.cos(c.yaw) * 1.54;
      const offsetX = Math.cos(c.yaw) * .91, offsetZ = Math.sin(c.yaw) * .91;
      const rearRange = Math.min(
        Math.hypot(rearX + offsetX - eye.x, rearZ + offsetZ - eye.z),
        Math.hypot(rearX - offsetX - eye.x, rearZ - offsetZ - eye.z)
      );
      const safeY = chaseAimHeight(eye.y, c.y, rearRange, Math.hypot(aimX-eye.x,aimZ-eye.z), aimY, fov);
      aimY += (safeY - aimY) * (1 - lakeFraming);
    }
    if(lakeFraming>.001){
      const pair=framePair(game.camera,pilot,nosePoint);
      aimX+=(pair.x-aimX)*lakeFraming;aimY+=(pair.y-aimY)*lakeFraming;aimZ+=(pair.z-aimZ)*lakeFraming;
      if(flying){
        // Keep the reflected kite above the bottom driving controls on high ridge launches.
        // Hold the bearing on the pier and reserve headroom for the real sail.
        const eye=game.camera,range=Math.max(.1,Math.hypot(pilot.x-eye.x,pilot.z-eye.z));
        const pitchTo=(height:number)=>Math.atan2(height-eye.y,range);
        const aimRange=Math.max(.1,Math.hypot(aimX-eye.x,aimZ-eye.z));
        const pitch=Math.atan2(aimY-eye.y,aimRange),fovRad=fov/DEG;
        const mirrorLimit=pitchTo(2*lakeLevelY-pilot.y)+fovRad*.28;
        const framed=Math.max(pitchTo(pilot.y+1)-fovRad*.36,Math.min(pitch,mirrorLimit+fovRad*.08));
        aimY+=(eye.y+Math.tan(framed)*aimRange-aimY)*lakeFraming;
      }
    }
    game.camera.fov=fov;
    if(festival.length){
      // After the headline clears, hand the camera back to the kart coasting into its bay.
      const t=clamp((celebration-session.data.raceRules[0].finishShotS)/1.2,0,1),follow=game.reducedMotion?0:t*t*(3-2*t),fixed=1-follow;
      game.camera.x=-finishEye.x*fixed+eyeX*follow;
      game.camera.y=(finishEye.y+4)*fixed+eyeY*follow;
      game.camera.z=finishEye.z*fixed+eyeZ*follow;
      game.camera.fov=58*fixed+fov*follow;
      aimX=-finishAim.x*fixed+aimX*follow;aimY=(finishAim.y+6)*fixed+aimY*follow;aimZ=finishAim.z*fixed+aimZ*follow;
    }
    game.camera.lookAt(aimX,aimY,aimZ);
    const line=sampleRoute(course,c.feature,c.stationM+Math.max(10,c.speedMps*.7),c.offsetM*.30);
    const targets=[pilot,lakeShot?nosePoint:{x:-line.x,y:line.y+.85,z:line.z}];
    for(const {actor,box} of scenery)actor.visible=!targets.some(p=>obscures(game.camera,p,box));
    banks.clearView(game.camera,targets);
    // PlayCamera applies its target at the end of the stage update. Synchronise the
    // native camera before Water3D draws this frame's racers into its planar target.
    game.camera.node.setPosition(game.camera.x,game.camera.y,game.camera.z);
    game.camera.node.lookAt(aimX,aimY,aimZ);
    game.app.renderer.postProcess.bloomIntensity=roadBloom*(1-lakeFraming);
    // The mirror sees the whole pack, even when a kart crosses the main camera's near field.
    for(let i=1;i<now.length;i++)team[i].showSolid();
    const showSight=sight.visible;
    sight.visible=false;
    landscape.update(Math.max(0,dt),lakeFraming);
    sight.visible=showSight;
    if(!festival.length){
      const actor=team[0],wingTip=actor.open.visible?actor.open:actor.kite;
      const protectedPoints=[pilot,...actor.rearTargets(),
        {x:actor.livery.x,y:actor.livery.y+.19,z:actor.livery.z},
        {x:wingTip.x,y:wingTip.y+.64,z:wingTip.z}];
      if(sight.visible)protectedPoints.push(nosePoint,{x:-land.x,y:land.y+.22,z:land.z});
      const lanePoints:ViewPoint[]=[];
      if(crowded>.15&&!flying&&!c.feature.lake){
        const edge=(c.feature.branch?session.data.raceRules[0].branchWidthM:course.widthM)/2-.18;
        for(const distance of [-.7,1.7,4.3]){
          for(const side of [-1,1]){
            const offset=clamp(c.offsetM+side*2.5,-edge,edge);
            const p=sampleRoute(course,c.feature,c.stationM+distance,offset);
            if(Math.abs(offset-c.offsetM)<1.3||others.some(n=>Math.abs(n.y-p.y)<2.5&&underKart(p.x,p.z,n)))continue;
            lanePoints.push({x:-p.x,y:p.y+.10,z:p.z});
          }
        }
      }
      for(let i=1;i<now.length;i++){
        const other=now[i];
        const envelope={x:-other.x,y:other.y-.20,z:other.z,radius:1.95+other.feature.wingOpen,height:3+other.feature.wingOpen};
        const nearRays=protectedPoints.filter(point=>obscures(game.camera,point,envelope,.1));
        if(nearRays.length)team[i].yieldSight(game.camera,nearRays,sightRay);
        const roadRays=lanePoints.filter(point=>obscures(game.camera,point,envelope,.1));
        if(roadRays.length)team[i].yieldSight(game.camera,roadRays,sightRay,true);
      }
    }
    fresh=false;
  }
  render(cars,0);
  return {render,get showingFinish(){return festival.length>0&&celebration<session.data.raceRules[0].finishShotS;},cast(index:number){wing.act(team[index].driver,'attack');},
    hit(index:number){if(!team[index])return;kick[index]=1;wing.act(team[index]!.driver,'hit');},
    finish(index:number){
      if(team[index])wing.act(team[index]!.driver,'cheer');
      if(festival.length||!raceShowcase(session.race,game.reducedMotion).festival)return;
      // Two banks send a flight of paper over the road; leave a window in the middle for the finish banner.
      const axisX=finishEye.x-finishAim.x,axisZ=finishAim.z-finishEye.z;
      const span=Math.hypot(axisX,axisZ),fx=axisX/span,fz=axisZ/span;
      const skyline=(finishAim.y+2-finishEye.y)/span;
      for(let i=0;i<36;i++){
        const row=Math.floor(i/8),column=Math.floor(i%8/2),side=i%2?1:-1;
        const crest=i>=32;
        const across=crest?(i-33.5)*.15:side*(.224+.195*column+.050*Math.sin(row*2+column));
        const outerDip=Math.max(0,column-1)*.034*(1-row/4);
        const archLift=row===3&&side>0?.039*Math.sin(Math.PI*(column+.5)/4):0;
        const altitude=crest?.435+.019*Math.cos(i*2):.340-row*.108+.014*Math.cos(column*1.6+side+row)-outerDip+archLift;
        const depth=crest?35+(i%3)*2:26+(3-row)*3.4+(i*7%9)*.46;
        const x=-finishEye.x+(fx-fz*across)*depth;
        const z=finishEye.z+(fz+fx*across)*depth;
        const y=finishEye.y+4+(skyline+altitude)*depth;
        const id=session.data.drivers.find(driver=>driver.id===cars[(i*3+row)%cars.length]!.driverId)?.art??session.data.drivers[0].art;
        const k=wing.slot3d('festival-sail-'+id,{width:3.5,height:3.3,depth:.22,fallback:()=>releasedKite(id).add(game)});
        const delay=game.reducedMotion?0:crest?.24+(i-32)*.13:.17*row+.070*((column*3+row)%4)+(side>0?.085:0);
        const rise=depth*(.14+.025*((i*3)%5));
        const bank=side*(6+((i*5)%14));
        k.x=x;k.z=z;k.y=y-rise;k.visible=delay===0;
        k.scale=depth*(crest?.028:.027+.002*row+.003*Math.sin(i*1.8));
        k.node.lookAt(-finishEye.x,finishEye.y+4,finishEye.z);
        festival.push({kite:k,x,y,z,delay,rise,bank});
      }
    },
    dispose(){banks.dispose();for(const {kite} of festival)game.remove(kite);for(const n of [...exhaust.map(e=>e.trail),...wheelEffects.flatMap(e=>[...e.mist,e.dust])]){n.removeFromParent();n.dispose();}for(const k of team)k.dispose();for(const p of props)game.remove(p);
      for(const s of shadows)s.removeFromParent();sight.removeFromParent();sightGeo.dispose();sightInk.dispose();sightBorder.dispose();shadowGeometry.dispose();shadowMaterial.dispose();landscape.dispose();}
  };
}
