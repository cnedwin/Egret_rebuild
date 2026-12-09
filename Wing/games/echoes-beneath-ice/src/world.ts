import { createTrail3D, createWater3D, type Play3DGame, type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { arenaFor, bossFor, catalog, sword, enemyMove, windupFor } from './data.ts';
import { state, type GameState } from './state.ts';
import type { CombatEvent } from './rules.ts';
import { worldLook } from './kit/model3d.ts';
import { poleModel } from './models.ts';
import { guardianModels } from './guardians.ts';
import { shoreLayout } from './scenery.ts';
import { leapHeight,lockCamera } from './lockCamera.ts';
import { crossingNote,contactInk } from './swordLight.ts';
import { executionView } from './executionView.ts';
import { cutFrame,holdExecutionFall } from './execution.ts';
import { committedSwing,fighterYaw } from './swordplay.ts';
import { makeFighter, paintFigure, type Pose } from './rig.ts';
import { winterAir } from './lake.ts';
import { keeperSigns } from './guardianSigns.ts';
import { riposteIce } from './riposteIce.ts';
import { tune } from './tuning.ts';
import { splitLake } from './splitLake.ts';
import { surgingWaters } from './surgingWater.ts';
import { floodGeometry, keeperImmersion, lakeFrame } from './phase.ts';
import { landscapePigment } from './woodcut.ts';
import { slotFile } from './hudArt.ts';

const DEG=180/Math.PI;
type WorldOptions={title?:boolean;yaw?:number;pitch?:number;compact?:boolean};
type ModelRig=ReturnType<typeof makeFighter>;
function jointPosition(node:ModelRig['shell']){
  if(!node)return;
  node.updateWorldMatrix();
  return {x:node.matrixWorld[12],z:node.matrixWorld[14]};
}
const blendWorldValue=(v:number,target:number,rate:number)=>v+(target-v)*rate;
function place(thing:PlayThing3D,x:number,y:number,z:number,turn=0){
  thing.x=x;thing.y=y;thing.z=z;thing.rotationY=turn;return thing;
}

function heroPose(state:GameState,reeling:boolean):Pose{
  if(state.defenseMode==='dodge')return 'dodge';
  if(state.defenseMode==='hurt'||reeling)return 'hit';
  if(state.defenseMode==='guard')return 'guard';
  const move=sword(state.comboNode);
  if(move)return move.pose as Pose;
  return Math.hypot(state.heroVx,state.heroVz)>.08?'walk':'idle';
}
type Point3=[number,number,number];
function bladeContact(hero:ModelRig|undefined,boss:ModelRig|undefined,projectile:boolean):Point3|undefined{
  if(!hero)return undefined;
  function blade(rig:ModelRig,u:number):Point3{
    rig.tip.updateWorldMatrix();rig.grip.updateWorldMatrix();
    const a=rig.grip.matrixWorld,b=rig.tip.matrixWorld;
    return [blendWorldValue(a[12],b[12],u),blendWorldValue(a[13],b[13],u),blendWorldValue(a[14],b[14],u)];
  }
  const middle=blade(hero,.61);
  if(!boss||projectile)return middle;
  let point=middle,best=.95;
  for(const u of [.3,.6,.9]){
    const a=blade(hero,u);
    for(const v of [.27,.54,.81]){
      const b=blade(boss,v),delta=Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
      if(delta<best){best=delta;point=[(a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5];}
    }
  }
  return point;
}
const guardianWind:Record<string,Pose>={sweep:'windSweep',thrust:'windThrust',leap:'windLeap',charge:'windCharge',shot:'windShot',grab:'windGrab'};
const guardianAttack:Record<string,Pose>={sweep:'light',thrust:'thrust',leap:'drop',charge:'crush',shot:'cast',grab:'clasp'};
function guardianPose(state:GameState,walking:boolean,reeling:boolean,standing:boolean):Pose{
  if(state.bossStage==='submerged')return lakeFrame(state)<57?'sinkReed':'waterRise';
  if(state.bossStage==='broken')return 'kneel';
  if(state.bossStage==='parried')return 'parried';
  const family=enemyMove(state.bossMoveId)?.family;
  if(state.bossId==='heron'&&(family==='signature'||family==='thrust')){
    if(state.bossStage==='windup')return 'foldNeck';
    if(state.bossStage==='active'||state.bossStage==='recover'&&state.bossActionFrame<=10)return 'beakStrike';
  }
  if(family){
    if(family==='signature'){
      const shape=enemyMove(state.bossMoveId)?.beats?.[state.signatureBeat]?.shape;
      const wind=state.bossStage==='windup';
      if(wind||state.bossStage==='active'||state.bossStage==='recover'&&state.bossActionFrame<=12){
        if(state.bossId==='eave')return state.signatureBeat===0?(wind?'lowSleeve':'lowSweep'):(wind?'highSleeve':'highSweep');
        if(state.bossId==='bell')return shape==='circle'?(wind?'windLeap':'drop'):shape==='line'?(wind?'windThrust':'thrust'):(wind?'windSweep':'crush');
        if(shape==='circle')return wind?'windShot':'drop';
        if(shape==='fan')return wind?'windSweep':state.signatureBeat%2?'backhand':'light';
        if(shape==='grab')return wind?'windGrab':'clasp';
      }
      if(wind)return state.signatureBeat===0?'leftSet':'rightSet';
      if(state.bossStage==='active'||state.bossStage==='recover'&&state.bossActionFrame<=12)return state.signatureBeat===0?'leftPoint':'rightPoint';
    }
    if(state.bossStage==='windup')return guardianWind[family]??'windSweep';
    if(state.bossStage==='active'||state.bossStage==='recover'&&state.bossActionFrame<=9)return guardianAttack[family]??'light';
  }
  if(state.bossStage==='hurt'||reeling)return 'hit';
  if(standing)return 'rise';
  return walking?'walk':'idle';
}

export function setupWorld(game:Play3DGame,wing:WingContext<Play3DGame>,bossId=state.bossId){
  const arena=arenaFor(bossId),spec=bossFor(bossId), calm=()=>!!(game.reducedMotion||wing.settings.values.calm);
  // 先设 look，再写渲染器后处理。低角度暖日光的两级阴影涵盖近战步法和远处石阶。
  const shadowPrevious={...game.sun.shadow},castPrevious=game.sun.castShadow,fovPrevious=game.camera.fov;
  game.look({background:0x20333c,sky:0x9baeb7,ground:0x484448,light:.69,sun:0xffddb2,sunIntensity:1.26,sunFrom:[4.8,4.6,-2.4],fog:.018});
  game.sun.castShadow=true;
  Object.assign(game.sun.shadow,{cascades:2,mapSize:1024,cascadeDistance:32,cascadeLambda:.62,normalBias:.025,radius:1});
  const post=game.app.renderer.postProcess;
  const previous={enabled:post.enabled,bloom:post.bloom,bloomThreshold:post.bloomThreshold,bloomIntensity:post.bloomIntensity,dof:post.dof,dofRadius:post.dofRadius,dofRange:post.dofRange,dofFocus:post.dofFocus,saturation:post.saturation,contrast:post.contrast,vignette:post.vignette};
  worldLook(game,{saturation:.83,contrast:1.075,vignette:.10});
  Object.assign(post,{enabled:true,bloom:true,bloomThreshold:.92,bloomIntensity:tune(wing,'bladeGlow'),dof:false});
  landscapePigment(wing.asset('lake-chart')||new URL('../'+slotFile('lake-chart'),import.meta.url).href);
  const art=winterAir(game,catalog.bosses.indexOf(spec));
  // 湖面与浮冰分层。水有真实反射和波纹，低频重绘反射纹理，水形每一显示帧都动。
  const water=createWater3D({width:115,depth:115,segments:42,color:0x344e5b,deepColor:0x192e3c,amplitude:.05,wavelength:6.2,rippleStrength:.036,rippleLength:1.52,roughness:.43,caustics:.020,foamWidth:.15,clarity:.31,reflectionSize:256,speed:.46});
  water.setPosition(0,-.32,0);game.scene.addChild(water);
  const lake=splitLake(game,wing,arena.icePlates,arena.radius,water,arena.halfX,arena.halfZ,arena.shape);
  const tides=surgingWaters(game,arena),mirror=water.reflection;
  if(mirror)mirror.shadows=false;
  if(lake.floes.length)wing.tag(lake.floes[0],{id:'lake-ice',label:arena[wing.language==='en'?'nameEn':'nameZh'],role:'terrain',tunableKeys:['iceReflection','bladeGlow']});
  const layout=shoreLayout(game,wing,arena);
  const bellFrame=arena.landmarks.find(p=>p.slot==='bell-frame');
  const hallRoof=arena.landmarks.find(p=>p.slot==='bell-hall');
  let heroRig:ModelRig|undefined, bossRig:ModelRig|undefined;
  // 主角与守关者按各自的设定图上色：设定图在后台读取，读好之前用原色。
  const sheetOf=(slot:string)=>wing.asset(slot)||new URL('../'+slotFile(slot),import.meta.url).href;
  paintFigure('hero',sheetOf('hero-sheet'));
  const hero=wing.slot3d('hero',{width:1.21,height:1.95,depth:1.51,fallback:()=>{heroRig=makeFighter(game,'hero');return heroRig.thing;}});
  const modelKind = guardianModels[spec.modelKind] ? spec.modelKind : 'pole';
  paintFigure(modelKind,sheetOf('boss-'+modelKind+'-sheet'));
  const [width,height,depth]=(guardianModels[modelKind]??poleModel).size;
  const boss=wing.slot3d(spec.slot,{width,height,depth,fallback:()=>{bossRig=makeFighter(game,modelKind);return bossRig.thing;}});
  hero.scale=1.15;boss.scale=spec.modelScale;
  const contact=[contactInk(game,.76),contactInk(game,spec.contactRadius)],ultimate=crossingNote(game);
  const copperLight=game.lamp(0xe3bd93,{x:0,y:2.15,z:0},{range:2.9,intensity:1.48});
  const weaponLight=game.lamp(0xd9c6a9,{x:0,y:2.5,z:0},{range:2.8,intensity:.96});
  wing.tag(hero,{id:'hero',label:catalog.playerStats[0][wing.language==='en'?'nameEn':'nameZh'],role:'player'});
  wing.tag(boss,{id:bossId,label:spec[wing.language==='en'?'nameEn':'nameZh'],role:'boss'});
  const traces=[0xc7f7ef,0xffbb72].map(c=>{const t=createTrail3D({color:c,endColor:0xa1bdc0,minDistance:.022,lifetime:.14,points:28,width:.145,endWidth:.012,opacity:.86,endOpacity:0});game.scene.addChild(t);return t;});
  const parrySpeed=tune(wing,'parryTimeScale');
  const signs=keeperSigns(game,bossId),riposte=riposteIce(game,tune(wing,'parryHoldSeconds')),execution=executionView(game,layout.obstacles,tune(wing,'cutFocusRadius'));
  // 地表的警戒线和裂纹直接绘在冰层上。镜像若再次采它们，弹反成功后会残留上一拍的敌方扇面。
  const excludedFromMirror=[water,...lake.floes.map(f=>f.node),lake.seam,...layout.onIce,...tides.onIce,art.onIce,...signs.onIce,...riposte.onIce,...contact.map(s=>s.mesh)];
  let riseFrames=0,wasAirborne=false;
  const follow=lockCamera();
  let heroFlash=0,bossFlash=0,heroHit=0,bossHit=0,reflectClock=1;
  let priorBX=arena.bossX,priorBZ=arena.bossZ,priorPose:'alive'|'hero'|'boss'='alive';
  let lastSimFrame:number|undefined,lastPhaseFrame=-1,lastCut=-1;
  let gone=false,cutFall=false;
  function sync(state:GameState,seconds:number,events:readonly CombatEvent[]=[],options:WorldOptions={}){
    if(gone)return;
    const dt=Math.max(0,Math.min(seconds,.12)),title=!!options.title;
    const quiet=calm();
    post.bloomIntensity=tune(wing,'bladeGlow')*(quiet?.42:1);
    heroFlash=Math.max(0,heroFlash-dt);bossFlash=Math.max(0,bossFlash-dt);heroHit=Math.max(0,heroHit-dt);bossHit=Math.max(0,bossHit-dt);
    const executing=!title&&state.bossStage==='execution';
    const cut=executing?cutFrame(state.executionFrame):-1;
    cutFall=!title&&holdExecutionFall(state,cutFall,events);
    const underwater=!title&&state.bossStage==='submerged',phaseFrame=underwater?lakeFrame(state):0;
    if((underwater&&lastPhaseFrame<0)||(executing&&lastCut<0)){
      riposte.clear();traces.forEach(t=>t.clear());
      reflectClock=1;
    }
    const ease=(val:number)=>{const x=Math.max(0,Math.min(1,val));return x*x*(3-2*x);};
    // 冰面托住剑手滑向安全的岸标；首领在完全潜没时移往重升位置，交还操作时恰好接上规则位置。
    const heroShift=underwater?ease((phaseFrame-48)/48):0,bossShift=underwater?ease((phaseFrame-48)/8):0;
    let hx=title?arena.heroX:blendWorldValue(state.heroX,arena.heroX,heroShift),hz=title?arena.heroZ:blendWorldValue(state.heroZ,arena.heroZ,heroShift);
    const bx=title?arena.bossX:blendWorldValue(state.bossX,arena.bossX,bossShift),bz=title?arena.bossZ:blendWorldValue(state.bossZ,arena.bossZ,bossShift);
    if(executing){
      const gap=Math.hypot(bx-hx,bz-hz);
      const lunge=Math.max(0,1-1.28/Math.max(.01,gap))*ease(cut/27)*(1-ease((cut-74)/13));
      hx=blendWorldValue(hx,bx,lunge);hz=blendWorldValue(hz,bz,lunge);
    }
    hero.x=hx;hero.z=hz;
    // 替换槽的倒地片段也可能驱动根节点。致命帧交出根变换后，结算页停留期间保持它的落地位置。
    const keepFallenRoot=!title&&priorPose==='boss'&&state.bossHp===0;
    if(!keepFallenRoot){
      boss.x=bx;boss.z=bz;
      boss.rotationY=DEG*(title?Math.atan2(hx-bx,hz-bz):state.bossYaw);
      if(!title && enemyMove(state.bossMoveId)?.motion === 'opposedSweeps')
        boss.rotationY-=enemyMove(state.bossMoveId)!.beats[state.signatureBeat].yawOffsetDeg;
    }
    for(let i=0;i<2;i++)contact[i].mesh.setPosition((i?bx:hx)+.08,.027,(i?bz:hz)-.055);
    hero.rotationY=DEG*(title?Math.atan2(bx-hx,bz-hz):fighterYaw(state));
    // 两盏反光随各自持兵的一侧转动，迎面与背光方位都能读出手腕、面具及兵器轮廓。
    const handLight=(body:PlayThing3D,lamp:typeof copperLight)=>{
      const a=body.rotationY/DEG;
      lamp.x=body.x-1.04*Math.cos(a)+.83*Math.sin(a);
      lamp.z=body.z+1.04*Math.sin(a)+.83*Math.cos(a);
    };
    handLight(hero,copperLight);handLight(boss,weaponLight);
    const bossWalking=Math.hypot(bx-priorBX,bz-priorBZ)>.001;priorBX=bx;priorBZ=bz;
    const family=enemyMove(state.bossMoveId)?.family;
    const sink=underwater?keeperImmersion(phaseFrame):0;
    const jumpTime=state.bossStage==='windup'&&family==='leap'&&!title?state.bossActionFrame/windupFor(state.bossMoveId,state.bossPhase,state.signatureBeat):0;
    const lift=leapHeight(jumpTime,calm());
    const airborne=lift>0;
    if(airborne&&!wasAirborne)wing.act(boss,'jump');wasAirborne=airborne;
    if(!keepFallenRoot)boss.y=underwater?-(height*boss.scale+.55)*sink:lift;
    boss.visible=!underwater||sink<1;
    contact[1].mesh.visible=boss.visible&&sink<.16;
    if(underwater){traces.forEach(t=>t.clear());}
    art.onIce.visible=title||state.bossPhase===1||underwater&&phaseFrame<11;
    lake.draw(title?1:state.bossPhase,phaseFrame,underwater,bx,bz,hx,hz,calm());
    tides.draw(state,dt,calm(),title,bx,bz);
    const parryContact=events.some(e=>e.kind==='parry');
    const postureFalls=events.some(e=>e.kind==='break');
    for(const ev of events){
      if(ev.kind==='execution'||ev.kind==='ultimate')wing.act(hero,'attack');
      if(ev.kind==='executeHit'){if(!cutFall)wing.act(boss,'hit');bossFlash=calm()?0:.074;}
      if(ev.kind==='phaseBreak'&&!calm())game.shake(tune(wing,'lakeBreakShake'),tune(wing,'lakeShakeSeconds'));
      if(ev.kind==='phaseRise')wing.act(boss,'idle');
      if(ev.kind==='floodHit'){
        heroFlash=calm()?0:.06;heroHit=.19;wing.act(hero,'hit');
        game.burst(hx,.28,hz,{color:0x9fe1dc,count:calm()?3:9});
      }
      if(ev.kind==='parry'){
        const strikeYaw=Math.atan2(bx-hx,bz-hz);
        const bladeAngle=follow.bearing+.16*Math.atan2(Math.sin(strikeYaw-follow.bearing),Math.cos(strikeYaw-follow.bearing));
        const sole=heroRig?.foot;sole?.updateWorldMatrix();
        riposte.start(sole?.matrixWorld[12]??hx,sole?.matrixWorld[14]??hz,bladeAngle,bx,bz,calm(),bladeContact(heroRig,bossRig,enemyMove(ev.move??'')?.family==='shot'));
        wing.act(boss,'hit');
      }
      if(ev.kind==='break'){
        game.burst(bx,.7,bz,{count:calm()?3:8,color:0xf3c27f});
      }
      if(ev.kind==='rise'){riseFrames=19;wing.act(boss,'idle');}
      if(ev.kind==='light'||ev.kind==='heavy')wing.act(hero,'attack');
      if(ev.kind==='bossStrike'){
        wing.act(boss,'attack');
        if(ev.tap){
          signs.tap(ev.tap);
          game.burst(ev.tap.x,.08,ev.tap.z,{color:0xb4e9e3,count:calm()?2:7});
        }
      }
      if(ev.kind==='dodge')wing.act(hero,'jump');
      if(ev.kind==='hit'||ev.kind==='hurt'||ev.kind==='block'||ev.kind==='stumble'){
        const toBoss=ev.kind==='hit', victim=toBoss?boss:hero, opponent=toBoss?hero:boss;
        const dx=opponent.x-victim.x,dz=opponent.z-victim.z,dist=Math.hypot(dx,dz)||1;
        const hard=toBoss&&sword(ev.move||state.comboNode)?.kind==='heavy';
        game.burst(victim.x+.26*dx/dist,toBoss?1.5:1.18,victim.z+.26*dz/dist,{count:calm()?3:hard?14:8,color:ev.kind==='block'?0xffcc82:toBoss?0xeaf6e6:0xf39c6d});
        if(!calm()&&!parryContact&&!riposte.holding&&(!wing.autoplay||state.bossIndex===0)){
          game.hitStop(tune(wing,hard?'heavyHitStop':'lightHitStop'));
          if(hard||!toBoss)game.shake(tune(wing,'hitShake'),tune(wing,'hitShakeSeconds'));
        }
        if(ev.kind!=='block'){
          wing.act(victim,'hit');
          if(toBoss){bossFlash=calm()?0:.08;bossHit=.135;}else{heroFlash=calm()?0:.08;heroHit=.15;}
        }
      }
    }
    if(postureFalls)bossFlash=Math.min(bossFlash,.019);
    const dead=title?'alive':(cutFall||state.outcome==='won'||state.campaignStage==='reward')?'boss':state.outcome==='lost'?'hero':'alive';
    if(dead!==priorPose){if(dead!=='alive')wing.act(dead==='boss'?boss:hero,'die');priorPose=dead;}
    const move=state.comboNode;
    const hp:Pose=title?'idle':dead==='hero'?'die':executing?(cut<24?'drawSword':'finishCut'):underwater?'iceBalance':riposte.holding?'bind':heroPose(state,heroHit>0);
    const bp:Pose=title?'idle':cutFall?'severed':dead==='boss'?'die':executing?(cut<31?'kneel':'severed'):guardianPose(state,bossWalking,bossHit>0,riseFrames>0);
    // 战斗动作跟随模拟帧，题面呼吸与胜败倒地跟随显示时间。加速试玩的挥刀仍在接触帧穿过对手。
    const simDt=lastSimFrame===undefined?dt:Math.min(.2,Math.max(0,state.frame-lastSimFrame)/catalog.duelRules[0].fps);
    const phaseDt=underwater?Math.max(0,phaseFrame-Math.max(lastPhaseFrame,phaseFrame>=57?56:0))/catalog.duelRules[0].fps:0;
    lastPhaseFrame=underwater?phaseFrame:-1;
    const poseDt=underwater?phaseDt:title||dead!=='alive'?dt:simDt;
    const cutDt=(start:number)=>Math.max(0,cut-Math.max(start,lastCut))/60;
    const heroDt=executing?cutDt(cut<24?0:24):poseDt;
    const bossDt=executing?cutDt(cut<31?0:31):poseDt;
    lastCut=cut;
    riseFrames=Math.max(0,riseFrames-simDt*catalog.duelRules[0].fps);
    lastSimFrame=state.frame;
    heroRig?.apply(hp,riposte.holding&&hp==='bind'?dt:heroDt,heroFlash/.08);
    bossRig?.apply(bp,bossDt*(bp==='light'||bp==='thrust'?1.8:1),bossFlash/.08,!title&&state.bossPhase===2?1:0);
    // 刃尖在各自手骨下，拖尾本身在场景根。外部替换模型从实体的朝向按出剑时相补足刀尖。
    for(let i=0;i<2;i++){
      const trail=traces[i],rig=i?bossRig:heroRig,body=i?boss:hero;
      const active=!title&&((executing&&!i&&cut>=22&&cut<43)||(i?state.bossStage==='active':committedSwing(state)&&state.heroActionFrame>3));
      if(active&&!calm()){
        if(rig){
          const tip=i && enemyMove(state.bossMoveId)?.motion === 'opposedSweeps' && state.signatureBeat===1?rig.sleeveTip??rig.tip:rig.tip;
          tip.updateWorldMatrix();const w=tip.matrixWorld;trail.push(w[12],w[13],w[14]);
        }
        else{const r=body.rotationY/DEG+(i?state.bossActionFrame:state.heroActionFrame)*.09-.65;trail.push(body.x+Math.sin(r)*1.5,1.1,body.z+Math.cos(r)*1.5);}
      }
      trail.update(riposte.holding?dt*parrySpeed:dt);
    }
    ultimate.draw(state.heroActionFrame,!title&&move==='ultimate',calm(),hx,hz,state.swordYaw);
    signs.update(state,dt,!title);riposte.update(dt,follow.bearing,quiet);
    const reveal=underwater&&!quiet?ease(phaseFrame/20)*(1-ease((phaseFrame-78)/18)):0;
    const tidePoint=!title&&!underwater&&state.floodStage!=='clear'?floodGeometry(state):undefined;
    const tideX=tidePoint?.shape==='edge'?tidePoint.side*arena.halfX:tidePoint?.x;
    const camera=follow.follow({hx,hz,bx,bz,height:boss.y,yaw:options.yaw??0,pitch:options.pitch??0,title,
      bell:bellFrame?{x:bellFrame.x,z:bellFrame.z,roof:hallRoof,keeperYaw:state.bossYaw,
        grip:jointPosition(bossRig?.grip),elbow:jointPosition(bossRig?.elbow),tip:jointPosition(bossRig?.tip),
        chest:jointPosition(heroRig?.chest),shell:jointPosition(bossRig?.shell),
        leaping:family==='leap'&&(state.bossStage==='windup'||state.bossStage==='active')}:undefined,
      gauge:bossId==='heron'&&state.bossPhase===2,reveal,tideX,bellOnPhone:options.compact&&bossId==='bell'},dt,tune(wing,'followDamping'));
    game.camera.fov=45;game.camera.x=camera.x;game.camera.y=camera.y;game.camera.z=camera.z;
    game.camera.lookAt(camera.focusX,camera.focusY,camera.focusZ);
    execution.draw(cut,follow.bearing,hx,hz,bx,bz,calm(),spec.executionChestHeight,state.bossPhase===2&&(executing||dead==='boss'),executing?bladeContact(heroRig,undefined,false):undefined);
    layout.clearView(game.camera,hx,hz,bx,bz,dt,!title);
    water.update(riposte.holding?dt*parrySpeed:dt);reflectClock+=dt;
    const renderer=game.app.renderer;
    const mirrorInterval=(underwater||executing) ? .10 : .26;
    if(reflectClock>mirrorInterval){
      // 常态以冰面为镜；破冰后反射平面随暴露的水体一起升降，刀锋和屋檐的倒影不会悬在水上。
      const planeY=state.bossPhase===2&&!title?water.position[1]:0;
      mirror?.render(renderer,game.scene,game.camera.node,[0,1,0,-planeY],excludedFromMirror);reflectClock=0;
    }
  }
  return {get bearing(){return follow.bearing;},sync,dispose(){
    if(gone)return;gone=true;
    traces.forEach(t=>{t.clear();t.removeFromParent();t.dispose();});
    layout.dispose();signs.dispose();riposte.dispose();execution.dispose();ultimate.dispose();contact.forEach(s=>s.dispose());
    tides.dispose();lake.dispose();
    art.dispose();water.removeFromParent();water.dispose();heroRig?.dispose();bossRig?.dispose();
    Object.assign(post,previous);Object.assign(game.sun.shadow,shadowPrevious);
    game.sun.castShadow=castPrevious;game.camera.fov=fovPrevious;
  }};
}
