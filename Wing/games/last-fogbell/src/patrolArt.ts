import { defineModel, type ModelBuilder, type ModelKind } from './kit/model3d.ts';
import { ease, joint, piping, shell, unit } from './quayForm.ts';

// 哨岗只有两种表面。大块釉甲接天光，缺口露铜。真正的警戒灯留给街景控制雾中可见性。
const soot=0x132632, iron=0x26485a, tile=0x39817e, bright=0x68a6a0;
const gilt=0xe2a44d, copper=0xa86032, salt=0xf7dda1, ember=0xff5929;
const signs=[-1,1];
function mask(m:ModelBuilder,y:number,z:number,color:number,s=.18){
  m.box(s*2+.199,.184,.153,soot,{bevel:.037}).at(0,y,z-.084).name('eye recess');
  for(const x of [-s,s]){
    m.box(.17,.072,.057,color).turn(-25,0,0).at(x,y,z-.006).glow().name('eye lens');
  }
}

const ticker=defineModel('patrol-minute-case',m=>{
  shell(m,'clockwork waist',iron,[[.74,.17,.15],[.85,.248,.205],[1.07,.217,.191],[1.35,.415,.232]],8);
  shell(m,'ceramic breast',tile,[[.964,.235,.19],[1.279,.433,.272],[1.382,.371,.252]],8);
  m.prism(.448,.097,gilt,8).scale(1,1,.73).at(0,1.365,0).name('mantle ring');
  m.prism(.232,.251,iron,8).at(0,1.51,-.026).name('sensor');
  mask(m,1.585,.21,0xff442f);
  m.taper(.341,.24,.122,tile,8).scale(1,1,.79).at(0,1.718,-.028).name('peak');
  // 双耳上弦钥匙在俯视下也能读出两个孔。
  m.prism(.062,.21,gilt).at(0,1.811,-.097).name('key');
  for(const s of signs){
    m.prism(.149,.078,gilt,8).turn(46,0,0).at(s*.13,1.921,-.115).name('key bow');
    m.prism(.077,.085,soot,8).turn(46,0,0).at(s*.13,1.921,-.115).name('key well');
  }
  m.limb([-.324,1.312,0],[-.547,1.01,-.117],.101,iron,{end:.069}).name('counter-arm');
  m.taper(.14,.073,.316,gilt,6).turn(-27,0,17).at(-.498,.906,-.008).name('plumb bob');
  m.limb([.296,1.312,0],[.537,1.332,0],.128,iron,{sides:8}).name('right axle');
});
const tickLeg=defineModel('patrol-needle-leg',m=>{
  m.limb([0,0,0],[0,-.292,.087],.114,tile,{end:.088}).name('upper link');
  m.prism(.123,.163,copper,8).turn(0,0,90).at(0,-.292,.087).name('ratchet');
  m.limb([0,-.292,.087],[0,-.742,-.036],.072,gilt,{end:.041}).name('index leg');
  m.wedge(.208,.17,.409,iron).at(0,-.734,.062).name('claw');
});
const rule=defineModel('patrol-folding-rule',m=>{
  m.prism(.184,.201,gilt,10).turn(0,0,90).name('elbow');
  m.prism(.097,.216,soot,8).turn(0,0,90).name('bearing');
  m.limb([0,0,0],[.171,-.33,.117],.109,copper,{sides:6}).name('brass crank');
  m.box(.166,.754,.175,gilt,{bevel:.027}).at(.171,-.631,.117).name('measuring arm');
  for(const i of [0,1,2])m.box(.114,.049,.187,soot).at(.204,-.443-i*.151,.117).name('graduation');
  m.box(.38,.151,.228,salt,{bevel:.028}).at(.099,-.995,.117).name('square end');
});

