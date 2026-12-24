import { loadGltfFromUrl3D, AnimationMixer3D, Bone3D, Mesh3D, Object3D, createAnimationClip3D, createAnimationStateMachine3D, createGeometry3D, createMaterialPreset3D, createStandardMaterial3D, createSurfaceMaterial3D, createUnlitMaterial3D, type Geometry3D, type Material3D, type Play3DGame, type SurfaceMaterialOptions3D } from '@egret/3d';
import { carving, heroModel, parentBone, pivots, travellerHinges, poleModel, type Joint } from './models.ts';
import { smoothNormals, type Painting, type Vec3 } from './kit/model3d.ts';
import { hangStrands, strands } from './strands.ts';

import { guardianModels,backBellCenter,hinges,skeletons,type FigureJoint } from './guardians.ts';
import { createGuardianMotion } from './guardianMotion.ts';
import { createTravellerMotion } from './travellerMotion.ts';
import { printPlate } from './woodcut.ts';
type Fighter=string;
export type Pose='lowSleeve'|'lowSweep'|'highSleeve'|'highSweep'|'foldNeck'|'beakStrike'|'idle'|'walk'|'light'|'backhand'|'heavy'|'thrust'|'windSweep'|'windThrust'|'guard'|'dodge'|'hit'|'die'|'windLeap'|'windCharge'|'windShot'|'windGrab'|'drop'|'crush'|'cast'|'clasp'|'kneel'|'rise'|'parried'|'bind'|'sinkReed'|'waterRise'|'leftSet'|'rightSet'|'leftPoint'|'rightPoint'|'iceBalance'|'drawSword'|'finishCut'|'severed'|'ultimate';
type Turn=[number,number,number];
type Stance=Partial<Record<FigureJoint,Turn>>;
type Motion={time:number;loop?:boolean;frames: Stance[]; drop?:number[]; times?:number[]; advance?:number[]};

