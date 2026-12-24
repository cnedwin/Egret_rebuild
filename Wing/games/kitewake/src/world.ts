import {raceShowcase} from './showcase.ts';
import { type Object3D, type Play3DGame, type PlayThing3D, createTrail3D, createGpuParticles3D, createGeometry3D, createUnlitMaterial3D, createWater3D, type Material3D, Mesh3D, Raycaster3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import {angleDelta, buildCourse, clamp, sampleCourse, type Course} from './course.ts';
import { session } from './session.ts';
import type {LakeLanding} from './race-features.ts';
import {wetSurface,tyreFootprint,featuresFor,sampleBranch,sampleLake,sampleRoute} from './course-features.ts';
import {backlit,openSail,releasedKite,reedClump,barrierModel,forkFlag,paperCuts,prizeTail} from './festival-models.ts';
import {scarves} from './drivers.ts';
import {createStreamers,knotOf,placeOf,type Streamer} from './streamers.ts';
import type {CarState} from './state.ts';
import {carModel, ferryModel, steerWheelModel, rearWheelModel, plainModel, finModel, braceModel, personalLivery, wheelTally, foldedSail, driverModel, gateModel, firGate, lanternGate, dockModel, shedModel, firModel, willowModel} from './models.ts';
import {createBanks} from './banks.ts';
import {createLandscape,lakeLevelY,paintSky,quayFloor} from './landscape.ts';
import {createSilkWake} from './silk-wake.ts';
import {tileGate,shuttleGate,cloudGate,roofKiln,ridgeWinch,inletBeacon} from './dusk-landmarks.ts';

import {worldLook} from './kit/model3d.ts';
import {obscures,framePair,chaseAimHeight,packClearance,rearPressure,blocksChase,followsKart,selectRaceOutput,underKart,type SceneryBox,type ViewPoint} from './sightline.ts';

const DEG=180/Math.PI;
type Wing=WingContext<Play3DGame>;
/** The evening breeze over the bay, in metres a second. */
const BREEZE:readonly [number,number,number]=[-3.6,.5,1.1];

/** 开启全场景级联实时方向光阴影，使赛车、门架、树木、染坊与渡亭在霞光路面上投下柔和斜长投影。 */
export function enableDuskShadows(game:Play3DGame):void {
  selectRaceOutput(game.app);
  game.app.renderer.shadowsEnabled=true;
  game.sun.castShadow=true;
  game.sun.shadow.mapSize=2048;
  game.sun.shadow.cascades=2;
  game.sun.shadow.radius=2.2;
  game.sun.shadow.bias=-0.0004;
  game.sun.shadow.normalBias=0.035;
  game.sun.shadow.near=0.5;
  game.sun.shadow.far=165;
}

/** 车架、四只独立自转车轮、联动握盘车手和随风呼吸的纸鸢分别装配。 */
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
  const rearModel=rearWheelModel(ferry);
  const rearWheels=[-1,1].map(side=>({side,wheel:rearModel.add(game)}));
  const part=partArt==='fin'
    ? wing.slot3d('part-fin',{width:2.20,height:.88,depth:.36,fallback:()=>finModel.add(game)})
    : partArt==='brace'
      ? wing.slot3d('part-brace',{width:1.88,height:.71,depth:.35,fallback:()=>braceModel.add(game)})
      : wing.slot3d('part-plain',{width:1.92,height:.31,depth:.48,fallback:()=>plainModel.add(game)});
  const driver=wing.slot3d('driver-'+driverArt,{width:.82,height:1.03,depth:.66,fallback:()=>driverModel(driverArt).add(game)});
  const look=driver.node.getObjectByName('look');
  const scarf=knotOf(driver,'kerchief');
  if(scarf && look) {
    const [x,y,z]=scarf.position;
    scarf.removeFromParent();
    look.addChild(scarf);
    scarf.setPosition(x-look.position[0],y-look.position[1],z-look.position[2]);
  }
  const livery=wing.slot3d('livery-'+driverArt,{width:1.86,height:.35,depth:.85,fallback:()=>personalLivery(driverArt).add(game)});
  const kite=wing.slot3d('kite-folded-'+driverArt,{width:1.56,height:1.16,depth:.98,fallback:()=>foldedSail(driverArt,marked).add(game)});
  const open=wing.slot3d('kite-open-'+driverArt,{width:4.32,height:2.03,depth:2.35,fallback:()=>openSail(driverArt,marked).add(game)});
  open.visible=false;
  const ribbon=session.data.cupRewards.find(r=>r.id===session.profile.equippedRibbon && session.loadout.driverId===driverId);
  const tail=ribbon?wing.slot3d('ribbon-tail-'+ribbon.art,{width:.23,height:.11,depth:.78,fallback:()=>prizeTail(ribbon.id,parseInt(ribbon.color.slice(1),16)).add(game)}):undefined;

  // The silk that streams from the kart: both tails of its kite, the ends of a scarf and a prize ribbon.
  // `out` leads a band to its own side of the kart, so the rider stays in sight from behind.
  const ties:{band:Streamer;out:number;knot:()=>Object3D|undefined}[]=[];
  const cut=paperCuts[driverArt]??paperCuts.sui!;
  for(const side of [-1,1]){
    const name=side<0?'tail-left':'tail-right',folded=knotOf(kite,name),spreadOut=knotOf(open,name);
    if(folded||spreadOut)ties.push({band:{length:inspection?1.75:2.3,width:inspection?.12:.15,colors:[cut.band,cut.band,cut.silk],hem:cut.silk},
      out:side,knot:()=>open.visible?spreadOut:folded});
  }
  if(scarf)for(const [i,colors] of (scarves[driverArt]??[]).entries())
    ties.push({band:{length:.7-.14*i,width:.058,colors},out:.35-.7*i,knot:()=>scarf});
  const prize=tail&&knotOf(tail,'prize');
  if(prize&&ribbon){
    const color=parseInt(ribbon.color.slice(1),16);
    ties.push({band:{length:1.5,width:.13,colors:[color],hem:0xffe6ad},out:0,knot:()=>prize});
  }
  const course={yaw:0,speed:0,unfolded:0};

  function pose(x:number,y:number,z:number,yaw:number,lean=0,pitch=0,spread=0,steerDeg=0,spins?:readonly number[],flutterPhase=0,speedMps=0){
    const sx=Math.sin(yaw),cz=Math.cos(yaw);
    course.yaw=yaw;course.speed=Math.abs(speedMps);course.unfolded=spread;
    chassis.x=x;chassis.y=y;chassis.z=z;chassis.rotationY=yaw*DEG;chassis.rotationZ=lean;chassis.rotationX=pitch;
    function mount(thing:PlayThing3D,along:number,up:number,across=0){
      const tiltedUp=up*Math.cos(lean/DEG)+across*Math.sin(lean/DEG), side=across*Math.cos(lean/DEG)-up*Math.sin(lean/DEG);
      const forward=along*Math.cos(pitch/DEG)+tiltedUp*Math.sin(pitch/DEG);
      thing.x=x+sx*forward+cz*side;thing.z=z+cz*forward-sx*side;
      thing.y=y+tiltedUp*Math.cos(pitch/DEG)-along*Math.sin(pitch/DEG);
      thing.rotationY=yaw*DEG;thing.rotationZ=lean;thing.rotationX=pitch;
    }
    const frontR=.32;
    frontWheels.forEach(({wheel,side},idx)=>{
      mount(wheel,.81,frontR,side*.89);
      wheel.rotationY+=steerDeg;
      const spinAngle=spins?.[idx]??0;
      if(spinAngle!==0)wheel.node.rotateOnAxis([1,0,0],spinAngle);
      // Shift grounded slot origin (0,0,0) so rotation pivots around the true axle centre (0, frontR, 0)
      const q=wheel.node.quaternion;
      const qx=q[0]!,qy=q[1]!,qz=q[2]!,qw=q[3]!;
      const dx=-frontR*2*(qx*qy-qw*qz);
      const dy=-frontR*(1-2*(qx*qx+qz*qz));
      const dz=-frontR*2*(qy*qz+qw*qx);
      wheel.node.setPosition(wheel.x+dx,wheel.y+dy,wheel.z+dz);
    });
    rearWheels.forEach(({wheel,side},idx)=>{
      mount(wheel,-1.03,.365,side*.94);
      const spinAngle=spins?.[idx+2]??0;
      if(spinAngle!==0)wheel.node.rotateOnAxis([1,0,0],spinAngle);
    });
    // Seat driver so outstretched hands wrap directly onto steering wheel rim, leaning & looking into corner apex!
    mount(driver,-.18,ferry?.56:.58);
    const steerNorm=clamp(steerDeg/28,-1.2,1.2);
    // The palms stay on the wheel. Turn the gaze independently.
    const still=game.reducedMotion;
    const running=still?0:Math.min(1,Math.abs(speedMps)/19);
    const beat=Math.sin(flutterPhase*11.2);
    driver.rotationZ+=steerNorm*(look?2.5:6.5);
    driver.rotationY+=steerDeg*(look?.11:.38);
    look?.setRotation(.085*running-.16*spread+.017*running*beat,steerNorm*.32,steerNorm*.093);

    mount(livery,-1.28,ferry?.38:.41);
    const windTremor=game.reducedMotion?0:Math.sin(flutterPhase*(3.6+speedMps*.24))*(1.6+Math.min(4.2,speedMps*.13));
    const windPitch=game.reducedMotion?0:Math.cos(flutterPhase*(2.7+speedMps*.18))*(1.2+Math.min(2.8,speedMps*.08));
    mount(kite,-.90,ferry?.80:.86,inspection?.44:.34);
    kite.rotationZ-=(inspection?11:14)+windTremor+steerNorm*4.5;
    kite.rotationY+=(inspection?36:11)+steerNorm*5.2;
    kite.rotationX-=(inspection?14:12)+windPitch;
    // 赛道上收拢的纸鸢斜绑在座后、贴近尾箱平放：追尾镜头里不再挡住车手与车身。
    if(!inspection){
      mount(kite,-.72,ferry?.83:.88,.16);
      kite.rotationX=pitch-38-windPitch*.6;
      kite.rotationZ=lean-6-windTremor*.5-steerNorm*3;
      kite.scale=.675;
    }
    open.visible=spread>.01;kite.visible=!open.visible;
    if(open.visible){
      mount(open,-.88,.90+.16*spread,.34*(1-spread));
      open.rotationX=pitch*.3+windPitch*.45;
      const unfold=game.reducedMotion?spread:spread*(2-spread);
      open.scale=.31+.69*unfold;
      open.rotationZ-=13*(1-spread)-windTremor*.55-steerNorm*4;
    }
    if(tail){
      mount(tail,-1.22,.75);
      tail.rotationY+=windTremor*2.2;
    }
    mount(part,-1.32,ferry?.71:.77);
    if(tally)mount(tally,-1.61,.54);
  }
  const body=[chassis,driver,livery,part,...frontWheels.map(f=>f.wheel),...rearWheels.map(r=>r.wheel)];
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
  // A pursuer between the camera and rear axle must recede as one kart. Fading only
  // intersected triangles leaves a floating driver and wheels in front of the player.
  const hidden:typeof components=[];
  function showSolid(){
    for(const part of hidden)part.visible=true;
    hidden.length=0;
    for(const [mesh,material] of original)mesh.material=material;
    original.clear();
  }
  function clearRear(){
    for(const part of components){
      if(!part.visible)continue;
      hidden.push(part);
      part.visible=false;
    }
  }
  /** Whether a part of the kart now lets the view through: its silk then folds away. */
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
    return original.size>0;
  }
  return {showSolid,clearRear,yieldSight,chassis,driver,livery,kite,part,open,tail,pose,ties,course,
    rearTargets(){
      if(!tally)return [];
      const yaw=tally.rotationY/DEG;
      return [-.77,0,.77].map(side=>({x:tally.x+Math.cos(yaw)*side,y:tally.y+.26,z:tally.z-Math.sin(yaw)*side}));
    },
    dispose(){showSolid();for(const mat of translucent.values())mat.dispose();for(const node of components)game.remove(node);}
  };
}

