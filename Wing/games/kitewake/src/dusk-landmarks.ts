import {defineModel} from './kit/model3d.ts';

// 取色自绢印风格稿：墨青剪影托住赭石中段，檐脊与帆缘迎夕光。窑火自发光，铜件才反光。
const slate=0x294650, slateDeep=0x1b3139, clay=0xad6041, clayDark=0x874730, stone=0x686058, timber=0x70412e;
const cane=0xde9b50, duskLandmarksGold=0xf7bd63, sail=0xefcd8f, red=0xb94530;

export const tileGate=defineModel('gate-tile',m=>{
  for(const x of [-4.95,4.95]){
    const foot=m.box(1.14,.52,1.48,stone,{bevel:.10}).ground().move(x,0,0).name('bridge-foot');
    const pier=m.box(.84,3.48,1.16,clay,{bevel:.06}).on(foot).sink(.04).name('kiln-brick-pier');
    m.box(1.24,.34,1.64,cane,{bevel:.04}).on(pier).sink(.04).name('eave-bracket');
  }
  const beam=m.box(10.96,.32,1.38,timber,{bevel:.04}).at(0,4.42,0).name('covered-bridge-beam');
  const roof=m.wedge(12.10,1.26,2.48,slate).on(beam).sink(.04).name('blue-tile-roof');
  m.prism(.14,12.12,clay,10).turn(0,0,90).on(roof).sink(.08).name('fired-ridge');
  for(const side of [-1,1]){
    for(let i=-5;i<=5;i++){
      m.limb([i,5.70,0],[i,4.64,side*1.20],.065,0x587275,{sides:6}).name('rounded-tile');
    }
  }
});

export const shuttleGate=defineModel('gate-shuttle',m=>{
  for(const side of [-1,1]){
    const foot=m.rock(1.4,.76,1.4,stone,{seed:4}).ground().move(side*5.68,0,0).name('rock-anchor');
    m.limb([side*5.68,.46,0],[side*4.54,6.15,0],.21,timber,{end:.15,sides:8}).name('leaning-derrick');
    m.limb([side*6.21,.43,-1.28],[side*4.60,5.96,0],.14,cane,{sides:8}).name('back-stay');
    m.rock(.8,.66,.82,stone,{seed:6}).beside(foot,'back',{x:side*.53}).ground().name('stay-anchor');
    m.limb([side*4.54,6.00,0],[side*1.74,4.98,0],.07,duskLandmarksGold,{sides:6}).material('metal').name('sling');
  }
  m.box(9.54,.22,.30,slate,{bevel:.03}).at(0,6.07,0).name('cross-tree');
  const shuttle=m.extrude([[-2.36,0],[-1.48,.34],[1.50,.27],[2.36,0],[1.42,-.31],[-1.46,-.27]],.38,red)
    .at(0,4.82,0).name('hanging-shuttle');
  m.box(1.62,.19,.055,duskLandmarksGold).beside(shuttle,'front').sink(.014).material('metal').name('silk-winding');
});

export const cloudGate=defineModel('gate-cloud',m=>{
  for(const side of [-1,1]){
    const shoe=m.taper(.56,.42,.66,stone,10).ground().move(side*6.28,0,0).name('mooring-stone');
    const mast=m.taper(.17,.09,5.95,timber,10).on(shoe).sink(.09).name('sail-mast');
    m.ball(.20,duskLandmarksGold,1).on(mast).sink(.09).material('metal').name('mast-cap');
    const cloth=m.extrude([[0,0],[-side*2.92,2.17],[-side*1.51,2.58],[0,2.26]],.07,side<0?sail:red)
      .at(side*4.85,4.79,0).name('split-sail');
    m.limb([side*6.28,3.51,.05],[side*3.43,5.61,.05],.075,cane,{sides:7}).name('lower-spar');
    m.box(.12,2.32,.15,cane).beside(cloth,side<0?'left':'right').sink(.08).name('luff');
  }
});