// 各姿势都是关节局部空间角度（度）。以手腕持剑，肩、肘与脊柱同时转，刃尖可沿真实世界轨迹采样。
const poses:Record<Pose,Motion>={
 lowSleeve:{time:.44,drop:[0,-.14],frames:[{},{spine:[16,28,-12],armR:[-18,48,-45],elbowR:[-38,2,9],armL:[-12,0,12]}]},
 lowSweep:{time:.24,drop:[-.14,-.10,-.04],frames:[{spine:[16,28,-12],armR:[-18,48,-45]},{spine:[8,-16,-10],armR:[-44,-28,-55]},{spine:[4,-37,3],armR:[-12,-64,-39]}]},
 highSleeve:{time:.28,frames:[{spine:[4,-37,3],armR:[-12,-64,-39]},{spine:[-9,-26,15],armL:[-58,-47,71],elbowL:[-44,-6,-16],armR:[11,-10,-14]}]},
 highSweep:{time:.28,drop:[0,-.12,-.06],frames:[{spine:[-9,-26,15],armL:[-58,-47,71]},{spine:[8,18,12],armL:[-40,28,58]},{spine:[17,39,4],armL:[-18,65,36]}]},
 foldNeck:{time:.32,drop:[0,-.12],frames:[{}, {spine:[-16,0,0],neck:[-22,0,0],head:[45,0,0],armR:[8,5,-43],armL:[8,-5,43],thighL:[-26,0,0],shinL:[43,0,0]}]},
 beakStrike:{time:.18,drop:[-.12,-.20,-.08],frames:[{spine:[-16,0,0],neck:[-22,0,0],head:[45,0,0]}, {spine:[53,0,0],neck:[19,0,0],head:[-40,0,0],armR:[-22,0,-52],armL:[-22,0,52]}, {spine:[22,0,0],neck:[7,0,0],head:[-19,0,0]}]},
 drawSword:{time:.40,drop:[-.05,-.12],frames:[{spine:[5,-13,0],armR:[-16,-33,10],elbowR:[-35,0,0]},{spine:[14,-48,-8],armR:[-36,-74,17],elbowR:[-47,13,0],armL:[-34,19,-22],thighL:[-23,0,0]}]},
 finishCut:{time:.26,drop:[-.12,-.16,-.04],frames:[{spine:[14,-48,-8],armR:[-36,-74,17],elbowR:[-47,13,0]},{spine:[14,19,-6],armR:[-47,9,4],armL:[-8,0,-24],thighL:[-19,0,0]},{spine:[1,55,3],armR:[-24,82,14],armL:[12,-8,-28]}]},
 severed:{time:.60,drop:[-.50,-.66,-.78],frames:[{spine:[22,1,0],thighL:[-41,0,0],shinL:[67,0,0]},{spine:[-12,31,-11],armL:[-28,0,-34],armR:[-17,0,31]},{spine:[24,37,-33],head:[18,13,16],thighL:[-45,0,0],shinL:[86,0,0]}]},
 ultimate:{time:.76,drop:[-.1,.10,-.11,0],frames:[{spine:[10,-51,0],armR:[-89,-51,-9]},{spine:[-8,13,2],armR:[-103,13,8]},{spine:[23,48,7],armR:[13,79,13]},{spine:[3,29,0],armR:[-12,30,9]}]},
 idle:{time:1.45,loop:true,frames:[{spine:[-3,-4,0],armR:[-9,-8,-4],elbowR:[-13,0,0]},{spine:[0,-2,1],armR:[-5,-9,-3],elbowR:[-9,0,0]},{spine:[-3,-4,0],armR:[-9,-8,-4],elbowR:[-13,0,0]}]},
 walk:{time:.54,loop:true,frames:[{thighR:[24,0,0],thighL:[-25,0,0],shinR:[-18,0,0],armL:[18,0,0],spine:[5,-7,0]},{thighR:[-25,0,0],thighL:[24,0,0],shinL:[-18,0,0],armL:[-18,0,0],spine:[5,7,0]},{thighR:[24,0,0],thighL:[-25,0,0],shinR:[-18,0,0],armL:[18,0,0],spine:[5,-7,0]}]},
 light:{time:.36,frames:[{spine:[2,-27,0],armR:[-17,-52,-10],elbowR:[-20,0,0]},{spine:[9,20,1],armR:[-37,35,13],elbowR:[17,0,-12]},{spine:[5,36,0],armR:[-10,81,13]}]},
 backhand:{time:.36,frames:[{spine:[4,37,0],armR:[-23,79,15]},{spine:[7,3,0],armR:[-35,5,8]},{spine:[5,-32,-3],armR:[-8,-61,-5]}]},
 heavy:{time:.68,frames:[{spine:[-12,-20,-5],armR:[-74,-29,-6],elbowR:[-52,0,0]},{spine:[-18,-21,0],armR:[-106,-19,-4],elbowR:[-40,0,0]},{spine:[24,25,6],armR:[13,29,8],elbowR:[8,0,0]},{spine:[16,31,3],armR:[33,28,0]}]},
 thrust:{time:.36,frames:[{spine:[-6,-32,0],armR:[-19,-23,16],elbowR:[-51,0,0]},{spine:[26,30,-8],armR:[-47,4,12],elbowR:[25,0,0]},{spine:[14,23,-5],armR:[-38,0,10]}]},
 windSweep:{time:.68,frames:[{spine:[0,-8,0]},{spine:[-6,-41,-13],armR:[-25,-68,4],armL:[-43,14,-9],head:[0,25,0]}]},
 windThrust:{time:.57,frames:[{spine:[0,-9,0]},{spine:[-13,-50,10],armR:[19,-20,10],elbowR:[-46,0,0],head:[0,34,0]}]},
 windLeap:{time:.86,drop:[0,-.18,.08,0],frames:[{spine:[9,-15,0]}, {spine:[34,-14,0],thighR:[-47,0,3],shinR:[72,0,0],thighL:[-37,0,-4],shinL:[58,0,0],armR:[18,0,0]}, {spine:[-12,8,0],thighR:[-49,0,4],shinR:[72,0,0],thighL:[-24,0,-4],shinL:[54,0,0],armR:[-117,-4,-8],elbowR:[-33,0,0]}, {spine:[-8,15,0],armR:[-108,-6,-10],armL:[-68,19,14]}]},
 windCharge:{time:1.12,drop:[0,-.05,-.16],frames:[{}, {spine:[21,-38,-14],armR:[23,-42,-8],elbowR:[-8,-3,-19],thighR:[-21,0,0],shinR:[32,0,0]}, {spine:[34,-52,-22],armR:[32,-51,-11],elbowR:[4,-6,-26],armL:[-39,24,15],thighR:[-41,0,2],shinR:[63,0,0],head:[-14,38,0]}]},
 windShot:{time:.78,frames:[{}, {spine:[-6,-28,1],armR:[-57,-32,-18],elbowR:[-54,0,-4],armL:[-61,-11,8]}, {spine:[-16,-47,6],armR:[-82,-60,-22],elbowR:[-66,11,0],armL:[-69,-14,-17],head:[1,46,0]}]},
 windGrab:{time:.84,frames:[{}, {spine:[17,0,0],armR:[-45,-35,-24],armL:[-45,35,24],elbowR:[-21,-15,-18],elbowL:[-21,15,18]}, {spine:[29,-2,0],armR:[-53,-60,-24],armL:[-51,60,23],elbowR:[-34,-15,-18],elbowL:[-34,15,18]}]},
 drop:{time:.29,drop:[.03,-.14,-.04],frames:[{armR:[-107,-6,-10],spine:[-10,-12,0]}, {spine:[49,18,0],armR:[21,8,7],elbowR:[29,0,-5],thighR:[-42,0,0],shinR:[59,0,0]}, {spine:[34,26,2],armR:[39,22,3]}]},
 crush:{time:.32,frames:[{spine:[25,-51,-9],armR:[20,-49,-12]}, {spine:[31,21,6],armR:[-22,41,16],armL:[17,-23,-8]}, {spine:[15,55,15],armR:[-62,72,8],armL:[-12,-16,0]}]},
 cast:{time:.28,frames:[{spine:[-14,-37,6],armR:[-78,-55,-19],elbowR:[-61,6,0]}, {spine:[26,25,-4],armR:[-64,11,13],elbowR:[31,0,0]}, {spine:[24,39,-7],armR:[-33,54,13]}]},
 clasp:{time:.33,frames:[{spine:[21,0,0],armR:[-41,-57,-24],armL:[-41,57,24]}, {spine:[36,4,0],armR:[-58,37,-2],armL:[-58,-37,2]}, {spine:[22,2,0],armR:[-41,59,3],armL:[-41,-59,-3]}]},
 kneel:{time:.30,drop:[0,-.17,-.32],frames:[{}, {spine:[22,-8,12],head:[18,-3,0],thighR:[-51,0,0],shinR:[79,0,0],thighL:[14,0,0],shinL:[67,0,0]}, {spine:[35,-12,11],head:[23,8,-5],thighR:[-65,0,0],shinR:[98,0,0],thighL:[12,0,1],shinL:[92,0,0],armR:[15,-26,-11],armL:[9,12,10]}]},
 rise:{time:.32,drop:[-.32,-.17,0],frames:[{spine:[35,-12,11],head:[23,8,-5],thighR:[-65,0,0],shinR:[98,0,0],thighL:[12,0,1],shinL:[92,0,0]}, {spine:[21,-8,9],thighR:[-37,0,0],shinR:[58,0,0],thighL:[14,0,0],shinL:[39,0,0]},{}]},
 parried:{time:.30,frames:[{spine:[-15,-6,-5],armR:[-63,-30,-15]}, {spine:[-26,-27,-12],armR:[-92,-62,-22],elbowR:[-32,-20,3],armL:[-44,29,18],head:[-11,13,0]}]},
 bind:{time:.13,frames:[{spine:[8,-3,-2],armR:[-44,21,10]}, {spine:[3,27,-9],armR:[-66,62,10],elbowR:[-43,-17,-5],armL:[-48,-11,-10]}]},
 iceBalance:{time:.81,loop:true,drop:[-.13,-.16,-.13],frames:[{spine:[10,9,-9],armR:[-32,-21,-16],armL:[-20,44,28],thighR:[-24,0,-9],shinR:[35,0,0],thighL:[-19,0,7],shinL:[29,0,0]}, {spine:[13,-7,7],armR:[-28,-34,-19],armL:[-27,35,23],thighR:[-29,0,-9],shinR:[39,0,0],thighL:[-23,0,7],shinL:[33,0,0]}, {spine:[10,9,-9],armR:[-32,-21,-16],armL:[-20,44,28],thighR:[-24,0,-9],shinR:[35,0,0],thighL:[-19,0,7],shinL:[29,0,0]}]},
 sinkReed:{time:.82,drop:[0,-.16,-.39],frames:[{}, {spine:[23,-18,3],armR:[-51,-12,-17],armL:[-38,24,21],thighR:[-42,0,0],shinR:[62,0,0]}, {spine:[64,-14,9],head:[27,11,-6],armR:[18,15,-5],armL:[20,-7,12],thighR:[-68,0,0],shinR:[89,0,0],thighL:[-64,0,0],shinL:[92,0,0]}]},
 waterRise:{time:.61,drop:[-.39,-.19,0],frames:[{spine:[61,-14,7],head:[29,0,0],armR:[22,14,-5],armL:[24,-11,10],thighR:[-64,0,0],thighL:[-62,0,0],shinL:[83,0,0],shinR:[88,0,0]}, {spine:[32,22,-12],armR:[-38,-52,-20],armL:[-37,48,21],thighR:[-37,0,0],shinR:[57,0,0]}, {spine:[-4,17,-7],head:[-8,-14,2],armR:[-78,-29,-18],armL:[-21,31,14]}]},
 leftSet:{time:.56,frames:[{}, {spine:[12,-41,-14],armR:[-27,-58,-9],elbowR:[-46,32,-14],armL:[-37,29,11],head:[-4,32,0]}]},
 leftPoint:{time:.26,frames:[{spine:[8,-40,-12],armR:[-25,-54,0]}, {spine:[26,18,-15],armR:[-67,17,11],elbowR:[33,0,0]}, {spine:[9,23,3],armR:[-50,38,16]}]},
 rightSet:{time:.25,frames:[{spine:[21,24,-10],armR:[-53,28,15]}, {spine:[-11,45,13],armR:[-65,61,14],elbowR:[-52,-32,9],head:[4,-36,0]}]},
 rightPoint:{time:.29,frames:[{spine:[-7,44,11],armR:[-63,62,12]}, {spine:[32,-26,13],armR:[-49,-18,-15],elbowR:[22,-4,0]}, {spine:[37,-32,9],armR:[-37,-37,-8]}]},
 guard:{time:.15,frames:[{armR:[-18,20,0]},{spine:[3,14,0],armR:[-57,52,21],elbowR:[-40,-7,0],armL:[-45,-24,-13]}]},
 dodge:{time:.36,frames:[{}, {spine:[33,-22,-28],head:[-16,13,4],armR:[-34,16,-17],thighR:[-59,0,0],shinL:[-56,0,0]},{}]},
 hit:{time:.21,frames:[{}, {spine:[-21,-15,-14],head:[-11,4,7],armR:[-30,-30,-8],armL:[-19,35,11]},{}]},
 die:{time:.62,frames:[{}, {spine:[20,0,12],thighL:[-44,0,0],shinL:[68,0,0]}, {root:[-70,0,24],spine:[18,10,10],armR:[-18,-42,-15],armL:[0,15,22]}]}
};

