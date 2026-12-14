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

// Fit a narrow strip to a changing wind line. The creased edge twists as each fold turns over.
type Fold=readonly [x:number,y:number,z:number,width:number];
function silk(m:ModelBuilder,b:Bind,bone:Pivot,name:string,folds:Fold[],colors:number[]){
  const edge=([x,y,z,w]:Fold,i:number):Vec3[]=>{
    const curl=Math.sin(i*1.52);
    const dx=bone==='ribbon'?-.25*w:w,dy=bone==='ribbon'?w:.2*w,dz=w*(.66*curl-.36);
    return [[x-dx,y-dy,z-dz],[x+dx,y+dy,z+dz],[x,y,z-.009-.18*w]];
  };
  let from=edge(folds[0],0);
  for(let i=1;i<folds.length;i++){
    const to=edge(folds[i],i);
    b(bone,name+i,m.hull([...from,...to],colors[(i-1)%colors.length]));
    from=to;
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
    if(pole){
      b(thigh,'芦芯',m.limb(pivots[thigh],pivots[shin],.046,reed,{end:.037,sides:6}));
      b(shin,'芦关节',m.ball(.063,rush,0).scale(1.05,1.12,1).at(...pivots[shin]));
      b(shin,'膝眼',m.limb([x,.47,.043],[x,.47,.11],.042,straw,{end:.03}));
      b(shin,'篾骨',m.limb([x,.46,.025],[s*.188,.088,-.033],.037,reed,{end:.024,sides:6}));
      b(shin,'行绳',m.prism(.043,.039,leather,6).at(s*.184,.145,-.026));
    }else{
      b(thigh,'灯笼裤',shape(m,[[x,.345,-.011,.079,.071],[x,.427,.007,.13,.124],
        [x,.52,.028,.15,.146],[s*.14,.78,0,.138,.132],[s*.127,.97,0,.133,.129]],0x303840));
      for(const d of [-1,1]){
        b(thigh,'斜褶'+d,m.hull([[x-s*.064,.384,.07*d],[x+s*.12,.462,.046*d],
          [x+s*.035,.565,.141*d],[x+s*.056,.79,.076*d],[x,.436,.148*d]],d<0?0x444646:ink));
      }
      b(shin,'裹腿',m.limb([x,.427,.014],[s*.186,.087,-.036],.07,leather,{end:.056,sides:7}));
      for(let i=0;i<3;i++){
        b(shin,'麻带'+i,m.prism(.063+i*.005,.029,i===2?madder:hemp,5)
          .scale(1,1,.99).turn(10,0,s*(i%2?-18:18)).at(s*(.182-i*.008),.16+i*.083,-.025+i*.014));
      }
    }
    b(shin,'踏冰靴',shape(m,[[s*.191,.011,.04,.074,.144],[s*.191,.061,.041,.077,.145],
      [s*.189,.103,-.008,.064,.085],[s*.188,.141,-.034,.053,.049]],pole?rush:0x483432,6).scale(pole?.81:1,pole?.84:1,pole?.85:1));
    b(shin,'靴底',m.prism(pole?.065:.077,.025,coal,6).scale(1,1,1.92).at(s*.191,.0125,.04));
  }
}

function arms(m:ModelBuilder,b:Bind,pole:boolean){
  const joints=pole?polePivots:pivots;
  for(const side of ['R','L'] as const){
    const s=side==='R'?-1:1,arm=`arm${side}` as const,elbow=`elbow${side}` as const,hand=`hand${side}` as const;
    const start=joints[arm], bend=joints[elbow], end=joints[hand];
    const towards=(k:number):Vec3=>[bend[0]+k*(end[0]-bend[0]),bend[1]+k*(end[1]-bend[1]),bend[2]+k*(end[2]-bend[2])];
    b(arm,'臂',m.limb(start,bend,pole?.041:.081,pole?reed:ink,{end:pole?.039:.072,sides:6}));
    b(elbow,'小臂',m.limb(towards(-.12),end,pole?.038:.069,pole?straw:leather,{end:.042,sides:7}));
    for(const [i,t] of [.03,.64,.82].entries()){
      const r=pole?(i?.047:.054):(.078-.009*i);
      b(elbow,'束腕'+i,m.limb(towards(t-.068),towards(t+.068),r,pole?rush:i===1?madder:hemp,{sides:5}));
    }
    b(hand,'掌',m.ball(.061,pole?reed:skin,0).scale(.89,.97,1.3).at(...end));
    const [x,y,z]=end;
    for(let i=0;i<3;i++){
      const k=i-1;
      b(hand,'指'+i,m.limb([x+.021*s,y-.014+k*.012,z+k*.033],[x-.023*s,y-.059+k*.012,z+k*.027+.018],
        .021,pole?straw:0xba795a,{end:.015,sides:3}));
    }
    b(hand,'拇指',m.limb([x-.019*s,y+.022,z-.026],[x-.047*s,y+.005,z+.044],.026,pole?reed:skin,{end:.017}));
  }
}