const cup=defineModel('patrol-hound',m=>{
  shell(m,'oil hound',soot,[[.368,.16,.351,-.04],[.57,.285,.585],[.756,.303,.624],
    [.916,.183,.419,-.073]],10);
  m.taper(.294,.347,.196,tile,8).turn(85,0,0).at(0,.667,.338).name('withers');
  for(const s of signs)for(const f of signs){
    m.limb([s*.185,.66,.334*f],[s*.341,.373,.486*f],.136,iron,{end:.091}).name('haunch');
    m.limb([s*.341,.373,.486*f],[s*.372,.13,.423*f],.083,salt,{end:.061}).name('porcelain shank');
    m.wedge(.196,.174,.322,gilt).at(s*.372,.087,.423*f+.054).name('paw');
  }
  m.box(.521,.381,.454,tile,{bevel:.088}).at(0,.746,.623).name('hound brow');
  m.taper(.153,.121,.282,iron,6).turn(95,0,0).at(0,.618,.887).name('muzzle');
  mask(m,.78,.89,0x7dffff);
  piping(m,'spring tail',[[0,.626,-.394],[.123,.911,-.719],[.169,1.067,-.917]],.06,gilt);
});
const ear=defineModel('patrol-listening-bowl',m=>{
  m.limb([0,0,0],[0,.186,.037],.082,copper).name('canal');
  m.lathe([[.08,-.108],[.223,-.025],[.292,.052],[.301,.103],[.251,.106],[.13,-.008]],
    gilt,10).turn(44,0,0).at(0,.231,.024).name('flared shell');
  m.prism(.162,.036,iron,10).turn(44,0,0).at(0,.229,.022).name('sound well');
  m.prism(.071,.084,salt,8).turn(44,0,0).at(0,.265,.061).name('pickup');
});

const quill=defineModel('patrol-surveyor',m=>{
  for(let j=0;j<3;j++){
    const a=(j+.5)*2*Math.PI/3,x=Math.sin(a),z=Math.cos(a);
    m.limb([x*.144,1.32,z*.144],[x*.51,.532,z*.51],.084,gilt,{end:.062}).name('upper brace');
    m.limb([x*.51,.532,z*.51],[x*.633,.078,z*.633],.102,iron,{end:.056}).name('leg');
    m.box(.181,.129,.264,soot).turn(0,a*180/Math.PI,0).at(x*.633,.065,z*.633).name('shoe');
  }
  m.taper(.165,.291,.641,tile,6).at(0,1.394,0).name('spindle');
  m.box(.332,.241,1.066,iron,{bevel:.06}).at(0,1.785,-.048).name('sight case');
  for(const s of signs)m.box(.082,.113,1.132,gilt).at(.156*s,1.921,-.036).name('sighting edge');
  mask(m,1.81,.56,0xff8c36);
  m.limb([0,1.671,-.181],[-.446,1.846,-.181],.105,copper).name('wheel mount');
});
const reel=defineModel('patrol-reel',m=>{
  m.prism(.393,.143,gilt,12).name('tape drum');
  m.prism(.308,.154,soot,12).name('sunken wheel');
  for(let j=0;j<3;j++)m.box(.061,.175,.665,gilt).turn(0,60*j,0).name('spoke');
  m.prism(.106,.201,salt,8).name('hub');
  m.box(.126,.218,.096,ember).at(.263,0,0).name('pointer');
});

const mite=defineModel('patrol-hook-beetle',m=>{
  shell(m,'shell',tile,[[.124,.19,.291],[.273,.319,.453],[.423,.262,.38],[.51,.137,.263]],8);
  for(const s of signs)for(const i of [-1,0,1]){
    const k=i*.305;
    m.limb([s*.16,.263,k*.65],[s*.445,.263,k],.064,gilt,{sides:4}).name('flank');
    m.limb([s*.445,.263,k],[s*.486,.025,k+.086],.061,soot,{sides:4,end:.028}).name('hook');
  }
  mask(m,.32,.5,ember,.1);
});
const teeth=defineModel('patrol-rising-comb',m=>{
  for(let i=0;i<3;i++)m.wedge(.143,.253+i*.034,.174,i===1?gilt:ember)
    .turn(-29,0,0).at(0,.105,-i*.184).name('saw crest');
});