// The weight shifts first. The chest follows the hips, then the wrist releases.
// Angles are local to the 13-joint skeleton. The tip crosses at 42% on every attack.
const ready:Stance={
  spine:[7,-11,-3],head:[-5,11,1],armR:[-18,2,-3],elbowR:[-28,6,5],handR:[34,18,1],
  armL:[-8,-7,12],elbowL:[-24,-18,4],thighR:[-26,3,-7],shinR:[29,0,0],
  thighL:[-4,-4,7],shinL:[24,0,0]
};
const stance=(changes:Stance):Stance=>({...ready,...changes});
const inhaling=stance({spine:[3,-15,-2],head:[-1,14,0],armR:[-22,4,-5],elbowR:[-27,7,4],
  handR:[37,18,5],armL:[-15,-12,15],thighR:[-23,3,-7],shinR:[26,0,0]});
const rest:Motion={loop:true,time:2.6,times:[0,.24,.44,.65,.87,1],
  drop:[-.039,-.028,-.016,-.019,-.033,-.039],advance:[0,.008,.014,.013,.003,0],
  frames:[ready,stance({spine:[5,-12,-3],head:[-4,11,2]}),inhaling,
    {...inhaling,spine:[4,-14,-3],head:[-2,13,3],handR:[42,16,4]},
    stance({head:[-3,13,1],armL:[-10,-9,13]}),ready]};

function stroke(pose:'light'|'backhand'|'heavy'|'thrust'|'ultimate'):Motion {
 const back=pose==='backhand',down=pose==='heavy',point=pose==='thrust',wide=pose==='ultimate';
 const side=back?-1:1;
 const draw=stance({
   spine:down?[-7,-27,-7]:point?[5,-39,4]:[3,-34*side,-8*side],
   head:[1,26*side,4*side],armR:down?[-82,-8,5]:point?[5,-22,-3]:[-38,-22*side,6],
   elbowR:down?[-39,3,7]:point?[-33,5,-4]:[-22,-20*side,6],handR:down?[49,12,4]:point?[48,44,9]:[63,-14*side,14],
   armL:[-39,13*side,26],elbowL:[-29,-8,5],thighR:[-33,4,-9],shinR:[51,0,0],thighL:[-20,0,10],shinL:[47,0,0]
 });
 const load:Stance={...draw,spine:down?[-12,-22,-8]:[6,-43*side,-7*side],
   elbowR:down?[-52,-3,10]:[-37,-20*side,2],handR:down?[34,9,6]:[62,-17*side,13],
   head:[down?12:-4,31*side,6],armL:[-52,17*side,28]};
 const hit=stance({
   spine:[down?21:13,point?22:17,back?7:-5],head:[-11,-13,0],
   armR:[-37,1,-6],elbowR:[-10,3,1],handR:[down?52:50,-1,0],
   armL:[13,8,16],elbowL:[-19,13,3],thighR:[-50,0,-6],shinR:[49,0,0],
   thighL:[7,0,7],shinL:[25,0,0]
 });
 const follow=stance({
   spine:[down?26:14,point?30:back?-26:43,side*8],head:[-10,point?-17:-23*side,-4],
   armR:down?[-15,8,1]:point?[-36,6,-4]:[-41,31*side,9],
   elbowR:down?[-6,3,2]:point?[-4,8,-2]:[-13,13*side,1],
   handR:down?[51,2,8]:point?[46,-27,8]:[59,12*side,-8],
   armL:[24,-8*side,21],elbowL:[-10,14,3],
   thighR:[-48,6,-9],shinR:[50,0,0],thighL:[8,-5,8],shinL:[28,0,0]
 });
 const travel=point?.315:down?.235:wide?.20:.154;
 return {
   time:down?.76:point?.64:.46,
   times:down?[0,.10,.213,.276,.42,.48,.61,.75,.90,1]:[0,.092,.176,.237,.42,.48,.61,.73,.90,1],
   drop:[-.035,-.059,-.072,-.06,-.096,-.108,-.097,-.071,-.045,-.039],
   advance:[0,-.043,-.086,-.065,travel,travel+.015,travel,travel*.65,.024,0],
   frames:[ready,stance({spine:[7,-21*side,-4],armR:[-22,-14*side,-4],thighR:[-34,1,-6],shinR:[37,0,0]}),draw,load,
     hit,{...hit,spine:[down?24:16,point?24:back?10:27,3],armL:[19,5,17]},follow,
     {...follow,spine:[14,point?22:side*24,2],elbowR:[-17,7,7],armL:[7,-1,11]},
     stance({spine:[9,2,2],armR:[-23,side*8,-3],handR:[49,10,3]}),ready]
 };
}

const human:Partial<Record<Pose,Motion>>={
 idle:rest,light:stroke('light'),backhand:stroke('backhand'),heavy:stroke('heavy'),thrust:stroke('thrust'),ultimate:stroke('ultimate'),
 walk:{time:.51,loop:true,frames:[ready,inhaling,ready]},
};
for(const [wind,attack] of [['windSweep','light'],['windThrust','thrust']] as const){
 const swing=human[attack]!;
 human[wind]={time:.69,times:[0,.18,.55,.8,.9,1],advance:[0,-.025,-.068,-.092,-.065,.119],
   drop:[-.039,-.051,-.075,-.089,-.078,-.093],frames:[ready,swing.frames[1],swing.frames[2],
    {...swing.frames[2],head:[-6,31,6]},swing.frames[3],swing.frames[4]]};
}

// Bake the stance once. During a brace the toe stays on its mark while the hips
// recede, so the short reaction can be sampled at any frame without a foot solver.
function planted(clip:Motion,pole=false,front=.307,back=-.076):Motion {
  const deg=180/Math.PI;
  const lowerZ=.015+(pole?.136:.145)*.98;
  const upper=Math.hypot(.4,.025),lower=Math.hypot(.47,lowerZ);
  function leg(frame:Stance,i:number,right:boolean){
    // Include the loss of vertical reach from the boot's outward roll.
    const h=.87+clip.drop![i]+(right?.008:.012),travel=clip.advance![i];
    // When the weight surges forward, the lead boot takes a step. Stop the
    // sole rolling onto the heel at maximum extension. The rear toe stays put.
    const flat=lowerZ+Math.sqrt(Math.max(0,upper*upper-(h-.47)**2));
    const z=right?Math.min(flat,front-travel+1.36*Math.max(0,travel)):back-travel;
    const reach=Math.min(upper+lower-.0001,Math.hypot(h,z));
    const bend=Math.acos((reach*reach-upper*upper-lower*lower)/(2*upper*lower));
    const pitch=Math.atan2(z,h)+Math.atan2(lower*Math.sin(bend),upper+lower*Math.cos(bend));
    const offset=Math.atan2(.025,.4);
    frame[right?'thighR':'thighL']=[deg*(offset-pitch),0,right?-7:8];
    frame[right?'shinR':'shinL']=[deg*(bend-offset+Math.atan2(lowerZ,.47)),0,0];
  }
  return {...clip,frames:clip.frames.map((f,i)=>{
    const frame={...f};
    leg(frame,i,true);leg(frame,i,false);
    return frame;
  })};
}

