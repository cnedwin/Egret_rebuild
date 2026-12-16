// SPDX-License-Identifier: Apache-2.0
import { defineModel, type ModelBuilder } from './kit/model3d.ts';
import { mix, stroke, wash } from './ink-surface.ts';
type Vec3 = [number,number,number];

const ink=0x090c12, soot=0x1c202a, cloud=0x48505b, moon=0x8a9c9b;
const bone=0xf1e4ca, gold=0xb18248, seal=0xc32a19, fire=0xff4b23;
const sides=[-1,1] as const;
const across:Vec3=[1,0,0], high:Vec3=[0,1,0];
const {sin,cos,PI}=Math;

// The little ones carry the broken mask of their master. The face and ink drop
// survive in a swarm; the minimum detail tier omits just the fine crest.
export const antModel=defineModel('foe-ant',m=>{
  wash(m,'墨滴',[[0,.32,-.08,0,0],[0,.39,-.255,.208,.205],[0,.453,-.442,.279,.284],
    [0,.548,-.625,.214,.172],[0,.717,-.873,0,0]],across,8,
    (t,u,v)=>mix(ink,cloud,.23-.53*v+.21*sin(t*8)));
  m.ball(.242,soot,0).at(0,.318,.008).scale(1.09,.95,1.3).name('墨节');
  m.ball(.262,ink,1).at(0,.309,.34).scale(1.12,.89,.97).name('小面');
  for (const s of sides) {
    const p=(x:number,y:number,z:number):Vec3=>[s*x,y,z];
    for(let i=-1;i<=1;i++) {
      const elbow=p(i===0?.481:.412,i===0?.44:.399,.342*i);
      m.limb(p(.117,.319,i*.136),elbow,.072,soot,{end:.046,sides:4}).name('折足');
      m.limb(elbow,p(i===0?.633:.534,.01,i*.537-.053),.057,ink,{end:.006,sides:4}).name('落笔');
    }
    stroke(m,'钩牙',p(.14,.275,.458),p(.078,.295,.772),p(.121,-.095,.023),across,.044,.073,ink,2,4);
    stroke(m,'角面',p(.004,.463,.511),p(.354,.695,.073),p(.055,.024,.013),high,
        .084,.074,(t)=>mix(bone,moon,t),3,4);
    stroke(m,'朱眼',p(.01,.353,.602),p(.311,.512,.36),p(.017,.021,.024),high,
        .063,.046,fire,2,4);
    stroke(m,'红缨',p(.031,.51,.225),p(.236,.681,-.411),p(.062,.037,.053),
        across,.083,.063,seal,2,4);
    if(!m.simple) {
      stroke(m,'眉须',p(.141,.511,.394),p(.414,.795,-.103),p(.032,.081,.02),
          across,.02,.024,soot,3,4);
      stroke(m,'白痕',p(.002,.744,-.493),p(.219,.523,-.639),p(.022,.036,-.044),
          high,.024,.018,moon,2,4);
    }
  }
  m.all().ground();
},{shade:.12,budget:640});

function mask(m:ModelBuilder,s:number) {
  const p=(x:number,y:number,z:number):Vec3=>[s*x,y,z];
  // A long folded porcelain face with a black gap for the eye. Leave enough
  // ink between the white cheeks for the eye to survive downsampling.
  wash(m,'傩面眉骨',[[s*.006,2.612,.879,0,0],
    [s*.074,2.792,.803,.141,.067],[s*.166,2.923,.722,.153,.082],
    [s*.281,2.983,.585,.173,.082],[s*.443,3.069,.372,.127,.056],
    [s*.593,3.259,.161,0,0]],high,6,(_t,u)=>mix(0xa88f7c,bone,.73+u*.35));
  stroke(m,'灼目',p(.045,2.582,.889),p(.461,2.881,.492),
    p(.047,-.018,.038),high,.061,.059,fire,4,6);
  stroke(m,'白面颊',p(.061,2.254,.898),p(.514,2.819,.339),
    p(.05,.02,.116),high,.118,.095,(a,u)=>mix(0xb99573,bone,.21+a*.71+u*.48),4);
  stroke(m,'朱砂',p(.009,2.811,.876),p(.21,3.084,.74),
    p(.007,.012,.021),high,.04,.036,seal,3,4);
  stroke(m,'獠牙',p(.298,2.572,.727),p(.156,2.024,.863),
    p(.06,-.012,.054),across,.069,.068,bone,3);
  // Asymmetric branches turn the crescent into a pair of dry brush hooks.
  wash(m,'墨角',[[s*.111,2.698,.072,0,0],
    [s*.306,2.984,.176,.211,.201],[s*.598,3.151,.138,.176,.18],
    [s*.808,3.337,.047,.116,.127],[s*.896,3.622,-.049,.056,.081],
    [s*(.75+s*.039),3.84+s*.096,-.17,0,0]],high,7,
    (t,u)=>mix(ink,t>.63?gold:cloud,.22+u*.37+t*t*.75));
  stroke(m,'枯枝',p(.653,3.176,.128),p(1.27,3.62+s*.135,.06),
    p(.068,-.103,-.013),high,.057,.058,soot,3,5);
}