const mantle=defineModel('patrol-furnace',m=>{
  for(const s of signs){
    m.box(.397,.216,.559,soot,{bevel:.054}).at(s*.264,.108,.036).name('kiln foot');
    m.prism(.163,.497,copper,6).at(s*.264,.413,0).name('piston');
  }
  shell(m,'skirt',iron,[[.527,.635,.492],[.623,.67,.521],[.989,.511,.404]],10);
  for(let i=0;i<10;i++){
    const angle=i*Math.PI/5;
    m.limb([.62*Math.sin(angle),.587,.48*Math.cos(angle)],
      [.48*Math.sin(angle),.975,.389*Math.cos(angle)],.041,copper,{sides:4}).name('plate joint');
  }
  m.prism(.543,.159,gilt,10).scale(1,1,.85).at(0,1.022,0).name('hoop');
  shell(m,'kiln',iron,[[1.077,.53,.45],[1.241,.616,.485],[1.582,.498,.429],[1.86,.31,.316]],10);
  m.prism(.337,.097,copper,10).at(0,1.839,0).name('stack lip');
  m.prism(.261,.094,soot,10).at(0,1.884,0).name('vent');
  for(const i of [-1,0,1])m.box(.051,.034,.331,gilt).at(i*.109,1.922,0).name('grate');
  mask(m,1.44,.5,0xffac55);
  for(const s of signs){
    m.limb([s*.417,1.429,0],[s*.739,1.272,.069],.162,ember,{sides:8}).glow().name('hot seam');
    m.box(.298,.478,.49,iron,{bevel:.056}).at(s*.742,1.011,.109).name('iron block');
  }
});
const shutter=defineModel('patrol-shutter',m=>{
  m.box(.435,.26,.753,gilt,{bevel:.059}).at(.199,-.036,0).name('hatch');
  m.box(.386,.275,.609,0x457287,{bevel:.054}).at(.242,.006,0).name('ceramic panel');
  m.prism(.096,.787,copper,8).turn(90,0,0).name('hinge');
});

const warden=defineModel('patrol-inverted-bell',m=>{
  for(const s of signs){
    m.box(.47,.321,.66,iron,{bevel:.075}).at(s*.457,.16,0).name('weight shoe');
    m.prism(.209,.491,copper,8).at(s*.457,.502,0).name('broad leg');
    m.limb([s*.46,.608,-.061],[s*.684,2.245,-.16],.166,tile,{sides:6}).name('carriage');
    m.box(.216,.636,.506,gilt,{bevel:.051}).turn(0,0,-s*13).at(s*.824,1.656,-.069).name('outer horn');
    m.limb([s*.635,2.206,-.15],[s*1.02,1.28,.082],.089,copper,{sides:6}).name('outer brace');
    m.prism(.184,.231,salt,8).turn(90,0,0).at(s*.666,2.13,-.063).name('cap');
  }
  m.box(1.16,.218,.487,iron,{bevel:.042}).at(0,.738,-.04).name('sill');
  m.box(1.33,.19,.259,iron).at(0,1.6,-.014).name('brow');
  mask(m,1.585,.21,0xffbd51);
  m.box(1.521,.272,.581,gilt,{bevel:.055}).at(0,2.211,-.116).name('top beam');
  m.lathe([[.527,0],[.538,.084],[.316,.242],[.181,.399]],iron,10).at(0,2.477,-.14).name('bell crown');
  m.prism(.134,.18,salt,8).at(0,2.704,-.14).name('crown finial');
  m.limb([0,2.182,-.117],[0,2.182,.462],.129,copper,{sides:8}).name('pivot pin');
});
const pendulum=defineModel('patrol-long-pendulum',m=>{
  m.prism(.171,.143,soot,10).turn(90,0,0).name('pivot');
  for(const s of signs)m.limb([0,-.02,0],[s*.145,-.959,0],.044,gilt).name('fork');
  m.prism(.347,.21,gilt,12).turn(68,0,0).at(0,-1.055,0).name('swing weight');
  m.prism(.274,.22,salt,12).turn(68,0,0).at(0,-1.048,.02).name('ivory face');
  m.prism(.119,.241,iron,8).turn(68,0,0).at(0,-1.04,.036).name('spindle');
});