// 同一次交锋的两端。先接住，后肩下沉，再从屈膝处起身。反击时右手前留出空隙。
const cover=stance({spine:[11,6,3],head:[-9,-2,-2],armR:[-52,29,3],elbowR:[-34,-4,-5],
  handR:[14,-7,-16],armL:[-33,-9,18],elbowL:[-51,-19,-3]});
const brace=stance({spine:[16,-4,6],head:[-11,5,-3],armR:[-49,21,4],elbowR:[-39,-11,-7],
  handR:[18,-6,-23],armL:[-38,0,15],elbowL:[-62,-29,-12]});
human.guard=planted({time:.185,times:[0,.24,.58,1],drop:[-.039,-.085,-.094,-.072],
  advance:[0,-.036,.009,.022],frames:[ready,brace,{...cover,armR:[-59,30,6]},cover]});
human.bind=planted({time:.22,times:[0,.16,.36,.63,.83,1],
  drop:[-.072,-.112,-.131,-.094,-.055,-.073],advance:[.022,-.016,-.041,.028,.052,.041],
  frames:[cover,{...brace,head:[-3,8,2],armR:[-54,25,5]},
    {...brace,spine:[10,-9,-4],head:[1,9,-4],armR:[-52,28,0],elbowR:[-45,-12,-9]},
    stance({spine:[8,14,-9],head:[-6,-13,5],armR:[-65,39,7],elbowR:[-24,-4,0],
      handR:[12,-18,-9],armL:[4,-25,21],elbowL:[-31,0,-5]}),
    stance({spine:[5,24,-6],head:[-3,-21,4],armR:[-69,48,8],elbowR:[-18,-6,0],
      handR:[14,-28,-7],armL:[16,-15,31]}),
    stance({spine:[11,15,-4],head:[-8,-12,3],armR:[-53,27,1],elbowR:[-16,1,3],
      handR:[22,-14,-7],armL:[12,-8,23]})]});

// Hit starts at the ribs. The head lags by two keys, then the shoulder gathers
// over the supporting boot. Short enough for the keeper's seven-frame flinch.
function stagger(pole:boolean):Motion {
  const clip=planted({time:pole?.173:.232,times:[0,.13,.3,.48,.7,.86,1],
    drop:[-.049,-.071,-.108,-.132,-.097,-.06,-.039],
    advance:[0,-.059,-.112,-.127,-.081,-.021,0],
    frames:[ready,
      stance({spine:[-10,-18,-12],head:[14,19,8],armR:[-26,-8,-9],armL:[0,3,24]}),
      stance({spine:[-21,-27,-16],head:[5,22,5],armR:[-36,-27,-9],armL:[-18,22,32],elbowL:[-13,0,16]}),
      stance({spine:[-10,-33,-17],head:[-19,19,-4],armR:[-21,-42,-4],handR:[43,11,7],
        armL:[-43,12,35],elbowL:[-29,19,9]}),
      stance({spine:[16,-21,-5],head:[-7,13,8],armR:[-6,-24,3],handR:[57,2,7],armL:[-26,-13,13]}),
      stance({spine:[12,-13,1],head:[8,11,0],elbowR:[-31,-5,-7]}),ready]},pole);
  if(pole){
    // 受击时远肩跟着胸腔松开，桨叶落向身后，让出近身反击的轮廓。
    Object.assign(clip.frames[1],{armR:[-2,-12,-3],elbowR:[-17,-9,4],handR:[48,-17,8]});
    Object.assign(clip.frames[2],{armR:[20,-42,6],elbowR:[-4,-21,5],handR:[65,-60,20]});
    Object.assign(clip.frames[3],{armR:[23,-43,8],elbowR:[-3,-22,3],handR:[62,-53,16]});
    Object.assign(clip.frames[4],{armR:[5,-27,5],elbowR:[-16,-8,5],handR:[46,-27,6]});
  }
  return clip;
}
human.hit=stagger(false);
// 横扫先显出身后完整的桨叶，点桩压低前肩。上身仍在 .42 接回原有接触姿势。
function gather(sweep:boolean):Motion {
  const wind=human[sweep?'windSweep':'windThrust']!;
  const set=stance({spine:[12,-43,-10],head:[-16,40,11],armR:[-8,-38,1],
    elbowR:[-12,-20,2],handR:[25,-66,-16],armL:[-45,4,33],elbowL:[-22,15,1]});
  const pike=wind.frames[2];
  return planted({...wind,
    times:[0,.2,.53,.74,.87,1],
    frames:[ready,wind.frames[1],
      sweep?{...set,spine:[8,-39,-8],head:[-10,35,9],handR:[34,-59,-12]}:pike,
      sweep?set:{...pike,spine:[5,-38,6],head:[-7,35,-3],handR:[52,48,8]},
      sweep?{...set,spine:[17,-31,-13],head:[-18,29,9],armR:[-14,-31,5],handR:[26,-48,-12]}:
        {...pike,spine:[11,-28,3],head:[-8,23,-2],elbowR:[-28,9,-10],handR:[54,38,10]},
      wind.frames[5]]},true,.283,-.121);
}
const reeled=stance({spine:[-9,-6,10],head:[9,9,-11],armR:[-25,15,-16],
  elbowR:[-33,10,8],handR:[57,-15,5],armL:[21,-18,44],elbowL:[-11,9,11]});
// Reuse the same marks on the ice through idle, wind-up and release. The
// shoulder, hand, root track and contact clock come from the authored clips.
const poleMotions:Partial<Record<Pose,Motion>>={
  hit:stagger(true),windSweep:gather(true),windThrust:gather(false),
  parried:planted({time:.57,times:[0,.072,.15,.26,.38,.59,.81,1],
    drop:[-.096,-.121,-.114,-.064,-.039,-.083,-.097,-.039],
    advance:[.154,.132,.055,-.023,-.072,-.031,.005,0],
    frames:[human.light!.frames[4],
      stance({spine:[18,19,-4],head:[-10,-16,2],armR:[-38,3,-6],elbowR:[-15,0,2],
        handR:[52,0,0],armL:[15,8,21]}),
      stance({spine:[12,9,5],head:[4,-12,-4],armR:[-41,3,-11],elbowR:[-17,5,-1],
        handR:[51,3,-5],armL:[14,17,26]}),
      stance({spine:[-3,-1,10],head:[12,4,-6],armR:[-33,8,-16],elbowR:[-22,6,-4],
        handR:[53,2,4],armL:[17,16,31]}),reeled,
      {...reeled,spine:[-10,-19,13],head:[-2,19,-12],armR:[-21,21,-19],elbowR:[-27,10,0],
        handR:[48,-1,-3],armL:[23,-8,43]},
      stance({spine:[12,-24,-5],head:[3,19,5],armR:[-20,16,-11],handR:[56,11,8],armL:[-12,4,27]}),
      ready]},true,.307,-.123)
};
for(const pose of ['idle','light','backhand','heavy','thrust','ultimate'] as const){
  const clip=human[pose]!;
  poleMotions[pose]=planted(clip,true,.283,-.121);
  human[pose]=planted(clip);
}