function travellerHead(m:ModelBuilder,b:Bind){
  b('head','脸',shape(m,[[0,1.607,.068,.046,.054],[0,1.644,.049,.082,.085],
    [0,1.712,.033,.105,.111],[0,1.792,.021,.106,.117],[0,1.848,.003,.081,.095]],skin,12));
  b('head','鼻梁',m.hull([[-.012,1.742,.138],[.012,1.742,.138],[0,1.685,.172],
    [-.019,1.676,.139],[.019,1.676,.139],[0,1.672,.159]],0xecbb88));
  b('head','唇',m.hull([[-.034,1.655,.134],[.031,1.654,.135],[0,1.646,.141],[0,1.658,.144]],0x7e463b));
  for(const s of [-1,1]){
    b('head','耳'+s,m.ball(.034,0xca9069,0).scale(.49,1.14,.75).at(s*.099,1.69,.02));
    b('head','剑眉'+s,m.hull([[s*.012,1.72,.15],[s*.081,1.74,.108],[s*.031,1.735,.146],
      [s*.066,1.74,.128],[s*.032,1.718,.137]],coal));
    b('head','眼'+s,m.hull([[s*.015,1.71,.145],[s*.075,1.721,.112],[s*.039,1.704,.141],
      [s*.041,1.717,.143],[s*.033,1.71,.137]],0x261e1a));
  }
  b('head','发冠',shape(m,[[0,1.58,-.058,.058,.035],[0,1.695,-.056,.106,.088],
    [0,1.79,-.019,.124,.126],[0,1.837,.022,.113,.127],[0,1.887,-.024,.074,.075]],coal,10));
  b('head','束髻',shape(m,[[0,1.869,-.046,.05,.044],[-.006,1.921,-.07,.077,.066],
    [.007,1.965,-.063,.065,.053],[.003,1.991,-.069,.026,.029]],0x25232a));
  b('head','赤色束绳',m.prism(.064,.024,cinnabar,8).scale(1,1,.93).turn(4,-6,7).at(0,1.894,-.061));
  for(const s of [-1,1]){
    b('head','鬓发'+s,m.hull([[.01*s,1.835,.133],[.055*s,1.859,.119],[.123*s,1.813,.036],
      [.147*s,1.764,.09],[.106*s,1.728,.099],[.073*s,1.792,.156]],ink));
    b('head','垂鬓'+s,m.hull([[.093*s,1.781,.073],[.123*s,1.766,.087],[.123*s,1.723,.092],
      [.085*s,1.727,.113],[s*.093,1.627+s*.016,.093]],coal));
    b('head','碎发'+s,m.hull([[.04*s,1.851,.094],[.064*s,1.813,.158],[.08*s,1.789,.144],
      [.042*s,1.797,.142],[.051*s,1.728+s*.023,.167]],coal));
    for(let i=0;i<3;i++){
      const x=s*(.028+i*.036);
      b('head','绾发'+s+i,m.hull([[0,1.915,-.07],[x,1.864,-.122],[x+s*.038,1.798,-.106],
        [x,1.715,-.127],[x-s*.033,1.782,-.15],[x-s*.017,1.612+.027*i,-.093]],i%2?ink:0x282733));
    }
  }
  headTies(m,b,false);
}

