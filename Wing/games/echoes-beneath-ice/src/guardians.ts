import { defineModel, type ModelBuilder, type ModelPiece, type Vec3 } from './kit/model3d.ts';
import { carving, pivots, polePivots, type Joint } from './models.ts';

type Skeleton=Record<Joint,Vec3>;
const bones=(values:Partial<Skeleton>):Skeleton=>({...pivots,...values});
export const skeletons:Record<string,Skeleton>={
 pole:polePivots,
 heron:bones({root:[0,.91,-.08],spine:[0,1.16,-.13],head:[0,1.94,.32],armR:[-.20,1.33,-.12],armL:[.20,1.33,-.12],elbowR:[-.34,1.15,-.31],elbowL:[.34,1.15,-.31],handR:[-.35,1.03,-.46],handL:[.35,1.03,-.46],thighR:[-.12,.99,-.10],thighL:[.12,.99,-.10],shinR:[-.15,.51,.07],shinL:[.15,.51,.07]}),
 // The lower drum body has its own leg, pincer and jaw anchors.
 winch:bones({root:[0,.43,0],spine:[0,.72,-.10],head:[0,.60,.20],armR:[-.40,.55,.10],armL:[.40,.55,.10],elbowR:[-.53,.43,.25],elbowL:[.53,.43,.25],handR:[-.35,.29,.34],handL:[.35,.29,.34],thighR:[-.30,.50,0],thighL:[.30,.50,0],shinR:[-.49,.39,0],shinL:[.49,.39,0]}),
 // The empty left hand reaches out to catch water. Keep the right grip on the ladle.
 cup:bones({head:[0,1.56,.09],armR:[-.40,1.38,0],armL:[.40,1.38,0],elbowR:[-.50,1.10,.07],elbowL:[.424,1.282,.249],handR:[-.56,.98,.25],handL:[.544,1.062,.442]}),
 eave:bones({head:[0,1.59,.02],armR:[-.40,1.46,0],armL:[.40,1.46,0],elbowR:[-.50,1.23,.08],elbowL:[.50,1.23,.08],handR:[-.61,1.09,.22],handL:[.61,1.09,.22]}),
 bell:bones({root:[0,.83,0],spine:[0,1.08,0],head:[0,1.68,.13],armR:[-.48,1.44,.02],armL:[.48,1.44,.02],elbowR:[-.64,1.19,.13],elbowL:[.64,1.19,.13],handR:[-.69,.99,.27],handL:[.69,.99,.27]})
};
type KeeperJoint = 'neck'|'bill'|'crest'|'tail'|'jawR'|'jawL'|'drum'|'foreR'|'foreL'|'hindR'|'hindL'
  |'knot'|'plume'|'pendantR'|'pendantL'|'tilesR'|'tilesL'|'bellYoke';
export type FigureJoint = Joint|KeeperJoint|'ribbon'|'mantle'|'sash';
type Hinge = {id:KeeperJoint;parent:Joint;at:Vec3};
export const hinges:Partial<Record<string,Hinge[]>>={
  heron:[
    {id:'neck',parent:'spine',at:[0,1.58,.29]},
    {id:'bill',parent:'head',at:[0,1.965,.415]},
    {id:'crest',parent:'head',at:[0,2.048,.33]},
    {id:'tail',parent:'root',at:[0,1.01,-.26]}
  ],
  winch:[
    {id:'jawR',parent:'handR',at:[-.41,.29,.42]},
    {id:'jawL',parent:'handL',at:[.41,.29,.42]},
    {id:'drum',parent:'spine',at:[0,.88,-.1]},
    {id:'foreR',parent:'root',at:[-.289,.42,.18]},
    {id:'foreL',parent:'root',at:[.289,.42,.18]},
    {id:'hindR',parent:'root',at:[-.289,.42,-.21]},
    {id:'hindL',parent:'root',at:[.289,.42,-.21]}
  ],
  cup:[
    {id:'knot',parent:'root',at:[0,.952,.209]},
    {id:'plume',parent:'head',at:[0,1.986,-.06]}
  ],
  eave:[
    {id:'pendantR',parent:'head',at:[-.267,1.895,.064]},
    {id:'pendantL',parent:'head',at:[.267,1.895,.064]},
    {id:'tilesR',parent:'spine',at:[-.21,1.384,0]},
    {id:'tilesL',parent:'spine',at:[.21,1.384,0]}
  ],
  bell:[
    {id:'bellYoke',parent:'spine',at:[0,1.43,-.10]},
    {id:'knot',parent:'root',at:[0,1.075,.237]}
  ]
};
type Bind=(joint:FigureJoint,label:string,piece:ModelPiece)=>ModelPiece;
const ivory=0xe2d8b9,teal=0x476c6b,guardianInk=0x29343c,guardianGold=0xcd9456,guardianWood=0x734b37,steel=0x768687;
const red=0xb43724, bronze=0x9e6f45, gold=0xf2c888, soot=0x18252c;
const sideNames=['R','L'] as const;