// Forward and lateral speed in body space, in world units per second.
export interface MotionCue {
  phase?:number;
  recoil?:number;
  blocked?:boolean;
  quiet?:boolean;
  prepare?:Pose;
  onPlant?:(left:boolean)=>void;
  forward?:number;
  side?:number;
  focus?:{x:number;y:number;z:number;weight:number};
}

// Solve the two links against a moving foothold. One boot plants while the other clears the ice.
function strideAnimator(bones:Map<FigureJoint,Bone3D>,scale:number){
 let distance=0,strength=0,forward=1,side=0;
 const gait={phase:0,strength:0,length:0,forward:1,side:0};
 const set=(bone:FigureJoint,pitch:number,yaw:number,roll:number)=>{
   const [x,y,z,w]=quat([pitch,yaw,roll]);bones.get(bone)!.setQuaternion(x,y,z,w);
 };
 return (dt:number,cue:MotionCue)=>{
   const dz=cue.forward??0,dx=cue.side??0,speed=Math.hypot(dx,dz);
   const step=Math.min(1,dt*15);
   strength+=step*(Math.min(1,speed/1.75)-strength);
   if(speed>.01){forward+=(dz/speed-forward)*step;side+=(dx/speed-side)*step;}
   const stride=.47+.29*Math.min(1,speed/4.6);
   const previousStep=Math.floor(distance/Math.PI);
   distance+=Math.min(speed,5.8)*dt*Math.PI/(stride*scale);
   const stepIndex=Math.floor(distance/Math.PI);
   if(stepIndex>previousStep&&speed>1.1)cue.onPlant?.(stepIndex%2===1);
   const phase=distance%(2*Math.PI),swing=Math.cos(phase),lift=Math.sin(phase);
   const root=bones.get('root')!;
   root.setPosition(.034*strength*lift,.800-strength*(.054+.027*swing*swing),.013);
   for(const d of [-1,1]){
     const air=Math.max(0,d*lift),travel=-d*swing*stride*.44*strength;
     const z=travel*forward-.042-d*.114*(1-strength);
     const x=travel*side+.047*d;
     const y=root.position[1]+.025-.16*air*air*strength;
     const length=Math.min(.839,Math.hypot(y,z,x));
     const knee=Math.acos(Math.min(1,Math.max(-1,(length*length-.4*.4-.44*.44)/(.8*.44))));
     const hip=-Math.atan2(z,y)-Math.atan2(.44*Math.sin(knee),.4+.44*Math.cos(knee));
     set(d>0?'thighL':'thighR',hip*180/Math.PI,0,Math.atan2(x,y)*180/Math.PI);
     set(d>0?'shinL':'shinR',knee*180/Math.PI,0,0);
   }
   set('spine',7+6*strength,-11+9*strength*swing,-3+strength*(4*lift-8*side));
   set('head',-5-6*strength,11-7*strength*swing,1+5*strength*side);
   set('armL',-8+strength*31*Math.cos(phase-.33),-7,12+strength*7);
   set('elbowL',-24-strength*(15+14*Math.sin(phase-.61)),-18,4);
   set('armR',-18-strength*12*swing,2, -3-6*strength);
   set('handR',34+12*strength*Math.cos(phase-.30),18-5*strength*swing,1);
   // Share the footfall clock in model space, including the keeper's display scale.
   gait.phase=phase;gait.strength=strength;
   gait.length=stride*scale/(root.parent?.scale[0]||scale);
   gait.forward=forward;gait.side=side;
   return gait;
 };
}

// Align the prop in wrist space for the brief contact window only. The simulation owns reach.
function meetTarget(grip:Bone3D,tip:Object3D,target:NonNullable<MotionCue['focus']>){
 const [x,y,z]=grip.worldToLocal([0,0,0],[target.x,target.y,target.z]);
 const [a,b,c]=tip.position,den=Math.hypot(x,y,z)*Math.hypot(a,b,c);
 if(den<1e-5)return;
 const cosine=(x*a+y*b+z*c)/den;
 if(cosine<=.17)return;
 const blend=Math.min(1,(cosine-.17)/.45);
 const k=target.weight*blend*blend*(3-2*blend)/(den*(1+cosine));
 const i=(b*z-c*y)*k,j=(c*x-a*z)*k,h=(a*y-b*x)*k;
 const [u,v,w,t]=grip.quaternion,inv=1/Math.hypot(i,j,h,1);
 grip.setQuaternion((u+t*i+v*h-w*j)*inv,(v+t*j+w*i-u*h)*inv,
   (w+t*h+u*j-v*i)*inv,(t-u*i-v*j-w*h)*inv);
}