function travellerCoat(m:ModelBuilder,b:Bind){
  b('root','中衣',shape(m,[[0,.79,0,.247,.147],[0,.987,0,.196,.143],[0,1.102,0,.172,.137]],ink,10));
  b('spine','交领',shape(m,[[0,.996,0,.177,.13],[0,1.199,.009,.188,.137],
    [0,1.399,.012,.259,.167],[0,1.494,0,.216,.132],[0,1.55,0,.114,.089]],0x364049,10));
  b('spine','颈',m.taper(.097,.078,.19,0xba7650,8).at(0,1.573,.016));
  for(const s of [-1,1]){
    b('spine','前襟'+s,m.hull([[s*.067,1.554,.072],[s*.145,1.49,.124],[s*.106,1.407,.175],
      [-s*.125,1.082,.108],[-s*.019,1.188,.162],[-s*.01,1.329,.199+s*.011]],s<0?ink:0x635748));
    b('spine','披襟'+s,m.hull([[s*.107,1.582,-.043],[s*.196,1.496,.11],[s*.31,1.414,.11],
      [s*.343,1.19,.149],[s*.141,1.302,.163],[s*.247,1.387,.183]],0xc18b59));
    b('spine','领边'+s,m.limb([s*.101,1.562,.082],[0,1.443,.201],.029,hemp,{end:.018}));
    b('spine','朱扣'+s,m.limb([0,1.443,.194],[s*.078,1.451,.183],.017,madder,{end:.009}));
    b('spine','垂绳'+s,m.limb([0,1.443,.199],[s*.038,1.326+s*.026,.197],.009,cinnabar,{end:.014,sides:4}));
  }
  b('root','宽革带',m.prism(.209,.116,leather,10).scale(1,1,.77).at(0,1.035,0));
  for(const s of [-1,1]){
    b('root','腰绳'+s,m.prism(.219,.033,s>0?madder:cinnabar,8).scale(1,1,.78).turn(4,0,9*s).at(0,1.031,0));
    b('root','腰结'+s,m.ball(.051,madder,0).at(-.132,1.026,s*.13));
  }
  silk(m,b,'sash','长束带',[[-.13,1.024,-.134,.031],[-.205,.879,-.23,.032],
    [-.294,.739,-.33,.036],[-.333,.611,-.463,.02],[-.42,.552,-.588,.033],[-.475,.432,-.707,.003]],
    [madder,cinnabar,0xe23d23,madder,cinnabar]);
  silk(m,b,'sash','侧束带',[[-.137,1.016,-.128,.022],[-.142,.744,-.239,.026],
    [-.203,.626,-.374,.024],[-.17,.523,-.442,.012],[-.224,.33,-.51,.003]],[cinnabar,madder]);
  // The split tunic follows the advancing knee. Different hem lengths keep the back leg visible in profile.
  for(let i=0;i<14;i++){
    const a=(i+.5)*Math.PI/7,side=i<7?'L':'R',s=Math.sin(a),c=Math.cos(a);
    const at=(r:number,h:number,d=0):Vec3=>[r*Math.sin(a+d),h,.74*r*Math.cos(a+d)];
    const low=.586+.088*Math.sin(i*2.43)+.093*Math.abs(s);
    b(`thigh${side}`,'裙裾'+i,m.hull([at(.203,1.025,-.238),at(.203,1.025,.238),
      at(.328,low+.045,-.236),at(.33,low+.065,.239),at(.344,low),
      [s*.32,.811,c*.206]], [0x3b4447,ink,0x27323a,0x424443][i%4]));
  }

  // Broad, bias-cut panels read as cloth behind the traveller. A pale welt follows the curled indigo lining.
  const panels=9;
  for(let i=0;i<panels;i++){
    const a=(i-4)*.32;
    const height=(v:number)=>1.098+.11*Math.sin(v)+.036*Math.sin(4*v);
    const h=height(a);
    const at=(r:number,y:number,z:number,d=0):Vec3=>[r*Math.sin(a+d),y,-z*Math.cos(a+d)];
    const seam=(d:number,f:number):Vec3=>{
      const turn=height(a+d)+f;
      return at(.369-.12*f,turn,.317-.16*f,d);
    };
    const coat=[0x375765,0x486a73,0xb7875a,0xc89867,0xd2a471,0xbc8955,0xc79058,0x506b71,0x37565f];
    b('mantle','油衣折'+i,m.hull([at(.174,1.532,.134,-.197),at(.174,1.532,.134,.196),
      at(.342,1.431,.227,-.18),at(.341,1.43,.225,.174),seam(-.175,.024),seam(.175,.026),
      at(.383,h+.018,.344),at(.38,1.32,.299)],coat[i]));
    b('mantle','靛衬'+i,m.hull([seam(-.177,.112),seam(.177,.112),at(.397,h+.086,.349),
      seam(-.164,-.01),seam(.165,-.017),at(.381,h-.028,.34)],i%3?0x294f62:0x234152));
    b('mantle','浅滚边'+i,m.hull([seam(-.178,.104),seam(.177,.096),at(.393,h+.124,.349),
      at(.399,h+.097,.353)],0xe8c797));
  }
  for(const s of [-1,1]){
    const arm=s===1?'armL':'armR';
    b('spine','风帽'+s,m.hull([[0,1.386,-.239],[s*.214,1.524,-.094],[0,1.579,-.13],
      [s*.087,1.516,-.19],[0,1.46,-.19],[s*.168,1.575,-.038]],0x825336));
    b('spine','帽折'+s,m.limb([s*.188,1.547,-.079],[0,1.406,-.238],.024,hemp,{end:.012}));
    b(arm,'短袍袖',m.limb([s*.202,1.46,-.002],[s*.425,1.274,.039],.106,0x96653e,{end:.107,sides:8}));
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      const pt=(h:number,r:number,d=0):Vec3=>[s*(.276+.6*(1.46-h)+r*Math.sin(a+d)),h,.032+r*Math.cos(a+d)];
      b(arm,'袖口'+i,m.hull([pt(1.448,.09),pt(1.28,.106,-.65),pt(1.283,.102,.6),
        pt(1.325,.133),pt(1.196+.025*Math.cos(i*4),.108,.1)],i%2?0xbd8958:0xd7a368));
    }
  }
  for(let i=0;i<3;i++){
    const x=-.253-i*.064,y=1.488-.062*i,r=.147-i*.008;
    const ring=(u:number,radius:number):Vec3[]=> Array.from({length:7},(_,j)=>{
      const v=(j-3)*.508;
      return [x-.68*u-.72*radius*Math.cos(v),y-.72*u+.68*radius*Math.cos(v),.019+radius*Math.sin(v)];
    });
    b('armR','铜甲叠片'+i,m.hull([...ring(-.058,r-.023),...ring(.074,r)],
      [0xda9454,0xb36a36,0x955133][i]).material('metal'));
    for(const d of [-1,1]){
      b('armR','船钉'+i+d,m.ball(.016,glint,0).material('metal').at(...ring(.042,r+.003)[3+2*d]));
    }
  }
}

