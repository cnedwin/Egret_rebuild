import {defineModel,type ModelBuilder,type Vec3} from './kit/model3d.ts';
import {riverRoof} from './riverside.ts';

const duskStone=0x586069, duskInk=0x193946, duskCedar=0x723f33, duskClay=0xaa5136;
const duskCane=0xe49e47, duskGold=0xffc963, duskRed=0xc93424, duskIvory=0xffe5ad;

export const tileGate=defineModel('gate-tile',m=>{
  for(const side of [-1,1]){
    const x=4.95*side;
    m.box(1.14,.54,1.48,duskStone,{bevel:.094}).ground().move(x,0,0).name('bridge-foot');
    m.box(.88,3.49,1.16,duskClay).at(x,2.13,0).name('fired-pier');
    for(let i=0;i<6;i++)m.box(.943,.106,1.22,i%3?0xbb6a48:duskStone).at(x,.71+.54*i,0).name('brick-string');
    for(const face of [-1,1]){
      m.box(.59,2.24,.12,duskCedar).at(x,2.13,face*.601).name('window-reveal');
      m.box(.39,2.02,.09,0xffa545).at(x,2.13,face*.655).glow().name('lit-lattice');
      for(const y of [1.5,2.13,2.76])m.box(.49,.085,.08,duskCedar).at(x,y,face*.70).name('mullion');
    }
    m.box(1.25,.24,1.51,duskCane).at(x,3.87,0).name('bracket-seat');
    m.box(1.67,.24,1.82,duskCedar).at(x,4.09,0).name('tenoned-beam');
    m.extrude([[0,0],[.34,0],[.34,.36],[.69,.39],[.79,.64],[1.29,.77],[2.04,.83],[2.04,1.13],[0,1.13]],
      .69,duskCedar).scale(-side,1,1).at(side*3.64,3.85,0).name('bracket-arch');
  }
  m.box(11.41,.33,1.91,duskInk).at(0,4.35,0).name('covered-bridge');
  m.box(11.79,.095,2.02,duskCane).at(0,4.46,0).name('honey-fascia');
  riverRoof(m,4.63,6.01,1.22,1.02,true);
  for(let i=-7;i<=7;i++){
    for(const face of [-1,1]){
      const x=i*.649;
      const rise=.44*(i/8)**6;
      m.limb([x,5.69+.25*rise,0],[x*1.05,4.94+.63*rise,face*.62],.052,0x42717a,{sides:5}).name('barrel-tile');
      m.limb([x*1.05,4.94+.63*rise,face*.62],[x*1.099,4.69+rise,face*1.21],.052,0x42717a,{sides:5}).name('tile-lip');
    }
  }
});

export const shuttleGate=defineModel('gate-shuttle',m=>{
  for(const s of [-1,1]){
    const x=s*5.68;
    m.rock(1.54,.87,1.54,duskStone,{seed:14,corners:15}).ground().move(x,0,0).name('cliff-anchor');
    m.rock(.96,.67,1.01,0x867667,{seed:24,corners:10}).ground().move(6.11*s,0,-.94).name('stay-anchor');
    m.limb([x,.31,0],[s*4.5,6.32,0],.21,duskCedar,{end:.161,sides:8}).name('lift-mast');
    m.limb([s*6.09,.34,-1.09],[s*4.56,5.89,0],.128,duskCane,{end:.11,sides:7}).name('sloping-stay');
    for(const y of [1.17,4.76,5.65]){
      m.prism(.248,.192,duskRed,8).turn(0,0,s*11).at(x-s*.196*(y-.31),y,0).name('bound-collar');
    }
    const crown:Vec3=[4.62*s,5.91,0];
    m.limb(crown,[s*1.76,4.94,0],.057,duskGold).name('hemp-sling');
    for(const z of [-.19,.19])
      m.limb([s*2.55,6.04,z],[s*1.46,5.05,z],.043,duskCane).name('shuttle-line');
    m.prism(.394,.39,duskRed,10).turn(90).at(...crown).name('pulley');
    m.prism(.232,.491,duskGold,10).turn(90).at(...crown).name('brass-axle');
    m.limb([s*4.83,4.84,0],[s*3.31,6.12,0],.109,duskCedar).name('queen-post');
  }
  m.box(9.99,.266,.366,duskInk).at(0,6.073,0).name('winding-beam');
  m.extrude([[-2.44,.089],[-1.64,.322],[1.64,.322],[2.44,.089],[1.56,-.336],[0,-.409],[-1.56,-.336]],
    .43,duskRed).at(0,4.83,0).name('lacquer-shuttle');
  m.extrude([[-1.93,.051],[-1.45,.127],[1.45,.127],[1.93,.051],[1.34,-.15],[-1.34,-.15]],
    .459,duskCedar).at(0,4.854,0).name('shuttle-eye');
  for(let i=-4;i<=4;i++)m.prism(.41,.189,i%2?duskGold:duskIvory,10).turn(0,0,90).at(i*.178,4.85,0).name('silk-wrap');
  for(const side of [-1,1])m.prism(.125,.51,duskGold,6).turn(90).at(side*1.495,4.86,0).name('brass-rivet');
});