/** Camera target at the centre of the bell carried by the final keeper. */
export const backBellCenter:Vec3=[0,1.73,-.04];
/** 终殿钟架沿用完整钟壁和钟舌。负钟君另铸开窗的半面护钟。 */
export function hollowBell(m:ModelBuilder,x:number,y:number,z:number,s:number,tilt:number){
 const shell:ModelPiece[]=[];
 const point=(angle:number,r:number,h:number):Vec3=>[x+Math.sin(angle)*r*s,y+h*s,z+Math.cos(angle)*r*s];
 // 每片铜壁由内外两面围成；翻起的钟唇接在壁下，留出真正开口。
 for(let i=0;i<12;i++){
   const angles=[i*Math.PI/6,(i+1)*Math.PI/6];
   const band=(bottom:number,rb:number,top:number,rt:number,color:number)=>{
     const corners=angles.flatMap(a=>[point(a,rb,bottom),point(a,rb-.035,bottom),
       point(a,rt,top),point(a,rt-.035,top)]);
     shell.push(m.hull(corners,color).material('metal'));
   };
   band(-.40,.50,-.32,.46,0xae8258);
   band(-.32,.46,.32,.27,i%3===0?0x76634b:0x555954);
 }
 shell.push(m.prism(.27*s,.075*s,0x80694b,12).at(x,y+.35*s,z).material('metal'));
 shell.push(m.limb([x,y+.33*s,z],[x,y-.45*s,z],.043*s,0x6e4e3c),
   m.ball(.102*s,0xa3825d,1).at(x,y-.49*s,z).material('metal'));
 return m.group(...shell).turn(tilt,0,0);
}

/** Keep the hand, elbow, knee and heel on the original pose chains. */
function limbs(m:ModelBuilder,p:Skeleton,b:Bind){
  const porcelain=p===skeletons.cup,wide=p===skeletons.bell;
  const hide=porcelain?ivory:wide?guardianWood:steel;
  for(const side of sideNames){
    const d=side==='R'?-1:1,th=`thigh${side}` as const,sh=`shin${side}` as const;
    const arm=`arm${side}` as const,el=`elbow${side}` as const,hand=`hand${side}` as const;
    const boot=porcelain ? .087 : wide ? .091 : .067,x=d*(wide ? .183 : .191);
    b(sh,'足履',m.loft([[0,0,.04,boot,porcelain||wide ? .154 : .144],[0,.065,.042,boot*1.05,porcelain||wide ? .152 : .138],
      [0,.108,-.011,boot*.89,.096],[0,.163,-.031,boot*.78,.072]],guardianInk,{sides:8,steps:1})
      .ground().move(x,0,.045));
    b(sh,'足缘',m.prism(boot*1.04,.028,bronze,8).scale(1,1,(porcelain||wide ? .16 : .145)/boot).ground().move(x,0,.045));
    if(porcelain){
      b(th,'腿瓷',m.limb(p[th],p[sh],.114,ivory,{end:.074,sides:8}).material('gem'));
      b(sh,'膝枢',m.prism(.068,.189,bronze,8).turn(90,0,0).at(...p[sh]).material('metal'));
      b(sh,'胫瓷',m.loft([[d*.019,0,0,.046,.043],[d*.011,.116,0,.047,.061],
        [0,.235,.021,.075,.087],[0,.293,0,.048,.05]],ivory,{sides:8,steps:1}).at(d*.177,.29,0).material('gem'));
      b(sh,'踝环',m.prism(.058,.026,guardianGold,8).at(d*.179,.191,0).material('metal'));
    }else{
      const w=wide ? .151 : .085;
      b(th,'裤褶',m.loft([[d*.012,0,0,w*.72,w*1.08],[d*.026,.077,.025,w,w*1.26],[0,.29,0,w*.97,w],
        [0,.53,0,w*.81,w*.95]],guardianInk,{sides:8,steps:1}).at(d*(wide ? .17 : .16),.636,.013));
      b(sh,'裹腿',m.limb([x,.106,0],p[sh],boot*.69,guardianWood,{end:boot*.975,sides:7}));
      for(let i=0;i<(wide?3:1);i++)b(sh,'束带'+i,m.prism(boot*(.81+.084*i),.031,bronze,7)
        .turn(0,0,d*(i%2?12:-10)).at(x-d*(.009*i),.194+i*.061,i*.008));
    }
    // Span the clavicle to the pivot so the arm can swing clear of the shoulder plate.
    if(porcelain||wide){
      const from:Vec3=[d*(wide ? .266 : .181),wide?1.411:1.442,0];
      b('spine','肩枢'+side,m.limb(from,p[arm],wide ? .109 : .067,bronze,{end:wide ? .084 : .055,sides:5}).material('metal'));
    }
    const elbow=p[el];
    const palm=p[hand];
    const upper=m.limb([d*(wide ? .45 : porcelain ? .316 : .293),p[arm][1]+(porcelain ? .053 : -.03),0],
      elbow,wide ? .097 : .085,hide,{end:porcelain ? .06 : .084,sides:8});
    const lower=m.limb(elbow,palm,wide ? .088 : .074,hide,{end:porcelain ? .044 : wide ? .061 : .091,sides:8});
    b(arm,'上臂',porcelain?upper.material('gem'):upper);
    b(el,'腕骨',porcelain?lower.material('gem'):lower);
    if(porcelain||wide)b(el,'肘枢',m.prism(wide ? .095 : .057,.167,bronze,8).turn(90,0,0).at(...elbow).material('metal'));
    const cuff:Vec3=[palm[0]-d*.016,palm[1]+.037,palm[2]-.052];
    b(el,'腕环',m.prism(porcelain ? .066 : wide ? .088 : .094,.055,porcelain?red:guardianGold,8)
      .turn(-52,0,d*21).at(...cuff));
    const handTone=porcelain?ivory:wide?guardianWood:0xd7b99e;
    const [u,v,z]=palm;
    if(porcelain&&side==='L'){
      b(hand,'接水掌',m.limb(palm,[.579,1.002,.518],.06,ivory,{end:.053,sides:6}).material('gem'));
      for(const sign of [-1,1]){
        b(hand,'接水指'+sign,m.limb([.583+.023*sign,1,.508],[.615+.02*sign,.91,.609],
          .027,ivory,{end:.014,sides:5}).material('gem'));
      }
      continue;
    }
    b(hand,'掌',m.ball(porcelain ? .059 : .065,handTone,0).scale(.83,1.18,1.18).at(...palm));
    b(hand,'指节',m.hull([[u,v,z-.052],[u+d*.063,v,z+.043],[u-d*.026,v-.044,z+.057],
      [u+d*.033,v-.137,z+.082],[u+d*.067,v-.116,z+.025],[u+d*.014,v-.121,z-.017]],handTone));
    b(hand,'拇指',m.limb([u,v,z],[u-d*.057,v-.084,z+.043],.025,handTone,{end:.017}));
  }
}