/** 馒头砖窑 (roof-kiln)：圆润砖砌穹顶、砖肋、拱形窑口内透温暖橙红窑火发光层、砖砌拔风高烟囱与窑侧柴垛 */
export const roofKiln=defineModel('roof-kiln',m=>{
  const base=m.box(6.1,.52,5.2,stone,{bevel:.14}).ground().name('kiln-slab');
  // Smooth 14-sided curved brick mantou dome
  const belly=m.lathe([
    [2.24,0],[2.38,.52],[2.28,1.14],[1.92,1.74],[1.32,2.22],[.62,2.46],[0,2.54]
  ],clay,14).on(base).sink(.05).name('fired-dome');
  // Brick belt courses & buttress ribs
  for(const [ry,rr] of [[.58,2.40],[1.22,2.25]]){
    m.prism(rr,.10,clayDark,14).on(base,{y:ry}).sink(.04).name('brick-course');
  }
  for(const a of [-Math.PI*.35,Math.PI*.35,-Math.PI*.72,Math.PI*.72]){
    m.box(.26,1.65,.38,clayDark,{bevel:.04}).turn(0,a*180/Math.PI,0)
      .on(base,{x:Math.sin(a)*2.12,z:Math.cos(a)*2.12}).sink(.08).name('kiln-buttress');
  }
  // Tall rear brick draft chimney with slate cap
  const stackBase=m.box(1.12,1.6,1.12,clayDark,{bevel:.08}).on(base,{z:-1.92}).sink(.06).name('chimney-pedestal');
  const stack=m.taper(.52,.38,2.95,0x8d523d,10).on(stackBase).sink(.10).name('smoke-stack');
  const collar=m.prism(.48,.16,slate,10).on(stack).sink(.04).name('chimney-collar');
  m.cone(.58,.36,slateDeep,10).on(collar).sink(.03).name('chimney-hood');

  // Arched brick kiln mouth + warm glowing orange-crimson fire chamber & hearth embers
  const archTunnel=m.extrude([[-.96,0],[.96,0],[.92,.82],[.58,1.26],[0,1.40],[-.58,1.26],[-.92,.82]],.68,clayDark)
    .on(base,{z:2.05}).sink(.05).name('kiln-arch');
  const fireChamber=m.extrude([[-.68,0],[.68,0],[.64,.66],[.38,1.02],[0,1.14],[-.38,1.02],[-.64,.66]],.18,0xff6a28)
    .beside(archTunnel,'front',{y:-.08}).sink(.15).glow().name('fire-chamber');
  m.box(.96,.22,.16,0xffbe4f,{bevel:.04}).beside(fireChamber,'front',{y:-.36}).sink(.10).glow().name('bright-embers');

  // Stacked firewood logs beside the kiln mouth
  for(const [row,count] of [[0,3],[1,2]] as const){
    for(let k=0;k<count;k++){
      m.prism(.14,.92,row?0x8c5b3c:timber,8).turn(90,0,0)
        .on(base,{x:-2.35+(k+(row?.5:0))*.28,y:row*.23,z:.95}).sink(.04).name('firewood-log');
    }
  }
});

/** 双齿轮木架缆索绞车 (ridge-winch)：青石基座、榫卯斜撑木架、缠绳滚筒、双啮合黄铜大齿轮与摇柄 */
export const ridgeWinch=defineModel('ridge-winch',m=>{
  const base=m.box(4.2,.62,3.3,stone,{bevel:.15}).ground().name('winch-bed');
  for(const side of [-1,1]){
    const sill=m.box(.34,.26,2.82,timber,{bevel:.04}).on(base,{x:side*1.48}).sink(.05).name('trestle-sill');
    for(const z of [-1.08,1.08]){
      m.limb([side*1.48,sill.top-.04,z],[side*1.48,3.26,0],.16,timber,{end:.14,sides:8}).name('trestle-leg');
    }
    m.box(.32,.32,.46,slate,{bevel:.04}).at(side*1.48,3.22,0).name('bearing-block');
  }
  // Main iron/brass axle & wound hemp-cable drum
  const axle=m.prism(.14,3.88,0x434f56,10).turn(0,0,90).at(0,3.22,0).material('metal').name('main-axle');
  const drum=m.prism(.74,2.18,cane,14).turn(0,0,90).alignTo(axle,'y','center').name('wound-rope-drum');
  for(let k=-4;k<=4;k++){
    m.prism(.77,.14,k%2?0xc7833d:0xe7ad63,14).turn(0,0,90).at(k*.22,3.22,0).name('rope-coil-'+k);
  }
  for(const side of [-1,1]){
    m.prism(1.06,.14,red,12).turn(0,0,90).beside(drum,side<0?'left':'right').sink(.03).name('reel-flange');
  }
  // Meshing dual spur gears (large drive gear + lower pinion gear + hand crank)
  const bigGear=m.prism(.96,.14,duskLandmarksGold,12).turn(0,0,90).at(1.74,3.22,0).material('metal').name('drive-gear');
  for(let t=0;t<12;t++){
    const deg=t*30;
    m.box(.13,.18,.18,duskLandmarksGold).turn(deg,0,0)
      .at(1.74,3.22+Math.cos(deg*Math.PI/180)*.98,Math.sin(deg*Math.PI/180)*.98).material('metal').name('big-tooth');
  }
  const smallAxleY=1.96, smallAxleZ=.88;
  m.box(.26,1.52,.28,timber).on(base,{x:1.68,z:smallAxleZ}).sink(.06).name('pinion-post');
  const pinion=m.prism(.48,.15,0xd28e48,10).turn(0,0,90).at(1.74,smallAxleY,smallAxleZ).material('metal').name('pinion-gear');
  for(let t=0;t<8;t++){
    const deg=t*45;
    m.box(.14,.14,.14,0xd28e48).turn(deg,0,0)
      .at(1.74,smallAxleY+Math.cos(deg*Math.PI/180)*.50,smallAxleZ+Math.sin(deg*Math.PI/180)*.50).material('metal').name('pinion-tooth');
  }
  // Crank shaft, arm & wooden handle
  m.prism(.085,.30,0x39464d,8).turn(0,0,90).at(1.82,smallAxleY,smallAxleZ).material('metal').name('pinion-shaft');
  const crank=m.box(.09,.66,.11,0x39464d).at(1.92,smallAxleY+.26,smallAxleZ).material('metal').name('crank-arm');
  m.prism(.065,.42,timber,8).turn(0,0,90).on(crank,{x:.18}).sink(.06).name('crank-handle');
  void bigGear; void pinion;
});