/**
 * The silk of these karts, moved together after their poses. A kart that gives way to the camera folds its silk away.
 * `bow` is a wind that meets each kart head on, whichever way it faces: with it the silk of a kart at rest streams too.
 */
export function hangKartSilk(game:Play3DGame,karts:readonly ReturnType<typeof createKart>[],breeze=BREEZE,bow=0){
  const ties=karts.flatMap((kart,index)=>kart.ties.map(tie=>({kart,index,...tie})));
  const silk=createStreamers(game,ties.map(tie=>tie.band),{name:'kart-silk'});
  return {
    update(dt:number,shown:(index:number)=>boolean=()=>true){
      ties.forEach(({kart:{course:{yaw,speed,unfolded},chassis},index,out,knot},n)=>{
        // The air behind a kart opens to both sides and carries the bands up from the tail bar.
        const wake=out*(1.3+speed*.52),to=knot(),c=Math.cos(yaw),s=Math.sin(yaw);
        // A creator's own kite may have no knots: nothing streams from it.
        if(!to){silk.hide(n);return;}
        silk.hold(n,placeOf(to),[breeze[0]+c*wake-s*bow,breeze[1]+speed*.16,breeze[2]-s*wake-c*bow],
          {shown:shown(index),to,floor:unfolded>.01?-Infinity:chassis.y,stretch:1+.4*unfolded});
      });
      silk.update(dt,game.reducedMotion);
    },
    hide(index:number){ties.forEach((tie,n)=>{if(tie.index===index)silk.hide(n);});},
    settle:silk.settle,dispose:silk.dispose
  };
}
/** The long tail of a kite in the sky, with paper bows in the colours of its silk. */
function kiteTail(art:string):Streamer {
  const {silk}=paperCuts[art]??paperCuts.sui!,[warm,dyed]=backlit[art]??backlit.sui!;
  return {length:4.1,width:.2,colors:[silk,0xfff1cc,silk,warm],bows:4,bowColor:dyed,weight:1.1};
}

