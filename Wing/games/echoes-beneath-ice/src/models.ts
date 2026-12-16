import { defineModel, type ModelBuilder, type LoftSection, type ModelPiece, type Vec3 } from './kit/model3d.ts';

export const pivots = {
  root: [0,.84,0], spine: [0,1.03,0], head: [0,1.55,0],
  armR:[-.33,1.43,0], armL:[.33,1.43,0], elbowR:[-.44,1.21,.06], elbowL:[.44,1.21,.06],
  handR:[-.55,1.12,.22], handL:[.55,1.12,.22],
  thighR:[-.14,.87,0], thighL:[.14,.87,0], shinR:[-.16,.47,.025], shinL:[.16,.47,.025],
} satisfies Record<string,Vec3>;
export type Joint = keyof typeof pivots;
// The raised mask meets the hat brim; sword/paddle grip anchors are unchanged.
export const polePivots:Record<Joint,Vec3>={...pivots,head:[0,1.65,0],elbowR:[-.50,1.27,.25],handR:[-.57,1.20,.57]};
export const parentBone: Partial<Record<Joint,Joint>> = {
  spine:'root', head:'spine', armR:'spine', armL:'spine', elbowR:'armR', elbowL:'armL',
  handR:'elbowR', handL:'elbowL', thighR:'root', thighL:'root', shinR:'thighR', shinL:'thighL'
};
export const carving: Partial<Record<string,ReturnType<ModelBuilder['partsOf']>>> = {};

export const travellerHinges = {
  hero: [
    {id:'ribbon',parent:'head',at:[0,1.897,-.061]},
    {id:'mantle',parent:'spine',at:[0,1.485,-.113]},
    {id:'sash',parent:'root',at:[-.138,1.002,-.133]}
  ],
  pole: [
    {id:'ribbon',parent:'head',at:[0,2.132,-.018]},
    {id:'mantle',parent:'spine',at:[0,1.556,-.137]},
    {id:'sash',parent:'root',at:[0,1.046,-.105]}
  ]
} as const;
type Pivot = Joint | typeof travellerHinges.hero[number]['id'];
type Bind = (bone:Pivot, label:string, geometry:ModelPiece)=>ModelPiece;
const ink=0x1d2832, coal=0x151a21, hemp=0xa38465, leather=0x55382e;
const cinnabar=0xc52e1f, madder=0x84251d, brass=0xc07945, glint=0xf0ba75;
const reed=0xaa7a4d, straw=0xe2b677, rush=0x71543b, wetReed=0x2b4040, skin=0xe4ad80;

// ModelBuilder centres a loft for placement. Return its fitted rings to skeleton space.
function shape(m:ModelBuilder,rows:LoftSection[],color:number,sides=8,caps=true){
  const piece=m.loft(rows,color,{sides,steps:1,caps});
  const z=Math.sin(Math.round(sides/4)*Math.PI*2/sides);
  const centre=(axis:0|2,radius:3|4,factor:number)=>(
    Math.min(...rows.map(r=>r[axis]-r[radius]*factor))+Math.max(...rows.map(r=>r[axis]+r[radius]*factor))
  )*.5;
  return piece.at(centre(0,3,1),(rows[0][1]+rows[rows.length-1][1])*.5,centre(2,4,z));
}

// Fit the kit's loft to non-elliptical sections (folds, hem returns and the crown of the hat).
// Map each corner while building, so the sheet, the model inspector and the rig see the same sewn edges.
// The section order follows the sweep. At the back, for example, travel left to right and down the outside.
function fittedLoft(m:ModelBuilder,rings:Vec3[][],color:number){
  const sides=rings[0].length,mid=(rings.length-1)/2;
  const sections=rings.map((_,i):LoftSection=>[0,i,0,1,1]);
  const piece=m.loft(sections,color,{sides,steps:1,caps:false});
  const points=piece.partsOf()[0].points;
  // Odd polygons are centred on their bounding box, not their axis.
  const offset=sides%2?(1-Math.cos(Math.PI/sides))/2:0;
  for(let i=0;i<points.length;i+=3){
    const ring=rings[Math.round(points[i+1]+mid)];
    const x=points[i]+offset,z=points[i+2];
    const j=Math.round(Math.atan2(z,x)*sides/(2*Math.PI));
    [points[i],points[i+1],points[i+2]]=ring[(j+sides)%sides];
  }
  return piece;
}

// A band around a buried seam has no visible end disks.
function binding(m:ModelBuilder,r:number,h:number,color:number,sides=8){
  return m.loft([[0,0,0,r,r],[0,h,0,r,r]],color,{sides,steps:1,caps:false});
}

// Four creases meet at each end of a small cord knot.
function knot(m:ModelBuilder,r:number,color:number){
  return shape(m,[[0,-r,0,0,0],[0,0,0,r,r],[0,r,0,0,0]],color,4);
}

// A continuous triangular section carries the narrow highlight round each turn of the silk.
type Fold=readonly [x:number,y:number,z:number,width:number];
function silk(m:ModelBuilder,b:Bind,bone:Pivot,name:string,folds:Fold[],colors:number[]){
  const edges=folds.map(([x,y,z,w],i):Vec3[]=>{
    const dx=bone==='ribbon'?-.25*w:w,dy=bone==='ribbon'?w:.2*w,dz=w*(.66*Math.sin(i*1.52)-.36);
    return [[x-dx,y-dy,z-dz],[x+dx,y+dy,z+dz],[x,y,z-.003-.36*w]];
  });
  for(let i=1;i<edges.length;i++){
    b(bone,name+i,fittedLoft(m,[edges[i-1],edges[i]],colors[(i-1)%colors.length]));
  }
}