/** Split panels follow two battens. Their folded centre bows toward approaching
 * drivers, while the pointed outer corners stay fixed to their spars. */
export const cloudGate=defineModel('gate-cloud',m=>{
  // A slim forestay above the spread sails leaves the central arch open.
  for(let i=-4;i<4;i++){
    const stay=(k:number):Vec3=>[1.57*k,5.934+.029*k*k,.06];
    m.limb(stay(i),stay(i+1),.026,duskCedar,{sides:4}).name('forestay');
  }
  for(const side of [-1,1]){
    const x=6.28*side;
    m.lathe([[.56,0],[.54,.233],[.39,.49],[.46,.66]],duskStone,8).at(x,.33,0).name('mooring-stone');
    m.taper(.176,.092,6.06,duskRed,8).at(x,3.49,0).name('mast');
    m.ball(.21,duskGold,1).at(x,6.57,0).name('mast-orb');
    for(const y of [.76,3.37,6.23])m.prism(.196,.15,duskCane,7).at(x,y,0).name('sail-hank');
    const base:Vec3=[x,3.36,0], peak:Vec3=[x,6.25,0], tip:Vec3=[3.31*side,5.68,0];
    const fold:Vec3=[4.99*side,5.17,-.42];
    const silk=side>0?duskRed:duskIvory;
    const mark=side>0?duskGold:duskRed;
    function patch(a:Vec3,b:Vec3,c:Vec3,tint:number){
      m.hull([a,b,c,...[a,b,c].map(([x,y,z]):Vec3=>[x,y,z+.074])],tint).name('split-panel');
    }
    patch(base,fold,peak,silk);
    patch(tip,fold,peak,side>0?0xff7537:0xffc56c);
    patch(base,tip,fold,side>0?0x9f2f2c:0xffcc82);
    m.limb(base,tip,.089,duskCane,{end:.046}).name('lower-batten');
    m.limb(peak,tip,.088,duskCedar,{end:.04}).name('upper-batten');
    m.limb([x,4.41,0],fold,.081,mark).name('wind-stripe');
    m.limb(peak,fold,.062,mark).name('head-stripe');
    m.limb(tip,fold,.061,mark).name('bowed-seam');
    m.limb([x,.72,0],tip,.033,duskGold,{sides:4}).name('guy');
    m.limb(tip,[3.41*side,5.21,0],.02,duskRed).name('corner-string');
    m.extrude([[-.105,.25],[.105,.24],[.132,-.148],[0,-.077],[-.118,-.25]],.067,mark)
      .at(3.41*side,5.08,0).name('wind-tag');
  }
});