/**
 * 标题页实时 3D 霞渡金霞展台场景：
 * 金霞潋滟江湾、临江重檐渡亭、晒绢染坊、轻拂堤柳、群鸢凌空，以及停在青石渡阶旁随风呼吸的主角竹木飞鸢赛车。
 */
export function createTitleShowcase(game:Play3DGame,wing:Wing){
  game.look({background:0xf49d43,sky:0xfff2d7,ground:0x546073,light:1.06,
    sun:0xffd292,sunIntensity:1.87,sunFrom:[-.7,.42,-.53],fog:.003});
  worldLook(game,{bloom:.19,occlusion:.37,vignette:.1,saturation:1.03,contrast:1.06,
    rim:{from:[.52,.35,.78],color:0xffc369,intensity:.84}});
  enableDuskShadows(game);
  game.camera.node.far=580;

  const refCourse=session.course ?? buildCourse(session.data.tracks[0]!);
  const sky=paintSky(refCourse);
  sky.mesh.setRotation(0,.58,0);
  game.scene.addChild(sky.mesh);

  const waterY=-.78;
  const water=createWater3D({width:420,depth:420,segments:32,roughness:.48,
    amplitude:.016,rippleStrength:.020,wavelength:7.5,speed:.52,clarity:0,reflectionSize:512});
  const mirrorMat=Array.isArray(water.material)?water.material[0]!:water.material;
  mirrorMat.color.set([.065,.14,.19]);
  mirrorMat.metallic=.95;
  mirrorMat.reflectionDistortion=.016;
  mirrorMat.reflectionStrength=.74;
  water.setPosition(0,waterY,0);
  game.scene.addChild(water);

  const quay=quayFloor();
  game.scene.addChild(quay.mesh);

  const props:PlayThing3D[]=[];
  const addProp=(thing:PlayThing3D,x:number,y:number,z:number,rotY=0,scale=1)=>{
    thing.x=x;thing.y=y;thing.z=z;thing.rotationY=rotY;thing.scale=scale;props.push(thing);return thing;
  };

  // Double-eave ferry pavilion overhanging the river edge + silk-drying workshop behind
  addProp(wing.slot3d('dock-house',{width:7.45,height:5.14,depth:4.73,fallback:()=>dockModel.add(game)}),4.7,waterY-.055,20.6,153,.83);
  addProp(wing.slot3d('shed-silk',{width:7.45,height:5.14,depth:4.73,fallback:()=>shedModel.add(game)}),-12.5,waterY-.09,38.5,174,.70);

  // Swaying waterfront weeping willows, river firs & golden shoreline reeds
  const willows=[
    addProp(wing.slot3d('tree-willow',{width:3.25,height:3.5,depth:2.7,fallback:()=>willowModel.add(game)}),-7.32,-.32,4.65,18,1.34),
    addProp(wing.slot3d('tree-willow',{width:3.25,height:3.5,depth:2.7,fallback:()=>willowModel.add(game)}),11.2,0,-.8,-42,1.26)
  ];
  addProp(wing.slot3d('tree-fir',{width:2.7,height:5.1,depth:2.7,fallback:()=>firModel.add(game)}),-10.5,0,-3.2,12,1.15);
  addProp(wing.slot3d('tree-fir',{width:2.7,height:5.1,depth:2.7,fallback:()=>firModel.add(game)}),-8.4,0,-7.6,68,1.32);
  for(const [rx,rz,rot] of [[-4.8,5.5,15],[-1.9,5.8,-22],[9.8,5.4,35]] as const){
    addProp(wing.slot3d('reeds-bank',{width:1.3,height:1.64,depth:1.15,fallback:()=>reedClump.add(game)}),rx,waterY+.06,rz,rot,.95);
  }

  // The folded sail clears the driver even at the two ends of the camera orbit.
  const loadout=session.loadout;
  const heroKart=createKart(game,wing,loadout.driverId,loadout.vehicleId,loadout.partId,true,true);
  const heroSilk=hangKartSilk(game,[heroKart],[-4.8,1.7,.1]);

  // Soaring backlit swallow kites high over the dusk river bay
  const flying=['sui','yan','lin','ge','cen'];
  const tails=createStreamers(game,flying.map(kiteTail),{name:'sky-tails',glow:true});
  const skyKites=flying.map((art,i)=>{
    const k=wing.slot3d('festival-sail-'+art,{width:3.5,height:3.3,depth:.22,fallback:()=>releasedKite(art).add(game)});
    const bx=-5+i*7.9, by=5.5+(i%3)*1.56, bz=24+(i%2)*8;
    k.x=bx;k.y=by;k.z=bz;k.scale=.76+(i%3)*.12;
    props.push(k);
    return {kite:k,knot:knotOf(k,'tail'),bx,by,bz,phase:i*1.4};
  });

  let age=0, frame=0;
  function step(dt:number){
    age+=dt; frame++;
    const calm=game.reducedMotion;
    // Hero kart sits in the open right-center bay; the left third stays clear for the title scroll card.
    heroKart.pose(-2.55,0,1.75,2.52,0,0,0,12,undefined,age);

    if(!calm){
      willows.forEach((w,i)=>{w.rotationZ=Math.sin(age*1.3+i*1.8)*1.8;});
      skyKites.forEach(({kite,bx,by,bz,phase})=>{
        kite.x=bx+Math.sin(age*.65+phase)*.55;
        kite.y=by+Math.cos(age*.9+phase)*.38;
        kite.z=bz+Math.sin(age*.45+phase)*.35;
        kite.node.lookAt(1.2,1.6,-4.5);
        kite.node.rotateOnAxis([0,0,1],Math.sin(age*1.1+phase)*.11);
      });
    } else {
      skyKites.forEach(({kite})=>kite.node.lookAt(1.2,1.6,-4.5));
    }
    heroSilk.update(dt);
    skyKites.forEach(({kite,knot},i)=>{
      if(knot)tails.hold(i,placeOf(knot),[-2.9-.8*Math.sin(age*.7+i),0,.3],{size:kite.scale});
    });
    tails.update(dt,calm);

    // Gentle cinematic orbit framing the hero kart on right-center & glowing river bay + mountains behind!
    const orbit=calm?0:Math.sin(age*.28)*.08 + game.keys.axis().x*.05;
    const lift=calm?0:Math.cos(age*.22)*.06;
    const camX=-.9+Math.sin(-.34+orbit)*5.6;
    const camZ=1.56-Math.cos(-.34+orbit)*5.6;
    const camY=1.62+lift;
    const aimX=-.25, aimY=.37, aimZ=3.1;
    game.camera.x=camX;game.camera.y=camY;game.camera.z=camZ;game.camera.fov=54;
    game.camera.lookAt(aimX,aimY,aimZ);
    game.camera.node.setPosition(camX,camY,camZ);
    game.camera.node.lookAt(aimX,aimY,aimZ);

    water.update(Math.max(0,dt));
    if(!game.app.view?.paused&&(frame===1||frame%4===0))water.renderReflection(game.app.renderer,game.scene,game.camera.node);
  }
  step(0);
  return {
    step,
    dispose(){
      heroSilk.dispose();tails.dispose();
      heroKart.dispose();
      for(const p of props)game.remove(p);
      for(const m of [sky.mesh,quay.mesh,water])m.removeFromParent();
      sky.dispose();quay.dispose();water.dispose();
    }
  };
}