function headTies(m:ModelBuilder,b:Bind,pole:boolean){
  const [x,y,z]=(pole?travellerHinges.pole:travellerHinges.hero)[0].at;
  const sign=pole?1:.74;
  const tail=(rows:Fold[]):Fold[]=>rows.map(([a,h,d,w])=>[x+sign*a,y+h,z-d*(pole?1:1.16),w]);
  silk(m,b,'ribbon','长绫',tail([[0,0,0,.013],[.078,.021,.046,.016],[.15,-.023,.098,.012],
    [.23,-.048,.195,.022],[.286,-.038,.284,.019],[.394,-.099,.36,.022],[.447,-.167,.415,.002]]),
    [madder,cinnabar,0xe44427,cinnabar,0xd63f24]);
  silk(m,b,'ribbon','短绫',tail([[.009,.003,.002,.015],[.109,-.043,.044,.015],[.145,-.122,.093,.011],
    [.231,-.154,.155,.021],[.292,-.227,.211,.002]]),pole?[ink,wetReed]:[madder,cinnabar]);
}

function legs(m:ModelBuilder,b:Bind,pole:boolean){
  for(const side of ['R','L'] as const){
    const s=side==='R'?-1:1,x=.16*s,thigh=`thigh${side}` as const,shin=`shin${side}` as const;
    const ankle:LoftSection=[s*.185,.132,-.03,pole?.046:.055,pole?.049:.058];
    if(pole){
      // Keep the knee socket centred on the hinge. The calf swells behind the upper shin,
      // then narrows into the boot so the planted leg carries weight even in profile.
      // The skirt covers the straight reed above the knee.
      b(thigh,'芦芯',shape(m,[[x,.443,.025,.057,.059],[s*.143,.857,.001,.076,.075]],reed,6,false));
      b(shin,'芦关节',shape(m,[[s*.165,.395,.014,.053,.059],[x,.454,.027,.087,.083],
        [x,.499,.024,.085,.079],[x,.54,.02,.054,.054]],rush,6,false));
      b(shin,'膝眼',m.ball(.05,straw,0).scale(.9,1.09,.59).at(x,.472,.101));
      b(shin,'篾骨',shape(m,[ankle,[s*.173,.319,-.011,.059,.068],
        [x,.46,.025,.05,.053]],0xbe905d,8,false));
      b(shin,'行绳',binding(m,.052,.038,leather,6).turn(9,0,10*s).at(s*.184,.143,-.028));
    }else{
      b(thigh,'灯笼裤',shape(m,[[x,.345,-.011,.079,.071],[x,.427,.007,.13,.124],
        [x,.52,.028,.15,.146],[s*.127,.97,0,.133,.129]],0x303840,8,false));
      for(const d of [-1,1]){
        b(thigh,'斜褶'+d,m.hull([[x-s*.064,.384,.07*d],[x+s*.12,.462,.046*d],
          [x+s*.035,.565,.141*d],[x+s*.056,.79,.076*d],[x,.436,.148*d]],d<0?0x444646:ink));
      }
      b(shin,'裹腿',shape(m,[ankle,[x,.466,.024,.073,.068]],leather,8,false));
      for(let i=0;i<3;i++){
        b(shin,'麻带'+i,binding(m,.061+i*.006,.032,i===2?madder:hemp,6)
          .turn(10,0,s*(i%2?-18:18)).at(s*(.182-i*.007),.16+i*.083,-.025+i*.014));
      }
    }
    // Share the ankle and outsole rings exactly. The sole still rests on the original ice plane.
    const w=pole?.073:.077,d=pole?.136:.145;
    const welt:LoftSection=[s*.191,.024,.04,w,d];
    b(shin,'踏冰靴',shape(m,[welt,[s*.191,.061,.043,w*1.02,d],
      [s*.189,.101,-.004,w*.91,d*.72],ankle],pole?rush:0x483432,8,false));
    b(shin,'靴底',shape(m,[[s*.191,0,.04,w*.97,d*.98],welt],coal,8));
  }
}

function arms(m:ModelBuilder,b:Bind,pole:boolean){
  const joints=pole?polePivots:pivots;
  for(const side of ['R','L'] as const){
    const s=side==='R'?-1:1,arm=`arm${side}` as const,elbow=`elbow${side}` as const,hand=`hand${side}` as const;
    const start=joints[arm], bend=joints[elbow], end=joints[hand];
    const towards=(k:number):Vec3=>[bend[0]+k*(end[0]-bend[0]),bend[1]+k*(end[1]-bend[1]),bend[2]+k*(end[2]-bend[2])];
    // Only the ferryman has an exposed upper arm. The short coat moves on
    // the same shoulder joint and its rolled cuff covers the traveller's elbow.
    if(pole)b(arm,'臂',m.limb(start,bend,.041,reed,{end:.039,sides:5}));
    b(elbow,'小臂',m.limb(towards(-.12),end,pole?.038:.069,pole?straw:leather,{end:.042,sides:5}));
    const dx=end[0]-bend[0],dy=end[1]-bend[1],dz=end[2]-bend[2],length=Math.hypot(dx,dy,dz);
    const pitch=Math.atan2(Math.hypot(dx,dz),dy)*180/Math.PI,yaw=Math.atan2(dx,dz)*180/Math.PI;
    for(const [i,t] of [.03,.64,.82].entries()){
      const r=pole?(i?.047:.054):(.078-.009*i);
      b(elbow,'束腕'+i,binding(m,r,length*.14,pole?rush:i===1?madder:hemp,5)
        .turn(pitch,yaw,0).at(...towards(t)));
    }
    b(hand,'掌',m.ball(.061,pole?reed:skin,0).scale(.89,.97,1.3).at(...end));
    const [x,y,z]=end;
    for(let i=0;i<3;i++){
      const k=i-1,dy=y+k*.012,dz=z+k*.03;
      b(hand,'指'+i,m.hull([[x+.032*s,dy-.011,dz],[x+.012*s,dy-.047,dz-.012],
        [x+.01*s,dy-.043,dz+.024],[x-.023*s,dy-.068,dz+.018],[x-.031*s,dy-.04,dz+.01]],
        pole?straw:0xba795a));
    }
    b(hand,'拇指',m.limb([x-.019*s,y+.022,z-.026],[x-.047*s,y+.005,z+.044],.026,pole?reed:skin,{end:.017,sides:4}));
  }
}