/** The arched stokehole is edged with individually keyed bricks. */
export const roofKiln=defineModel('roof-kiln',m=>{
  m.box(6.1,.45,5.13,duskStone,{bevel:.136}).ground().name('stone-hearth');
  m.lathe([[2.16,0],[2.42,.37],[2.327,1.15],[2.09,1.64],[1.63,2.08],[.87,2.39],[.32,2.50]],
    0xb65a39,14).ground(.38).name('fired-dome');
  for(const [h,r] of [[.73,2.45],[1.37,2.397],[1.94,2.2],[2.33,1.872],[2.641,1.27]]){
    m.taper(r,r-.052,.122,0x773931,14).at(0,h,0).name('header-course');
  }
  for(let i=0;i<10;i++){
    const a=.82+i*.515, x=Math.sin(a),z=Math.cos(a);
    m.limb([x*2.32,.47,z*2.32],[x*2.34,1.67,z*2.34],.142,0x824134,{end:.092,sides:5}).name('buttress');
    m.limb([x*2.34,1.67,z*2.34],[x*1.56,2.52,z*1.56],.093,0x824134,{end:.061,sides:5}).name('vault-rib');
  }
  m.lathe([[.69,0],[.596,1.81],[.363,3.42],[.497,3.61]],0x924833,10)
    .ground(.862).move(0,0,-1.63).name('draught-stack');
  for(const y of [3.28,4.41])m.prism(.623,.156,duskInk,10).at(0,y,-1.63).name('flue-hoop');
  for(const side of [-1,1])m.box(.129,.38,.4,duskCedar).at(.321*side,4.62,-1.63).name('vent');
  m.lathe([[.676,0],[.351,.138],[.136,.387]],duskInk,8).at(0,4.94,-1.63).name('smoke-cowl');
  m.extrude([[-1,0],[1,0],[1,.64],[.85,1.15],[.49,1.49],[0,1.61],[-.49,1.49],[-.85,1.15],[-1,.64]],
    .69,duskCedar).ground(.416).move(0,0,2.15).name('brick-throat');
  m.extrude([[-.746,0],[.746,0],[.739,.678],[.574,1.071],[0,1.309],[-.574,1.071],[-.739,.678]],
    .115,duskInk).ground(.448).move(0,0,2.48).name('blackened-mouth');
  for(let i=-3;i<=3;i++){
    const a=i*Math.PI/7;
    m.box(.368,.249,.37,i%2?0xd4814d:0x97472d,{bevel:.018})
      .turn(0,0,-a*180/Math.PI).at(.887*Math.sin(a),1.053+.887*Math.cos(a),2.411).name('arch-brick');
  }
  for(const side of [-1,1]){
    m.box(.265,.784,.332,duskClay).at(.884*side,.824,2.419).name('jamb');
    for(let i=0;i<3;i++)
      m.prism(.142,.818,0x915438,7).turn(90).at(side*(1.93+.262*i),.565,1.704).name('oak-log');
  }
  m.extrude([[-.687,0],[.687,0],[.67,.28],[.41,.143],[.27,.652],[.041,.386],[-.16,.884],
    [-.308,.34],[-.477,.573],[-.541,.205],[-.662,.363]],.076,0xff642a)
    .ground(.452).move(0,0,2.541).glow().name('kiln-fire');
  m.extrude([[-.562,0],[.57,0],[.52,.154],[.254,.11],[.038,.354],[-.26,.122],[-.49,.252]],
    .055,0xffd463).ground(.46).move(0,0,2.588).glow().name('live-coals');
});

/** A narrow drum between open spoke wheels. Build the cheeks from spokes and
 * rim segments so the skyline and the rope are visible through the wheel. */
export const ridgeWinch=defineModel('ridge-winch',m=>{
  m.box(4.26,.57,3.32,duskStone,{bevel:.129}).ground().name('anchoring-block');
  const y=3.02;
  m.prism(.152,4.19,duskGold,10).turn(0,0,90).at(0,y,0).name('brass-axle');
  for(const s of [-1,1]){
    const x=1.54*s;
    m.box(.421,.211,2.972,duskCedar).at(x,.61,0).name('trestle-foot');
    for(const z of [-1.22,1.22]){
      m.limb([x,.627,z],[x,y,0],.192,duskCedar,{end:.136,sides:6}).name('fir-trestle');
      m.prism(.207,.168,duskRed,6).turn(-z*22,0,0).at(x,1.03,z*.83).name('leg-binding');
    }
    m.box(.422,.412,.543,duskInk,{bevel:.08}).at(x,y,0).name('bearing');
    m.prism(.357,.21,duskRed,12).turn(0,0,90).at(s*1.861,y,0).name('hub');
    const point=(angle:number,r:number):Vec3=>[1.182*s,y+r*Math.sin(angle),r*Math.cos(angle)];
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      m.limb(point(a,1.17),point(a+Math.PI/6,1.17),.122,duskRed,{sides:6}).name('wheel-felloe');
      m.limb(point(a,.105),point(a,1.199),.097,i%2?duskCedar:duskCane,{end:.073,sides:4}).name('spoke');
      m.prism(.092,.31,duskGold,4).turn(0,0,90).at(...point(a,1.158)).name('rivet');
    }
  }
  for(let i=-5;i<=5;i++)
    m.lathe([[.654,0],[.777,.055],[.777,.129],[.654,.191]],i%3?duskCane:0xbb7139,10)
      .turn(0,0,90).at(i*.189,y,0).name('twisted-hemp-coil');
  for(const z of [-.733,.733]){
    m.limb([z,.557,z],[z,y,z],.071,duskGold).name('fall-line');
    m.prism(.205,.12,duskCedar,8).at(z,.604,z).name('eyelet');
  }
  m.limb([1.938,y,0],[1.938,y-.633,.586],.116,duskInk,{sides:6}).name('crank');
  m.prism(.083,.317,duskRed,7).turn(0,0,90).at(2.064,y-.633,.586).name('grip');
});