function ferrymanHead(m:ModelBuilder,b:Bind){
  b('head','芦颈',m.taper(.108,.074,.245,rush,7).at(0,1.613,0));
  b('head','面壳',shape(m,[[0,1.64,.077,.038,.059],[0,1.698,.042,.089,.11],
    [0,1.83,.021,.119,.145],[0,1.942,.005,.114,.13]],0x182426));
  for(const s of [-1,1]){
    b('head','面框'+s,m.hull([[s*.117,1.88,.043],[s*.139,1.836,.112],[s*.111,1.716,.089],
      [s*.091,1.762,.129],[0,1.63,.14],[s*.097,1.732,.048]],reed));
    b('head','面篾'+s,m.hull([[s*.128,1.857,.119],[s*.12,1.887,.059],[s*.032,1.863,.172],
      [0,1.826,.177],[s*.047,1.833,.148]],straw));
    b('head','目缝'+s,m.hull([[s*.013,1.794,.164],[s*.091,1.823,.132],
      [s*.031,1.781,.169],[s*.072,1.809,.153],[s*.043,1.81,.152]],0xffbd62).glow());
    b('head','芦刺'+s,m.hull([[s*.091,1.88,-.113],[s*.149,1.82,-.032],
      [s*.094,1.75,.029],[s*.088,1.617,-.079],[s*.068,1.776,-.119]],rush));
  }
  // A low cone and a dark underside keep the light above the mask. Broken tips catch the sky around the rim.
  b('head','漆箬',m.taper(.389,.031,.235,wetReed,16).scale(1,1,.90).at(0,2.0115,-.018));
  b('head','箬影',m.taper(.154,.388,.054,coal,16).scale(1,1,.9).at(0,1.87,-.018));
  b('head','帽顶',m.taper(.032,.059,.08,reed,7).at(0,2.157,-.018));
  b('head','顶绳',m.prism(.059,.023,cinnabar,8).at(0,2.134,-.018));
  for(let i=0;i<16;i++){
    const a=Math.PI*i/8;
    const at=(r:number,h:number,d=0):Vec3=>[r*Math.sin(a+d),h,.90*r*Math.cos(a+d)-.018];
    b('head','帽篾'+i,m.hull([at(.04,2.141),at(.054,2.12,-.14),at(.214,2.027),
      at(.406,1.89,.013),at(.391,1.874,-.044),at(.38,1.892,-.06)],i%3?reed:straw));
    b('head','草梢'+i,m.hull([at(.297,1.965,.15),at(.361,1.925,.015),at(.364,1.925,.43),
      at(.387,1.879,.23),at(.426,1.86+.029*Math.cos(i*8),.294)],i%2?rush:reed));
  }
  b('head','箬帽纬圈',m.taper(.27,.244,.014,straw,16).scale(1,1,.9).at(0,1.981,-.018));
  headTies(m,b,true);
}