/** Red ties catch against dark, ragged underlayers. The two loose ends move about a single knot. */
function tassel(m:ModelBuilder,b:Bind,y:number,z:number){
  b('knot','活结',m.ball(.067,red,0).scale(1.11,.85,.69).at(0,y,z));
  for(const d of [-1,1]){
    const x=d*.046;
    b('knot','绳尾'+d,m.hull([[0,y,z],[x,y,z-.024],[x*1.65,y-.24,z+.023],
      [.075*d,y-.503,z+.015],[x*.39,y-.59+d*.088,z+.023],[d*.019,y-.32,z-.017]],red));
  }
}

/** The ruler pivots under the sight line. The upper beak stays on the head's strike marker. */
function heron(m:ModelBuilder,p:Skeleton,b:Bind){
  b('root','尾腹',m.loft([[0,0,0,.10,.105],[0,.13,0,.19,.174],[0,.30,.033,.18,.15]],steel,
    {sides:10,steps:1}).at(0,.949,-.136));
  b('spine','水鸟胸廓',m.loft([[0,0,-.07,.126,.154],[0,.215,-.065,.202,.228],
    [0,.49,.01,.212,.257],[0,.64,.125,.13,.155]],teal,{sides:12,steps:1}).at(0,1.186,-.105));
  b('spine','颈根',m.loft([[0,0,0,.149,.132],[0,.142,.094,.101,.10],[0,.25,.158,.108,.10]],
    ivory,{sides:10,steps:1}).at(0,1.475,.135));
  b('neck','折颈上节',m.loft([[0,0,.215,.115,.097],[0,.104,.119,.076,.091],[0,.208,.069,.071,.081],
    [0,.321,.133,.082,.096],[0,.408,.254,.096,.124]],steel,{sides:10,steps:2}).at(0,1.76,.2));
  for(const [i,y,z,r,angle] of [[0,1.53,.209,.099,13],[1,1.646,.147,.091,-32],
    [2,1.768,.104,.078,1],[3,1.885,.147,.093,42]]){
    b(i?'neck':'spine','锁颈铜节'+i,m.prism(r,.028,bronze,10).turn(angle,0,0).at(0,y,z).material('metal'));
  }
  b('head','鹭首',m.loft([[0,0,.06,.067,.11],[0,.08,0,.102,.18],[0,.171,-.014,.09,.158],
    [0,.213,-.017,.052,.103]],guardianGold,{sides:10,steps:1}).at(0,2.012,.327).material('metal'));
  b('head','量水喙',m.hull([[-.063,1.995,.404],[.063,1.995,.404],[0,2.016,.405],
    [-.061,1.93,.405],[.061,1.931,.405],[0,1.893,1.329],[0,1.91,1.24]],guardianGold).material('metal'));
  b('head','尺喙中脊',m.limb([0,2.011,.462],[0,1.902,1.338],.019,gold,{end:.002,sides:4}).material('metal'));
  b('bill','下喙',m.hull([[-.057,1.925,.405],[.057,1.925,.405],[-.052,1.873,.404],
    [.052,1.873,.404],[0,1.749,1.216],[0,1.778,1.16]],bronze).material('metal'));
  for(const side of sideNames){
    const d=side==='R'?-1:1,th=`thigh${side}` as const,sh=`shin${side}` as const;
    for(let i=0;i<7;i++){
      const t=(i+1)*.109,x=d*.064*(1-t),y=2.006-.094*t,z=.402+.936*t;
      b('head','喙侧尺刻'+side+i,m.limb([x,y,z],[x,y-(1-t)*(i%3 ? .027 : .053),z],.006,soot,{sides:4}));
    }
    b('head','尺根铜铰',m.prism(.071,.05,bronze,10).turn(0,0,90).at(d*.092,2.008,.391).material('metal'));
    b('head','铰心',m.prism(.048,.022,guardianInk,9).turn(0,0,90).at(d*.122,2.008,.391));
    b('head','琥珀眼',m.ball(.024,0xffcb67,0).at(d*.139,2.008,.391).glow());
    b('crest','墨翎',m.hull([[d*.048,2.077,.371],[d*.082,2.025,.326],[d*.122,2.078,.206],
      [d*.136,2.019,.14],[d*.192,1.916,-.139],[d*.16,1.927,-.075]],guardianInk));
    b('crest','细引翎',m.hull([[d*.037,2.083,.36],[d*.093,2.035,.305],[d*.136,2.057,.131],
      [d*.135,2.036,.079],[d*.157,1.988,-.128]],bronze));
    if(d>0)b('crest','垂缨',m.limb([d*.108,2.036,.208],[d*.14,1.794,-.049],.012,bronze));
    if(d>0)b('crest','缨穗',m.taper(.031,.014,.127,guardianGold).at(d*.14,1.741,-.049));
    b('spine','胸前铜绊',m.limb([0,1.307,.205],[d*.173,1.39,.11],.044,bronze,{sides:6}).material('metal'));
    b('spine','垂朱绫',m.hull([[d*.053,1.314,.194],[d*.098,1.314,.17],[d*.112,1.023,.205],
      [d*.124,.891,.187],[d*.152,.914,.167],[d*.117,.949,.138]],red));
    b(th,'鹭腿上节',m.limb(p[th],p[sh],.055,bronze,{end:.027,sides:8}).material('metal'));
    b(sh,'鹭膝铜节',m.prism(.046,.077,guardianGold,9).turn(0,0,90).at(...p[sh]).material('metal'));
    const heel:Vec3=[d*.17,.073,-.049];
    b(sh,'细胫',m.limb(p[sh],heel,.028,bronze,{end:.023,sides:7}).material('metal'));
    b(sh,'足环',m.prism(.044,.05,gold,8).at(d*.168,.145,.009).material('metal'));
    for(let k=-1;k<=1;k++){
      const pos:Vec3=[d*.186+k*.149,.044,.38-Math.abs(k)*.123];
      b(sh,'趾节'+k,m.limb(heel,pos,.03,guardianGold,{end:.018,sides:6}));
      b(sh,'趾尖'+k,m.limb(pos,[pos[0]+k*.028,.005,pos[2]+.072],.021,guardianInk,{end:.001,sides:5}));
    }
    // Overlapping vanes change owners at both folds, so the long flight feathers can fan out.
    b(`arm${side}`,'折翼肩',m.ball(.198,teal,1).scale(.57,.91,1.25).at(d*.239,1.318,-.122));
    b(`arm${side}`,'翼根铆',m.prism(.068,.06,guardianGold,10).turn(90,0,0).at(d*.17,1.39,.114).material('metal'));
    for(let row=0;row<3;row++)for(let j=0;j<6;j++){
      const t=j/5,a=t*Math.PI*.85+.17;
      const x=.203+.111*Math.sin(a),z=-.109+.224*Math.cos(a);
      const y=1.449-row*.118-.048*Math.cos(a*2),length=.213+.131*row+.051*row*t;
      const point=(u:number,v:number,h:number):Vec3=>[d*(x+v*Math.sin(a)+u*Math.cos(a)),y-h,z+v*Math.cos(a)-u*Math.sin(a)];
      const vane=m.hull([point(-.046,0,0),point(.046,0,0),point(0,-.056,.11),
        point(-.083,.046,length*.44),point(.074,.046,length*.44),point(0,.081,length*.55),
        [d*(.248+.032*Math.sin(a)),y-length,z-.029]],row===0?steel:row===1?teal:guardianInk);
      b(row===0?`arm${side}`:row===1?`elbow${side}`:`hand${side}`,'水翎'+row+'-'+j,vane);
    }
  }
  for(let j=-2;j<=2;j++){
    b('tail','墨尾'+j,m.hull([[0,1.022,-.16],[.114,.967,-.161],[-.114,.967,-.161],
      [j*.038,.752,-.332],[j*.042,.766,-.044],[j*.027,.363+Math.abs(j)*.083,-.213]],guardianInk));
  }
}