function octagonEave(m:ModelBuilder,y:number,r:number){
  const hood=m.lathe([[.66,-.10],[1,0],[.562,.152],[.333,.322],[.089,.571]],duskInk,8)
    .scale(r).ground(y-.1*r).name('octagonal-eave');
  // Pull the rim's eight corners outwards into upward-looking dragon heads.
  for(let k=0;k<8;k++){
    const a=(k+.5)*Math.PI/4,x=Math.sin(a)*r,z=Math.cos(a)*r;
    m.limb([x*.498,y+.169*r,z*.498],[x,y+.011,z],.048,duskCane,{end:.062,sides:4}).name('raised-seam');
    m.limb([x*.938,y+.014,z*.938],[x*1.125,y+.181*r,z*1.125],.076,duskInk,{end:.023,sides:4}).name('wing-tip');
  }
  return hood;
}

export const inletBeacon=defineModel('inlet-beacon',m=>{
  m.lathe([[1.89,0],[1.89,.26],[1.41,.44],[1.41,.71],[1.68,.891],[1.64,1.061]],duskStone,8).ground().name('lotus-plinth');
  m.prism(1.749,.087,0xb87c48,8).at(0,.939,0).name('gilt-border');
  m.lathe([[1.01,0],[.765,.366],[.613,1.731],[.893,1.966]],duskRed,8).ground(.974).name('tapered-tower');
  m.prism(1.04,.191,duskInk,8).at(0,1.296,0).name('stone-band');
  octagonEave(m,2.919,1.367);
  m.taper(.587,.47,1.573,0xb6482c,8).at(0,4.025,0).name('lantern-neck');
  m.lathe([[.515,0],[1.07,.29],[1.08,.472]],duskCedar,8).at(0,4.811,0).name('gallery');
  m.prism(1.112,.099,duskGold,8).at(0,5.037,0).name('lip');
  m.lathe([[.609,0],[.783,.145],[.787,.989],[.62,1.172]],0xffb136,8)
    .at(0,5.606,0).glow().name('oil-paper-lamp');
  for(let k=0;k<8;k++){
    const a=(k+.5)*Math.PI/4;
    m.prism(.067,1.204,duskCedar,5).at(.773*Math.sin(a),5.602,.773*Math.cos(a)).name('pavilion-column');
  }
  m.prism(.823,.073,0xe46c2e,8).at(0,5.842,0).name('lamp-hoop');
  const canopy=octagonEave(m,6.199,1.318);
  const spire=m.lathe([[.164,0],[.188,.142],[.079,.297],[.047,1.207],[0,1.391]],duskGold,8)
    .on(canopy).sink(.095).name('beacon-finial');
  m.extrude([[0,0],[.434,-.136],[.919,-.091],[1.362,.117],[.983,.335],[1.377,.668],[.697,.434],[0,.56]],
    .063,duskRed).at(.682,spire.top-.54,0).name('dusk-swallowtail');
  m.box(.224,.224,.083,duskGold).turn(0,0,45).at(.371,spire.top-.607,0).name('wind-seal');
});