function travellerHead(m:ModelBuilder,b:Bind){
  // 冰面侧光先照到眉骨和颧弓。下颌向前收，耳前留一块干净的侧脸。
  b('head','脸',shape(m,[[0,1.593,.079,.039,.05],[0,1.62,.052,.075,.09],
    [0,1.665,.038,.098,.112],[0,1.696,.032,.114,.119],[0,1.72,.026,.111,.117],
    [0,1.749,.024,.115,.127],[0,1.797,.012,.112,.123],[0,1.849,0,0,0]],skin,16));
  b('head','鼻梁',m.hull([[-.014,1.742,.146],[.014,1.742,.146],[0,1.685,.187],
    [-.024,1.674,.143],[.024,1.674,.143],[0,1.67,.168]],0xf1c495));
  b('head','唇',m.hull([[-.042,1.651,.139],[.042,1.651,.139],[0,1.641,.155],[0,1.656,.157]],0x692f28));
  b('head','颏底',shape(m,[[0,1.59,.085,.034,.041],[0,1.609,.084,.06,.051],
    [0,1.62,.075,.069,.055]],0x905236,8,false));
  for(const s of [-1,1]){
    const side=(label:string,c:number,points:Vec3[])=>b('head',label+s,m.hull(points.map(([x,y,z]):Vec3=>[s*x,y,z]),c));
    b('head','耳'+s,m.ball(.034,0xd59567,0).scale(.61,1.23,.83).at(s*.11,1.693,.016));
    side('颊',0xbd714c,[[.105,1.702,.074],[.113,1.689,.024],[.093,1.65,.061],
      [.056,1.614,.113],[.079,1.669,.125],[.094,1.682,.112]]);
    side('眉弓',0x9f5739,[[.011,1.742,.149],[.092,1.752,.105],[.097,1.726,.101],
      [.052,1.705,.14],[.019,1.718,.155]]);
    side('剑眉',coal,[[.01,1.726,.16],[.099,1.753,.111],[.026,1.746,.164],
      [.071,1.752,.14],[.089,1.741,.126],[.038,1.726,.143]]);
    side('眼',0x251923,[[.014,1.707,.154],[.089,1.726,.12],[.037,1.694,.153],
      [.061,1.705,.148],[.048,1.719,.155],[.045,1.707,.134]]);
    side('眼白',0xffdbab,[[.044,1.698,.153],[.077,1.718,.137],[.046,1.714,.158],[.05,1.707,.149]]);
    side('瞳',coal,[[.027,1.704,.159],[.047,1.7,.158],[.055,1.717,.156],[.036,1.716,.157],[.04,1.707,.149]]);
  }
  // The hairline climbs away from the brows. The gathered mass sweeps behind the ear into the red cord.
  b('head','发冠',shape(m,[[0,1.582,-.059,.053,.039],[0,1.676,-.057,.099,.086],
    [0,1.763,-.025,.122,.119],[.003,1.814,.014,.125,.133],
    [.008,1.858,.006,.102,.103],[0,1.894,-.054,.06,.056]],coal,10,false));
  b('head','束髻',shape(m,[[0,1.875,-.053,.048,.047],[-.009,1.917,-.072,.079,.068],
    [.004,1.962,-.071,.074,.063],[.015,1.991,-.062,.033,.031]],0x27242a,8));
  b('head','赤色束绳',binding(m,.069,.024,cinnabar,8).scale(1,1,.96).turn(4,-6,7).at(0,1.895,-.061));
  // Locks taper at the loose ends. Stagger the two temples, leaving the eye and cheek in the clear.
  for(const s of [-1,1]){
    b('head','鬓发'+s,shape(m,[[s*.119,1.703+s*.012,.067,0,0],[s*.114,1.769,.073,.026,.045],
      [s*.084,1.812,.1,.045,.051],[s*.046,1.852,.076,.053,.042],[.007,1.878,.015,0,0]],ink,6));
    b('head','垂鬓'+s,shape(m,[[s*.124,1.593+s*.024,.038,0,0],[s*.118,1.68,.058,.013,.019],
      [s*.112,1.748,.072,.021,.03],[s*.084,1.812,.095,0,0]],coal,4));
    // 额前短锁向两边分，耳后长锁挑出束发，再回到红绳根部。
    b('head','额发'+s,shape(m,[[s*.099,1.728+s*.018,.143,0,0],[s*.088,1.785,.148,.022,.018],
      [s*.044,1.831,.136,.031,.024],[.008,1.857,.094,0,0]],coal,4));
    b('head','散绺'+s,shape(m,[[s*.146,1.608+s*.027,-.16,0,0],[s*.134,1.692,-.115,.02,.026],
      [s*.111,1.76,-.069,.025,.06],[s*.098,1.83,-.042,.021,.072],[.012,1.891,-.067,0,0]],0x252331,4));
    b('head','鬓光'+s,shape(m,[[s*.16,1.698,-.109,0,0],[s*.131,1.777,-.037,.012,.029],
      [s*.088,1.831,.01,.033,.047],[.008,1.88,-.062,0,0]],0x45414a,4));
    for(let i=0;i<3;i++){
      const x=s*(.022+i*.042),z=-.149+i*i*.013;
      b('head','绾发'+s+i,shape(m,[[x*.93+s*.018,1.568+.026*i+s*.012,z+.033,0,0],
        [x*.82,1.694,z+.01,.024,.017],[x+s*.008,1.79,z+.004,.032,.023],
        [s*.008,1.899,-.078,0,0]],i===1?0x34343d:0x222833,i===1?4:3));
    }
  }
  headTies(m,b,false);
}