/** The offset on the axle shows its rotation even when the sheet is unpainted. */
function winch(m:ModelBuilder,p:Skeleton,b:Bind){
  b('root','蟹甲腹',m.loft([[0,0,0,.189,.21],[0,.087,0,.326,.314],[0,.247,-.03,.39,.354],
    [0,.427,-.021,.366,.35],[0,.568,0,.249,.229]],guardianInk,{sides:12,steps:1}).at(0,.442,-.034));
  b('spine','锻铜背甲',m.loft([[0,0,0,.401,.384],[0,.11,0,.364,.351],[0,.203,0,.276,.257]],
    bronze,{sides:12,steps:1}).at(0,.56,-.02).material('metal'));
  for(let i=0;i<5;i++){
    const width=.193+.045*Math.sin(i*.78);
    b('root','盘腹缆绳'+i,m.prism(width,.071,0xc09764,10).scale(1,.99,.64).turn(0,0,i%2?8:-8).at(0,.27+.061*i,.239));
  }
  b('spine','绞盘底',m.box(.677,.104,.405,guardianWood,{bevel:.023}).at(0,.69,-.10));
  b('drum','主轴',m.limb([-.394,.88,-.10],[.394,.88,-.10],.031,bronze,{sides:8}).material('metal'));
  // Bevels between the coils leave narrow shadowed grooves around the entire spindle.
  for(let i=0;i<8;i++){
    b('drum','盘缆绳股'+i,m.lathe([[0,0],[.115,0],[.139,.012],[.139,.029],[.115,.041],[0,.041]],
      i%2?0xbf905f:0xcda371,8).turn(0,0,90).at(-.13125+i*.0375,.88,-.1));
  }
  for(const side of sideNames){
    const d=side==='R'?-1:1,arm=`arm${side}` as const,el=`elbow${side}` as const,hand=`hand${side}` as const;
    b('drum','轮缘'+side,m.prism(.193,.043,bronze,12).turn(0,0,90).at(d*.162,.88,-.1).material('metal'));
    b('drum','轮毂'+side,m.taper(.081,.134,.044,guardianWood,10).turn(0,0,90*d).at(d*.198,.88,-.1));
    b('drum','轴钉'+side,m.prism(.046,.052,guardianGold,8).turn(0,0,90).at(d*.372,.88,-.10).material('metal'));
    b('drum','偏心销'+side,m.prism(.023,.036,gold,6).turn(0,0,90).at(d*.224,.958,-.104).material('metal'));
    b('spine','轴架'+side,m.limb([d*.253,.637,-.1],[d*.253,.937,-.1],.056,bronze,{end:.042,sides:6}).material('metal'));
    b('spine','回钩'+side,m.extrude([[-.04,.0],[.04,.0],[.041,.115],[-.021,.191],[-.116,.212],
      [-.152,.189],[-.067,.162],[-.034,.098]],.054,bronze).turn(0,90,0).at(d*.253,.996,-.091).material('metal'));
    b('head','缆眼'+side,m.limb([d*.087,.54,.257],[d*.116,.655,.29],.036,guardianGold,{end:.024,sides:7}).material('metal'));
    b('head','牵绳灯'+side,m.ball(.025,0xffb75c,0).at(d*.117,.661,.291).glow());
    for(let j=0;j<3;j++){
      const front=j===0,mid=j===1;
      const hip=mid?p[`thigh${side}`]:hinges.winch!.find(h=>h.id===(front?'fore':'hind')+side)!.at;
      const knee:Vec3=[d*(mid ? .507 : .475),mid ? .391 : .327,front ? .209 : mid?0:-.236];
      const ankle:Vec3=[d*(mid ? .533 : .526),.062,knee[2]+(front ? .019 : mid?0:-.01)];
      const upper=front?`fore${side}` as const:mid?`thigh${side}` as const:`hind${side}` as const;
      const lower=mid?`shin${side}` as const:upper;
      b(upper,'缆脚梁',m.limb(hip,knee,.07,bronze,{end:.047,sides:7}).material('metal'));
      b(lower,'节轴',m.prism(.057,.126,guardianInk,7).turn(90,0,0).at(...knee));
      b(lower,'吃冰齿',m.limb(knee,ankle,.052,bronze,{end:.035,sides:6}).material('metal'));
      b(lower,'足箍',m.prism(.049,.032,guardianGold,7).at(ankle[0],.105,ankle[2]).material('metal'));
      for(const k of [-1,1]){
        b(lower,'落爪'+k,m.taper(.033,.033,.071,soot,5).scale(1,1,1.92).turn(0,0,11*k).ground().move(ankle[0]+.026*k,0,ankle[2]+.012));
      }
    }
    b(arm,'钳根',m.limb([d*.27,.541,.084],p[arm],.064,bronze,{end:.052,sides:7}).material('metal'));
    b(arm,'钳臂',m.limb(p[arm],p[el],.059,guardianWood,{end:.06,sides:8}));
    b(el,'铜关节',m.limb(p[el],p[hand],.079,guardianGold,{end:.064,sides:8}).material('metal'));
    b(hand,'钳掌',m.ball(.122,bronze,1).scale(.98,.91,1.19).at(...p[hand]).material('metal'));
    b(hand,'关钳铆',m.prism(.044,.208,guardianInk,9).turn(0,0,90).at(d*.353,.316,.411));
    // Each hooked plate ends in an opposed point. The moving half opens along the jaw track.
    for(const moving of [false,true]){
      const bone=moving?`jaw${side}` as const:hand;
      const s=moving?1:-1;
      const point=(u:number,v:number,w:number):Vec3=>[d*(.352+s*u),.303+s*v,w];
      b(bone,'钳壳',m.hull([point(0,.025,.352),point(.093,.021,.38),point(.122,.045,.466),
        point(.11,.068,.529),point(.037,.087,.583),point(-.041,.079,.532),
        point(-.031,-.011,.429),point(.017,.012,.557)],guardianGold).material('metal'));
      b(bone,'钩背',m.hull([point(.049,.087,.492),point(.115,.042,.518),point(-.052,.075,.514),
        point(.076,.092,.653),point(-.011,.099,.661),point(.082,.032,.58),
        point(.015,.032,.574)],bronze).material('metal'));
      const end:Vec3=moving?point(-.036,.001,.73):[d*.35,.37,.86];
      b(bone,'合钩',m.hull([point(.025,.098,.60),point(.081,.09,.637),point(-.01,.082,.659),
        point(.044,.064,.62),point(.031,.048,.716),end],guardianGold).material('metal'));
      for(let k=0;k<3;k++){
        const z=.52+k*.048;
        b(bone,'咬齿'+k,m.hull([point(.079,.06,z),point(0,.053,z),point(.042,.086,z+.039),
          point(.036,.018,z+.022)],gold));
      }
    }
  }
}