const bodyJoints=Object.keys(pivots) as Joint[];
export function figureBones(kind:Fighter){
  const anchors=skeletons[kind]??pivots;
  const result=new Map<FigureJoint,{parent?:FigureJoint;at:readonly number[]}>();
  const additions=kind==='hero'||kind==='pole'?travellerHinges[kind]:hinges[kind]??[];
  for(const id of bodyJoints){
    result.set(id,{parent:id==='head'&&kind==='heron'?'neck':parentBone[id],at:anchors[id]});
    for(const hinge of additions)if(hinge.parent===id)result.set(hinge.id,hinge);
  }
  return result;
}
/** 一个关节上同一种受光、同为手持或不是的部件：一份几何，按设定图上色后另有一份带贴图坐标的几何。 */
type BankEntry={g:Geometry3D;printColors?:number[];surface:number;held:boolean;origin:Vec3;positions:number[];normals:number[];painted?:Geometry3D};
const jointMeshes:Partial<Record<Fighter,Map<FigureJoint,BankEntry[]>>>= {};
function rigColorChannel(n:number){const t=n/255;return t<=.04045?t/12.92:((t+.055)/1.055)**2.4;}
/** 角色的建模种类：同一次雕刻既是骨骼网格的部件，也是设定图上色与轮廓比对的模型。 */
const figureModel=(kind:Fighter)=>kind==='hero'?heroModel:guardianModels[kind]??poleModel;
/** 设定图读好之前造出的角色，读好后一并上色。 */
const waitingPaint=new Map<Fighter,Set<()=>void>>();
/** 用角色的设定图给它上色：读图在后台进行，之前和之后造出的这类角色都会上色。读不出时保持原色。 */
export function paintFigure(kind:Fighter,sheet:string|null){
  if(!sheet)return;
  void figureModel(kind).paint(sheet).then(painted=>{
    const waiting=waitingPaint.get(kind);waitingPaint.delete(kind);
    if(painted)for(const paint of waiting??[])paint();
  });
}
function meshBank(kind:Fighter,layout:ReturnType<typeof figureBones>){
  if(jointMeshes[kind])return jointMeshes[kind]!;
  // 读取建模器同一次雕刻的命名部件；几何按种类缓存，每位角色只分配骨架、姿势与受击材质。
  void figureModel(kind).triangles;
  // Loose silk and hair are drawn by strands.ts, so the parts that stand for them are left out.
  const standIns=strands[kind]?.standIns;
  const parts=carving[kind]!.filter(part=>!standIns?.has(part.name));
  const bank=new Map<FigureJoint,BankEntry[]>();
  for(const [joint,{at:origin}] of layout){
    const batch:BankEntry[]=[];
    const jointParts=parts.filter(p=>p.name.startsWith(joint+'/'));
    const surfaceOf=(p:typeof parts[number])=>p.glow?1:p.material==='metal'?2:p.material==='gem'?6:
      kind==='hero'&&(/^(head\/(脸|颊|鼻梁|耳)|hand[LR]\/掌)/.test(p.name))?3:
      kind==='pole'&&(p.name.startsWith('head/面')||p.name.startsWith('handR/')&&p.name!=='handR/掌')?5:
      kind==='pole'&&/蓑裙|肩篾|箬|帽|篾骨|草梢|芦芯|芦颈|芦刺|芦关节/.test(p.name)?4:0;
    // 手持物（`.held()`）单独成网格：设定图不画它，上色时保留原色。
    const keyOf=(p:typeof parts[number])=>surfaceOf(p)+(p.held?':held':'');
    for(const key of new Set(jointParts.map(keyOf))){
      const surface=Number(key.split(':')[0]),held=key.endsWith(':held');
      const pos:number[]=[],color:number[]=[],uvs:number[]=[];
      for(const part of jointParts.filter(p=>keyOf(p)===key)){
        const rgb=[rigColorChannel(part.color>>16),rigColorChannel((part.color>>8)&255),rigColorChannel(part.color&255)];
        for(let i=0;i<part.points.length;i++){pos.push(part.points[i]-origin[i%3]);color.push(rgb[i%3]);}
        for(let i=0;i<part.points.length;i+=9){
          const p=part.points,ax=p[i+3]-p[i],ay=p[i+4]-p[i+1],az=p[i+5]-p[i+2],bx=p[i+6]-p[i],by=p[i+7]-p[i+1],bz=p[i+8]-p[i+2];
          const dx=ay*bz-az*by,dy=az*bx-ax*bz,dz=ax*by-ay*bx;
          const nx=Math.abs(dx),ny=Math.abs(dy),nz=Math.abs(dz);
          for(let j=i;j<i+9;j+=3)uvs.push((nx>nz?p[j+2]:p[j])*2.8,(ny>nx&&ny>nz?p[j+2]:p[j+1])*2.8);
        }
      }
      if(pos.length){
        const normals=Array.from(smoothNormals(pos));
        // Keep faces and ribbons in their carved colours. The five guardians print across the shell as well.
        const traveller=kind==='hero'||kind==='pole';
        // Keep the woven plate on the brim and the carved edges of the cape.
        // Only the broad reed panels take the portrait wash. It must not cover the eye line.
        const jacket=kind==='pole'?surface===4&&joint!=='head':
          surface===0&&['root','spine','armL','armR','elbowL','elbowR','thighL','thighR'].includes(joint);
        const printable=!held&&surface!==1&&(traveller?jacket:bodyJoints.includes(joint as Joint)||['neck','bellYoke','drum','tilesL','tilesR'].includes(joint));
        const base=traveller?.32:.76;
        const printColors=printable?color.map(v=>base+(1-base)*Math.sqrt(v)):undefined;
        batch.push({g:createGeometry3D({positions:pos,colors:color,normals,uvs}),surface,printColors,held,origin:[origin[0],origin[1],origin[2]],positions:pos,normals});
      }
    }
    bank.set(joint,batch);
  }
  jointMeshes[kind]=bank;
  return bank;
}
/** 按设定图上色的几何：位置与法线不变，以雕刻配色调制设定图，贴图坐标按骨骼原点回到模型空间算出。 */
function paintedGeometry(entry:BankEntry,painting:Painting){
  entry.painted??=createGeometry3D({positions:entry.positions,normals:entry.normals,colors:entry.printColors,uvs:painting.uvs(entry.positions,entry.origin)});
  return entry.painted;
}
type CostumeAsset=Awaited<ReturnType<typeof loadGltfFromUrl3D>>;
const gltfTemplateCache=new Map<string,Promise<CostumeAsset>>();
const resolvedGltfCache=new Map<string,CostumeAsset>();
function loadCostumeAsset(url:string):Promise<CostumeAsset>{
  const resolved=resolvedGltfCache.get(url);
  if(resolved)return Promise.resolve(resolved);
  const pending=gltfTemplateCache.get(url);
  if(pending)return pending;
  const loading=loadGltfFromUrl3D(url).then(asset=>{
    resolvedGltfCache.set(url,asset);
    return asset;
  }).catch(error=>{
    gltfTemplateCache.delete(url);
    throw error;
  });
  gltfTemplateCache.set(url,loading);
  return loading;
}
/** 舞台首幕前预热主角与守关高模，命中静态缓存后首帧与跨场景切入均为同步零闪变直出。 */
export async function preloadCostumes(urls:readonly (string|null|undefined)[]):Promise<void>{
  const unique=[...new Set(urls.filter((u):u is string=>typeof u==='string'&&u.length>0))];
  if(!unique.length)return;
  await Promise.allSettled(unique.map(url=>loadCostumeAsset(url)));
}
function quat([a,b,c]:Turn){
 const k=Math.PI/360, x=Math.sin(a*k),y=Math.sin(b*k),z=Math.sin(c*k), w=Math.cos(a*k),v=Math.cos(b*k),u=Math.cos(c*k);
 return [x*v*u+w*y*z,w*y*u-x*v*z,w*v*z+x*y*u,w*v*u-x*y*z];
}
/** The stuff each figure is made of: `scale` sets how fine it is, `strength` how dark and `bump` how deep. */
const GRAIN:Record<Fighter,Pick<SurfaceMaterialOptions3D,'surface'|'space'|'scale'|'strength'|'bump'>>={
  hero:{surface:'cloth',space:'object',scale:70,strength:.24,bump:.4},
  pole:{surface:'cloth',space:'object',scale:44,strength:.3,bump:.5},
  heron:{surface:'wood',space:'object',scale:9,strength:.3,bump:.4},
  winch:{surface:'wood',space:'object',scale:7,strength:.32,bump:.45},
  cup:{surface:'plaster',space:'object',scale:16,strength:.12,bump:.16},
  eave:{surface:'cloth',space:'object',scale:58,strength:.24,bump:.38},
  bell:{surface:'cloth',space:'object',scale:44,strength:.3,bump:.5}
};
export function makeFighter(g:Play3DGame,kind:Fighter,costumeUrl?:string|null){
 const root=new Object3D(), bones=new Map<FigureJoint,Bone3D>();
 root.name='model3d:'+(kind==='hero'?'hero':'boss-'+kind);
 const anchors=skeletons[kind]??pivots;
 const layout=figureBones(kind),bank=meshBank(kind,layout);
 // What a figure is made of. The pattern lies in the coordinates of each part (`space: 'object'`), so the weave of a
 // sleeve and the grain of a bamboo feather stay where they are while the joint swings.
 const grain=GRAIN[kind];
 const solid=createSurfaceMaterial3D({...grain,vertexColors:true,map:printPlate('cloth'),roughness:.69});
 const glow=createUnlitMaterial3D({vertexColors:true});
 const metal=createStandardMaterial3D({vertexColors:true,metallic:.82,roughness:.22});
 const skin=kind==='hero'?createStandardMaterial3D({vertexColors:true,roughness:.82}):solid;
 const reed=kind==='pole'?createSurfaceMaterial3D({...GRAIN.pole,vertexColors:true,map:printPlate('reed'),roughness:.89}):solid;
 const wood=kind==='pole'?createSurfaceMaterial3D({...GRAIN.heron,vertexColors:true,roughness:.44,metallic:.05}):solid;
 const gem=createStandardMaterial3D({vertexColors:true,roughness:.14,metallic:.08});
 const palette:Material3D[]=[solid,glow,metal,skin,reed,wood,gem];
 const litSurfaces:{mat:Material3D;bounce:number;costume?:boolean}[]=[{mat:solid,bounce:0},{mat:metal,bounce:.018},{mat:gem,bounce:.026}];
 if(kind==='hero')litSurfaces.push({mat:skin,bounce:.074});
 if(kind==='pole')litSurfaces.push({mat:reed,bounce:0},{mat:wood,bounce:0});
 const meshes:{mesh:Mesh3D;entry:BankEntry}[]=[];
 for(const [id,{at,parent:p}] of layout){
   const parent=p?bones.get(p)!:root,prev=p?layout.get(p)!.at:[0,0,0];
   const joint=new Bone3D(); joint.name=id;joint.setPosition(at[0]-prev[0],at[1]-prev[1],at[2]-prev[2]);parent.addChild(joint);bones.set(id,joint);
   for(const part of bank.get(id)!){const mesh=new Mesh3D(part.g,palette[part.surface]);mesh.castShadow=true;mesh.receiveShadow=true;joint.addChild(mesh);meshes.push({mesh,entry:part});}
 }
 // Loose silk and hair keep their own colours. The weave lies in the coordinates of the cloth itself, so it bends and
 // flies with a band, and the brush strokes of the hair run along each lock.
 const silk=createSurfaceMaterial3D({surface:'cloth',space:'object',scale:46,strength:.3,bump:.3,map:printPlate('cloth'),roughness:.62});
 const hair=createMaterialPreset3D('hair',{side:'front',alphaMode:'opaque',vertexColors:true,map:printPlate('reed'),roughness:.5,environmentIntensity:.55});
 hair.sheen=.06;
 const cape=createSurfaceMaterial3D({surface:'cloth',space:'object',scale:62,strength:.34,bump:.45,map:printPlate('cloth'),roughness:.84});
 const loose=[silk,hair,cape];
 const hung=hangStrands(kind,root,bone=>bones.get(bone as FigureJoint)!,bone=>layout.get(bone as FigureJoint)!.at,{silk,hair,cape});
 for(const mat of loose)litSurfaces.push({mat,bounce:.03});
 const showBody=(on:boolean)=>{for(const {mesh,entry} of meshes)mesh.visible=on||entry.held;for(const mesh of hung.meshes)mesh.visible=on;};
 // 设定图读好后，身体换成带画稿的几何与材质；材质沿用各自的粗糙、金属度与微光，入水变湿、受击泛白也照旧。
 let disposed=false;
 const model=figureModel(kind),paintedMaterials=new Map<Material3D,Material3D>();
 const paint=()=>{
   const painting=model.painting;if(!painting||disposed)return;
   for(const {mesh,entry} of meshes){
     if(!entry.printColors)continue;
     const base=palette[entry.surface];
     let material=paintedMaterials.get(base);
     if(!material){
       const look={vertexColors:true,map:painting.texture,roughness:base.roughness,metallic:base.metallic};
       // Bronze and iron are cast, so they take no weave.
       material=base===metal?createStandardMaterial3D(look):createSurfaceMaterial3D({...grain,...look});paintedMaterials.set(base,material);litSurfaces.push({mat:material,bounce:litSurfaces.find(s=>s.mat===base)?.bounce??0});
     }
     mesh.geometry=paintedGeometry(entry,painting);mesh.material=material;
   }
 };
 if(model.painting)paint();
 else{const waiting=waitingPaint.get(kind)??new Set();waiting.add(paint);waitingPaint.set(kind,waiting);}
 const grip=bones.get(kind==='heron'?'head':'handR')!; const tip=new Object3D();tip.name='weaponTip';
 const shell=kind==='bell'?new Object3D():undefined;
 if(shell){const at=layout.get('bellYoke')!.at;shell.setPosition(backBellCenter[0]-at[0],backBellCenter[1]-at[1],backBellCenter[2]-at[2]);bones.get('bellYoke')!.addChild(shell);}
 const length=kind==='pole'?1.48:kind==='winch'?.52:kind==='cup'?.66:kind==='bell'?.69:kind==='eave'?.80:1.01;
 tip.setPosition(0,kind==='heron'?-.04:kind==='winch'?.08:.27,length);grip.addChild(tip);
 const sleeveTip=kind==='eave'?new Object3D():undefined;
 if(sleeveTip){sleeveTip.setPosition(.12,.12,.53);bones.get('handL')!.addChild(sleeveTip);}
 const machine=createAnimationStateMachine3D(new AnimationMixer3D(root));
 const biped=kind==='hero'||kind==='pole';
 const secondary=biped?createTravellerMotion(kind,bones):createGuardianMotion(kind,bones);
 let elapsed=0;
 const stride=strideAnimator(bones,kind==='hero'?1.15:1);
 // Layer a short reaction over a committed wind-up without cancelling the readable tell.
 function leanBack(bone:FigureJoint,degrees:number){
   const joint=bones.get(bone)!,[x,y,z,w]=joint.quaternion;
   const s=Math.sin(degrees*Math.PI/360),c=Math.cos(degrees*Math.PI/360);
   joint.setQuaternion(c*x+s*w,c*y-s*z,c*z+s*y,c*w-s*x);
 }
 // An accepted follow-up can carry the shoulders through recovery instead of
 // returning to guard between cuts. The legs and contact clock stay untouched.
 let prepared:Pose|undefined;
 let lead=0;
 function anticipate(pose:Pose,cue:MotionCue,dt:number){
   const phase=cue.phase;
   if(phase===undefined){prepared=undefined;lead=0;return;}
   if(cue.prepare&&phase>.64){
     prepared=cue.prepare;
     lead=Math.min(.69,lead+dt*6.5,2.8*(phase-.64));
   }else if(prepared===pose&&phase<.18){
     lead=Math.min(lead,.69*(1-phase/.18));
   }else{prepared=undefined;lead=0;return;}
   const draw=human[prepared]?.frames[2];
   if(!draw||!lead)return;
   for(const name of ['spine','head','armL','armR','elbowR','handR'] as const){
     const turn=draw[name];
     if(!turn)continue;
     const joint=bones.get(name)!,[x,y,z,w]=joint.quaternion,[a,b,c,d]=quat(turn);
     const k=x*a+y*b+z*c+w*d<0?-lead:lead;
     const l=1-lead,u=x*l+a*k,v=y*l+b*k,s=z*l+c*k,t=w*l+d*k;
     const inv=1/Math.hypot(u,v,s,t);
     joint.setQuaternion(u*inv,v*inv,s*inv,t*inv);
   }
 }
 const motion=(key:Pose)=>(kind==='pole'?poleMotions[key]:undefined)??(biped?human[key]:undefined)??poses[key];
 for(const key of Object.keys(poses) as Pose[]){
   const def=motion(key);
   const times=def.frames.map((_,i)=>(def.times?.[i]??i/(def.frames.length-1))*def.time);
   const rotation=(joint:FigureJoint,stance:Stance,i:number):Turn=>{
     if(joint==='jawR'||joint==='jawL'){
       const sign=joint==='jawR'?-1:1;
       const gape=key==='windGrab'?36*i/(def.frames.length-1):key==='clasp'?(i===0?36:-9):0;
       return [0,sign*gape,0];
     }
     if(joint==='bellYoke'){
       const [pitch,yaw,roll]=stance.spine??[0,0,0];
       return [-pitch*.36,-yaw*.23,-roll*.38];
     }
     return stance[joint]??[0,0,0];
   };
   // 低伏的缆腹螯髋高仅半米；屈膝、落刀按各自髋高下沉，甲壳仍贴着冰面。
   const dropScale=key==='severed'||key==='kneel'?anchors.root[1]/pivots.root[1]:1;
   const tracks=[...Array.from(layout.keys(),j=>({targetName:j,path:'quaternion' as const,times,values:def.frames.flatMap((f,i)=>quat(rotation(j,f,i)))})),
      {targetName:'root',path:'position' as const,times,values:def.frames.flatMap((_,i)=>[anchors.root[0],anchors.root[1]+dropScale*(def.drop?.[i]??0),anchors.root[2]+(def.advance?.[i]??0)])}];
   machine.addState(key,{loop:!!def.loop,clip:createAnimationClip3D({name:key,tracks,duration:def.time})});
 }
 machine.play('idle'); machine.update(0); const thing=g.add(root);
 // A costume follows the combat skeleton, including its hand and foot anchors.
 // Preloaded skins attach synchronously on frame zero so the low-poly stand-in never flashes.
 let costume:CostumeAsset|undefined;
 const links:{from:Bone3D,to:Object3D}[]=[];
 function dress(){
   for(const {from,to} of links){
     const q=from.quaternion;
     to.setQuaternion(q[0],q[1],q[2],q[3]);
     if(from===bones.get('root'))to.setPosition(from.position[0],from.position[1],from.position[2]);
   }
 }
 function attachCostume(asset:CostumeAsset,prefix:string):boolean{
   const nodes=new Map<string,Object3D>();
   asset.scene.traverse(node=>{
     if(node.name.startsWith(prefix))nodes.set(node.name.slice(prefix.length),node);
     if(node instanceof Mesh3D){node.castShadow=true;node.receiveShadow=true;node.frustumCulled=false;}
   });
   if(!bodyJoints.every(id=>nodes.has(id)))return false;
   links.length=0;
   for(const id of bodyJoints) links.push({from:bones.get(id)!,to:nodes.get(id)!});
   dress();
   for(const mat of asset.materials){
     mat.emissive.set([0,0,0]);
     mat.emissiveIntensity=1;
     litSurfaces.push({mat,bounce:0,costume:true});
   }
   root.addChild(asset.scene);
   costume=asset;
   showBody(false);
   waitingPaint.get(kind)?.delete(paint);
   return true;
 }
 if(costumeUrl){
   const prefix=kind==='hero'?'traveller-skin-':'keeper-skin-';
   const cached=resolvedGltfCache.get(costumeUrl);
   if(cached){
     if(!attachCostume(cached,prefix))console.warn('Keeping the carved fallback for '+kind+': incompatible bind pose');
   }else{
     // Hide non-held low-poly body parts while awaiting decode so no low-to-high model swap ever flashes on screen.
     showBody(false);
     void loadCostumeAsset(costumeUrl).then(asset=>{
       if(disposed)return;
       if(!attachCostume(asset,prefix)){
         showBody(true);
         console.warn('Keeping the carved fallback for '+kind+': incompatible bind pose');
       }
     }).catch(error=>{
       if(!disposed){
         showBody(true);
         console.warn('Keeping the carved fallback for '+kind,error);
       }
     });
   }
 }
 const foot=new Object3D();foot.name='plantedSole';foot.setPosition(.013,-anchors.shinL[1]+.018,.052);bones.get('shinL')!.addChild(foot);
 return {thing,tip,sleeveTip,grip,shell,elbow:bones.get('elbowR')!,chest:bones.get('head')!,foot,apply(pose:Pose,dt:number,white:number,wet=0,cue:MotionCue={}){
   const paced=biped&&cue.phase!==undefined;
   if(machine.current!==pose){
     const catching=(kind==='hero'&&(pose==='guard'||pose==='bind'))||(kind==='pole'&&pose==='parried');
     const fade=catching?.029:pose==='hit'?.023:pose==='die'?.035:paced?.039:.082;
     machine.play(pose,fade);
   }
   // Re-entering a clip during its fade-out keeps its old time. If the simulation
   // starts a fresh swing, clear that residual weight before sampling frame one.
   if(paced&&machine.normalizedTime>cue.phase!+.00001){
     machine.play('idle',0);
     machine.play(pose,.039);
   }
   const delta=paced?Math.max(0,cue.phase!-machine.normalizedTime)*motion(pose).time:dt;
   machine.update(delta);
   const gait=biped&&pose==='walk'?stride(dt,cue):undefined;
   if(kind==='hero')anticipate(pose,cue,dt);
   if(biped&&cue.recoil){
     leanBack('spine',-14*cue.recoil);
     leanBack('head',9*cue.recoil);
     leanBack('armL',-16*cue.recoil);
   }
   elapsed+=dt;
   secondary(pose,cue.phase??machine.normalizedTime,elapsed,dt,cue,wet,gait);
   if(biped&&cue.focus)meetTarget(grip,tip,cue.focus);
   hung.update(dt,!!cue.quiet);
   const ownsCostume=Boolean(costume && costume.scene.parent===root);
   if(ownsCostume)dress();
   solid.roughness=.91-.24*wet;metal.roughness=(kind==='hero'?.34:.22)-.07*wet;
   if(kind==='pole')reed.roughness=.90-.20*wet;
   // Silk, hair and cape take on the shine of water with the rest of the clothes.
   silk.roughness=.62-.20*wet;hair.roughness=.50-.16*wet;cape.roughness=.84-.24*wet;
   for(const [base,painted] of paintedMaterials)painted.roughness=base.roughness;
   for(const {mat,bounce,costume:isCostume} of litSurfaces){
     if(isCostume && !ownsCostume)continue;
     if(isCostume){
       // Preserve full PBR normal & AO shading at rest; add a brief frost-white flash only on impact.
       const glint=white>0?white*white*.20:0;
       mat.emissive.set([glint*.86,glint*.95,glint]);
       mat.emissiveIntensity=1;
     }else{
       const glint=white*white*(mat===metal?.42:.073);
       mat.emissive.set([bounce+glint,bounce*.65+glint*.68,bounce*.36+glint*.42]);
       mat.emissiveIntensity=1.1;
     }
   }
 },dispose(){
   disposed=true;
   links.length=0;
   if(costume && costume.scene.parent===root){
     for(const mat of costume.materials)mat.emissive.set([0,0,0]);
     costume.scene.removeFromParent();
   }
   costume=undefined;
   waitingPaint.get(kind)?.delete(paint);new Set([...palette,...paintedMaterials.values(),...loose]).forEach(m=>m.dispose());}};
}