function travellerCoat(m:ModelBuilder,b:Bind){
  b('root','中衣',shape(m,[[0,.79,0,.247,.147],[0,.987,0,.196,.143],[0,1.102,0,.172,.137]],ink,8,false));
  b('spine','交领',shape(m,[[0,.996,0,.177,.13],[0,1.199,.009,.188,.137],
    [0,1.399,.012,.259,.167],[0,1.494,0,.216,.132],[0,1.55,0,.114,.089]],0x364049,8,false));
  b('spine','颈',shape(m,[[0,1.478,.016,.097,.097],[0,1.668,.016,.078,.078]],0xba7650,6,false));
  for(const s of [-1,1]){
    b('spine','前襟'+s,m.hull([[s*.067,1.554,.072],[s*.145,1.49,.124],[s*.106,1.407,.175],
      [-s*.125,1.082,.108],[-s*.019,1.188,.162],[-s*.01,1.329,.199+s*.011]],s<0?ink:0x635748));
    b('spine','披襟'+s,m.hull([[s*.107,1.582,-.043],[s*.196,1.496,.11],[s*.31,1.414,.11],
      [s*.343,1.19,.149],[s*.141,1.302,.163],[s*.247,1.387,.183]],0xc18b59));
    b('spine','领边'+s,m.limb([s*.101,1.562,.082],[0,1.443,.201],.029,hemp,{end:.018,sides:4}));
    b('spine','朱扣'+s,m.limb([0,1.443,.194],[s*.078,1.451,.183],.017,madder,{end:.009,sides:3}));
    b('spine','垂绳'+s,m.limb([0,1.443,.199],[s*.038,1.326+s*.026,.197],.009,cinnabar,{end:.014,sides:3}));
  }
  b('root','宽革带',binding(m,.209,.116,leather,10).scale(1,1,.77).at(0,1.035,0));
  for(const s of [-1,1]){
    b('root','腰绳'+s,binding(m,.217,.031,s>0?madder:cinnabar,10).scale(1,1,.78).turn(4,0,9*s).at(0,1.031,0));
    b('root','腰结'+s,knot(m,.051,madder).at(-.132,1.026,s*.13));
  }
  silk(m,b,'sash','长束带',[[-.13,1.024,-.134,.031],[-.205,.879,-.23,.032],
    [-.294,.739,-.33,.036],[-.333,.611,-.463,.02],[-.42,.552,-.588,.033],[-.475,.432,-.707,.003]],
    [madder,cinnabar,0xe23d23,madder,cinnabar]);
  silk(m,b,'sash','侧束带',[[-.137,1.016,-.128,.022],[-.142,.744,-.239,.026],
    [-.203,.626,-.374,.024],[-.17,.523,-.442,.012],[-.224,.33,-.51,.003]],[cinnabar,madder]);
  // Split on the centre line. Each leaf falls over its own thigh and folds back underneath.
  for(const s of [-1,1]){
    const hem=Array.from({length:10},(_,i):Vec3[]=>{
      const a=s>0?Math.PI*(1-i/9):-Math.PI*i/9;
      const at=(w:number,h:number,d:number,twist=0):Vec3=>[w*Math.sin(a+twist),h,d*Math.cos(a+twist)];
      const fold=.017*Math.sin(i*2.64+s),high=.085*Math.abs(Math.sin(a));
      const low=.546+high+.043*Math.sin(i*2.4+s)+.052*Math.cos(a-1.1);
      return [at(.185,.994,.139),at(.302+fold,.782,.19+fold,.025),
        at(.33+fold,low,.222+fold,.072)];
    });
    b(s>0?'thighL':'thighR','裙裾'+s,fittedLoft(m,hem,s>0?0x333b41:0x3a4042));
  }

  // The long side lifts clear of the sash. Carry each ridge from the neck through the shoulder to a
  // single cut edge, with the indigo lining turned under it. The folds widen unevenly as they fall.
  // 四片油布围成一件不对称的短氅。在肩胛处收褶，向下扭开，留出右臂的活动口。
  const folds=[0,.032,-.022,.011,.052,.019,-.023,.017,.055,.01,-.029,.012,.047,.022,-.022,.021,0];
  const panels=folds.map((fold,i)=>{
    const a=(i-8)*.19,s=Math.sin(a);
    const low=1.102-.081*s+.035*Math.sin(3*a+.3)-1.03*fold;
    const at=(w:number,h:number,d:number,twist=0):Vec3=>[w*Math.sin(a+twist),h,-d*Math.cos(a+twist)-.021];
    const shoulder=at(.326,1.463-.042*s*s,.207+fold*.35);
    const pleat=at(.36+fold*.55,1.332+.042*s,.268+fold,.035);
    const knee=at(.394+fold,low+.101,.298+fold,.087);
    const edge=at(.419+fold,low,.345+fold,.148);
    const lining=at(.415+fold,low-.059-.016*Math.sin(i*2.23),.34+fold,.165);
    return {back:[at(.155,1.538,.099),shoulder,pleat,knee,edge,at(.31,1.256+.031*s,.21,.052)],
      turn:[edge,lining,at(.36+fold,low-.019,.279+fold,.139)]};
  });
  const dye=[0x805039,0xb37a47,0xdba467,0x9c6039];
  for(let i=0;i<16;i++){
    const a=panels[i],z=panels[i+1];
    const exposed=folds[i+1]>folds[i];
    const tone=exposed?dye[Math.floor(i/4)]:(i<4?0x693f30:i<11?0xa26842:0x815034);
    b('mantle','油衣折'+i,fittedLoft(m,[a.back,z.back],tone));
    b('mantle','靛衬'+i,fittedLoft(m,[a.turn,z.turn],exposed?0x345266:0x192b39));
  }
  // 由同一道脊线分出浅色磨边，暗面留给内衬。肩到腰的折线在背光下仍分明。
  for(const i of [1,4,8,12,15]){
    const [,top,mid,low,edge]=panels[i].back;
    const ridge=(v:Vec3,w:number):Vec3[]=>[
      [v[0]+.004,v[1],v[2]-.005],[v[0]-w,v[1],v[2]-.002],[v[0],v[1],v[2]+.012]];
    b('mantle','褶脊'+i,fittedLoft(m,[ridge(top,.002),ridge(mid,.014),ridge(low,.025),ridge(edge,.004)],0xe8b675));
  }
  for(const s of [-1,1]){
    const arm=s===1?'armL':'armR';
    // 两道翻折领搭在披肩上，颈窝陷入深色里子。
    const cowl=(w:number,h:number,d:number):Vec3[]=>[
      [s*w,h+.039,d+.042],[s*(w+.015),h+.022,d-.012],[s*w,h-.038,d-.015],[s*(w-.014),h-.01,d+.03]];
    const hood=[cowl(.182,1.522,.044),cowl(.19,1.534,-.079),
      cowl(.117,1.483,-.197),cowl(.001,1.412,-.256)];
    b('spine','风帽'+s,fittedLoft(m,s<0?hood:hood.reverse(),0x844a34));
    b('spine','帽折'+s,m.hull([[s*.191,1.558,-.065],[s*.12,1.519,-.21],[0,1.414,-.27],
      [s*.118,1.486,-.216],[s*.143,1.493,-.178]],0xe0a464));
    const sleeve=(x:number,y:number,z:number,r:number,flare=0)=>Array.from({length:8},(_,i):Vec3=>{
      const a=i*Math.PI/4,fold=flare*Math.sin(3*a+.7),radius=r+.43*fold;
      return [s*x+radius*Math.sin(a),y+.29*s*radius*Math.sin(a)+fold,z+radius*Math.cos(a)];
    });
    const shoulder=sleeve(.315,1.425,.009,.123,.009);
    const bend=sleeve(.399,1.299,.043,.127,.023);
    const mouth=sleeve(.436,1.216,.053,.145,.048);
    const roll=sleeve(.442,1.187,.057,.141,.048);
    b(arm,'短袍袖',fittedLoft(m,[sleeve(.237,1.493,0,.072),shoulder,bend,mouth],0xb37e50));
    b(arm,'袖口',fittedLoft(m,[mouth,roll,sleeve(.428,1.236,.051,.077,.012)],0x45373a));
    for(const i of [0,3,5,7]){
      const [x,y,z]=mouth[i];
      b(arm,'袖褶'+i,m.hull([shoulder[i],bend[(i+1)%8],bend[i],
        [x+(x-s*.436)*.16,y-.014,z+(z-.053)*.16],mouth[(i+1)%8]],i%3?0xc99961:0x925234));
    }
  }
  for(let i=0;i<3;i++){
    const x=-.253-i*.064,y=1.488-.062*i,r=.147-i*.008;
    const ring=(u:number,radius:number):Vec3[]=> [-1.524,-1.016,0,1.016,1.524].map((v):Vec3=>{
      return [x-.68*u-.72*radius*Math.cos(v),y-.72*u+.68*radius*Math.cos(v),.019+radius*Math.sin(v)];
    });
    b('armR','铜甲叠片'+i,m.hull([...ring(-.058,r-.023),...ring(.074,r)],
      [0xc6814b,0xac6335,0x85432a][i]).material('metal'));
    const turn=ring(.073,r+.002),lip=ring(.086,r-.01),rim=ring(.053,r-.001);
    b('armR','甲沿'+i,fittedLoft(m,turn.map((v,j)=>[lip[j],v,rim[j]]),glint).material('metal'));
    for(const d of [-1,1]){
      // A shallow domed rivet, its base buried in the curved plate.
      const v=d*1.016;
      const rivet=m.loft([[0,0,0,.017,.017],[0,.011,0,0,0]],glint,{sides:4,steps:1,caps:false});
      b('armR','船钉'+i+d,rivet.material('metal').turn(v*180/Math.PI,0,46.6)
        .at(...ring(.042,r-.002)[2+d]));
    }
  }
}