function cup(m:ModelBuilder,p:Skeleton,b:Bind){
  limbs(m,p,b);
  b('root','腹盏',m.lathe([[.123,0],[.198,.027],[.246,.087],[.267,.157],[.264,.178],[0,.178]],
    guardianInk,12).at(0,1.084,0).material('gem'));
  for(let i=0;i<3;i++){
    const radius=.249-.016*i,y=1.161+i*.099;
    b('spine','叠釉腹片'+i,m.lathe([[0,0],[radius,0],[radius*.98,.044],[radius*.804,.108],[radius*.56,.141],[0,.146]],
      ivory,12).scale(1,1,.94).at(0,y+.064,.018).material('gem'));
    b('spine','金缮釉口'+i,m.prism(radius+.018,.023,guardianGold,12).scale(1,1,.94).at(0,y,.018).material('metal'));
  }
  b('spine','瓷胸',m.taper(.172,.237,.148,guardianInk,12).scale(1,1,.79).at(0,1.5,0).material('gem'));
  for(const side of sideNames){
    const d=side==='R'?-1:1,arm=`arm${side}` as const;
    b(arm,'倒扣肩盏',m.lathe([[0,0],[.13,0],[.11,.064],[.073,.115],[0,.145]],soot,10)
      .scale(1,1,1.14).turn(0,0,-d*23).at(d*.277,1.501,0).material('gem'));
    b(arm,'描金肩缘',m.prism(.134,.024,guardianGold,10).scale(1,1,1.14).turn(0,0,-d*23).at(d*.277,1.449,0).material('metal'));
    b('head','耳瓷',m.ball(.043,ivory,0).scale(.65,1.37,.97).at(d*.122,1.811,.027).material('gem'));
    b('head','眉釉',m.limb([d*.014,1.884,.157],[d*.094,1.89,.121],.014,ivory,{end:.008,sides:4}));
    b('head','瓷髭',m.limb([d*.01,1.793,.179],[d*.082,1.735,.131],.023,ivory,{end:.008}));
  }
  b('root','束腰绳',m.prism(.237,.102,red,12).scale(1,1,.911).at(0,.971,0));
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,n=a+.473,pt=(t:number,r:number,y:number):Vec3=>[Math.sin(t)*r,y,Math.cos(t)*r*.742];
    const h=.634-.083*(i%3)/2+.045*Math.cos(a*2);
    b('root','破裙'+i,m.hull([pt(a,.203,.989),pt(n,.203,.989),pt(a,.298,.722),pt(n,.302,.74),
      pt((a+n)*.5,.331,h),pt(a,.321,h+.051),pt(n,.296,h+.034)],i%2?guardianWood:bronze));
  }
  tassel(m,b,.952,.209);
  b('spine','领盏',m.lathe([[0,0],[.122,0],[.174,.048],[.201,.142],[.183,.142],[.164,.081],[0,.058]],
    guardianInk,12).at(0,1.625,.017).material('gem'));
  b('spine','领缘',m.lathe([[0,0],[.168,.001],[.191,.072],[.205,.072],[.204,.062],[.185,.028],[.164,.014],[0,.014]],guardianGold,12).at(0,1.664,.017).material('metal'));
  b('head','瓷面',m.loft([[0,0,.025,.06,.064],[0,.082,.04,.104,.106],[0,.189,.018,.127,.131],
    [0,.255,0,.112,.124],[0,.305,0,.074,.081],[0,.318,0,.046,.069]],ivory,{sides:12,steps:1}).at(0,1.829,.034).material('gem'));
  b('head','鼻梁',m.hull([[0,1.875,.145],[-.031,1.81,.151],[.031,1.81,.151],[0,1.807,.191],[0,1.794,.151]],ivory));
  b('head','瓷须',m.loft([[0,0,.068,0,0],[0,.075,.041,.035,.034],[0,.147,0,.056,.041],
    [0,.18,0,.035,.03]],ivory,{sides:7,steps:1}).at(0,1.687,.161).material('gem'));
  b('head','束髻',m.ball(.063,guardianWood,0).scale(1,.83,1).at(0,1.995,-.023));
  for(let j=0;j<2;j++){
    b('plume','髻后红绳'+j,m.hull([[0,1.985,-.001],[.015,2.01,-.064],[.147,1.962,-.154],
      [.183,1.932,-.111],[.228+j*.047,1.842-j*.107,-.262],[.216+j*.013,1.887-j*.044,-.21]],red));
  }
  b('handR','长盏柄',m.limb([-.56,.94,.119],[-.56,1.25,.901],.036,guardianWood,{sides:8})).held();
  b('handR','柄头铜箍',m.limb([-.56,1.172,.688],[-.56,1.21,.8],.041,guardianGold,{sides:8}).material('metal')).held();
  b('handR','舀水瓢',m.lathe([[0,-.088],[.094,-.068],[.161,-.01],[.181,.073],[.155,.073],[.121,.005],[0,-.044]],
    teal,14).turn(-28,0,0).at(-.56,1.25,.91).material('gem')).held();
  const rim=(i:number,r:number):Vec3=>[-.56+r*Math.sin(i*Math.PI/7),1.317+r*.469*Math.cos(i*Math.PI/7),
    .874+r*.883*Math.cos(i*Math.PI/7)];
  for(let j=0;j<14;j++){
    b('handR','鎏金盏口'+j,m.limb(rim(j,.174),rim(j+1,.174),.012,gold,{sides:4}).material('metal')).held();
  }
}