function rushCoat(m:ModelBuilder,b:Bind){
  b('spine','雨衫',shape(m,[[0,.969,0,.144,.131],[0,1.215,0,.153,.14],
    [0,1.473,0,.23,.165],[0,1.573,0,.141,.115]],wetReed));
  b('root','蓑裙内衬',shape(m,[[0,.639,0,.206,.132],[0,.894,0,.209,.153],[0,1.087,0,.138,.137]],wetReed));
  b('root','绳结',m.prism(.182,.051,madder,9).scale(1,1,.88).at(0,1.047,0));
  for(const s of [-1,1]){
    b('spine','襻绳'+s,m.limb([s*.22,1.499,.117],[.061,1.397,.216],.02,madder,{sides:4}));
    for(const y of [1.139,1.254]){
      b('spine','麻绳'+s+y,m.limb([s*.164,y,.066],[-s*.107,y+.123,.165],.012,reed,{sides:4}));
    }
    b('spine','挂穗'+s,m.limb([.054,1.4,.213],[.066+.063*s,1.22+s*.041,.235],.011,cinnabar,{end:.024,sides:4}));
    silk(m,b,'sash','蓑带'+s,[[s*.114,1.041,-.119,.025],[s*.209,.906,-.143,.017],
      [s*.275,.674,-.221,.027],[s*.322,.554,-.261,.018],[s*.353,.47,-.31,.003]],[madder,cinnabar]);
  }
  b('spine','渔结',m.ball(.056,cinnabar,0).at(.06,1.405,.213));
  // The back row swings from the scapula. Split the lower sheaves at the hips so each follows its own knee.
  const colors=[reed,rush,straw,0xc6935c,0x97643d];
  for(let i=0;i<24;i++){
    const a=(i+.5)*Math.PI/12;
    const at=(r:number,h:number,d=0):Vec3=>[r*Math.sin(a+d),h,.73*r*Math.cos(a+d)];
    const h=.541+.079*Math.sin(i*4.112)+.08*Math.abs(Math.sin(a))+.092*Math.cos(a);
    const bone=i<12?'thighL':'thighR';
    b(bone,'蓑裙穗'+i,m.hull([at(.169,1.055,-.15),at(.169,1.055,.18),at(.263,.788,-.15),
      at(.248,.711,.16),at(.29,h,.069),at(.276,h+.095,-.122)],i%3===1?wetReed:colors[i%5]));
    b(bone,'垂蓑束'+i,m.hull([at(.175,1.032),at(.263,.811,-.104),
      at(.275,.827,.133),at(.304,h+.138,.009)],colors[(i+2)%5]));
  }
  for(let i=0;i<24;i++){
    const a=(i+.5)*Math.PI/12,c=Math.cos(a),s=Math.sin(a);
    const pt=(w:number,y:number,d:number,t=0):Vec3=>[w*Math.sin(a+t),y,d*Math.cos(a+t)];
    const h=1.23+.131*Math.max(0,c)+.081*Math.sin(i*1.62);
    const bone=c<0?'mantle':'spine';
    b(bone,'蓑衣'+i,m.hull([pt(.134,1.673,.132,-.17),pt(.132,1.669,.131,.176),pt(.387,1.494,.231,-.151),
      pt(.389,1.496,.234,.163),pt(.472,h+.112,.299,.135),pt(.474,h,.339,-.034)],colors[i%5]));
    b(bone,'肩篾'+i,m.hull([pt(.147,1.665,.127),pt(.312,1.553,.216,-.122),
      pt(.314,1.566,.204,.148),pt(.509,h+.091,.312,.117)],i%3===0?wetReed:colors[(i+1)%5]));
    b(bone,'蓑梢'+i,m.hull([pt(.37,1.451,.219,.079),pt(.423,1.367,.28,-.01),
      pt(.427,1.372,.26,.113),pt(.49,h-.039*s,.354,.079)],i%2?rush:straw));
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
export const heroModel=defineModel('hero',m=>figure(m,false));
export const poleModel=defineModel('boss-pole',m=>figure(m,true));

export {dockModel, postModel, hallModel, shoreModel} from './shoreline.ts';