function ferrymanHead(m:ModelBuilder,b:Bind){
  b('head','芦颈',shape(m,[[0,1.49,0,.108,.108],[0,1.735,0,.074,.074]],rush,6,false));
  // 兜住下巴的两片老木弯向脸侧。眼缝绕过颧角，迎面和近身侧视都留一道暖光。
  b('head','面壳',shape(m,[[0,1.633,.087,.049,.067],[0,1.696,.052,.096,.119],
    [0,1.79,.021,.128,.146],[0,1.851,.018,.137,.142],[0,1.942,.005,.114,.13]],0x142126,12));
  for(const s of [-1,1]){
    const facet=(name:string,c:number,points:Vec3[])=>b('head','面'+name+s,
      m.hull(points.map(([x,y,z]):Vec3=>[s*x,y,z]),c));
    facet('颊',0x774027,[[.124,1.883,.019],[.145,1.825,.077],[.108,1.735,.111],
      [.039,1.65,.149],[.093,1.69,.043],[.134,1.78,-.029]]);
    facet('颧骨',0xd6a061,[[.139,1.804,.088],[.099,1.761,.147],[.019,1.701,.177],
      [.124,1.781,.115],[.092,1.748,.114]]);
    facet('下颌',reed,[[.099,1.75,.095],[.111,1.708,.047],[.018,1.63,.139],
      [0,1.648,.173],[.052,1.669,.153]]);
    facet('框',0x342422,[[.132,1.89,-.012],[.149,1.853,.081],[.083,1.81,.163],
      [.01,1.808,.189],[.108,1.886,.096],[.043,1.914,.14]]);
    facet('篾',straw,[[.146,1.858,.084],[.126,1.893,.013],[.084,1.833,.169],
      [.009,1.812,.196],[.031,1.841,.172],[.091,1.857,.119]]);
    facet('目缝',0xffad39,[[.016,1.787,.182],[.103,1.823,.142],[.032,1.772,.181],
      [.092,1.803,.16],[.059,1.794,.153]]).glow();
    facet('眼尾',0xffdc81,[[.131,1.834,.09],[.088,1.8,.161],[.088,1.817,.154],
      [.132,1.817,.098],[.1,1.811,.126]]).glow();
    b('head','芦刺'+s,m.hull([[s*.091,1.88,-.113],[s*.149,1.82,-.032],
      [s*.114,1.75,.029],[s*.155,1.578,-.124],[s*.068,1.776,-.119]],rush));
  }
  b('head','面梁',m.hull([[0,1.851,.175],[0,1.744,.214],[0,1.701,.174],
    [-.026,1.802,.164],[.026,1.802,.164]],0xa96536));

  // 远侧压低，迎脸的笠口向上挑。檐下回折到额头，留出一整道深影。
  const sides=24;
  const point=(i:number,r:number,y:number,wave=0):Vec3=>{
    const a=i*2*Math.PI/sides,c=Math.cos(a);
    const worn=.013*Math.sin(3*a+.6)+.008*Math.sin(7*a)+.046*c+.012*Math.cos(2*a);
    return [r*Math.sin(a),y+wave*worn,.91*r*c-.018];
  };
  const ring=(r:number,y:number,wave=0)=>Array.from({length:sides},(_,i)=>point(i,r,y,wave));
  const crown=ring(.039,2.132);
  const weft=ring(.266,1.98,.38),lip=ring(.29,1.972,.44),rim=ring(.441,1.886,1);
  // Roll the straw edge under the brim before the dark inner lining begins.
  const turn=ring(.417,1.86,1);
  b('head','漆箬',fittedLoft(m,[crown,weft],0x315556));
  b('head','箬帽纬圈',fittedLoft(m,[weft,lip],straw));
  b('head','帽沿',fittedLoft(m,[lip,rim],0x467071));
  b('head','草梢',fittedLoft(m,[rim,turn],0x986037));
  b('head','箬影',fittedLoft(m,[turn,ring(.095,1.936,.06)],coal));
  b('head','帽顶',m.taper(.037,.057,.078,reed,6).at(0,2.158,-.018));
  b('head','顶绳',binding(m,.055,.024,cinnabar,6).at(0,2.134,-.018));
  // Eight ridges keep their original angles. Each bends at the gold weft
  // and beds its flat underside in the hat, leaving the high edge in the light.
  for(let i=0;i<sides;i+=3){
    const stay=(r:number,y:number,w:number,k:number):Vec3[]=>[
      point(i-k,r,y-.002,w),point(i,r,y+.013,w),point(i+k,r,y-.002,w)];
    b('head','帽篾'+i,fittedLoft(m,[stay(.043,2.129,0,.29),stay(.274,1.98,.41,.16),
      stay(.44,1.887,1,.105)],i%6?0xcc9251:straw));
  }
  for(let i=0;i<sides;i+=2){
    const tear=.029+.014*Math.cos(i*3.6),a=(i+1)%sides,d=(i+2)%sides;
    b('head','箬缨'+i,m.hull([rim[i],rim[d],turn[a],point(i+.47,.451,1.891,1),
      point(i+.85,.451+tear,1.87-tear,1)],i%4?0xc38e56:0x88603f));
  }
  headTies(m,b,true);
}