function eave(m:ModelBuilder,p:Skeleton,b:Bind){
  limbs(m,p,b);
  b('root','百褶灰袍',m.loft([[0,0,-.016,.293,.221],[0,.155,-.009,.287,.211],
    [0,.603,0,.204,.153],[0,.998,0,.157,.148]],steel,{sides:12,steps:1}).at(0,.726,-.021));
  b('spine','木梁胸',m.taper(.176,.226,.397,guardianWood,10).scale(1,1,.75).at(0,1.325,0));
  b('spine','束腰',m.prism(.191,.084,soot,10).scale(1,1,.883).at(0,1.212,0));
  for(const d of [-1,1]){
    b('spine','斜襟'+d,m.limb([d*.131,1.585,0],[-d*.068,1.407,.141],.058,steel,{sides:5}));
    b('spine','垂绫'+d,m.hull([[d*.016,1.252,.164],[d*.045,1.225,.174],[d*.054,.874,.197],
      [d*.067,.532,.248],[d*.019,.394,.26],[d*.027,.692,.18]],red));
  }
  b('head','颈',m.prism(.07,.176,ivory,8).at(0,1.587,0));
  b('head','檐下垂发',m.taper(.103,.126,.423,soot,8).scale(1,1,.71).at(0,1.634,-.087));
  b('head','脊兽面',m.loft([[0,0,.079,.018,.025],[0,.048,.042,.061,.072],
    [0,.116,.014,.086,.101],[0,.194,0,.105,.106]],ivory,{sides:10,steps:1}).at(0,1.768,.051));
  b('head','帽圈',m.prism(.127,.104,guardianInk,10).scale(1,1,.83).at(0,1.872,0));
  // Two nested roofs. The crest rises at the corners, and each ridge follows the pitch of its roof.
  for(let tier=0;tier<2;tier++){
    const h=1.804+.088*tier,r=tier ? .321 : .271;
    const point=(i:number,t:number):Vec3=>{
      const angle=i*Math.PI/8,corner=Math.pow(Math.sin(angle*2),4);
      const radius=r*(.19+.81*t)*(1+.175*corner*t);
      return [Math.sin(angle)*radius,h+.137*(1-t)**2+(tier ? .119 : .054)*corner*t**5,Math.cos(angle)*radius*.801];
    };
    for(let j=0;j<16;j++){
      const [x,y,z]=point(j,1),[u,v,w]=point(j,.625);
      b('head','瓦帽'+tier+'-'+j,m.hull([point(j,0),point(j+1,0),point(j,.625),point(j+1,.625),
        [u,v-.026,w]],tier?guardianInk:guardianWood));
      b('head','檐角'+tier+'-'+j,m.hull([point(j,.625),point(j+1,.625),point(j,1),point(j+1,1),
        [u,v-.026,w],[x,y-.017,z]],tier?steel:guardianInk));
      if(tier&&j%2===0){
        b('head','瓦脊'+j,m.limb(point(j,0),point(j,.625),.012,bronze,{sides:4}));
        b('head','飞檐'+j,m.limb(point(j,.625),point(j,1),.012,bronze,{sides:4}));
      }
    }
  }
  b('head','帽脊芯',m.prism(.052,.113,guardianGold,8).at(0,2.012,0).material('metal'));
  b('head','宝顶',m.ball(.036,gold,0).at(0,2.095,0).material('metal'));
  for(const side of sideNames){
    const d=side==='R'?-1:1,hand=`hand${side}` as const;
    b('head','垂鬓',m.hull([[d*.105,1.873,-.028],[d*.065,1.856,.063],[d*.126,1.801,.029],
      [d*.132,1.511,.005],[d*.101,1.581,.089]],soot));
    b('head','长眉',m.limb([d*.015,1.786,.146],[d*.072,1.804,.118],.008,soot,{sides:4}));
    b(`pendant${side}`,'坠链',m.limb([d*.267,1.895,.064],[d*.267,1.774,.064],.009,bronze,{sides:5}));
    b(`pendant${side}`,'铜铃',m.taper(.024,.012,.083,guardianGold,7).at(d*.267,1.772,.064).material('metal'));
    // The front tiles step up toward the opening. The rigid shoulder fan moves with the upper arm.
    for(let tier=0;tier<5;tier++){
      const shoulder=tier===0,top=shoulder?1.635:1.438-.243*(tier-1);
      const start=shoulder ? .157 : .26+.016*tier,edge=shoulder ? .397 : .362+.012*tier;
      for(let j=0;j<6;j++){
        const a=j*.447+.456,n=a+.478;
        const pt=(t:number,s:number):Vec3=>{
          const r=start+(edge-start)*s;
          const h=top-s*(shoulder ? .247 +.049*Math.cos(t):.299+.112*Math.sin(t));
          return [d*Math.sin(t)*r,h,Math.cos(t)*r*(shoulder ? .586 : .668)];
        };
        const [x,y,z]=pt(n,1);
        b(shoulder?`arm${side}`:`tiles${side}`,'檐披'+tier+'-'+j,m.hull([pt(a,0),pt(n,0),
          pt(a,.66),pt(a,1),pt(n,1),[x*.91,y+.016,z*.91],pt((a+n)*.5,.824)],j%2?0x99533a:0xac5835));
      }
    }
    const [x,y,z]=p[hand];
    const end:Vec3=side==='R'?[x,y+.27,z+.8]:[x+.12,y+.12,z+.53];
    b(hand,'檐刃护格',m.prism(.083,.032,guardianGold,8).turn(74,0,0).at(x,y+.033,z+.081).material('metal')).held();
    b(hand,'短柄',m.limb([x,y-.046,z-.097],[x,y+.042,z+.137],.023,guardianWood,{sides:6})).held();
    b(hand,'檐刃',m.hull([[x-.018,y+.019,z+.107],[x+.018,y+.019,z+.107],[x,y+.101,z+.129],
      [x+d*.07,y+.074,z+.389],[x+d*.083,y+.148,z+.41],end],0xc0d8d8).material('metal')).held();
    b(hand,'檐刃背金',m.limb([x,y+.091,z+.128],end,.014,gold,{end:.003,sides:4}).material('metal')).held();
  }
}

