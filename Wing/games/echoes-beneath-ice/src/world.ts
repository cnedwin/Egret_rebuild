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
import { crossingNote,contactInk,iceImpact } from './swordLight.ts';
import { executionView } from './executionView.ts';
import { cutFrame,holdExecutionFall } from './execution.ts';
import { committedSwing,fighterYaw } from './swordplay.ts';
import { formValue } from './forms.ts';
import { makeFighter, paintFigure, type Pose,type MotionCue } from './rig.ts';
import { winterAir } from './lake.ts';
import { keeperSigns } from './guardianSigns.ts';
import { riposteIce } from './riposteIce.ts';
import type { RiposteCue } from './duelGuide.ts';
import { tune } from './tuning.ts';
import { splitLake } from './splitLake.ts';
import { surgingWaters } from './surgingWater.ts';
import { floodGeometry, keeperImmersion, lakeFrame } from './phase.ts';
import { landscapePigment } from './woodcut.ts';
import { slotFile } from './hudArt.ts';
import { H,W } from './stage.ts';

const DEG=180/Math.PI;
type WorldOptions={counter?:RiposteCue;title?:boolean;replay?:boolean;yaw?:number;pitch?:number;compact?:boolean};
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
  // Carry a cold rim through the crossing. The lantern side warms towards the last bell.
  const chapter=catalog.bosses.indexOf(spec);
  const dawn=chapter>=4;
  const shadowPrevious={...game.sun.shadow},castPrevious=game.sun.castShadow,fovPrevious=game.camera.fov;
  game.look({background:dawn?0x876b75:0x26455d,sky:0xc3daef,ground:0x475771,light:.73,
    sun:dawn?0xffcc99:0xffdaa9,sunIntensity:1.45,sunFrom:[5.6,4.5,-3.6],fog:.018});
  const priorShadows=game.app.renderer.shadowsEnabled;
  const small=game.app.quality==='low';
  game.app.renderer.shadowsEnabled=true;
  game.sun.castShadow=true;
  Object.assign(game.sun.shadow,{cascades:small?1:2,extent:10,mapSize:small?1024:2048,cascadeDistance:26,cascadeLambda:.52,normalBias:.014,radius:1.35});
  const post=game.app.renderer.postProcess;
  const previous={enabled:post.enabled,bloom:post.bloom,bloomThreshold:post.bloomThreshold,bloomIntensity:post.bloomIntensity,ssao:post.ssao,ssaoIntensity:post.ssaoIntensity,dof:post.dof,dofRadius:post.dofRadius,dofRange:post.dofRange,dofFocus:post.dofFocus,saturation:post.saturation,contrast:post.contrast,vignette:post.vignette};
  worldLook(game,{occlusion:.35,saturation:1.025,contrast:1.055,vignette:.15,
    rim:{from:[-4.3,2.4,1.1],color:0x9eddff,intensity:dawn?.64:.78}});
  Object.assign(post,{enabled:true,bloom:true,bloomThreshold:.84,bloomIntensity:tune(wing,'bladeGlow'),ssao:!small,dof:false});
  landscapePigment(wing.asset('lake-chart')||new URL('../'+slotFile('lake-chart'),import.meta.url).href);
  const art=winterAir(game,chapter);
  // 湖面与浮冰分层。水有真实反射和波纹，低频重绘反射纹理，水形每一显示帧都动。
  const water=createWater3D({width:106,depth:106,segments:small?56:88,color:0x245965,deepColor:0x112f40,amplitude:.029,wavelength:5.3,rippleStrength:.041,rippleLength:1.18,roughness:.66,caustics:.009,foamWidth:.11,clarity:.41,reflectionSize:small?320:512,speed:.52});
  if(!Array.isArray(water.material))water.material.reflectionDistortion=.033;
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
  const hero=wing.slot3d('hero',{width:1.21,height:1.95,depth:1.51,fallback:()=>{heroRig=makeFighter(game,'hero',wing.asset('traveller-skin'));return heroRig.thing;}});
  const modelKind = guardianModels[spec.modelKind] ? spec.modelKind : 'pole';
  paintFigure(modelKind,sheetOf('boss-'+modelKind+'-sheet'));
  const [width,height,depth]=(guardianModels[modelKind]??poleModel).size;
  const boss=wing.slot3d(spec.slot,{width,height,depth,fallback:()=>{bossRig=makeFighter(game,modelKind,modelKind==='pole'?wing.asset('keeper-skin'):null);return bossRig.thing;}});
  hero.scale=1.15;boss.scale=spec.modelScale;
  const contact=[contactInk(game,.76),contactInk(game,spec.contactRadius)],ultimate=crossingNote(game);
  const copperLight=game.lamp(0xe3bd93,{x:0,y:2.15,z:0},{range:2.9,intensity:1.48});
  const weaponLight=game.lamp(0x9fcafa,{x:0,y:2.5,z:0},{range:2.8,intensity:.96});
  wing.tag(hero,{id:'hero',label:catalog.playerStats[0][wing.language==='en'?'nameEn':'nameZh'],role:'player'});
  wing.tag(boss,{id:bossId,label:spec[wing.language==='en'?'nameEn':'nameZh'],role:'boss'});
  const traces=[0xc7f7ef,0xffbb72].map(c=>{const t=createTrail3D({color:c,endColor:0xa1bdc0,minDistance:.022,lifetime:.165,points:28,width:.18,endWidth:.007,opacity:.92,endOpacity:0});game.scene.addChild(t);return t;});
  const parrySpeed=tune(wing,'parryTimeScale');
  const signs=keeperSigns(game,bossId),riposte=riposteIce(game,tune(wing,'parryHoldSeconds')),execution=executionView(game,layout.obstacles,tune(wing,'cutFocusRadius'));
  // 地表的警戒线和裂纹直接绘在冰层上。镜像若再次采它们，弹反成功后会残留上一拍的敌方扇面。
  const impact=iceImpact(game);
  const excludedFromMirror=[water,...impact.nodes,...lake.floes.map(f=>f.node),lake.seam,lake.glaze,...tides.onIce,art.onIce,...signs.onIce,...riposte.onIce,...contact.map(s=>s.mesh)];
  const lastEye={x:Infinity,y:0,z:0,tx:0,ty:0,tz:0};
  let iceAge=1;
  let riseFrames=0,wasAirborne=false;
  const follow=lockCamera();
  let heroFlash=0,bossFlash=0,heroHit=0,bossHit=0,reflectClock=1;
  let pushX=0,pushZ=0,slide=0,reaction=0;
  const footfall=(left:boolean)=>game.sfx.play('step',{volume:.21,pitch:left?.95:1.04});
  let priorBX=arena.bossX,priorBZ=arena.bossZ,priorPose:'alive'|'hero'|'boss'='alive';
  let lastSimFrame:number|undefined,lastPhaseFrame=-1,lastCut=-1;
  let gone=false,cutFall=false;
  // The HUD can present one frame ahead of the 3D canvas. Reuse the actual contact
  // to lead the existing copper sparks, with no second flash between the two bodies.
  let contactPoint: Point3 | undefined;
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
      reflectClock=iceAge=1;
    }
    const ease=(val:number)=>{const x=Math.max(0,Math.min(1,val));return x*x*(3-2*x);};
    // 冰面托住剑手滑向安全的岸标；首领在完全潜没时移往重升位置，交还操作时恰好接上规则位置。
    const heroShift=underwater?ease((phaseFrame-48)/48):0,bossShift=underwater?ease((phaseFrame-48)/8):0;
    let hx=title?arena.heroX:blendWorldValue(state.heroX,arena.heroX,heroShift),hz=title?arena.heroZ:blendWorldValue(state.heroZ,arena.heroZ,heroShift);
    // Present the rules' instantaneous push over a planted contact and a short slide.
    const landed=events.find(e=>e.kind==='hit');
    if(title||quiet||underwater||executing||state.bossHp===0)slide=0;
    else if(landed){
      const rules=catalog.duelRules[0];
      const heavy=sword(landed.move??'')?.kind==='heavy';
      const push=heavy?rules.heavyPush:rules.lightPush;
      const dx=state.bossX-hx,dz=state.bossZ-hz,d=Math.hypot(dx,dz)||1;
      pushX=push*dx/d;pushZ=push*dz/d;
      slide=1;reaction=heavy?1.14:.79;
    }else slide=Math.max(0,slide-dt/.115);
    const drift=slide*slide;
    const bx=title?arena.bossX:blendWorldValue(state.bossX,arena.bossX,bossShift)-pushX*drift;
    const bz=title?arena.bossZ:blendWorldValue(state.bossZ,arena.bossZ,bossShift)-pushZ*drift;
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
    for(let i=0;i<2;i++)contact[i].mesh.setPosition((i?bx:hx)-.034,.022,(i?bz:hz)+.017);
    hero.rotationY=DEG*(title?Math.atan2(bx-hx,bz-hz):fighterYaw(state));
    // 两盏反光随各自持兵的一侧转动，迎面与背光方位都能读出手腕、面具及兵器轮廓。
    const handLight=(body:PlayThing3D,lamp:typeof copperLight)=>{
      const a=body.rotationY/DEG;
      lamp.x=body.x-1.04*Math.cos(a)+.83*Math.sin(a);
      lamp.z=body.z+1.04*Math.sin(a)+.83*Math.cos(a);
    };
    handLight(hero,copperLight);handLight(boss,weaponLight);
    const bossDX=bx-priorBX,bossDZ=bz-priorBZ;
    const bossWalking=slide<=0&&Math.hypot(bossDX,bossDZ)>.001;priorBX=bx;priorBZ=bz;
    const family=enemyMove(state.bossMoveId)?.family;
    const sink=underwater?keeperImmersion(phaseFrame):0;
    const jumpTime=state.bossStage==='windup'&&family==='leap'&&!title?state.bossActionFrame/windupFor(state.bossMoveId,state.bossPhase,state.signatureBeat):0;
    const lift=leapHeight(jumpTime,calm());
    const airborne=lift>0;
    if(airborne&&!wasAirborne)wing.act(boss,'jump');wasAirborne=airborne;
    if(!keepFallenRoot)boss.y=underwater?-(height*boss.scale+.55)*sink:lift;
    boss.visible=!underwater||sink<1;
    contact[0].mesh.visible=!underwater||phaseFrame<10||phaseFrame>=83;
    contact[1].mesh.visible=boss.visible&&sink<.16&&lift<.24;
    if(underwater){traces.forEach(t=>t.clear());}
    art.onIce.visible=title||state.bossPhase===1||underwater&&phaseFrame<11;
    lake.draw(title?1:state.bossPhase,phaseFrame,underwater,bx,bz,hx,hz,calm());
    tides.draw(state,dt,calm(),title,bx,bz);
    contactPoint=undefined;
    const parryContact=events.some(e=>e.kind==='parry');
    const postureFalls=events.some(e=>e.kind==='break');
    for(const ev of events){
      if(ev.kind==='executeHit'&&!quiet)impact.start(bx,1.17,bz,1.69);
      if(ev.kind==='execution'||ev.kind==='ultimate')wing.act(hero,'attack');
      if(ev.kind==='executeHit'){if(!cutFall)wing.act(boss,'hit');bossFlash=calm()?0:.074;}
      if(ev.kind==='phaseBreak'&&!options.replay&&!calm())game.shake(tune(wing,'lakeBreakShake'),tune(wing,'lakeShakeSeconds'));
      if(ev.kind==='phaseRise')wing.act(boss,'idle');
      if(ev.kind==='floodHit'){
        heroFlash=calm()?0:.06;heroHit=.19;wing.act(hero,'hit');
        game.burst(hx,.28,hz,{color:0x9fe1dc,count:calm()?2:9,size:.046,life:.34,speed:2.1});
      }
      if(ev.kind==='parry'){
        const strikeYaw=Math.atan2(bx-hx,bz-hz);
        const bladeAngle=follow.bearing+.16*Math.atan2(Math.sin(strikeYaw-follow.bearing),Math.cos(strikeYaw-follow.bearing));
        const sole=heroRig?.foot;sole?.updateWorldMatrix();
        contactPoint=bladeContact(heroRig,bossRig,enemyMove(ev.move??'')?.family==='shot');
        riposte.start(sole?.matrixWorld[12]??hx,sole?.matrixWorld[14]??hz,bladeAngle,bx,bz,calm(),contactPoint);
        wing.act(boss,'hit');
      }
      if(ev.kind==='break'){
        game.burst(bx,.7,bz,{count:calm()?2:8,color:0xf3c27f,size:.056,life:.32,speed:2.3});
      }
      if(ev.kind==='rise'){riseFrames=19;wing.act(boss,'idle');}
      if(ev.kind==='light'||ev.kind==='heavy')wing.act(hero,'attack');
      if(ev.kind==='bossStrike'){
        wing.act(boss,'attack');
        if(ev.tap){
          signs.tap(ev.tap);
          game.burst(ev.tap.x,.08,ev.tap.z,{color:0xb4e9e3,count:calm()?2:7,size:.036,speed:1.2,life:.24});
        }
      }
      if(ev.kind==='dodge')wing.act(hero,'jump');
      if(ev.kind==='hit'||ev.kind==='hurt'||ev.kind==='block'||ev.kind==='stumble'){
        const toBoss=ev.kind==='hit', victim=toBoss?boss:hero, opponent=toBoss?hero:boss;
        const dx=opponent.x-victim.x,dz=opponent.z-victim.z,dist=Math.hypot(dx,dz)||1;
        const hard=toBoss&&sword(ev.move||state.comboNode)?.kind==='heavy';
        // The flash originates on the facing side of the victim. Misses never spend a hit stop.
        const contactX=victim.x+.37*dx/dist,contactZ=victim.z+.37*dz/dist;
        if(!quiet&&!parryContact)impact.start(contactX,toBoss?1.38:1.18,contactZ,
          postureFalls?1.48:hard?1.25:ev.kind==='block'?.63:.90);
        if(hard&&!quiet)game.burst(contactX,.09,contactZ,{count:9,color:0x86dbff,size:.046,speed:2.2,life:.35});
        game.burst(victim.x+.26*dx/dist,toBoss?1.5:1.18,victim.z+.26*dz/dist,{size:hard?.064:.048,speed:hard?3.3:2.4,life:.29,count:calm()?2:hard?12:8,color:ev.kind==='block'?0xffcc82:toBoss?0xeaf6e6:0xf39c6d});
        if(!options.replay&&!calm()&&!parryContact&&!riposte.holding&&(!wing.autoplay||state.bossIndex===0)){
          game.hitStop(tune(wing,hard?'heavyHitStop':'lightHitStop')*
            (ev.kind==='block'?.56:postureFalls?1.20:1));
          if(hard||!toBoss||postureFalls)game.shake(tune(wing,'hitShake')*
            (postureFalls?1.28:hard?1.1:ev.kind==='block'?.38:.82),tune(wing,'hitShakeSeconds'));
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
    // Drive release from the same active frame as the rules, regardless of output FPS.
    const swing=sword(move),strike=enemyMove(state.bossMoveId);
    const action=state.heroActionFrame;
    const phase=(frame:number,wind:number,active:number,recovery:number)=>{
      const t=frame-wind-1;
      if(t<0)return .42*frame/(wind+1);
      if(t<active)return .42+.19*t/active;
      return Math.min(1,.61+.39*(t-active+1)/Math.max(1,recovery));
    };
    const release=swing&&hp===swing.pose&&!executing?
      phase(action,swing.windup,swing.active,swing.recovery+formValue(state,'recovery',swing.id)):undefined;
    function motion(forward:number,side:number,yaw:number):MotionCue{
      const s=Math.sin(yaw),c=Math.cos(yaw);
      return {forward:forward*s+side*c,side:forward*c-side*s,quiet};
    }
    const heroCue=motion(state.heroVx,state.heroVz,state.heroYaw);
    heroCue.phase=release;
    heroCue.blocked=!quiet&&hp==='guard'&&events.some(e=>e.kind==='block');
    if(state.queuedNode)heroCue.prepare=sword(state.queuedNode)?.pose as Pose;
    if(!title&&!wing.autoplay)heroCue.onPlant=footfall;
    const gap=Math.hypot(hx-bx,hz-bz)||1;
    const facing=((bx-hx)*Math.sin(state.swordYaw)+(bz-hz)*Math.cos(state.swordYaw))/gap;
    if(release!==undefined&&swing&&gap<=swing.range+formValue(state,'range',swing.id)&&
        facing>=Math.cos((swing.arc+formValue(state,'arc',swing.id))*Math.PI/360)){
      const weight=ease(1-Math.abs(release-.42)/.129);
      if(weight>0)heroCue.focus={x:bx,y:Math.min(1.38,height*boss.scale*.62)+boss.y,z:bz,weight};
    }
    const bossCue=motion(bossDX/Math.max(.001,bossDt),bossDZ/Math.max(.001,bossDt),state.bossYaw);
    if(slide>0&&bp!=='hit'&&bp!=='kneel'&&bp!=='die'&&state.bossStage!=='active')
      bossCue.recoil=reaction*slide*(1.66-.98*slide);
    if(modelKind==='pole'&&strike&&(family==='sweep'||family==='thrust')){
      if(bp==='windSweep'||bp==='windThrust'){
        const frames=windupFor(strike.id,state.bossPhase,state.signatureBeat);
        bossCue.phase=Math.min(1,state.bossActionFrame/(frames+1));
      }else if(bp==='light'||bp==='thrust'){
        const frame=state.bossActionFrame+(state.bossStage==='recover'?strike.active:0);
        bossCue.phase=phase(frame,0,strike.active,Math.min(10,strike.recovery));
        if(state.bossStage==='active'&&gap<=strike.range+.24)
          bossCue.focus={x:hx,y:1.23,z:hz,weight:Math.max(0,1-(frame-1)*.37)};
      }
    }
    heroRig?.apply(hp,riposte.holding&&hp==='bind'?dt:heroDt,heroFlash/.08,0,heroCue);
    // 留弧期间两人共用显示时钟。只推动弹开姿势，蓄势和接触依然跟随模拟。
    const rebound=modelKind==='pole'&&bp==='parried'&&riposte.holding;
    bossRig?.apply(bp,rebound?dt:bossDt*(bp==='light'||bp==='thrust'?1.8:1),bossFlash/.08,!title&&state.bossPhase===2?1:0,bossCue);
    // 刃尖在各自手骨下，拖尾本身在场景根。外部替换模型从实体的朝向按出剑时相补足刀尖。
    for(let i=0;i<2;i++){
      const trail=traces[i],rig=i?bossRig:heroRig,body=i?boss:hero;
      const active=!title&&((executing&&!i&&cut>=22&&cut<43)||(i?state.bossStage==='active':committedSwing(state)&&swing&&action>=swing.windup-2));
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
    signs.update(state,dt,!title);riposte.update(dt,follow.bearing,quiet,state,options.counter);
    const reveal=underwater&&!quiet?ease(phaseFrame/20)*(1-ease((phaseFrame-78)/18)):0;
    const tidePoint=!title&&!underwater&&state.floodStage!=='clear'?floodGeometry(state):undefined;
    const tideX=tidePoint?.shape==='edge'?tidePoint.side*arena.halfX:tidePoint?.x;
    const camera=follow.follow({hx,hz,bx,bz,height:boss.y,yaw:options.yaw??0,pitch:options.pitch??0,title,
      bell:bellFrame?{x:bellFrame.x,z:bellFrame.z,roof:hallRoof,keeperYaw:state.bossYaw,
        grip:jointPosition(bossRig?.grip),elbow:jointPosition(bossRig?.elbow),tip:jointPosition(bossRig?.tip),
        chest:jointPosition(heroRig?.chest),shell:jointPosition(bossRig?.shell),
        leaping:family==='leap'&&(state.bossStage==='windup'||state.bossStage==='active')}:undefined,
      gauge:bossId==='heron'&&state.bossPhase===2,reveal,tideX,bellOnPhone:options.compact&&bossId==='bell'},dt,tune(wing,'followDamping'));
    game.camera.fov=45;game.camera.keepWidthBelow=W/H;game.camera.x=camera.x;game.camera.y=camera.y;game.camera.z=camera.z;
    game.camera.lookAt(camera.focusX,camera.focusY,camera.focusZ);
    execution.draw(cut,follow.bearing,hx,hz,bx,bz,calm(),spec.executionChestHeight,state.bossPhase===2&&(executing||dead==='boss'),executing?bladeContact(heroRig,undefined,false):undefined);
    layout.sway(dt,quiet);
    impact.update(dt,quiet||title||underwater);
    layout.clearView(game.camera,hx,hz,bx,bz,dt,!title);
    water.update(riposte.holding?dt*parrySpeed:dt);reflectClock+=dt;
    // The editor can retain the world while input recording continues. Both
    // reflection passes are explicit draws outside the view's own render loop.
    if(game.app.view?.paused){
      reflectClock=iceAge=1;
      return;
    }
    const renderer=game.app.renderer;
    // A camera cut invalidates both planes. At rest the shoreline may update more slowly.
    const delta=Math.max(Math.abs(camera.x-lastEye.x),Math.abs(camera.z-lastEye.z),
      Math.abs(camera.y-lastEye.y),Math.abs(camera.focusX-lastEye.tx),
      Math.abs(camera.focusZ-lastEye.tz),Math.abs(camera.focusY-lastEye.ty));
    const moving=delta>.025;
    if(moving||underwater||reflectClock>=.10){
      mirror?.render(renderer,game.scene,game.camera.node,[0,1,0,-water.position[1]],excludedFromMirror);
      lastEye.x=camera.x;lastEye.y=camera.y;lastEye.z=camera.z;
      lastEye.tx=camera.focusX;lastEye.ty=camera.focusY;lastEye.tz=camera.focusZ;
      reflectClock=0;
    }
    iceAge+=dt;
    if(moving||underwater||iceAge>=(title?.08:.032)){
      lake.iceMirror.render(renderer,game.scene,game.camera.node,[0,1,0,0],excludedFromMirror);
      iceAge=0;
    }
  }
  return {get bearing(){return follow.bearing;},get contact(){return contactPoint;},sync,dispose(){
    if(gone)return;gone=true;
    traces.forEach(t=>{t.clear();t.removeFromParent();t.dispose();});
    impact.dispose();layout.dispose();signs.dispose();riposte.dispose();execution.dispose();ultimate.dispose();contact.forEach(s=>s.dispose());
    tides.dispose();lake.dispose();
    art.dispose();water.removeFromParent();water.dispose();heroRig?.dispose();bossRig?.dispose();
    worldLook(game,{rim:false});
    Object.assign(post,previous);Object.assign(game.sun.shadow,shadowPrevious);
    game.app.renderer.shadowsEnabled=priorShadows;
    game.sun.castShadow=castPrevious;game.camera.fov=fovPrevious;game.camera.keepWidthBelow=0;
  }};
}