function rushCoat(m:ModelBuilder,b:Bind){
  b('spine','雨衫',shape(m,[[0,.969,0,.156,.14],[0,1.215,0,.166,.151],
    [0,1.473,0,.23,.165],[0,1.573,0,.141,.115]],wetReed,6,false));
  b('root','蓑裙内衬',shape(m,[[0,.639,0,.206,.132],[0,.894,0,.209,.153],[0,1.087,0,.152,.14]],wetReed,6,false));
  b('root','绳结',binding(m,.182,.056,madder,8).scale(1,1,.88).at(0,1.047,0));
  for(const s of [-1,1]){
    // Only the lower wrap emerges beneath the wet rushes.
    b('spine','襻绳'+s,m.limb([s*.241,1.527,.146],[.061,1.401,.23],.024,madder,{sides:4}));
    b('spine','缠腰'+s,m.limb([s*.161,1.092,.051],[0,1.173,s>0?.173:.164],.017,rush,{sides:4}));
    b('spine','挂穗'+s,m.limb([.054,1.4,.213],[.066+.063*s,1.22+s*.041,.235],.011,cinnabar,{end:.024,sides:3}));
    silk(m,b,'sash','蓑带'+s,[[s*.114,1.041,-.119,.025],[s*.209,.906,-.143,.017],
      [s*.275,.674,-.221,.027],[s*.322,.554,-.261,.018],[s*.353,.47,-.31,.003]],[madder,cinnabar]);
  }
  b('spine','渔结',knot(m,.056,cinnabar).at(.06,1.405,.213));
  // Keep a split at the hips, with a shorter front and a low, rain-darkened back. The red ties
  // lie over the turned edges and the legs still read separately when one knee comes forward.
  for(const s of [-1,1]){
    const bone=s>0?'thighL':'thighR';
    const skirt=Array.from({length:13},(_,i)=>{
      const a=s>0?Math.PI*(1-i/12):-Math.PI*i/12;
      const c=Math.cos(a),fold=.013*Math.sin(2.46*i+s);
      const low=.546+.106*c+.041*Math.sin(i*2.24)+.06*Math.abs(Math.sin(a));
      const at=(r:number,h:number,d:number,k=0):Vec3=>[r*Math.sin(a+k),h,d*Math.cos(a+k)];
      return [at(.156,1.025,.137),at(.246+fold,.829,.182+fold),
        at(.294+fold,low,.223+fold,.042)];
    });
    b(bone,'蓑裙穗'+s,fittedLoft(m,skirt,reed));
    for(const i of [1,3,5,7,9,11]){
      const [,[x,y,z],tip]=skirt[i];
      const trail=Math.max(0,-Math.cos(i*Math.PI/12)*(s>0?-1:1));
      // Leave the knee clear and pull the long, soaked strands past the back hem.
      b(bone,'垂蓑束'+i,m.hull([skirt[i][0],skirt[i-1][1],skirt[i+1][1],
        [x*1.14,y-.021,z*1.14],[tip[0]*1.075,tip[1]-.035-.083*trail,tip[2]*1.09]],
        i%4===1?wetReed:straw));
    }
  }

  // Two overlapping shoulder cuts. Only the rear course takes the delayed motion of the mantle.
  // Vary the fall in broad groups, opening the front above the fisherman's knot.
  for(const back of [false,true]){
    const bone=back?'mantle':'spine';
    const rain=Array.from({length:21},(_,i)=>{
      const a=(back?Math.PI:0)+(10-i)*.17,s=Math.sin(a),c=Math.cos(a);
      const fold=.027*Math.sin(2.39*i+.3)+.013*Math.sin(4*a);
      const open=Math.max(0,c)**4;
      const h=1.198+.205*open+.06*Math.sin(3*a+.46)+.039*Math.sin(i*2.86);
      const at=(w:number,y:number,d:number):Vec3=>[w*s,y,d*c];
      const neck=at(.133,1.629+.011*c,.121);
      const shoulder=at(.35+fold,1.499+.04*c*c,.235+fold*.59);
      const edge=at(.462+fold,h,.327+fold-.117*open);
      const inner=at(.309,1.463+.036*c*c,.178);
      // The ochre cape already closes the span between neck and shoulder.
      return {drape:[shoulder,edge,inner],
        cape:[neck,at(.301+fold,1.566,.22+fold*.42),
          at(.449+fold,1.385+.099*open+.041*Math.sin(5*a)-fold,.298+fold*.74-.078*open),
          shoulder]};
    });
    b(bone,'蓑衣',fittedLoft(m,rain.map(p=>p.drape),wetReed));
    b(bone,'肩篾',fittedLoft(m,rain.map(p=>p.cape),back?reed:0xc7955c));
    // 以一宽一窄的整束缺口切开外轮廓，内层墨青在动作中露出。
    for(let i=1;i<20;i+=2){
      const [[x,y,z],edge]=rain[i].drape;
      const tip=(length:number,flare:number):Vec3=>[edge[0]*flare,edge[1]-length,edge[2]*flare];
      const gap=!back&&Math.abs(i-10)<3;
      const end=tip(gap?.018:.063+.06*Math.sin(i*1.62),gap?1:1.116);
      if(back || i!==9)b(bone,'芦束'+i,m.hull([rain[i-1].cape[2],rain[i+1].cape[2],[x,y,z],
        [edge[0]*1.054,edge[1]+.045,edge[2]*1.054],end],i%4===1?straw:reed));
      b(bone,'篾折'+i,m.hull([rain[i-1].cape[1],rain[i+1].cape[1],rain[i].cape[2],
        [x*1.087,y+.025,z*1.09]],i%4===1?0xf4d497:0xb68143));
    }
  }
}