/** 石雕须弥座重檐航标引灯塔 (inlet-beacon)：八角束腰须弥石座、收分朱红塔身、双层八角飞檐灯室、暖金引航灯芯与风向幡 */
export const inletBeacon=defineModel('inlet-beacon',m=>{
  // Octagonal carved Sumeru pedestal (须弥座：下枭、束腰、上仰莲)
  const lowerPlinth=m.prism(1.88,.42,stone,8).ground().name('sumeru-plinth');
  const waist=m.prism(1.42,.34,0x524c46,8).on(lowerPlinth).sink(.04).name('sumeru-waist');
  const lotusDeck=m.taper(1.48,1.74,.32,0x7d746b,8).on(waist).sink(.04).name('lotus-cornice');
  for(let k=0;k<8;k++){
    const a=(k+.5)*Math.PI/4;
    m.box(.22,.28,.22,stone,{bevel:.04}).turn(0,a*180/Math.PI,0)
      .on(lotusDeck,{x:Math.sin(a)*1.48,z:Math.cos(a)*1.48}).sink(.04).name('baluster-post');
  }

  // Tapered octagonal tower shaft with stone quoins & lower eave skirt
  const lowerShaft=m.taper(.78,.60,2.25,red,8).on(lotusDeck).sink(.06).name('lower-beacon-shaft');
  const midEave=m.cone(1.38,.52,slate,8).on(lowerShaft).sink(.08).name('first-story-eave');
  for(let k=0;k<8;k++){
    const a=k*Math.PI/4;
    m.limb([Math.sin(a)*1.12,midEave.bottom+.10,Math.cos(a)*1.12],
           [Math.sin(a)*1.52,midEave.bottom+.28,Math.cos(a)*1.52],.055,slateDeep,{end:.03,sides:5}).name('mid-eave-horn');
  }
  const upperShaft=m.taper(.56,.46,1.62,red,8).on(midEave).sink(.22).name('upper-beacon-shaft');

  // Octagonal wooden gallery & bright glowing amber-gold beacon lantern chamber
  const gallery=m.prism(1.08,.24,timber,8).on(upperShaft).sink(.05).name('lamp-gallery');
  const lantern=m.taper(.68,.62,1.18,0xffbe55,8).on(gallery).sink(.04).glow().name('silk-beacon-light');
  for(let k=0;k<4;k++){
    m.box(.07,1.16,1.32,timber).turn(0,k*45,0).alignTo(lantern,'y','center').name('lantern-lattice');
  }
  // Upper flying-corner octagonal pavilion roof + brass spire + crimson wind-streamer
  const capEave=m.cone(1.34,.78,slate,8).on(lantern).sink(.06).name('beacon-roof');
  for(let k=0;k<8;k++){
    const a=k*Math.PI/4;
    m.limb([Math.sin(a)*1.08,capEave.bottom+.08,Math.cos(a)*1.08],
           [Math.sin(a)*1.48,capEave.bottom+.30,Math.cos(a)*1.48],.055,slateDeep,{end:.028,sides:5}).name('top-eave-horn');
  }
  const spire=m.taper(.12,.04,1.35,duskLandmarksGold,8).on(capEave).sink(.12).material('metal').name('brass-spire');
  m.ball(.15,duskLandmarksGold,1).on(spire,{y:-.45}).sink(.15).material('metal').name('spire-orb');
  m.extrude([[0,0],[1.42,.42],[.86,.58],[1.18,.88],[0,.76]],.05,red).on(capEave,{x:.68,y:.56}).sink(.14).name('wind-tongue');
});
