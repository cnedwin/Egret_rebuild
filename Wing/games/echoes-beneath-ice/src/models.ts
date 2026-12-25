import { defineModel, type ModelBuilder, type LoftSection, type ModelPiece, type Vec3 } from './kit/model3d.ts';
import { strands, type Cape, type Strand } from './strands.ts';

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

// A cut panel follows the same sweep as a loft, but leaves the last edge free.
// Omit the closing quad of each span so a torn hem never wraps back to the collar.
function panel(m:ModelBuilder,columns:Vec3[][],color:number){
  const piece=fittedLoft(m,columns,color);
  const part=piece.partsOf()[0];
  const quad=2*3*3,span=columns[0].length*quad;
  for(let end=part.points.length;end>0;end-=span)part.points.splice(end-quad,quad);
  part.sideLength=part.points.length;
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

// Loose silk and hair. strands.ts draws them as smooth bodies that wave; the model keeps light stand-ins of the same
// course, which the design sheet is laid on and Wing's check of the model looks at.
let worn:Strand[]=[],cape:Cape|undefined,standIns=new Set<string>();
type Fold=readonly [x:number,y:number,z:number,width:number];
/** How much wider the drawn silk is than the band that stands for it. */
const SILK_WIDTH=1.35;
function silk(m:ModelBuilder,b:Bind,bone:Pivot,name:string,folds:Fold[],colors:number[]){
  const edges=folds.map(([x,y,z,w],i):Vec3[]=>{
    const dx=bone==='ribbon'?-.25*w:w,dy=bone==='ribbon'?w:.2*w,dz=w*(.66*Math.sin(i*1.52)-.36);
    return [[x-dx,y-dy,z-dz],[x+dx,y+dy,z+dz],[x,y,z-.003-.36*w]];
  });
  standIns.add(b(bone,name,fittedLoft(m,edges,colors[1])).partsOf()[0].name);
  const [from,to]=folds,run:Vec3=[to[0]-from[0],to[1]-from[1],to[2]-from[2]];
  const across:Vec3=bone==='ribbon'?[-.25,1,-.36]:[1,.2,-.36];
  worn.push({kind:'silk',bone,loose:1,colors,path:folds.map(([x,y,z]):Vec3=>[x,y,z]),
    width:folds.map(([,,,w],i)=>SILK_WIDTH*(i===folds.length-1?folds[i-1][3]*.8:w)),
    facing:[run[1]*across[2]-run[2]*across[1],run[2]*across[0]-run[0]*across[2],run[0]*across[1]-run[1]*across[0]]});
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
  combHair();
  headTies(m,b,false);
}

// The combed hair: locks lie over the cap from the red cord to the nape, sweep back from the brow and wind up into the
// knot. Only the wisps at the temples and the tips at the nape hang free.
function combHair(){
  for(const label of ['束髻','鬓发-1','鬓发1','垂鬓-1','垂鬓1','额发-1','额发1','散绺-1','散绺1','鬓光-1','鬓光1',
    '绾发-10','绾发-11','绾发-12','绾发10','绾发11','绾发12'])standIns.add('head/'+label);
  const lock=(path:Vec3[],width:number[],color:number,facing:Vec3,loose=0)=>
    worn.push({kind:'hair',bone:'head',path,width,colors:[0x090c10,color,color,0x232a34],facing,loose});
  // The skull as rings: height, middle and half-widths. A lock follows them at its own angle, 0 straight behind.
  const skull:[y:number,z:number,x:number,depth:number][]=[[1.886,-.052,.055,.05],[1.856,.004,.108,.112],[1.79,-.004,.13,.135],[1.708,-.04,.12,.112]];
  for(let i=0;i<11;i++){
    const angle=(i-5)*21*Math.PI/180,side=Math.abs(i-5)/5,even=i%2;
    const at=(r:number,y:number,z:number,x:number,d:number):Vec3=>[Math.sin(angle)*x*r,y,z-Math.cos(angle)*d*r];
    const tip=1.592+.05*side+.026*even;
    lock([...skull.map(([y,z,x,d],n)=>at(1.0+.045*even+.02*n,y,z,x,d)),at(1.12,tip+.048,-.052,.112,.1),at(1.2+.1*even,tip,-.056,.116,.108)],
      [.02,.036,.043,.04,.025,0],[0x0e1319,0x171e27,0x121920][i%3],[Math.sin(angle),.35,-Math.cos(angle)],i===5||!even?.24:0);
  }
  for(const s of [-1,1]){
    // From the brow over the crown to the cord; the first lock covers the temple and tucks behind the ear.
    lock([[s*.03,1.895,-.05],[s*.071,1.884,.015],[s*.112,1.842,.068],[s*.131,1.785,.07],[s*.133,1.722,.022],[s*.124,1.664,-.03]],[.018,.036,.043,.037,.027,0],0x161d26,[s*.6,1,.3]);
    lock([[s*.014,1.9,-.045],[s*.036,1.893,.035],[s*.062,1.862,.108],[s*.09,1.814,.137],[s*.117,1.76,.108],[s*.128,1.712,.066]],[.016,.034,.036,.03,.022,0],0x10161c,[s*.2,1,.3]);
    lock([[s*.004,1.902,-.04],[s*.012,1.9,.04],[s*.026,1.873,.115],[s*.055,1.833,.15],[s*.088,1.79,.146],[s*.108,1.746,.122]],[.014,.028,.029,.022,.015,0],0x1a222c,[0,1,.35]);
    // One wisp falls before each ear, longer on the left.
    lock([[s*.066,1.853,.123],[s*.106,1.811,.139],[s*.128,1.74,.118],[s*.127,1.665,.098],[s*.139,1.594-s*.02,.108],[s*.133,1.535-s*.035,.118]],[.008,.012,.012,.01,.007,0],0x10161c,[s,.2,.6],.42);
  }
  for(let i=0;i<7;i++){
    const at=(turn:number,r:number,y:number,x=0):Vec3=>{const a=i*2*Math.PI/7+turn;return [x+Math.sin(a)*r,y,-.067+Math.cos(a)*r];};
    lock([at(0,.046,1.896),at(.2,.066,1.92),at(.55,.064,1.952,.004),at(1,.036,1.978,.008),at(1.7,.005,1.987,.01)],[.024,.032,.031,.023,.01],i%2?0x171e27:0x0f151b,[Math.sin(i*2*Math.PI/7),.25,Math.cos(i*2*Math.PI/7)]);
  }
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
  // The belt cinches the coat above the split skirt. Both wraps feed into
  // the same off-centre knot as the flying ends, even as the hips turn.
  b('root','宽革带',binding(m,.211,.104,leather,10).scale(1,1,.77).at(0,1.028,0));
  for(const s of [-1,1]){
    const wrap=(edge:number)=>Array.from({length:12},(_,i):Vec3=>{
      const a=i*Math.PI/6,fold=.01*Math.sin(a*2+.4*s);
      const y=1.03+.032*s*Math.sin(a+.8)+.012*Math.cos(a-.4);
      return [(.226+fold)*Math.sin(a),y+edge*.022,(.172+fold)*Math.cos(a)];
    });
    b('root','腰绳'+s,fittedLoft(m,[wrap(1),wrap(-1)],s>0?madder:cinnabar));
  }
  b('root','腰结',knot(m,.062,madder).scale(1.2,1,.87).at(-.146,1.026,-.131));
  b('sash','结耳',knot(m,.047,0xda4327).scale(1.64,.75,.94).turn(-11,22,36).at(-.17,1.019,-.159));
  b('sash','束带环',binding(m,.045,.028,brass,6).scale(1,.96,.72).turn(27,18,-35).at(-.177,.984,-.176));
  silk(m,b,'sash','结绳',[[-.163,1.032,-.146,.018],[-.206,1.051,-.088,.021],
    [-.222,1.042,-.037,.012],[-.213,1.012,.002,.008]],[madder,cinnabar]);
  silk(m,b,'sash','长束带',[[-.138,1.012,-.141,.041],[-.205,.879,-.23,.038],
    [-.294,.739,-.33,.036],[-.333,.611,-.463,.02],[-.42,.552,-.588,.033],[-.475,.432,-.707,.003]],
    [madder,cinnabar,0xe23d23,madder,cinnabar]);
  silk(m,b,'sash','侧束带',[[-.137,1.016,-.128,.022],[-.142,.744,-.239,.026],
    [-.203,.626,-.374,.024],[-.17,.523,-.442,.012],[-.224,.33,-.51,.003]],[cinnabar,madder]);
  for(const s of [-1,1]){
    const hem=Array.from({length:13},(_,i):Vec3[]=>{
      const a=(s>0?Math.PI:0)-Math.PI*i/12;
      const at=(w:number,h:number,d:number,twist=0):Vec3=>[w*Math.sin(a+twist),h,d*Math.cos(a+twist)];
      const fold=.023*Math.sin(i*2.64+s),high=.094*Math.abs(Math.sin(a));
      const low=.547+high+.038*Math.sin(i*2.4+s)+.069*Math.cos(a-.55);
      return [at(.198,.992,.147),at(.296+fold,.804,.196+fold,.072),
        at(.34+fold,low,.222+fold,.147)];
    });
    b(s>0?'thighL':'thighR','裙裾'+s,panel(m,hem,s>0?0x333b41:0x3a4042));
  }
  oilskin(m,b);
  sleeves(m,b);
}

function oilskin(m:ModelBuilder,b:Bind){
  // Four gathered widths share their seams. Open the sword side above the
  // waist knot and pull the longer folds diagonally across the opposite hip.
  const gather=[0,.021,-.016,.032,.018,-.024, .031,.052,.017,-.012,-.029,
    .024,.046,.006,-.021,.013, .027,-.011,.036,.02,0];
  const folds=gather.map((fold,i)=>{
    const a=(i-10)*.162,s=Math.sin(a),sweep=.12+.064*Math.sin(2*a);
    const low=1.083-.079*s+.036*Math.sin(3*a+.4)-.65*fold+.024*Math.cos(2.3*i);
    const at=(w:number,h:number,d:number,twist=0):Vec3=>[w*Math.sin(a+twist),h,-d*Math.cos(a+twist)-.021];
    const neck=at(.147,1.554-.021*s*s,.117);
    const shoulder=at(.328,1.486-.048*s*s,.211+fold*.36);
    const pleat=at(.358+fold*.55,1.351-.017*s,.274+fold,.044);
    const bend=at(.386+fold,low+.093,.313+fold,sweep*.7);
    const edge=at(.409+fold,low,.347+fold,sweep);
    const lining=at(.411+fold,low-.042-.028*Math.sin(i*2.23),.351+fold,sweep+.018);
    const inside=at(.317+fold,1.276-.036*s,.223+fold,.061);
    return {cloth:[neck,shoulder,pleat,bend,edge],turn:[edge,lining,inside]};
  });
  const ochre=[0x9d6342,0xc08a55,0xd19b61,0xa76a3e];
  const umber=[0x663f32,0x845032,0x945939,0x744735];
  for(let i=0;i<folds.length-1;i++){
    const a=folds[i],z=folds[i+1],exposed=gather[i+1]>gather[i];
    const tone=(exposed?ochre:umber)[Math.floor(i/5)];
    b('mantle','油衣折'+i,panel(m,[a.cloth,z.cloth],tone));
    b('mantle','靛衬'+i,panel(m,[a.turn,z.turn],exposed?0x365568:0x1b303e));
    standIns.add('mantle/油衣折'+i).add('mantle/靛衬'+i);
  }
  // strands.ts drapes the same pleats as one waving cloth, hem and lining included.
  cape={bone:'mantle',pleats:folds.map(f=>[...f.cloth,f.turn[1]]),
    colors:gather.slice(1).map((g,i)=>(g>gather[i]?ochre:umber)[Math.floor(i/5)]),hem:gather.slice(1).map((g,i)=>g>gather[i]?0x336a8c:0x1c4259)};
  // Worn ridges taper back into the cloth instead of outlining every seam.
  for(const i of [3,7,12,18]){
    const ridge=folds[i].cloth.slice(1);
    const raised=ridge.map(([x,y,z],j):Vec3=>{
      const [u,v,w]=folds[i-1].cloth[j+1];
      const t=[.06,.32,.27,.04][j],lift=j===1?.011:.006;
      return [x+(u-x)*t+lift*Math.sign(x),y+(v-y)*t,z+(w-z)*t-lift];
    });
    b('mantle','褶脊'+i,panel(m,[raised,ridge],i===3?0xb37c51:0xdeab70));
    standIns.add('mantle/褶脊'+i);
  }

  // The rolled hood bridges the moving back and the chest. Its lower edge
  // sits proud of the shoulder blades, casting a deep V over the pleats.
  const hood=Array.from({length:11},(_,i)=>{
    const a=(i-5)*.346,s=Math.sin(a),c=Math.cos(a),dip=1-Math.abs(s);
    const at=(w:number,h:number,d:number):Vec3=>[w*s,h-.012*s,-d*c-.036];
    const neck=at(.129,1.56,.106),roll=at(.182,1.574-.087*dip,.208);
    const seam=at(.202,1.529-.127*dip,.247),lip=at(.211,1.51-.137*dip,.259);
    return {outer:[neck,roll,seam],under:[seam,lip,at(.198,1.485-.116*dip,.206)]};
  });
  b('mantle','风帽',panel(m,hood.map(p=>p.outer),0x98603c));
  b('mantle','帽折',panel(m,hood.map(p=>p.under),0x55352e));
  for(const s of [-1,1]){
    const collar=(w:number,h:number,d:number):Vec3[]=>[
      [s*w,h+.037,d+.036],[s*(w+.021),h+.025,d-.017],
      [s*w,h-.032,d-.023],[s*(w-.022),h-.026,d+.026]];
    const fold=[collar(.096,1.494,.138),collar(.169,1.549,.043),
      collar(.166,1.548,-.092),collar(.083,1.496,-.194)];
    b('spine','翻领'+s,fittedLoft(m,s<0?fold:fold.reverse(),0xb27b4c));
  }
}

function sleeves(m:ModelBuilder,b:Bind){
  for(const s of [-1,1]){
    const arm=s===1?'armL':'armR';
    // Gather the sleeve under the raised shoulder and twist the folds towards
    // the trailing edge. Roll the cuff over the forearm along that same cut.
    const sleeve=(x:number,y:number,z:number,r:number,flare:number,twist:number)=>
      Array.from({length:10},(_,i):Vec3=>{
        const a=i*Math.PI/5+twist,fold=flare*Math.sin(4*a+.7+s);
        const radius=r+.53*fold;
        return [s*x+radius*Math.sin(a),y+.34*s*radius*Math.sin(a)+fold,z+radius*Math.cos(a)];
      });
    const root=sleeve(.213,1.479,0,.078,0,0);
    const shoulder=sleeve(.303,1.431,.003,.131,.008,.014*s);
    const bend=sleeve(.393,1.302,.041,.124,.022,.076*s);
    const mouth=sleeve(.43,1.224,.055,.142,.043,.138*s);
    const roll=sleeve(.445,1.186,.058,.138,.039,.164*s);
    b(arm,'短袍袖',fittedLoft(m,[root,shoulder,bend,mouth],0xb17a49));
    b(arm,'袖口',fittedLoft(m,[mouth,roll,sleeve(.428,1.236,.051,.071,.012,.164*s)],0x393239));
  }

  // Each copper plate cups the sleeve. Stagger the lower edges, turn the lip
  // under and seat the two rivets on the same arc as the hammered surface.
  for(let i=0;i<3;i++){
    const x=-.256-i*.066,y=1.482-i*.061,r=.153-i*.006;
    const angles=[1.71,1.13,.53,0,-.62,-1.15,-1.67];
    const plate=angles.map(v=>{
      const arch=Math.cos(v),fall=.038*arch+.011*Math.sin(v+i);
      const at=(u:number,radius:number):Vec3=>[x-.68*u-.72*radius*arch,
        y-.73*u+.68*radius*arch,.014+i*.013+radius*Math.sin(v)];
      const top=at(-.061,r-.034),bend=at(.002,r-.005),edge=at(.041+fall,r);
      const lip=at(.055+fall,r+.002),under=at(.062+fall,r-.021);
      return {shell:[top,bend,edge],rim:[edge,lip,under],stud:at(.021+fall,r-.001)};
    });
    b('armR','铜甲叠片'+i,panel(m,plate.map(v=>v.shell),[0xb97445,0x94502e,0x713d2e][i]).material('metal'));
    b('armR','甲沿'+i,panel(m,plate.map(v=>v.rim),i===1?brass:0xd2995a).material('metal'));
    for(const j of [1,5]){
      const rivet=m.loft([[0,0,0,.018,.018],[0,.013,0,0,0]],glint,{sides:4,steps:1,caps:false});
      b('armR','船钉'+i+j,rivet.material('metal').turn(angles[j]*180/Math.PI,0,46.6).at(...plate[j].stud));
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

  // The crown bends steeply at the binding, then flattens towards the brim.
  // Lift the brow clear of the eyes. The soaked back corner sags below the rest.
  const sides=24;
  const point=(i:number,r:number,y:number,wear:number):Vec3=>{
    const a=2*Math.PI*i/sides,s=Math.sin(a),c=Math.cos(a);
    const curl=.049*c+.013*s+.012+.016*Math.sin(3*a+.45)+.006*Math.sin(5*a-.6);
    const radius=r+wear*(.014*Math.cos(3*a-.6)+.009*Math.sin(7*a));
    return [radius*s+.012*wear,y+curl*wear,.93*radius*c-.018];
  };
  const ring=(r:number,h:number,wear:number)=>Array.from({length:sides},(_,i)=>point(i,r,h,wear));
  const tie=ring(.041,2.13,0),bend=ring(.116,2.046,.1),slope=ring(.247,1.966,.4);
  const flare=ring(.368,1.917,.76),rim=ring(.455,1.889,1);
  const torn=rim.map(([x,y,z],i):Vec3=>{
    const split=.022*Math.sin(i*2.31)+.013*Math.sin(i*1.24);
    return [x*(.993+split),y-.032-split*.77,z*(.993+split)];
  });
  b('head','漆箬',fittedLoft(m,[tie,bend,slope],0x284344));
  b('head','箬帽腰',fittedLoft(m,[slope,flare],0x354d4a));
  b('head','帽沿',fittedLoft(m,[flare,rim],0x4e5849));
  b('head','草梢',fittedLoft(m,[rim,torn],0x875e3b));
  b('head','箬影',fittedLoft(m,[torn,ring(.097,1.941,.06)],coal));
  b('head','帽顶',shape(m,[[0,2.124,-.018,.04,.04],[.006,2.16,-.019,.048,.039],
    [.015,2.196,-.027,.062,.053]],reed,5));
  b('head','顶绳',binding(m,.054,.029,madder,6).at(0,2.138,-.018));

  // Short, flattened splints lie along the weave. Some break at the bend,
  // others trail past the edge. The dark gaps interrupt the radial pattern.
  const ribs=[0,1,3,5,6,8,9,10,12,14,15,17,18,19,21,23];
  for(const [j,i] of ribs.entries()){
    const long=j%3===1,split=j%4===0;
    const width=.11+.04*Math.sin(2.3*j),drift=.08*Math.sin(i*1.27);
    const side=(k:number):Vec3[]=>[
      long?point(i+k*.26,.042,2.134,0):point(i+k*.19,.116,2.052,.1),
      point(i+drift+k*width,.247,1.972,.4),
      point(i+k*width,.368,1.923,.76),
      point(i+drift+k*width*(split?.43:1.26),split?.479:.453,split?1.843+k*.016:1.898,1)
    ];
    b('head','帽篾'+i,panel(m,[side(1),side(-1)],[0x91704a,0x615439,0xad8756,0x574d37,0x837152][j%5]));
  }
  for(const i of [2,7,13]){
    const loose=point(i+.35,.478,1.817+.014*Math.sin(i),1);
    b('head','箬缨'+i,m.hull([rim[i],torn[i],point(i+.39,.46,1.887,1),loose],i%2?reed:rush));
  }
  headTies(m,b,true);
}

type RushPath=(angle:number,relief:number,drop:number)=>[root:Vec3,bend:Vec3,tip:Vec3];
type RushCut={
  angle:number; width:number; fall:number; index:number;
  tone:number; light:number; split?:boolean;
};

// A bundle bends over the course below it, then separates into uneven ends.
// Raise individual fibres along the fold, keeping them on the same joint.
function rushBundle(m:ModelBuilder,b:Bind,bone:Pivot,name:string,path:RushPath,cut:RushCut){
  const {angle,width,fall,index,tone,light,split}=cut;
  const lean=.074*Math.cos(index*1.72);
  const edge=(t:number,rise:number,length:number):Vec3[]=>{
    const a=angle+t*width;
    const [root,bend]=path(a,rise,0);
    const tip=path(a+lean-t*width*.17,rise,length)[2];
    return [root,bend,tip];
  };
  const stalks=[edge(1,0,fall*.33),edge(.32,.023,fall),edge(-.2,.008,fall*.12)];
  if(split)stalks.push(edge(-.84,.015,fall*.77));
  b(bone,name+index,panel(m,stalks,tone));
  const line=[edge(.56,.022,fall*.66),edge(.32,.029,fall+.036)];
  b(bone,'苇丝'+index,panel(m,line,light));
  if(split){
    b(bone,'破丝'+index,panel(m,[edge(-.48,.017,fall*.52),edge(-.71,.021,fall+.014)],
      index%3===0?0x574431:wetReed));
  }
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
  // A dark, continuous underskirt remains visible between the heavier wet tails.
  // Cut the front high at the knees and let the two sides follow their own thighs.
  const reedTones=[0x926641,0x4e4536,0xb5804d,0x81573b,0x2c4646,0xa07849,0x504437];
  for(const s of [-1,1]){
    const bone=s>0?'thighL':'thighR';
    const start=s>0?Math.PI:0;
    const skirt:RushPath=(a,rise,drop)=>{
      const c=Math.cos(a),fold=.013*Math.sin(9*a+.4);
      const low=.591+.092*c+.034*Math.sin(5*a)+.049*Math.abs(Math.sin(a));
      const at=(r:number,h:number,d:number,k=0):Vec3=>[r*Math.sin(a+k),h,d*Math.cos(a+k)];
      return [at(.17,1.029,.142),at(.254+fold+rise,.829,.192+fold+rise,.049),
        at(.302+rise,low-drop,.225+rise,.096)];
    };
    const lining=Array.from({length:11},(_,i)=>skirt(start-i*Math.PI/10,0,0));
    b(bone,'蓑裙穗'+s,panel(m,lining,wetReed));
    for(let i=0;i<6;i++){
      const a=start-(i+.51)*Math.PI/6;
      const k=i+(s>0?0:6);
      const drop=.057+.041*Math.sin(4.27*k)+.073*Math.max(0,-Math.cos(a));
      rushBundle(m,b,bone,'垂蓑束',skirt,{
        angle:a,width:.244,fall:drop,index:k,tone:reedTones[k%7],light:k%3===1?rush:0xc49a65
      });
    }
  }

  // Both courses overlap the side seams. Only the rear course rides the mantle.
  // Sweep the upper rushes out over the shoulders and the lower ones down the back.
  for(const back of [false,true]){
    const bone=back?'mantle':'spine',centre=back?Math.PI:0;
    const layer=(upper:boolean):RushPath=>(a,rise,drop)=>{
      const s=Math.sin(a),c=Math.cos(a),open=Math.max(0,c)**4;
      const fold=.012*Math.sin(11*a)+.017*Math.sin(4*a+.4);
      const height=1.227+.216*open+.047*Math.sin(3*a+.34)+.043*c;
      const at=(w:number,y:number,d:number):Vec3=>[w*s,y,d*c];
      const neck=at(.129,1.648+.012*c,.116);
      const shoulder=at(.327+fold+rise,1.549+.028*c*c+rise,.243+fold+rise);
      if(upper)return [neck,shoulder,at(.463+fold+rise,1.434+.094*open+fold-drop,.344+rise-.105*open)];
      return [shoulder,at(.432+fold+rise,1.37+.116*open,.306+fold+rise-.089*open),
        at(.477+fold+rise,height-drop,.366+rise-.141*open)];
    };
    const cape=layer(true),fringe=layer(false);
    const lining=Array.from({length:17},(_,i)=>{
      const a=centre+1.69-i*.211;
      const [neck,shoulder]=cape(a,0,0);
      const [,bend,edge]=fringe(a,-.021,.021*Math.cos(i*2.42));
      return [neck,shoulder,bend,edge];
    });
    b(bone,'蓑衣',panel(m,lining,wetReed));
    const cuts=back?[1.67,1.28,1.01,.54,.12,-.24,-.69,-.98,-1.39,-1.67]:
      [1.68,1.39,.94,.61,.22,-.17,-.56,-1.01,-1.3,-1.68];
    for(let i=0;i<cuts.length-1;i++){
      const a=centre+(cuts[i]+cuts[i+1])*.5,width=(cuts[i]-cuts[i+1])*.61;
      const k=i+(back?9:0),open=Math.max(0,Math.cos(a))**4;
      const fall=(.113+.056*Math.sin(2.43*k+.7)+.033*Math.cos(4*a))*(1-.86*open);
      if(back||i!==4){
        // The broad splints take the sheet wash. Leave adjacent wet fibres in carved colour.
        const name=k%3===0?'肩篾下束':'芦束';
        rushBundle(m,b,bone,name,fringe,{
          angle:a,width,fall,index:k,tone:reedTones[k%7],light:k%4===0?0x755638:0xc39a62,split:true
        });
      }
      rushBundle(m,b,bone,'肩篾',cape,{
        angle:a+.041,width:width*1.17,fall:.068+.038*Math.cos(k*1.64),
        index:k+18,tone:reedTones[(k+3)%7],light:k%3?0xc99d62:0x735035
      });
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
  worn=[];cape=undefined;standIns=new Set();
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
  strands[pole?'pole':'hero']={list:worn,standIns,cape};
}
export const heroModel=defineModel('hero',m=>figure(m,false),{budget:4000});
export const poleModel=defineModel('boss-pole',m=>figure(m,true),{budget:4200});

export {dockModel, postModel, hallModel, shoreModel} from './shoreline.ts';