function travellerProp(m:ModelBuilder,bind:Bind){
  // The rig samples the far end in wrist space. Keep this line exact through every pose.
  const p=(t:number,x=0,n=0):Vec3=>[-.55+x,1.12+.27*t+n*.966,.22+1.01*t-.258*n];
  const hold=(name:string,piece:ModelPiece)=>bind('handR',name,piece).held();
  const section=(t:number,w:number,h:number):Vec3[]=>[p(t,-w),p(t,w),p(t,0,h),p(t,0,-h)];
  hold('乌木柄芯',m.limb(p(-.21),p(.116),.024,0x382623,{sides:7}));
  for(const [i,t] of [-.176,-.137,.073].entries()){
    hold('缠绳'+i,m.limb(p(t),p(t+.02),.028,i===1?madder:hemp,{sides:6}));
  }
  hold('青铜剑首',m.limb(p(-.222),p(-.18),.046,brass,{end:.033,sides:7}).material('metal'));
  hold('剑穗结',m.ball(.024,cinnabar,0).at(...p(-.224,0,-.023)));
  for(const s of [-1,1]){
    hold('剑穗'+s,m.hull([p(-.226,0,-.024),p(-.218,0,-.041),p(-.267,s*.032,-.137),
      p(-.265,s*.007,-.146),p(-.241,.007,-.081)],s<0?cinnabar:madder));
    hold('船钉'+s,m.hull([p(.083,0,-.024),p(.127,0,-.023),p(.106,0,.032),
      p(.14,s*.117),p(.164,s*.112,.017),p(.148,s*.115,-.013)],glint).material('metal'));
  }
  hold('吞口',m.hull([...section(.089,.073,.029),...section(.18,.041,.022)],brass).material('metal'));
  hold('寒铁',m.hull([...section(.168,.041,.019),...section(.804,.028,.012),p(1)],0xc2d8db).material('metal'));
  hold('霜线',m.hull([p(.18,-.043),p(.18,-.025,.01),p(.18,-.025,-.01),p(.82,-.029),p(1)],
    0xf5fbf1).material('gem'));
  hold('刻纹',m.hull([...section(.176,.012,.02),...section(.493,.006,.017)],0x506673).material('metal'));
}