export function createRaceWorld(game:Play3DGame,wing:Wing,course:Course,cars:CarState[]){
  game.look({background:0xf6ab49,sky:0xffeed3,ground:0x4e6a7a,light:.99,
    sun:0xffd797,sunIntensity:1.8,sunFrom:[-.86,.33,.32],fog:.0013});
  worldLook(game,{bloom:.19,occlusion:.46,vignette:.055,saturation:1.03,contrast:1.055,
    rim:{from:[.6,.32,-.6],color:0xc7dfff,intensity:.55}});
  enableDuskShadows(game);
  game.camera.node.far=595;
  const landscape=createLandscape(game,course);
  const banks=createBanks(game,wing,course,landscape.height);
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
  const gate=gates[course.track.gateModel!]??gateModel;
  for(const f of course.track.gates) {
    const [width,height,depth]=gate.size;
    const arch=wing.slot3d(course.track.gateModel??'gate-sails',{width,height,depth,fallback:()=>gate.add(game)});
    place(arch,f*course.lengthM,0);
  }
  const placements=session.data.shoreScenery;
  const sites=course.track.theme==='town' ? [...placements,...placements.map(p=>({...p,station:(p.station+.034)%1,offset:p.offset+2.3}))] :
    course.track.theme==='hill'?placements.filter((_,i)=>i%3===0):placements;
  const landmarks=session.data.duskSites.filter(site=>site.track===course.track.id);
  const buildings:Record<string,typeof shedModel>={'roof-kiln':roofKiln,'ridge-winch':ridgeWinch,'inlet-beacon':inletBeacon,'shed-silk':shedModel,'dock-house':dockModel};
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
  const festival:{kite:PlayThing3D;knot:Object3D|undefined;x:number;y:number;z:number;delay:number;rise:number;bank:number}[]=[];
  // Which kite flies in each place of the finish. Their tails are woven here, before the race, not at the finish line.
  const flown=Array.from({length:36},(_,i)=>{
    const id=cars[(i*3+Math.floor(i/8))%cars.length]!.driverId;
    return session.data.drivers.find(driver=>driver.id===id)?.art??session.data.drivers[0].art;
  });
  const festivalTails=createStreamers(game,flown.map(kiteTail),{name:'festival-tails',glow:true});
  festivalTails.mesh.visible=false;
  const finishEye=sampleCourse(course,-7,-10),finishAim=sampleCourse(course,15,0);
  const riseRate=wing.tune('festivalLift',session.tuning.festivalLift);
  let celebration=0, lakeFraming=0, worldClock=0;
  const exhaust=session.data.driftTiers.flatMap(row=>[-1,1].map(wheel=>{
    const color=parseInt(row.color.slice(1),16);
    const trail=createTrail3D({width:.23,endWidth:.035,lifetime:.17,color,endColor:color,opacity:1,endOpacity:.17,blending:'normal'});
    trail.name='wheel-silk-'+wheel+'-'+row.tier;
    game.scene.addChild(trail);
    return {trail,color,tier:row.tier,wheel};
  }));
  const wakeLine=createSilkWake();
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
  const teamSilk=hangKartSilk(game,team);
  /** Karts whose silk is folded away, since they stand between the camera and the player. */
  const yielding=team.map(()=>false);
  const sightRay=new Raycaster3D();
  wing.tag(team[0]!.chassis,{id:'player-kart',label:session.data.vehicles.find(row=>row.id===cars[0].vehicleId)?.[wing.language],role:'player',tunableKeys:['chaseFov','cameraDistance']});
  const positions:number[]=[];
  for(let i=0;i<20;i++){
    const a=i*Math.PI/10,b=(i+1)*Math.PI/10;
    positions.push(0,0,0,Math.cos(a)*1.08,0,Math.sin(a)*1.47,Math.cos(b)*1.08,0,Math.sin(b)*1.47);
  }
  const shadowGeometry=createGeometry3D({positions}),shadowMaterial=createUnlitMaterial3D({color:0x1b2030,side:'double',opacity:.20,alphaMode:'blend',depthWrite:false});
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

  // Particle lifetime is independent of a temporary cut from the main camera.
  const emitting=new Set<(typeof wheelEffects)[number]['dust']>();
  const rearWeights=new Float32Array(team.length-1);
  const hiddenRivals=team.map(()=>false);
  let packLift=0,bankFraming=0,rearLift=0;
  let fresh=true, cameraYaw=0, fov=54, sparks=0, camElastic=0;
  const kick=cars.map(()=>0);
  // Spring-damped chassis roll (lean), squat/dive pitch, longitudinal accel & integrated wheel spin per kart
  const smoothLean=cars.map(()=>0);
  const smoothPitch=cars.map(()=>0);
  const prevSpeed=cars.map(c=>c.speedMps);
  const smoothAccel=cars.map(()=>0);
  const wheelSpins=cars.map(()=>[0,0,0,0]);
  let seenRelease=cars[0].feature.driftReleased,lastX=cars[0].x,lastZ=cars[0].z;
  const launched=cars.map(c=>c.feature.lastLaunchLap);

  let displayed=cars;
  function render(now:CarState[],dt:number,realDt=dt,look=0,landing?:LakeLanding,race=session.race){
    if(displayed!==now){
      fresh=true;displayed=now;
      seenRelease=now[0].feature.driftReleased;
      lastX=now[0].x;lastZ=now[0].z;
      now.forEach((c,i)=>{prevSpeed[i]=c.speedMps;launched[i]=c.feature.lastLaunchLap;});
    }
    worldClock+=Math.max(0,realDt);
    const show=raceShowcase(race,game.reducedMotion);
    const lift=race.rampRaisedAtS===undefined?0:clamp((race.elapsedS-race.rampRaisedAtS)/1.15,0,1);
    const deckY=landscape.raiseRamp(game.reducedMotion?Number(race.rampRaisedAtS!==undefined):lift*lift*(3-2*lift));
    for(const {flag,y} of lakeFlags){flag.y=y+deckY;flag.visible=lift>0;}
    const safeDt=Math.max(0,Math.min(dt,.1));
    const attitudeAlpha=fresh?1:1-Math.exp(-safeDt*11);
    const pitchAlpha=fresh?1:1-Math.exp(-safeDt*9.5);

    for(let i=1;i<now.length;i++)team[i]!.showSolid();
    now.forEach((c,i)=>{
      const f=c.feature;
      if(f.gliding&&launched[i]!==f.lastLaunchLap)wing.act(team[i]!.driver,'jump');
      launched[i]=f.lastLaunchLap;
      const road=f?sampleRoute(course,f,c.stationM):sampleCourse(course,c.stationM);
      const behindLip=layout.ramp-(c.stationM%course.lengthM);
      const step=(f.lake||f.bankArmed)&&behindLip>=0&&behindLip<.85?-.8:.8;
      const ahead=sampleRoute(course,f,c.stationM+step,c.offsetM);
      const groundHere=sampleRoute(course,f,c.stationM,c.offsetM);
      const slope=Math.atan2((ahead.y-groundHere.y)*Math.sign(step),Math.max(.1,Math.hypot(ahead.x-groundHere.x,ahead.z-groundHere.z)))*DEG;
      const compression=c.wheels.reduce((v,w)=>v+w.compression,0)/Math.max(1,c.wheels.length);

      // Measure longitudinal acceleration for Squat (launch/boost nose-up) & Dive (heavy brake nose-down)
      const rawAcc=safeDt>1e-4?clamp((c.speedMps-prevSpeed[i]!)/safeDt,-24,24):0;
      prevSpeed[i]=c.speedMps;
      smoothAccel[i]!+=(rawAcc-smoothAccel[i]!)*(fresh?1:1-Math.exp(-safeDt*7.5));

      // Smooth damped roll (lean) — eliminates 1-frame 9-degree snap on drift entry/exit!
      const driftDir=f?.chargeS>0?(f.driftSide||Math.sign(c.steer)):0;
      const targetLean=driftDir
        ? driftDir*(4.2+3.8*Math.abs(c.steer))
        : c.steer*clamp(Math.abs(c.speedMps)*.20,0,4.8);
      smoothLean[i]!+=(targetLean-smoothLean[i]!)*attitudeAlpha;

      const squatDive=f.gliding?0:clamp(-smoothAccel[i]!*.22,-2.6,3.2);
      const rules=session.data.raceRules[0];
      const targetPitch=f.gliding
        ? -Math.atan2(rules.glideKick-rules.glideGravity*f.airS,Math.max(1,Math.abs(c.speedMps)))*DEG
        : -slope+squatDive;
      smoothPitch[i]!+=(targetPitch-smoothPitch[i]!)*pitchAlpha;

      // Four-wheel true angular spin: use suspension physics spins when live, else integrate wheel speed!
      const spins=wheelSpins[i]!;
      if(c.suspension && Array.isArray(c.suspension.spins) && c.suspension.spins.length===4){
        for(let w=0;w<4;w++)spins[w]=-c.suspension.spins[w]!;
      }else{
        const dFront=(c.speedMps/.32)*safeDt, dRear=(c.speedMps/.365)*safeDt;
        spins[0]+=dFront;spins[1]+=dFront;spins[2]+=dRear;spins[3]+=dRear;
      }

      const bounce=Math.sin(kick[i]!*39)*kick[i]!*.13;
      const y=Math.max(road.y-.05,c.y)+(0.06-compression)*.45+bounce;
      const spin=race.items?.seats[i]?.spinS??0;
      const fx=wheelEffects[i]!,near=Math.hypot(c.x-now[0]!.x,c.z-now[0]!.z)<34;
      const ground=near&&!f.gliding&&Math.abs(c.speedMps)>3&&c.wheels.some(w=>w.grounded);
      const wake=near&&f.gliding&&f.lake&&f.airS>rules.glideKick/rules.glideGravity&&
        c.y-lakeLevelY<3.2&&landscape.height(-c.x,c.z)<lakeLevelY;
      function emit(emitter:typeof fx.dust,active:boolean,x:number,y:number,z:number){
        if(active){
          emitter.setPosition(x,y,z);emitter.setRotation(0,-c.yaw,0);
          if(!emitting.has(emitter)){emitter.restart();emitting.add(emitter);}
          emitter.update(dt);
        }
        if(!active)emitting.delete(emitter);
        emitter.visible=active;
      }
      emit(fx.dust,ground&&c.offRoadS>.08,-c.x+Math.sin(c.yaw)*.96,c.y+.10,c.z-Math.cos(c.yaw)*.96);
      fx.mist.forEach((plume,index)=>{
        if(!ground&&!wake){emitting.delete(plume);plume.visible=false;return;}
        const foot=tyreFootprint(index,rules.wheelbase,c.yaw-road.yaw);
        const wet=ground&&!f.lake&&c.wheels[index]!.grounded&&
          wetSurface(course,c.stationM+foot.along,c.offsetM+foot.across,f.branch);
        const x=c.x+foot.along*road.tx+foot.across*road.rx,z=c.z+foot.along*road.tz+foot.across*road.rz;
        emit(plume,wet||wake&&index>=2,-x,wake?lakeLevelY+.07:c.y+.10,z);
      });
      team[i]!.pose(
        -c.x,
        f.gliding?c.y:y,
        c.z,
        -c.yaw+(spin>0?spin/rules.itemSpinS*2*Math.PI:0),
        smoothLean[i]!+kick[i]!*Math.sin(kick[i]!*33)*5,
        smoothPitch[i]!,
        f.wingOpen,
        -c.steer*c.turn,
        spins,
        worldClock+i*1.3,
        Math.abs(c.speedMps)
      );
      const shade=shadows[i]!;shade.visible=!(f.gliding&&f.lake);shade.setPosition(-c.x,groundHere.y+.055,c.z);shade.setRotation(-slope/DEG,-c.yaw,0);
      kick[i]=Math.max(0,kick[i]!-dt*2.4);
    });
    if(fresh)teamSilk.settle();
    teamSilk.update(safeDt,i=>!hiddenRivals[i]&&!yielding[i]);

    const c=now[0]!,speed=clamp(Math.abs(c.speedMps)/c.top,0,1.15);
    const full=show.speedLines, flying=!!c.feature?.gliding;
    obstacles.forEach((o,i)=>{
      const broken=race.brokenObstacles.includes(layout.obstacles[i]!.id);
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
      if(full || (tier===releasing && !game.reducedMotion)){
        // A first release earns a short, forked tail in the tier colour. The three
        // overlapping ribbons and the long wake remain exclusive to full charge.
        trail.clear();
        trail.width=full?.29:.28+tier*.025;
        trail.endWidth=full?.095:.044;
        trail.endOpacity=full?.52:.22;
        const length=full?3.45+.36*tier:(1.85+.55*tier)*(.54+.46*clamp(c.feature.driftBoostS/.16,0,1));
        for(let j=9;j>=0;j--){
          const t=j/9,side=rim+wheel*(full?(tier-2)*(.54*t)+.14*t:.52*t*t);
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
        kite.node.lookAt(-finishEye.x,finishEye.y+4,finishEye.z);
        kite.node.rotateOnAxis([0,1,0],.055*Math.sin(age*.93+i));
        kite.node.rotateOnAxis([0,0,1],(bank+(1-lift)*9+3*Math.sin(i+age))/DEG);
      });
      // The tails lag behind the kites as they climb, then swing over the finish bank with the breeze.
      const span=Math.hypot(finishAim.x-finishEye.x,finishAim.z-finishEye.z)||1;
      const acrossX=(finishAim.z-finishEye.z)/span,acrossZ=(finishAim.x-finishEye.x)/span;
      festival.forEach(({kite,knot},i)=>{
        const gust=2.7+.8*Math.sin(celebration*.8+i*.4);
        if(knot)festivalTails.hold(i,placeOf(knot),[acrossX*gust,0,acrossZ*gust],{shown:kite.visible,size:kite.scale});
      });
      festivalTails.update(realDt,game.reducedMotion);
    }

    const a=fresh?1:1-Math.exp(-Math.max(0,dt)*8.5);
    const lakeShot=show.finalLake;
    const local=((c.stationM%course.lengthM)+course.lengthM)%course.lengthM;
    const toBank=layout.ramp-local;
    const lowBank=c.finishMs===null&&c.completedLaps<race.lapGoal-1&&!c.feature.branch&&!c.feature.lake;
    const {bank,egret}=landscape;
    bank.posts.mesh.visible=lowBank&&toBank>-4&&toBank<69;
    const laneError=c.offsetM-layout.bankLane;
    const linedUp=clamp(1-Math.abs(laneError)/(layout.bankHalfWidth*2),0,1);
    for(const flag of bank.tails){
      const ahead=flag.station-local;
      flag.mesh.visible=bank.posts.mesh.visible&&ahead>-.5;
      if(!flag.mesh.visible)continue;
      const wind=game.reducedMotion?1:clamp((38-ahead)/28,0,1)*(.46+.54*linedUp);
      const flutter=game.reducedMotion?0:Math.sin(worldClock*7+flag.station)*.045;
      flag.mesh.setRotation(0,flag.yaw+clamp(laneError*.085,-.4,.4),-.78+.86*wind+flutter);
    }
    const reveal=lowBank&&toBank>0?clamp((43-toBank)/26,0,1):0;
    const bankView=game.reducedMotion?0:lowBank&&flying?1:reveal*.65;
    bankFraming+=(bankView-bankFraming)*(fresh||skipped||game.reducedMotion?1:1-Math.exp(-safeDt*7));
    const overWater=c.feature.lake&&local>=layout.ramp&&local<layout.landingStart;
    egret.visible=flying&&c.feature.wingOpen>.16&&(lowBank||overWater)&&c.feature.airS<1.15;
    if(egret.visible){
      const scale=game.reducedMotion?1:c.feature.wingOpen*clamp((1.15-c.feature.airS)/.28,0,1);
      const ground=sampleCourse(course,c.stationM,c.offsetM);
      const slope=overWater?0:Math.atan2(sampleCourse(course,c.stationM+1,c.offsetM).y-ground.y,1);
      egret.setScale(scale,1,scale);
      egret.setPosition(-c.x,overWater?lakeLevelY+.075:ground.y+.11,c.z);
      egret.setRotation(-slope,-c.yaw,0);
    }
    const approachingLake=c.finishMs===null && c.completedLaps===race.lapGoal-1 && local<layout.ramp;
    const approach=clamp((local-layout.ramp+40)/23,0,1);
    const framing=!show.lakeCamera?0:approachingLake?approach:lakeShot&&(flying||c.feature.lastLaunchLap!==c.completedLaps)?1:0;
    lakeFraming+=(framing-lakeFraming)*(fresh?1:1-Math.exp(-Math.max(0,dt)*5.5));
    const descent=clamp((c.feature.airS-.9)/.75,0,1);
    const others=now.slice(1),warning=!!race.items?.seats[0]?.warnings?.length;
    const desiredLift=packClearance(c,others,warning);
    packLift+=(desiredLift-packLift)*(fresh||skipped?1:1-Math.exp(-dt*(desiredLift>packLift?(warning?12:6):2.5)));
    const crowded=packLift*(1-lakeFraming);

    // Camera horizontal azimuth tracks the kart's ACTUAL velocity vector so drift slip angles shine without whip!
    const route=sampleRoute(course,c.feature,c.stationM+3);
    const wxVel=Math.sin(-c.yaw)*c.speedMps-Math.cos(-c.yaw)*c.sideSpeed;
    const wzVel=Math.cos(-c.yaw)*c.speedMps+Math.sin(-c.yaw)*c.sideSpeed;
    const velBlend=clamp((c.speedMps-2.2)/4.5,0,1);
    const velHeading=c.speedMps>2.2?Math.atan2(wxVel,wzVel):-c.yaw;
    const baseHeading=-c.yaw+angleDelta(velHeading,-c.yaw)*velBlend*.82;
    const chaseHeading=baseHeading+angleDelta(-route.yaw,baseHeading)*(crowded*.38+.14*velBlend);
    const heading=chaseHeading+angleDelta(pierYaw,chaseHeading)*lakeFraming;
    cameraYaw+=angleDelta(heading+look*(game.reducedMotion?.35:.78),cameraYaw)*(skipped?1:a);

    // Elastic camera pull-back under acceleration/boost & slight push-in under heavy braking
    const targetElastic=game.reducedMotion?0:clamp(smoothAccel[0]!*.048,-.42,.56)+(releasing?.32:0);
    camElastic+=(targetElastic-camElastic)*(fresh?1:1-Math.exp(-safeDt*6.5));

    const lipReveal=clamp((local-layout.ramp+9)/9,0,1);
    const shoreArm=-(6.4+8*lipReveal)*lakeFraming;
    const pastPier=Math.max(0,(c.x-deckNose.x)*deckNose.tx+(c.z-deckNose.z)*deckNose.tz);
    const chaseDistance=wing.tune('cameraDistance',session.tuning.cameraDistance);
    // Prefer a continuous boom to flickering transparent pieces of a following kart.
    // Ease back down slowly as a rival passes. Keep the signature lake shot intact.
    const chasing=!flying && c.finishMs===null && !festival.length;
    if(!chasing||fresh||skipped)hiddenRivals.fill(false);
    const pressure=chasing?rearPressure(c,others,cameraYaw,chaseDistance,rearWeights):0;
    const response=game.reducedMotion?2.2:pressure>rearLift?9:2;
    rearLift+=(pressure-rearLift)*(fresh||skipped?1:1-Math.exp(-safeDt*response));
    const liftBehind=rearLift*(1-lakeFraming);
    const distance=chaseDistance-.36*liftBehind+camElastic+(game.reducedMotion?0:.48*speed+(full?.72:flying?.85:0))+(3.5+pastPier*.22)*lakeFraming+.95*crowded+.86*bankFraming;
    const sx=Math.sin(cameraYaw),cz=Math.cos(cameraYaw);
    const eyeX=-c.x-sx*distance+cz*shoreArm;
    const eyeZ=c.z-cz*distance-sx*shoreArm;
    const chaseY=c.y+1.82+.24*speed+.82*packLift+1.23*bankFraming+1.04*liftBehind;
    const eyeY=chaseY*(1-lakeFraming)+(c.y+7.4-.6*descent)*lakeFraming;

    const follow=skipped?1:lakeFraming+a*(1-lakeFraming);
    if(!fresh){game.camera.x+=moveX;game.camera.z+=moveZ;}
    game.camera.x+=(eyeX-game.camera.x)*follow;game.camera.y+=(eyeY-game.camera.y)*follow;game.camera.z+=(eyeZ-game.camera.z)*follow;
    for(let i=1;i<=6;i++){
      const t=i/6,x=-c.x+(game.camera.x+c.x)*t,z=c.z+(game.camera.z-c.z)*t;
      const floor=landscape.height(x,z)+.42;
      game.camera.y=Math.max(game.camera.y,c.y+1.12+(floor-c.y-1.12)/t);
    }

    // Clamp max sprint FOV <= 72 degrees to eliminate fisheye distortion!
    const rawFov=wing.tune('chaseFov',session.tuning.chaseFov)+(game.reducedMotion?0:10.5*clamp(Math.abs(c.speedMps)/33,0,1)+(full?5.2:releasing?3.2:flying?4:0));
    const targetFov=clamp(rawFov+(game.reducedMotion?0:3.8*liftBehind),48,72);
    const framedFov=targetFov+(68-targetFov)*lakeFraming;
    fov+=(framedFov-fov)*a;

    const aimDistance=5.2+1.25*speed-2.6*lakeFraming-.75*crowded;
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
    let aimY=c.y+1.16-clamp((c.y+.57-lakeLevelY)*.58,0,3.4)*mirrorFraming;
    let aimZ=(c.z+cz*aimDistance)*(1-deckMix)+land.z*deckMix;
    const pilot={x:-c.x,y:c.y+1.35+c.feature.wingOpen*.45,z:c.z};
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
      const t=clamp((celebration-session.data.raceRules[0].finishShotS)/1.2,0,1),follow=game.reducedMotion?0:t*t*(3-2*t),fixed=1-follow;
      game.camera.x=-finishEye.x*fixed+eyeX*follow;
      game.camera.y=(finishEye.y+4)*fixed+eyeY*follow;
      game.camera.z=finishEye.z*fixed+eyeZ*follow;
      game.camera.fov=58*fixed+fov*follow;
      aimX=-finishAim.x*fixed+aimX*follow;aimY=(finishAim.y+6)*fixed+aimY*follow;aimZ=finishAim.z*fixed+aimZ*follow;
    }
    game.camera.lookAt(aimX,aimY,aimZ);
    const line=sampleRoute(course,c.feature,c.stationM+Math.max(10,Math.abs(c.speedMps)*.7),c.offsetM*.30);
    const targets=[pilot,lakeShot?nosePoint:{x:-line.x,y:line.y+.85,z:line.z}];
    for(const {actor,box} of scenery)actor.visible=!targets.some(p=>obscures(game.camera,p,box));
    banks.clearView(game.camera,targets,realDt,{x:-c.x,z:c.z});
    game.camera.node.setPosition(game.camera.x,game.camera.y,game.camera.z);
    game.camera.node.lookAt(aimX,aimY,aimZ);
    game.app.renderer.postProcess.bloomIntensity=wing.tune('lakeBloom',session.tuning.lakeBloom)*(1-lakeFraming);
    const showSight=sight.visible;
    const showPrint=egret.visible;
    sight.visible=egret.visible=false;
    landscape.update(Math.max(0,dt),lakeFraming);
    sight.visible=showSight;egret.visible=showPrint;
    if(festival.length)yielding.fill(false);
    else{
      const actor=team[0]!,wingTip=actor.open.visible?actor.open:actor.kite;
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
        const other=now[i]!;
        const envelope={x:-other.x,y:other.y-.20,z:other.z,radius:1.95+other.feature.wingOpen,height:3+other.feature.wingOpen};
        // Cull only low, directly trailing traffic in the chase corridor. Keep alongside
        // cars, jumps, the wide lake shot, and the finish camera fully visible.
        hiddenRivals[i]=chasing && !other.feature.gliding && lakeFraming<.02 &&
          blocksChase(rearWeights[i-1]!,hiddenRivals[i]!) && followsKart(c,other);
        if(hiddenRivals[i]){
          team[i]!.clearRear();
          teamSilk.hide(i);
          shadows[i]!.visible=false;
          const wheel=wheelEffects[i]!;
          wheel.dust.visible=false;
          for(const plume of wheel.mist)plume.visible=false;
          continue;
        }
        const nearRays=protectedPoints.filter(point=>obscures(game.camera,point,envelope,.1));
        let clear=nearRays.length>0&&team[i]!.yieldSight(game.camera,nearRays,sightRay);
        const roadRays=lanePoints.filter(point=>obscures(game.camera,point,envelope,.1));
        if(roadRays.length&&team[i]!.yieldSight(game.camera,roadRays,sightRay,true))clear=true;
        if(clear)teamSilk.hide(i);
        yielding[i]=clear;
      }
    }
    fresh=false;
  }
  render(cars,0);
  return {render,hiddenRivals:hiddenRivals as readonly boolean[],get showingFinish(){return festival.length>0&&celebration<session.data.raceRules[0].finishShotS;},cast(index:number){wing.act(team[index]!.driver,'attack');},
    hit(index:number){if(!team[index])return;kick[index]=game.reducedMotion?0:1;wing.act(team[index]!.driver,'hit');},
    finish(index:number){
      if(team[index])wing.act(team[index]!.driver,'cheer');
      if(festival.length||!raceShowcase(session.race,game.reducedMotion).festival)return;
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
        const id=flown[i]!;
        const k=wing.slot3d('festival-sail-'+id,{width:3.5,height:3.3,depth:.22,fallback:()=>releasedKite(id).add(game)});
        const delay=game.reducedMotion?0:crest?.24+(i-32)*.13:.17*row+.070*((column*3+row)%4)+(side>0?.085:0);
        const rise=depth*(.14+.025*((i*3)%5));
        const bank=side*(6+((i*5)%14));
        k.x=x;k.z=z;k.y=y-rise;k.visible=delay===0;
        k.scale=depth*(crest?.028:.027+.002*row+.003*Math.sin(i*1.8));
        k.node.lookAt(-finishEye.x,finishEye.y+4,finishEye.z);
        festival.push({kite:k,knot:knotOf(k,'tail'),x,y,z,delay,rise,bank});
      }
      festivalTails.mesh.visible=true;
    },
    dispose(){banks.dispose();teamSilk.dispose();festivalTails.dispose();for(const {kite} of festival)game.remove(kite);for(const n of [...exhaust.map(e=>e.trail),...wheelEffects.flatMap(e=>[...e.mist,e.dust])]){n.removeFromParent();n.dispose();}for(const k of team)k.dispose();for(const p of props)game.remove(p);
      for(const s of shadows)s.removeFromParent();sight.removeFromParent();sightGeo.dispose();sightInk.dispose();sightBorder.dispose();shadowGeometry.dispose();shadowMaterial.dispose();landscape.dispose();}
  };
}
