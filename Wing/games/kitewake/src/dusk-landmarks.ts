import {defineModel} from './kit/model3d.ts';

// 取色自绢印风格稿：墨青剪影托住赭石中段，檐脊与帆缘迎夕光。窑火自发光，铜件才反光。
const slate=0x294650, clay=0xad6041, stone=0x645b52, timber=0x70412e;
const cane=0xde9b50, duskLandmarksGold=0xf7bd63, sail=0xefcd8f, red=0xb94530;

export const tileGate=defineModel('gate-tile',m=>{
  for(const x of [-4.95,4.95]){
    const foot=m.box(1.12,.50,1.46,stone,{bevel:.10}).ground().move(x,0,0).name('bridge-foot');
    const pier=m.box(.83,3.48,1.16,clay).on(foot).name('kiln-brick-pier');
    m.box(1.22,.33,1.62,cane).on(pier).name('eave-bracket');
  }
  const beam=m.box(10.95,.32,1.38,timber).at(0,4.42,0).name('covered-bridge-beam');
  const roof=m.wedge(12.08,1.24,2.45,slate).on(beam).name('blue-tile-roof');
  m.prism(.14,12.10,clay,8).turn(0,0,90).on(roof).sink(.08).name('fired-ridge');
  for(const side of [-1,1]){
    for(let i=-5;i<=5;i++){
      m.limb([i,5.70,0],[i,4.64,side*1.20],.065,0x587275).name('rounded-tile');
    }
  }
});

export const shuttleGate=defineModel('gate-shuttle',m=>{
  for(const side of [-1,1]){
    const foot=m.rock(1.4,.76,1.4,stone,{seed:4}).ground().move(side*5.68,0,0).name('rock-anchor');
    m.limb([side*5.68,.46,0],[side*4.54,6.15,0],.21,timber,{end:.15}).name('leaning-derrick');
    m.limb([side*6.21,.43,-1.28],[side*4.60,5.96,0],.14,cane).name('back-stay');
    m.rock(.8,.66,.82,stone,{seed:6}).beside(foot,'back',{x:side*.53}).ground().name('stay-anchor');
    m.limb([side*4.54,6.00,0],[side*1.74,4.98,0],.07,duskLandmarksGold).name('sling');
  }
  m.box(9.54,.22,.30,slate).at(0,6.07,0).name('cross-tree');
  const shuttle=m.extrude([[-2.36,0],[-1.48,.34],[1.50,.27],[2.36,0],[1.42,-.31],[-1.46,-.27]],.38,red)
    .at(0,4.82,0).name('hanging-shuttle');
  m.box(1.62,.19,.055,duskLandmarksGold).beside(shuttle,'front').sink(.014).name('silk-winding');
});

export const cloudGate=defineModel('gate-cloud',m=>{
  for(const side of [-1,1]){
    const shoe=m.taper(.55,.41,.65,stone,7).ground().move(side*6.28,0,0).name('mooring-stone');
    const mast=m.taper(.17,.09,5.95,timber,7).on(shoe).sink(.09).name('sail-mast');
    m.ball(.20,duskLandmarksGold,1).on(mast).sink(.09).material('metal').name('mast-cap');
    const cloth=m.extrude([[0,0],[-side*2.92,2.17],[-side*1.51,2.58],[0,2.26]],.07,side<0?sail:red)
      .at(side*4.85,4.79,0).name('split-sail');
    m.limb([side*6.28,3.51,.05],[side*3.43,5.61,.05],.075,cane).name('lower-spar');
    m.box(.12,2.32,.15,cane).beside(cloth,side<0?'left':'right').sink(.08).name('luff');
  }
});

export const roofKiln=defineModel('roof-kiln',m=>{
  const base=m.box(5.8,.56,4.9,stone,{bevel:.17}).ground().name('kiln-slab');
  const belly=m.lathe([[2.16,0],[2.36,.78],[1.97,1.61],[1.25,2.14]],clay,10).on(base).name('fired-dome');
  const stack=m.taper(.82,.61,2.27,0x885442,8).on(belly).sink(.16).name('smoke-stack');
  m.prism(.78,.22,slate,8).on(stack).name('chimney-lip');
  const mouth=m.extrude([[-.89,0],[.89,0],[.85,.73],[.48,1.12],[-.49,1.12],[-.85,.73]],.24,slate)
    .on(base,{z:2.22}).sink(.02).name('firing-mouth');
  m.box(1.02,.21,.06,0xf9a247).beside(mouth,'front',{y:-.21}).glow().name('embers');
});

export const ridgeWinch=defineModel('ridge-winch',m=>{
  const base=m.box(3.95,.68,3.25,stone,{bevel:.18}).ground().name('winch-bed');
  for(const side of [-1,1]){
    for(const z of [-1.06,1.06])
      m.limb([side*1.38,.62,z],[side*1.38,3.56,0],.18,timber).name('trestle');
  }
  const axle=m.prism(.18,3.54,duskLandmarksGold,8).turn(0,0,90).on(base,{y:2.72}).name('axle');
  const drum=m.prism(.85,2.34,cane,10).turn(0,0,90).alignTo(axle,'y','center').name('wound-rope');
  for(const side of [-1,1]){
    m.prism(1.25,.19,red,10).turn(0,0,90).beside(drum,side<0?'left':'right').name('reel-cheek');
  }
});

export const inletBeacon=defineModel('inlet-beacon',m=>{
  const base=m.prism(1.77,.65,stone,8).ground().name('quay-plinth');
  const post=m.taper(.56,.31,4.08,red,8).on(base).name('beacon-post');
  const gallery=m.prism(1.13,.27,timber,8).on(post).name('lamp-gallery');
  const lantern=m.taper(.72,.61,1.24,0xffb859,8).on(gallery).glow().name('silk-light');
  const roof=m.cone(1.28,.86,slate,8).on(lantern).name('beacon-cap');
  m.prism(.086,1.92,cane,6).on(roof).sink(.14).name('signal-staff');
  m.extrude([[0,0],[1.52,.70],[.84,.78],[1.05,1],[0,.90]],.055,red).on(roof,{x:.73,y:.71}).name('wind-tongue');
});