const cases:Record<string,ModelKind>={ticker,cup,quill,mite,mantle,warden};
export type WatchPose = (t:number,advance:number,windup:number,release:number,pulse:boolean,reduced:boolean)=>void;

// 只读原来的起手和冷却。停表、跳帧、取消警戒时都没有独立的动作倒计时。
export function makeWatch(kind:string){
  const node=(cases[kind]??ticker).object();
  const pair=(k:ModelKind,x:number,y:number,z:number)=>signs.map(s=>joint(node,k,s*x,y,z));
  let pose:WatchPose;
  if(kind==='cup'){
    const ears=pair(ear,.197,.84,.48);
    pose=(t,advance,windup,release,_,reduced)=>{
      for(let i=0;i<2;i++){
        const s=signs[i],listen=reduced?0:.29*Math.sin(t*4+s)+advance*.104;
        ears[i].setRotation(-.22+.73*windup-.34*release,s*.35+listen,-s*(.91+.31*windup));
      }
    };
  }else if(kind==='quill'){
    const wheel=joint(node,reel,-.455,1.91,-.181);
    pose=(t,_,windup,release,__,reduced)=>wheel.setRotation(.51,windup*2.61+release*.32+(reduced?0:t*.34),.31);
  }else if(kind==='mite'){
    const fin=joint(node,teeth,0,.393,.191);
    pose=(t,_,windup,release,__,reduced)=>{
      fin.setRotation(-.09*windup,0,0);
      fin.setScale(1,.69+windup*.87-.29*release+(reduced?0:.061*Math.cos(t*12)),1);
    };
  }else if(kind==='mantle'){
    const plates=pair(shutter,.442,1.511,.022);
    pose=(_,advance,windup,release)=>{
      for(let i=0;i<2;i++){
        const s=signs[i];
        plates[i].setRotation(0,0,(i===0?Math.PI:0)+s*(-.42+1.46*windup-.37*release+advance*.047*s));
      }
    };
  }else if(kind==='warden'){
    const bob=joint(node,pendulum,0,2.182,.461);
    pose=(t,_,windup,release,pulse,reduced)=>{
      const idle=reduced?0:.39*Math.sin(t*3.5)*(1-windup)*(1-release);
      const start=windup+ease((release-.49)/.51);
      const arc=release?ease(release/.49)*(1-ease((release-.49)/.51)):0;
      bob.setRotation(pulse?-1.27*start+.14*arc:-.19*start,0,
        idle+(pulse?0:-1.07*start+1.06*arc));
    };
  }else{
    const arm=joint(node,rule,.537,1.332,0),legs=pair(tickLeg,.164,.819,0);
    let lastTravel=0,stepAt=-1;
    pose=(time,advance,windup,release,__,reduced)=>{
      // 规则帧之间即使位置重复，爪也不会每隔一帧回正。
      if(advance!==0){lastTravel=advance;stepAt=time;}
      const settle=1-ease((time-stepAt-.045)/.093);
      const swing=reduced?0:lastTravel*.406*settle*(1-windup);
      for(let i=0;i<2;i++){
        const a=signs[i]*swing;
        legs[i].setRotation(a,0,signs[i]*.083);
        // 爪底落在局部 z=-.1425 到 .2665，转动后由最低的角接地。
        const support=.819*Math.cos(a)+.062*Math.sin(a)+.2045*Math.abs(Math.sin(a));
        legs[i].setPosition(signs[i]*.164,support+.007,0);
      }
      const raise=windup+ease((release-.59)/.41);
      arm.setRotation(-.35-1.79*raise+.24*Math.sin(Math.PI*release)-.38*swing,0,.09+.32*raise);
    };
  }
  return {node,pose};
}

export function warningLift(remaining:number,duration:number){
  return remaining>0?.14+.86*ease((1-unit(remaining/duration))/.79):0;
}