function bell(m:ModelBuilder,p:Skeleton,b:Bind){
  limbs(m,p,b);
  b('root','沉木身',m.taper(.246,.219,.414,guardianWood,10).scale(1,1,.819).at(0,1.026,0));
  b('spine','负钟甲',m.loft([[0,0,0,.206,.173],[0,.213,0,.29,.222],
    [0,.34,0,.344,.231],[0,.459,0,.194,.154]],guardianWood,{sides:10,steps:1}).at(0,1.354,0));
  b('root','腰封',m.prism(.243,.107,guardianInk,10).scale(1,1,.825).at(0,1.128,0));
  b('root','吞口',m.box(.155,.105,.052,bronze,{bevel:.014}).at(0,1.144,.198).material('metal'));
  tassel(m,b,1.075,.237);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,n=a+.426,h=.628-.116*(i%3)/2;
    const pt=(t:number,r:number,y:number):Vec3=>[Math.sin(t)*r,y,Math.cos(t)*r*.789];
    b('root','长袍'+i,m.hull([pt(a,.196,1.121),pt(n,.196,1.121),pt(a,.284,.804),pt(n,.287,.781),
      pt(a,.337,h+.069),pt(n,.321,h+.074),pt((a+n)*.5,.361,h)],guardianInk));
  }
  // The open front of the bronze shell frames a separate carved face. The yoke rocks about its lower pins.
  b('head','沉木面',m.loft([[0,0,.063,.076,.059],[0,.102,0,.107,.106],
    [0,.233,.012,.105,.098],[0,.274,0,.072,.061]],guardianWood,{sides:8,steps:1}).at(0,1.66,.178));
  b('head','鼻梁',m.hull([[0,1.732,.257],[-.033,1.637,.262],[.033,1.637,.262],[0,1.622,.306],[0,1.613,.256]],bronze));
  const [x,y,z]=backBellCenter;
  const pt=(a:number,r:number,h:number):Vec3=>[x+Math.sin(a)*r,y+h,z+Math.cos(a)*r];
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,n=a+Math.PI/8;
    for(const [lo,hi,rb,rt] of [[-.283,-.225,.344,.333],[-.225,.032,.333,.256],[.032,.209,.256,.199],[.209,.271,.199,.159]]){
      if((i===0||i===15)&&lo<.032)continue;
      b('bellYoke','悬钟'+i+'-'+lo,m.hull([pt(a,rb,lo),pt(n,rb,lo),pt(a,rt,hi),pt(n,rt,hi),
        pt(a,rb-.023,lo),pt(n,rb-.023,lo),pt(a,rt-.023,hi),pt(n,rt-.023,hi)],
        lo<-.23?bronze:lo>.15?guardianGold:0x5e6961).material('metal'));
    }
  }
  b('bellYoke','钟冠',m.prism(.162,.033,guardianGold,12).at(x,y+.277,z).material('metal'));
  b('bellYoke','提梁',m.extrude([[-.143,0],[-.144,.115],[-.125,.137],[.126,.137],[.145,.115],[.145,0],
    [.079,0],[.08,.068],[.072,.077],[-.072,.077],[-.08,.068],[-.079,0]],.052,bronze).at(0,2.067,z).material('metal'));
  for(const side of sideNames){
    const d=side==='R'?-1:1,arm=`arm${side}` as const;
    b('head','怒眉',m.limb([d*.012,1.699,.28],[d*.092,1.721,.251],.019,guardianInk,{sides:4}));
    b('head','鎏金瞳',m.ball(.018,0xfcc872,0).scale(1.42,.621,1).at(d*.056,1.682,.275).glow());
    b('bellYoke','悬钟销',m.prism(.057,.092,bronze,9).turn(0,0,90).at(d*.322,1.534,z).material('metal'));
    b('spine','负钟背带',m.limb([d*.09,1.078,-.174],[d*.269,1.499,-.241],.043,bronze,{sides:5}));
    b('spine','交叉束绳',m.limb([d*.177,1.488,.179],[-d*.031,1.218,.199],.038,bronze,{sides:5}));
    b(arm,'肩木',m.limb([d*.277,1.327,0],p[arm],.081,guardianWood,{end:.089,sides:8}));
    for(const j of [0,1,2,3,4,7]){
      const angle=j*Math.PI*.25;
      const at=(a:number,w:number,r:number,h:number):Vec3=>[d*(w+r*Math.sin(a)),h,.907*r*Math.cos(a)];
      b(arm,'散肩布'+j,m.hull([at(angle,.309,.094,1.421),at(angle,.289,.11,1.471),
        at(angle+.876,.305,.122,1.451),at(angle,.342,.192,1.29),at(angle+.876,.335,.206,1.266),
        at(angle+.46,.323,.214,1.085+.09*(j%3)/2)],j%2?guardianWood:0x90705b));
    }
    for(let i=0;i<2;i++){
      b(`elbow${side}`,'缚腕铜环'+i,m.prism(.091-i*.009,.046,bronze,7).turn(-38,0,d*17)
        .at(d*(.651+.017*i),1.147-.066*i,.164+.042*i).material('metal'));
    }
  }
  b('handR','槌柄',m.limb([-.69,.933,.111],[-.69,1.26,.96],.046,guardianWood,{sides:9})).held();
  b('handR','引钟槌',m.lathe([[0,0],[.106,0],[.141,.041],[.145,.316],[.097,.381],[0,.381]],
    0x946445,10).turn(69,0,0).at(-.69,1.236,.871)).held();
  for(const d of [-1,1]){
    b('handR','撞槌铜箍'+d,m.prism(.151,.039,guardianGold,10).turn(69,0,0)
      .at(-.69,1.236+d*.041,.871+d*.109).material('metal')).held();
  }
}

const makers:Record<string,(m:ModelBuilder,p:Skeleton,b:Bind)=>void>={heron,winch,cup,eave,bell};
export const guardianModels=Object.fromEntries(Object.keys(makers).map(id=>[
  id,defineModel('boss-'+id,m=>{
    makers[id](m,skeletons[id],(j,label,part)=>part.name(j+'/'+label));
    carving[id]=m.partsOf();
  })
]));