function arm(m:ModelBuilder,s:number) {
  const p=(x:number,y:number,z:number):Vec3=>[s*x,y,z];
  m.articulated(s<0?'boss-arm-left':'boss-arm-right',p(.78,2.04,.02),()=>{
    wash(m,'泼墨大袖',[[s*.606,2.32,-.13,0,0],
      [s*.962,2.138,-.044,.458,.434],[s*1.238,1.788,.088,.338,.327],
      [s*1.29,1.498,.135,.253,.334],[s*1.324,1.141,.245,.342,.422],
      [s*1.291,.758,.492,.393,.403],[s*1.222,.431,.565,0,0]],across,9,
      (t,u,v)=>mix(ink,0x667484,.39+.38*u*s+.165*sin(t*15)-.126*v));
    for(let i=0;i<4;i++) {
      const l=i/3;
      stroke(m,'袖口枯墨',p(1.15+.228*l,1.603,.113),p(1.93-.49*l,.103+l*.25,-.363-.351*l),
        p(.056,-.202,-.19),across,.167,.132,(t,u)=>mix(ink,cloud,.5+.34*u*s-.74*t),3,4);
      const x=.956+i*.167;
      stroke(m,'曲爪',p(x,.83,.618),p(x-.101,.093+.079*i,1.059),
        p(.023,-.063,.214),across,.109,.111,(t)=>mix(soot,bone,t*t*.88+.16),3,5);
    }
    // Wrap the front of the sleeve along its cross section, clear of the fold.
    wash(m,'朱绳',[[s*.975,1.135,.194,0,0],[s*.982,1.116,.50,.044,.039],
      [s*1.123,1.075,.757,.046,.049],[s*1.323,1.032,.824,.052,.047],
      [s*1.533,.991,.774,.043,.04],[s*1.707,.958,.544,.044,.047],[s*1.66,.925,.208,0,0]],
      high,5,(t)=>mix(seal,fire,.1+.52*sin(t*PI)));
    stroke(m,'绳尾',p(1.624,.971,.626),p(2.032,.314,-.12),
        p(.213,-.062,.096),across,.04,.027,seal,4,4);
  });
}

export const abyssModel=defineModel('boss-abyss',m=>{
  wash(m,'砚山',[[0,0,0,0,0],[0,.223,0,.881,.637],[0,.871,0,.652,.454],
    [0,1.799,0,.802,.582],[0,2.228,-.044,1.004,.667],[0,2.844,-.021,.43,.389],
    [0,3.06,.027,0,0]],across,10,(t,u,v)=>mix(ink,cloud,.01+t*.405+u*.168+.191*v));
  wash(m,'面下阴翳',[[0,2.183,.627,0,0],[0,2.471,.567,.339,.273],
    [0,2.76,.381,.496,.424],[0,3.045,.221,.443,.347],[0,3.347,.014,0,0]],
    across,10,ink);
  for(const s of sides) {
    const p=(x:number,y:number,z:number):Vec3=>[s*x,y,z];
    m.articulated('boss-mask',[0,2.346,.363],()=>mask(m,s));
    for(let i=0;i<8;i++) {
      const a=(i+.23)*PI/8,x=sin(a),z=cos(a);
      stroke(m,'湿墨长裾',p(.49*x,1.71,.402*z),
        p((1.29+.213*sin(i*6.9))*x,.014+.108*(1+sin(i*5.1+s)),1.084*z-.217),
        p(-.038*x,-.12,-.104*z),p(z,0,-x),.32,.132,
        (t,u)=>mix(ink,cloud,.372+.2*sin(i*4)+.337*u-.46*t),3,5);
    }
    // Wind catches the outer strokes. They arc over the shoulder and do not
    // form rings of hard plates. The crown is an extension of the silhouette.
    for(let i=0;i<6;i++) {
      const t=i/5;
      stroke(m,'鬃影',p(.203,2.392-.38*t,.386-.69*t),
        p(1.97-.99*t,2.438+1.081*t+.213*sin(i*4+s),-.419-.736*t),
        p(.036,-.297,.246),high,.283-.078*t,.124,
        (k,u)=>mix(ink,i===1||i===4?moon:cloud,.22+.4*u+.24*sin(k*4)),3,5);
    }
    stroke(m,'围巾',p(.053,2.126,.635),p(.966,2.446,-.463),p(.147,.039,.33),
      high,.094,.078,(t)=>mix(0x581a1c,seal,1-t),4);
    stroke(m,'风中赤练',p(.37,2.246,.437),p(2.201,2.796+s*.098,-.709),
      p(.049,.298,.026),high,.061,.041,(t)=>mix(seal,0x972326,t),5,4);
    arm(m,s);
  }
  // A torn strip of vermilion cloth gives the back a direction when turning.
  for(const s of sides) {
    stroke(m,'飘符',[s*.078,2.717,-.269],[s*.826,.071,-1.092],
      [s*.267,-.044,-.32],[1,0,-s*.2],.113,.035,
      t=>mix(seal,ink,t),6,4);
    for(let i=0;i<3;i++) {
      stroke(m,'袍边',[s*(.12+.15*i),1.812,.432],[s*(.295+.26*i),.176+.061*i,.973-.127*i],
        [s*.067,-.171,.095],[1,0,-s*.47],.082,.046,
        t=>mix(i===0?gold:cloud,ink,t),3,4);
    }
  }
  m.articulated('boss-fissure',[0,1.72,0],()=>{
    for(const s of sides) {
      const crack:Vec3[]=[[-.126,2.28,s*.52],[.101,1.852,s*.669],[-.101,1.573,s*.676],[.104,.898,s*.514]];
      for(let i=1;i<crack.length;i++)m.limb(crack[i-1],crack[i],.053,0xffe4ac,
        {end:i===3?.005:.059,sides:5}).name('砚中流火');
    }
  });
},{shade:.24,brush:true,budget:3000});