function ferrymanProp(m:ModelBuilder,bind:Bind){
    const [gx,gy,gz]=polePivots.handR;
    const blade=(t:number,cross=0,thick=0):Vec3=>[gx+.45*cross+thick,gy+t*.18+cross,gz+t];
    const shaftArch=(t:number):Vec3=>{
      const arch=.016*Math.sin(((t+.82)/1.48)*Math.PI);
      return blade(t,arch*.7,-arch*.45);
    };
    bind('handR','桨尾圆头',m.ball(.054,0x5a473a,0).scale(1.28,.95,.88).at(...shaftArch(-.82))).held();
    bind('handR','桨尾铜帽',m.limb(shaftArch(-.81),shaftArch(-.75),.048,0xc48a54,{end:.044,sides:6}).material('metal')).held();
    bind('handR','后段曲木桨杆',m.limb(shaftArch(-.76),shaftArch(-.24),.042,0x4c3d33,{end:.045,sides:6})).held();
    bind('handR','中段曲木桨杆',m.limb(shaftArch(-.25),shaftArch(.26),.045,0x534237,{end:.044,sides:6})).held();
    bind('handR','前段曲木桨杆',m.limb(shaftArch(.25),blade(.67),.044,0x493a30,{end:.041,sides:6})).held();
    bind('handR','握把熟麻绳',m.limb(shaftArch(-.07),shaftArch(.11),.049,0x9d835d,{sides:6})).held();
    for(const [idx,t] of [-.10,.50,.61].entries()){
      const p0=t<.3?shaftArch(t):blade(t),p1=t<.3?shaftArch(t+.048):blade(t+.048);
      bind('handR','桨杆铜箍'+idx,m.limb(p0,p1,.058,0xd69c63,{sides:4}).material('metal')).held();
    }
    const charmRoot=blade(.525,-.052,-.012);
    bind('handR','挂饰铜扣',m.ball(.021,0xd89e66,0).at(...charmRoot).material('metal')).held();
    bind('handR','主冰凌挂坠',m.limb(charmRoot,[charmRoot[0]-.012,charmRoot[1]-.148,charmRoot[2]+.016],.020,0xc6f3fc,{end:.004,sides:6}).material('gem')).held();
    bind('handR','副冰凌挂坠',m.limb(charmRoot,[charmRoot[0]+.018,charmRoot[1]-.104,charmRoot[2]-.014],.015,0x8fd9ec,{end:.004,sides:6}).material('gem')).held();
    bind('handR','分水桨脊',m.limb(blade(.64),blade(1.19,.014),.039,0x5a473b,{end:.015,sides:5})).held();
    const wingSec=(t:number,up:number,down:number,halfThick:number):Vec3[]=>[
      blade(t,up,0),blade(t,down,0),
      blade(t,(up+down)*.52,halfThick),blade(t,(up+down)*.52,-halfThick)
    ];
    bind('handR','弧面桨叶后段',m.hull([
      ...wingSec(.63,.038,-.036,.028),
      ...wingSec(.84,.108,-.082,.024),
      ...wingSec(1.08,.148,-.104,.020)
    ],0x92623e)).held();
    bind('handR','弧面桨叶前锋',m.hull([
      ...wingSec(1.06,.148,-.104,.020),
      ...wingSec(1.31,.128,-.086,.014),
      blade(1.475,.082,0),blade(1.48,.0036,0),blade(1.45,.012,.009),blade(1.45,.012,-.009),blade(1.41,-.055,0)
    ],0x745039)).held();
    for(const d of [-1,1]){
      for(const s of [-1,1]){
        bind('handR','杉木层理'+s+d,m.hull([blade(.789,s*.024,d*.028),
          blade(1.073,s*.072,d*.023),blade(1.068,s*.064,d*.017),
          blade(1.293,s*.043,d*.016),blade(1.381,s*.039,d*.015)],s<0?0x502d22:0xd59b5c)).held();
      }
    }
    const upperEdge=[blade(.64,.038),blade(.84,.108),blade(1.08,.148),blade(1.31,.128),blade(1.48,.082),blade(1.41,-.055)];
    for(let i=1;i<upperEdge.length;i++){
      bind('handR','桨叶包铜刃'+i,m.limb(upperEdge[i-1],upperEdge[i],i===upperEdge.length-1?.016:.019,0xe4ae74,{end:.015,sides:4}).material('metal')).held();
    }
}

function figure(m:ModelBuilder,pole:boolean) {
  const b:Bind=(bone,name,piece)=>piece.name(bone+'/'+name);
  legs(m,b,pole);
  arms(m,b,pole);
  if(pole){
    ferrymanHead(m,b);
    rushCoat(m,b);
    ferrymanProp(m,b);
  }else{
    travellerHead(m,b);
    travellerCoat(m,b);
    travellerProp(m,b);
  }
  carving[pole?'pole':'hero']=m.partsOf();
}
export const heroModel=defineModel('hero',m=>figure(m,false),{budget:4000});
export const poleModel=defineModel('boss-pole',m=>figure(m,true),{budget:4200});

export {dockModel, postModel, hallModel, shoreModel} from './shoreline.ts';
