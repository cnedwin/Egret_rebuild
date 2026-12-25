import { defineModel, type LoftSection, type ModelBuilder, type ModelPiece, type Vec3 } from './kit/model3d.ts';
import { carving, pivots, polePivots, type Joint } from './models.ts';
import { strands, type Strand } from './strands.ts';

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

// Loose bands and hair are drawn by strands.ts, which lets them wave. The named parts stand for them in the model.
let worn:Strand[]=[],standIns=new Set<string>();
function loosen(joint:FigureJoint,labels:string[],strand:Omit<Strand,'bone'>){
  for(const label of labels)standIns.add(joint+'/'+label);
  worn.push({bone:joint,...strand});
}
const band=(joint:FigureJoint,labels:string[],path:Vec3[],width:number[],colors:number[],facing:Vec3,loose=1)=>
  loosen(joint,labels,{kind:'silk',path,width,colors,facing,loose});

/** Camera target at the centre of the bell carried by the final keeper. */
export const backBellCenter:Vec3=[0,1.73,-.04];
/** The hall bell has a full wall and clapper. The keeper wears a separate casting with a face window. */
export function hollowBell(m:ModelBuilder,x:number,y:number,z:number,s:number,tilt:number){
 const shell:ModelPiece[]=[];
 const point=(angle:number,r:number,h:number):Vec3=>[x+Math.sin(angle)*r*s,y+h*s,z+Math.cos(angle)*r*s];
 // Turn the lip under the inner and outer walls to leave the mouth open.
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

// Sweep a rim, a roof slope or a bell wall on the same sixteen meridians.
// A partial sweep uses only the requested bays, including both boundary edges.
function profileShell(m:ModelBuilder,profile:[number,number][],color:number,
  point:(angle:number,r:number,h:number)=>Vec3,first=0,count:2|14|16=16){
  const sides=count===2?4:16;
  const sections=profile.map((_,i):LoftSection=>[0,i,0,1,1]);
  const piece=m.loft(sections,color,{sides,steps:1,caps:false});
  const part=piece.partsOf()[0],points=part.points,mid=(sections.length-1)/2;
  // Map the centred loft back to its row and corner, as in the ferryman's hat.
  // Follow the outside upwards and the underside back down to keep the winding.
  const rings=profile.map(([r,h])=>Array.from({length:sides},(_,j)=>{
    const k=(first+j)%16;
    return point((k<=8?-k:16-k)*Math.PI/8,r,h);
  }));
  for(let i=0;i<points.length;i+=3){
    const row=Math.round(points[i+1]+mid);
    const j=Math.round(Math.atan2(points[i+2],points[i])*sides/(2*Math.PI));
    [points[i],points[i+1],points[i+2]]=rings[row][(j+sides)%sides];
  }
  if(count<sides){
    // Drop the closing quads so neither the face window nor a roof seam is bridged.
    const quad=2*3*3,trim=(sides-count)*quad;
    for(let end=points.length;end>0;end-=sides*quad)points.splice(end-trim,trim);
    part.sideLength=points.length;
  }
  return piece;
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
      b(sh,'踝环',m.prism(.059,.034,guardianGold,8).at(d*.179,.191,0).material('metal'));
    }else{
      const w=wide ? .151 : .085;
      b(th,'裤褶',m.loft([[d*.012,0,0,w*.72,w*1.08],[d*.026,.077,.025,w,w*1.26],[0,.29,0,w*.97,w],
        [0,.53,0,w*.81,w*.95]],guardianInk,{sides:6,steps:1}).at(d*(wide ? .17 : .16),.636,.013));
      b(sh,'裹腿',m.limb([x,.106,0],p[sh],boot*.69,guardianWood,{end:boot*.975,sides:7}));
      for(let i=0;i<(wide?3:1);i++)b(sh,'束带'+i,m.prism(boot*(.81+.084*i),.038,bronze,6)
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
      elbow,wide ? .104 : .085,hide,{end:porcelain ? .06 : .084,sides:6});
    const lower=m.limb(elbow,palm,wide ? .088 : .074,hide,{end:porcelain ? .044 : wide ? .061 : .098,sides:6});
    b(arm,'上臂',porcelain?upper.material('gem'):upper);
    b(el,'腕骨',porcelain?lower.material('gem'):lower);
    if(porcelain||wide)b(el,'肘枢',m.prism(wide ? .095 : .061,.167,bronze,6).turn(90,0,0).at(...elbow).material('metal'));
    const cuff:Vec3=[palm[0]-d*.016,palm[1]+.037,palm[2]-.052];
    b(el,'腕环',m.prism(porcelain ? .067 : wide ? .089 : .101,.065,porcelain?red:guardianGold,8)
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
    b(hand,'拇指',m.limb([u,v,z],[u-d*.057,v-.084,z+.043],.025,handTone,{end:.017,sides:4}));
  }
}

/** Red ties catch against dark, ragged underlayers. The two loose ends move about a single knot. */
function tassel(m:ModelBuilder,b:Bind,y:number,z:number,loop:boolean){
  b('knot','活结',m.ball(.071,red,0).scale(1.14,.88,.76).at(0,y,z));
  for(const d of [-1,1]){
    const x=d*.05,hem=y-(loop ? .55 : .62)+d*.093;
    if(loop){
      b('knot','绳圈'+d,m.hull([[0,y,z],[x,y+.039,z],[d*.161,y-.068,z-.014],
        [d*.132,y-.121,z+.023],[x,y-.061,z+.034]],d<0?0xa72117:0xda4424));
      band('knot',['绳圈'+d],[[d*.01,y+.01,z+.03],[d*.075,y+.052,z+.022],[d*.152,y+.012,z],[d*.158,y-.075,z+.006],[d*.09,y-.088,z+.034],[d*.02,y-.02,z+.05]],
        [.022,.032,.036,.036,.03,.02],[0xa72117,0xda4424,0xa72117],[0,.3,1],0);
    }
    // Turn the fold out from the waist so each tail catches light on a different edge.
    b('knot','绳尾'+d,m.hull([[0,y,z],[x,y,z-.024],[x*.47,y-.23,z+.071],
      [x*1.89,y-.27,z+.045],[x*1.72,hem+.087,z+.012],[x*.62,hem,z+.067],
      [x*.94,y-.28,z+.029]],d<0?0xd93920:0x9e201c));
    band('knot',['绳尾'+d],[[x*.4,y-.01,z+.03],[x*.9,y-.13,z+.066],[x*1.5,y-.29,z+.058],[x*1.3,hem+.13,z+.046],[x*1.5,hem,z+.07]],
      [.03,.037,.043,.043,.034],d<0?[0x9e201c,0xd93920,0xc52e1f]:[0x7d1a18,0xb02a1d,0x9e201c],[-d*.2,.1,1],.8);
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
  // The throat pinches at the bend. Set each collar normal to the local curve.
  b('neck','折颈上节',m.loft([[0,0,.251,.122,.109],[0,.111,.139,.094,.093],[0,.209,.08,.079,.083],
    [0,.32,.126,.094,.102],[0,.416,.27,.106,.126]],0x597776,{sides:8,steps:1}).at(0,1.76,.196));
  for(const [i,y,z,r,angle] of [[0,1.51,.181,.119,33],[1,1.634,.172,.116,-43],
    [2,1.758,.086,.092,-3],[3,1.902,.158,.113,43]]){
    b(i?'neck':'spine','锁颈铜节'+i,m.prism(r,.039,bronze,8).turn(angle,0,0).at(0,y,z).material('metal'));
  }
  b('head','鹭首',m.loft([[0,0,.06,.067,.11],[0,.08,0,.108,.18],[0,.171,-.014,.105,.158],
    [0,.221,-.017,.069,.103]],guardianGold,{sides:8,steps:1}).at(0,2.012,.327).material('metal'));
  b('head','量水喙',m.hull([[-.069,2.011,.404],[.069,2.011,.404],[0,2.036,.405],
    [-.068,1.918,.405],[.068,1.918,.405],[0,1.893,1.329],[0,1.93,1.179]],guardianGold).material('metal'));
  b('head','尺喙中脊',m.limb([0,2.031,.447],[0,1.902,1.338],.023,gold,{end:.002,sides:4}).material('metal'));
  b('bill','下喙',m.hull([[-.062,1.92,.405],[.062,1.92,.405],[-.045,1.854,.404],
    [.045,1.854,.404],[0,1.749,1.216],[0,1.784,1.16]],0xaa6234).material('metal'));
  b('bill','下喙金线',m.hull([[-.055,1.867,.41],[.055,1.867,.41],[0,1.839,.41],
    [0,1.749,1.216],[0,1.781,1.1]],gold).material('metal'));
  for(const side of sideNames){
    const d=side==='R'?-1:1,th=`thigh${side}` as const,sh=`shin${side}` as const;
    for(let i=0;i<6;i++){
      const t=.119*(i+1),x=d*.069*(1-t),y=2.011-.104*t,z=.404+.925*t;
      const cut=(1-t)*(i%2 ? .041 : .079);
      b('head','喙侧尺刻'+side+i,m.hull([[x,y,z-.014],[x,y,z+.014],
        [x+d*.009,y-cut*.54,z-.009],[x,y-cut,z],[x-d*.008,y-.019,z]],soot));
    }
    b('head','尺根铜铰'+side,m.prism(.088,.055,bronze,8).turn(0,0,90).at(d*.092,2.008,.391).material('metal'));
    b('head','铰心'+side,m.prism(.064,.026,soot,8).turn(0,0,90).at(d*.122,2.008,.391));
    b('head','琥珀眼'+side,m.ball(.036,0xffac36,0).scale(.82,1,1.12).at(d*.139,2.008,.391).glow());
    // A pair of swept quills and a single weighted cord trail the head during the lunge.
    b('crest','墨翎'+side,m.hull([[d*.048,2.077,.371],[d*.082,2.025,.326],[d*.122,2.113,.193],
      [d*.158,2.039,.11],[d*.227,1.89,-.178],[d*.215,1.968,-.09]],0x142735));
    b('crest','细引翎'+side,m.hull([[d*.037,2.083,.36],[d*.093,2.035,.305],[d*.114,2.122,.121],
      [d*.146,2.07,.046],[d*.153,2.075,-.19]],0xac6734));
    if(d>0){
      b('crest','垂缨',m.limb([.116,2.065,.182],[.181,1.853,-.047],.016,soot,{sides:4}));
      b('crest','缨珠',m.ball(.037,gold,0).at(.181,1.853,-.047));
      b('crest','缨穗',m.taper(.052,.018,.166,red).turn(13,0,0).at(.181,1.759,-.068));
    }
    b('spine','胸前铜绊'+side,m.limb([0,1.307,.205],[d*.173,1.39,.11],.053,bronze,{sides:5}).material('metal'));
    b('spine','垂朱绫'+side,m.hull([[d*.053,1.314,.194],[d*.107,1.314,.17],[d*.09,1.023,.226],
      [d*.143,.849,.156],[d*.162,.908,.141],[d*.125,.949,.122]],red));
    band('spine',['垂朱绫'+side],[[d*.076,1.32,.196],[d*.1,1.2,.214],[d*.102,1.06,.226],[d*.128,.94,.2],[d*.156,.83,.17]],
      [.027,.031,.033,.031,.023],[0x9e201c,0xc52e1f,red],[d*.3,0,1],.8);
    b(th,'鹭腿上节',m.limb(p[th],p[sh],.060,bronze,{end:.032,sides:6}).material('metal'));
    b(sh,'鹭膝铜节',m.prism(.057,.094,guardianGold,8).turn(0,0,90).at(...p[sh]).material('metal'));
    const heel:Vec3=[d*.17,.073,-.049];
    b(sh,'细胫',m.limb(p[sh],heel,.034,bronze,{end:.025,sides:6}).material('metal'));
    b(sh,'足环',m.prism(.041,.047,gold,6).at(d*.167,.143,-.03).material('metal'));
    for(let k=-1;k<=1;k++){
      const pos:Vec3=[d*.186+k*.149,.044,.38-Math.abs(k)*.123];
      b(sh,'趾节'+k,m.limb(heel,pos,.031,guardianGold,{end:.017,sides:5}));
      b(sh,'趾尖'+k,m.limb(pos,[pos[0]+k*.028,.005,pos[2]+.072],.021,guardianInk,{end:0,sides:4}));
    }
    // Stagger the leading edges on three moving folds. The primaries sweep
    // back in progressively longer steps, leaving a notch above the legs.
    b(`arm${side}`,'折翼肩',m.ball(.198,teal,1).scale(.61,.94,1.25).at(d*.239,1.318,-.122));
    b(`arm${side}`,'翼根铆',m.prism(.074,.06,guardianGold,8).turn(90,0,0).at(d*.17,1.39,.114).material('metal'));
    for(let row=0;row<3;row++){
      const joint=row===0?`arm${side}` as const:row===1?`elbow${side}` as const:`hand${side}` as const;
      const count=6-row,paint=row===0?0xb6c4b7:row===1?0x538282:0x213e4a;
      for(let j=0;j<count;j++){
        const t=j/(count-1),a=(j+.4*row)*.54+.19;
        const x=.205+.126*Math.sin(a),z=-.111+.222*Math.cos(a);
        const y=1.466-row*.131-.058*Math.cos(a*2)-.066*t;
        const length=.215+.097*row+(.082+.153*row)*t;
        const point=(u:number,v:number,h:number):Vec3=>[d*(x+v*Math.sin(a)+u*Math.cos(a)),
          y-length*h,z+v*Math.cos(a)-u*Math.sin(a)-h*(.064+.071*row)];
        const tip:Vec3=[d*(.271+.074*Math.sin(a)),y-length,z-.077-.069*row];
        const vane=m.hull([point(-.063,0,0),point(.066,0,0),point(0,-.078,.27),
          point(-.09,.049,.38),point(.092,.055,.45),point(0,.108,.42),tip],paint);
        b(joint,'水翎'+row+'-'+j,vane);
        if(row===2){
          b(joint,'飞羽中脊'+j,m.hull([point(-.025,.09,.37),point(.025,.09,.37),point(0,.121,.42),tip],guardianGold));
        }
      }
    }
  }
  // Carry the shoulder mantle across the back without bridging the moving wings.
  for(let j=-2;j<=2;j++){
    const x=j*.067,h=1.43-.033*Math.abs(j);
    b('spine','背甲羽'+j,m.hull([[x-.078,h,-.17],[x+.078,h,-.17],[x-.073,h-.17,-.368],
      [x+.073,h-.17,-.368],[x,h-.131,-.408],[x*.82,h-.37,-.375]],teal));
  }
  b('spine','胸扣',m.prism(.068,.051,guardianGold,8).turn(90,0,0).at(0,1.314,.217).material('metal'));
  // Split the tail in depth as well as width. A single flat fan vanishes edge-on.
  const tailColors=[0x142632,0x34515a,0x1c3542,0x486467];
  for(let j=-3;j<=3;j++){
    const t=Math.abs(j)/3,x=j*.043;
    b('tail','墨尾'+j,m.hull([[0,1.022,-.16],[x+.063,.967,-.161],[x-.063,.967,-.161],
      [x,.763,-.358+t*.045],[x,.731,-.074],[x*1.3,.358+t*.24,-.423+t*.296]],
      tailColors[Math.abs(j)]));
  }
}

/** The offset on the axle shows its rotation even when the sheet is unpainted. */
function winch(m:ModelBuilder,p:Skeleton,b:Bind){
  b('root','蟹甲腹',m.loft([[0,0,0,.189,.21],[0,.087,0,.326,.314],[0,.247,-.03,.39,.354],
    [0,.427,-.021,.366,.35],[0,.568,0,.249,.229]],guardianInk,{sides:12,steps:1}).at(0,.442,-.034));
  b('spine','锻铜背甲',m.loft([[0,0,0,.401,.384],[0,.11,0,.364,.351],[0,.203,0,.276,.257]],
    bronze,{sides:12,steps:1}).at(0,.56,-.02).material('metal'));
  // A recessed core keeps the crossed turns continuous when seen from below.
  b('root','绳芯',m.loft([[0,0,0,.147,.103],[0,.146,0,.221,.132],[0,.28,0,.157,.102]],
    0x78502e,{sides:8,steps:1}).at(0,.388,.222));
  for(let i=0;i<5;i++){
    const width=.192+.055*Math.sin(i*.78);
    b('root','盘腹缆绳'+i,m.prism(width,.082,i%2?0xb58450:0xd4a768,8).scale(1,1,.69).turn(0,0,i%2?12:-12).at(0,.27+.061*i,.239));
  }
  b('spine','绞盘底',m.box(.677,.104,.405,guardianWood,{bevel:.023}).at(0,.69,-.10));
  b('drum','主轴',m.limb([-.394,.88,-.10],[.394,.88,-.10],.043,bronze,{sides:6}).material('metal'));
  // Adjacent windings meet at their narrowest ring. The flanges close both ends.
  for(let i=0;i<6;i++){
    b('drum','盘缆绳股'+i,m.loft([[0,0,0,.13,.13],[0,.013,0,.156,.156],
      [0,.039,0,.156,.156],[0,.052,0,.13,.13]],i%2?0xba8853:0xe3b978,{sides:8,steps:1,caps:false})
      .turn(0,0,90).at((i-2.5)*.052,.88,-.1));
  }
  for(const side of sideNames){
    const d=side==='R'?-1:1,arm=`arm${side}` as const,el=`elbow${side}` as const,hand=`hand${side}` as const;
    b('drum','轮缘'+side,m.prism(.211,.048,bronze,12).turn(0,0,90).at(d*.171,.88,-.1).material('metal'));
    b('drum','轮毂'+side,m.taper(.095,.161,.047,guardianWood,10).turn(0,0,90*d).at(d*.212,.88,-.1));
    b('drum','轴钉'+side,m.prism(.059,.058,guardianGold,8).turn(0,0,90).at(d*.367,.88,-.10).material('metal'));
    // Read the turn from the raked spokes, even at the end of the shaft.
    for(let i=0;i<3;i++){
      const a=i*Math.PI*2/3+.28;
      const spoke=(r:number,t:number,x:number):Vec3=>[d*x,.88+r*Math.cos(t),-.1+r*Math.sin(t)];
      b('drum','轮辐'+side+i,m.hull([spoke(.065,a-.55,.214),spoke(.065,a+.22,.219),
        spoke(.191,a-.11,.193),spoke(.191,a+.19,.193),spoke(.161,a,.235),spoke(.073,a,.241)],guardianGold).material('metal'));
    }
    // The crank turns outboard of the stationary support.
    b('drum','摇柄'+side,m.hull([[d*.364,.865,-.145],[d*.364,.874,-.055],[d*.405,.883,-.095],
      [d*.364,1.014,-.09],[d*.364,.994,-.035],[d*.393,1.014,-.061]],bronze).material('metal'));
    b('drum','偏心销'+side,m.prism(.038,.062,gold,6).turn(0,0,90).at(d*.388,1.007,-.064).material('metal'));
    b('spine','轴架'+side,m.limb([d*.282,.637,-.1],[d*.282,.932,-.1],.063,bronze,{end:.048,sides:6}).material('metal'));
    b('spine','回钩'+side,m.extrude([[-.046,0],[.042,0],[.041,.115],[-.021,.22],[-.116,.249],
      [-.152,.212],[-.067,.162],[-.034,.098]],.061,bronze).turn(0,90,0).at(d*.282,.99,-.091).material('metal'));
    b('head','缆眼'+side,m.limb([d*.09,.54,.257],[d*.139,.694,.33],.049,bronze,{end:.034,sides:6}).material('metal'));
    b('head','牵绳灯'+side,m.ball(.036,0xffaf3d,0).at(d*.14,.696,.337).glow());
    for(let j=0;j<3;j++){
      const front=j===0,mid=j===1;
      const hip=mid?p[`thigh${side}`]:hinges.winch!.find(h=>h.id===(front?'fore':'hind')+side)!.at;
      const knee:Vec3=mid?p[`shin${side}`]:[d*.47,.367,front ? .25 : -.292];
      const ankle:Vec3=[d*(mid ? .581 : .532),.062,knee[2]+(front ? .071 : mid?0:-.064)];
      const upper=front?`fore${side}` as const:mid?`thigh${side}` as const:`hind${side}` as const;
      const lower=mid?`shin${side}` as const:upper;
      b(upper,'缆脚梁',m.limb(hip,knee,.084,0xa2522f,{end:.062,sides:6}).material('metal'));
      b(lower,'节轴',m.prism(.068,.145,guardianInk,6).turn(90,0,0).at(...knee));
      b(lower,'节钉',m.prism(.034,.157,guardianGold,6).turn(90,0,0).at(...knee).material('metal'));
      b(lower,'吃冰齿',m.limb(knee,ankle,.064,0x945432,{end:.044,sides:6}).material('metal'));
      b(lower,'足箍',m.prism(.055,.045,guardianGold,6).at(ankle[0]-d*.009,.108,ankle[2]).material('metal'));
      const [u,v,w]=knee;
      b(lower,'护胫',m.hull([[u+d*.036,v-.041,w-.047],[u+d*.036,v-.041,w+.047],
        [u+d*.077,v-.084,w],[ankle[0]+d*.051,.131,ankle[2]],[ankle[0],.146,ankle[2]]],guardianGold).material('metal'));
      for(const k of [-1,1]){
        const [x,,z]=ankle;
        b(lower,'落爪'+k,m.hull([[x,.092,z],[x-.021,.034,z-.057],[x+.021,.034,z-.057],
          [x+k*.074,0,z+.058],[x+k*.007,0,z+.087],[x+k*.048,0,z-.061]],soot));
      }
    }
    b(arm,'钳根',m.limb([d*.27,.541,.084],p[arm],.083,bronze,{end:.062,sides:6}).material('metal'));
    b(arm,'钳臂',m.limb(p[arm],p[el],.076,guardianWood,{end:.075,sides:6}));
    b(el,'铜关节',m.limb(p[el],p[hand],.091,guardianGold,{end:.068,sides:7}).material('metal'));
    b(hand,'钳掌',m.ball(.138,bronze,1).scale(.98,.91,1.18).at(...p[hand]).material('metal'));
    b(hand,'关钳铆',m.prism(.058,.297,guardianInk,8).turn(0,0,90).at(d*.353,.316,.411));
    // Both shells arch away from the bite. Keep the fixed point on the hand marker.
    for(const moving of [false,true]){
      const bone=moving?`jaw${side}` as const:hand,s=moving?1:-1;
      const point=(u:number,v:number,w:number):Vec3=>[d*(.352+s*u),.303+s*v,w];
      const copper=moving?0xb8552b:bronze;
      b(bone,'钳壳',m.hull([point(0,.025,.337),point(.11,.026,.38),point(.153,.065,.466),
        point(.134,.111,.537),point(.042,.146,.562),point(-.056,.113,.494),
        point(-.041,-.016,.418),point(-.031,.042,.57),point(.092,.031,.568)],copper).material('metal'));
      b(bone,'钩背',m.hull([point(.036,.123,.476),point(.145,.087,.506),point(-.053,.094,.499),
        point(.096,.138,.659),point(-.021,.13,.691),point(.077,.059,.663),
        point(-.025,.053,.554),point(.014,.166,.606)],copper).material('metal'));
      b(bone,'钳甲棱',m.hull([point(.108,.025,.407),point(.157,.065,.466),point(.141,.121,.541),
        point(.085,.131,.651),point(.126,.079,.529)],guardianGold).material('metal'));
      const end:Vec3=moving?point(-.031,.07,.78):[d*.35,.37,.86];
      b(bone,'合钩',m.hull([point(.025,.156,.593),point(.093,.117,.632),point(-.026,.124,.641),
        point(.044,.059,.62),point(.031,.046,.728),point(.011,.113,.723),point(.054,.048,moving ? .736 : .791),end],guardianGold).material('metal'));
      for(let k=0;k<3;k++){
        const z=.518+k*.063;
        b(bone,'咬齿'+k,m.hull([point(.093,.079,z),point(-.018,.077,z),point(.03,.09,z+.06),
          point(.035,.011,z+.046)],gold));
      }
    }
  }
}

function cup(m:ModelBuilder,p:Skeleton,b:Bind){
  limbs(m,p,b);
  const glaze=0x16343b;
  b('root','腹盏',m.lathe([[0,0],[.145,0],[.226,.041],[.276,.138],[.278,.164],[0,.164]],
    glaze,10).at(0,1.072,0).material('gem'));
  // Let the belly step in under each flared lip. The rims cast a short shadow
  // across the white glaze even when the upper body bends forward to pour.
  for(let i=0;i<3;i++){
    const r=.273-.019*i,y=1.154+i*.104;
    b('spine','叠釉腹片'+i,m.lathe([[0,0],[r-.016,0],[r-.031,.065],[r-.096,.139],[0,.139]],
      ivory,10).scale(1,1,.953).at(0,y+.064,.013).material('gem'));
    b('spine','金缮釉口'+i,m.prism(r+.008,.03,gold,10).scale(1,1,.953).at(0,y,.013).material('metal'));
  }
  b('spine','瓷胸',m.taper(.172,.237,.148,glaze,10).scale(1,1,.79).at(0,1.5,0).material('gem'));
  for(const side of sideNames){
    const d=side==='R'?-1:1,arm=`arm${side}` as const;
    b(arm,'倒扣肩盏',m.lathe([[0,0],[.168,0],[.131,.081],[.073,.144],[0,.154]],glaze,10)
      .scale(1,1,1.07).turn(0,0,-d*25).at(d*.309,1.495,0).material('gem'));
    b(arm,'描金肩缘',m.prism(.172,.026,gold,10).scale(1,1,1.07).turn(0,0,-d*25).at(d*.278,1.429,0).material('metal'));
    b('head','耳瓷'+side,m.ball(.049,ivory,0).scale(.64,1.36,.9).at(d*.131,1.814,.037).material('gem'));
    b('head','眉釉'+side,m.hull([[d*.011,1.883,.183],[d*.091,1.9,.123],[d*.128,1.89,.082],
      [d*.043,1.85,.184],[d*.075,1.863,.139],[d*.026,1.88,.133]],ivory));
    b('head','笑眼'+side,m.hull([[d*.018,1.845,.182],[d*.069,1.849,.165],[d*.112,1.833,.114],
      [d*.062,1.827,.16],[d*.031,1.839,.146]],guardianInk));
    b('head','瓷髭'+side,m.hull([[d*.009,1.791,.189],[d*.035,1.776,.203],[d*.106,1.71,.142],
      [d*.045,1.733,.188],[d*.071,1.756,.13]],ivory));
  }
  b('root','束腰绳',m.prism(.237,.111,red,10).scale(1,1,.911).at(0,.971,0));
  for(let i=0;i<14;i++){
    const a=i*Math.PI/7,n=a+.518,mid=(a+n)*.5;
    const pt=(t:number,r:number,y:number):Vec3=>[Math.sin(t)*r,y,Math.cos(t)*r*.79];
    const h=.628-.105*(i%3)/2+.058*Math.cos(a*2);
    b('root','破裙'+i,m.hull([pt(a,.203,.989),pt(n,.203,.989),pt(a,.278,.734),pt(n,.302,.74),
      pt(mid,.35,h),pt(a,.324,h+.113),pt(n,.31,h+.079)],i%2?guardianWood:bronze));
    b('root','短裙褶'+i,m.hull([pt(a,.211,.947),pt(n,.211,.947),pt(a,.32,.788),
      pt(n,.306,.772),pt(mid,.36,h+.119),pt(mid,.317,.802)],i%2?0xc0844c:0x86543c));
  }
  tassel(m,b,.952,.209,true);
  // Tip the open bowl back to frame the jaw and expose the chin over the gold edge.
  b('spine','领盏',m.lathe([[0,0],[.121,0],[.197,.055],[.233,.157],[.206,.157],[.172,.073],[0,.052]],
    glaze,12).turn(15,0,0).at(0,1.614,.004).material('gem'));
  b('spine','领缘',profileShell(m,[[.218,-.014],[.24,-.01],[.24,.014],[.204,.014],[.204,-.012]],
    gold,(a,r,h)=>[r*Math.sin(a),h,r*Math.cos(a)]).turn(15,0,0).at(0,1.696,.026).material('metal'));
  b('head','瓷面',m.loft([[0,0,.025,.06,.064],[0,.082,.04,.115,.113],[0,.181,.018,.133,.137],
    [0,.255,0,.119,.127],[0,.307,0,.079,.091],[0,.318,0,.046,.069]],ivory,{sides:10,steps:1}).at(0,1.829,.042).material('gem'));
  b('head','鼻梁',m.hull([[0,1.875,.16],[-.036,1.81,.161],[.036,1.81,.161],[0,1.807,.217],[0,1.788,.174]],ivory));
  b('head','瓷须',m.loft([[0,0,.074,0,0],[0,.094,.049,.04,.039],[0,.163,0,.059,.043],
    [0,.195,0,.036,.03]],ivory,{sides:7,steps:1}).at(0,1.674,.18).material('gem'));
  b('head','束髻',m.ball(.083,guardianWood,0).scale(1.13,.8,1).at(0,1.995,-.023));
  b('plume','缠髻',m.prism(.096,.042,red,8).at(0,1.982,-.027));
  // Each ribbon bends at a shared fold and turns its narrow edge to the other.
  for(const d of [-1,1]){
    const fold:Vec3[]=[[d*.147,1.978,-.156],[d*.171,1.917,-.104],[d*.11,1.901,-.153]];
    b('plume','髻后红绳'+d,m.hull([[0,1.995,-.016],[d*.057,2.026,-.047],[d*.06,1.968,-.044],...fold],red));
    b('plume','髻后绳尾'+d,m.hull([...fold,[d*.221,1.881,-.221],[d*.24,1.812,-.192],
      [d*.307,1.743-d*.079,-.297]],d>0?0xe43a20:0x982117));
    band('plume',['髻后红绳'+d,'髻后绳尾'+d],[[d*.02,1.99,-.05],[d*.07,2.022,-.085],[d*.145,1.985,-.13],[d*.2,1.9,-.18],[d*.245,1.81-d*.03,-.26],[d*.33,1.73-d*.079,-.34]],
      [.022,.032,.036,.036,.034,.026],d>0?[0xb02a1d,0xe43a20,0xc52e1f]:[0x7d1a18,0xa8261a,0x982117],[0,1,-.4]);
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
    band('spine',['垂绫'+d],[[d*.03,1.25,.176],[d*.044,1.06,.205],[d*.056,.86,.226],[d*.06,.63,.258],[d*.044,.39,.276]],
      [.026,.033,.037,.037,.03],[0x8f1f1a,0xc52e1f,red],[d*.2,0,1],.75);
  }
  b('head','颈',m.prism(.07,.176,ivory,8).at(0,1.587,0));
  b('head','檐下垂发',m.taper(.126,.138,.457,soot,8).scale(1,1,.71).at(0,1.634,-.087));
  for(let i=0;i<9;i++){
    const angle=(i-4)*26*Math.PI/180,at=(r:number,y:number):Vec3=>[Math.sin(angle)*.13*r,y,-.052-Math.cos(angle)*.1*r],low=1.35+.022*(i%3);
    loosen('head',['檐下垂发'],{kind:'hair',path:[at(.92,1.87),at(1.02,1.74),at(1.08,1.58),at(1.02,low+.09),at(1.1,low)],
      width:[.026,.034,.037,.028,0],colors:[0x0a0d11,i%2?0x171e27:0x10161c,0x232a34],facing:[Math.sin(angle),.1,-Math.cos(angle)],loose:.32});
  }
  b('head','脊兽面',m.loft([[0,0,.079,.021,.027],[0,.048,.042,.074,.078],
    [0,.116,.014,.096,.108],[0,.194,0,.109,.109]],ivory,{sides:10,steps:1}).at(0,1.768,.051));
  b('head','帽圈',m.prism(.135,.143,guardianInk,8).scale(1,1,.83).at(0,1.887,0));
  // Two pitches with a shadow gap between them. Roll each eave back under
  // itself, lifting the lower roof over the face and the upper at four corners.
  for(let tier=0;tier<2;tier++){
    const h=tier?1.933:1.827,r=tier ? .341 : .295;
    const roof=(a:number,t:number,rise:number):Vec3=>{
      const corner=Math.sin(a*2)**4,radius=r*t*(1+.22*corner*t);
      const tip=corner*(tier ? .124 : .065)*t**4;
      const brow=tier?0:.039*Math.max(0,Math.cos(a))**16*t;
      return [Math.sin(a)*radius,h+rise+tip+brow,Math.cos(a)*radius*.858];
    };
    for(let j=0;j<8;j++){
      const a=-j*Math.PI/4,corner=j%2===1,key=tier+'-'+j;
      b('head','瓦帽'+key,profileShell(m,[[1,.006],[.68,.007],[.18,.111],[.18,.071],[.67,-.026],[1,-.022]],
        tier?0x637678:0x293139,roof,j*2,2));
      b('head','檐边'+key,profileShell(m,[[1,-.022],[1.019,-.005],[1,.006]],
        tier?guardianGold:0x992c1e,roof,j*2,2));
      if(!corner)continue;
      b('head','瓦脊'+key,m.hull([roof(a-.17,.18,.107),roof(a+.17,.18,.107),roof(a,.18,.128),
        roof(a,.69,.026),roof(a-.064,.69,.004),roof(a+.064,.69,.004)],bronze));
      b('head','飞檐'+key,m.hull([roof(a,.68,.026),roof(a-.06,.65,.006),roof(a+.06,.65,.006),
        roof(a,1.023,.019),roof(a-.047,1,.001),roof(a+.047,1,.001)],guardianGold));
    }
  }
  b('head','帽脊芯',m.prism(.071,.094,guardianGold,8).at(0,2.027,0).material('metal'));
  b('head','宝顶',m.ball(.049,gold,0).at(0,2.104,0).material('metal'));
  for(const side of sideNames){
    const d=side==='R'?-1:1,hand=`hand${side}` as const;
    b('head','垂鬓'+side,m.hull([[d*.105,1.873,-.028],[d*.065,1.856,.063],[d*.126,1.801,.029],
      [d*.132,1.476,.005],[d*.101,1.581,.089]],soot));
    loosen('head',['垂鬓'+side],{kind:'hair',path:[[d*.103,1.876,.012],[d*.124,1.79,.05],[d*.13,1.66,.054],[d*.126,1.53,.044],[d*.14,1.44,.056]],
      width:[.016,.024,.022,.017,0],colors:[0x0a0d11,0x171e27,0x232a34],facing:[d,.1,.3],loose:.45});
    b('head','长眉'+side,m.hull([[d*.01,1.789,.168],[d*.093,1.814,.119],[d*.107,1.793,.087],
      [d*.047,1.774,.152],[d*.038,1.802,.141]],soot));
    const pendant=`pendant${side}` as const;
    b(pendant,'坠链',m.limb([d*.267,1.895,.064],[d*.291,1.729,.07],.013,0xa35027,{sides:4}));
    b(pendant,'铃珠',m.ball(.035,gold,0).at(d*.29,1.746,.07));
    b(pendant,'铜铃',m.taper(.049,.021,.103,guardianGold,6).at(d*.291,1.675,.07).material('metal'));
    b(pendant,'铃舌',m.taper(.023,.015,.057,red,5).at(d*.29,1.609,.07));
    // Fan the shoulder above the elbow. Keep a deep opening by each wrist so
    // the alternating hands cross a clear edge as the lower tiers swing out.
    for(let tier=0;tier<5;tier++){
      const shoulder=tier===0,top=shoulder?1.631:1.444-.24*(tier-1);
      const start=shoulder ? .152 : .219+.028*tier,edge=shoulder ? .458 : .351+.035*tier;
      const joint=shoulder?`arm${side}` as const:`tiles${side}` as const;
      for(let j=0;j<6;j++){
        const a=j*.444+(shoulder ? .37 : .498),n=a+.466;
        const pt=(t:number,s:number,lip=0):Vec3=>{
          const r=start+(edge-start)*s+lip;
          const drop=shoulder ? .206+.097*Math.cos(t):.245+.155*Math.sin(t)+.064*(1-Math.cos(t));
          return [d*Math.sin(t)*r,top-s*drop,Math.cos(t)*r*(shoulder ? .584 : .718)];
        };
        const mid=(a+n)/2,tip=1+(j%2)*.094;
        const tile=m.hull([pt(a,0),pt(n,0),pt(a,1),pt(n,tip),
          pt(mid,1.038,.029),pt(mid,.89,-.044)],(j+tier)%2?0x953627:0xc05931);
        b(joint,'檐披'+tier+'-'+j,tile);
        if(shoulder||j===0){
          b(joint,'瓦扣'+tier+'-'+j,m.hull([pt(a,.88),pt(n,.89),pt(a,1,.007),pt(n,tip,.007),
            pt(mid,.971,.039),pt(mid,.94,-.011)],guardianGold));
        }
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
  tassel(m,b,1.075,.237,false);
  for(let i=0;i<16;i++){
    const a=i*Math.PI/8,n=a+.442,h=.648-.141*(i%3)/2-.069*Math.cos(a*2);
    const pt=(t:number,r:number,y:number):Vec3=>[Math.sin(t)*r,y,Math.cos(t)*r*.789];
    b('root','长袍'+i,m.hull([pt(a,.206,1.121),pt(n,.206,1.121),pt(a,.312,.804),pt(n,.319,.781),
      pt(a,.359,h+.118),pt(n,.335,h+.074),pt((a+n)*.5,.38,h)],i%2?guardianInk:soot));
  }
  // Project the brow past the rim so the eye line survives a three-quarter turn.
  b('head','沉木面',m.loft([[0,0,.063,.075,.069],[0,.101,0,.115,.12],
    [0,.227,.012,.123,.119],[0,.272,0,.079,.075]],0x412822,{sides:8,steps:1}).at(0,1.656,.184));
  b('head','鼻梁',m.hull([[0,1.732,.278],[-.038,1.637,.29],[.038,1.637,.29],[0,1.622,.336],[0,1.613,.256]],bronze));
  const [x,y,z]=backBellCenter;
  // Follow the full cast wall down the inside, around the lip and back up the
  // outside. Spread the two jambs while retaining all sixteen bays above them.
  const edge=.491;
  const wall=(angle:number,r:number,h:number):Vec3=>{
    const a=Math.abs(angle)===Math.PI/8?Math.sign(angle)*edge:angle;
    return [x+Math.sin(a)*r,y+h,z+Math.cos(a)*r];
  };
  const patina=0x3f6864;
  b('bellYoke','悬钟下壁',profileShell(m,[[.238,.043],[.314,-.213],[.336,-.289],[.367,-.289]],patina,wall,1,14).material('metal'));
  b('bellYoke','悬钟上壁',profileShell(m,[[.147,.253],[.238,.043],[.269,.043],[.275,.071],
    [.252,.091],[.205,.204],[.182,.239],[.158,.275]],patina,wall).material('metal'));
  b('bellYoke','钟缘',profileShell(m,[[.367,-.289],[.379,-.27],[.351,-.211],[.326,-.197]],
    guardianGold,wall,1,14).material('metal'));
  b('bellYoke','悬钟鼓腹',profileShell(m,[[.326,-.197],[.294,-.074],[.269,.043]],patina,wall,1,14).material('metal'));
  for(let j=2;j<=14;j+=2){
    const a=j*Math.PI/8;
    b('bellYoke','钟乳'+j,m.hull([wall(a-.125,.318,-.183),wall(a+.125,.318,-.183),
      wall(a-.084,.267,.022),wall(a+.084,.267,.022),wall(a,.337,-.094),wall(a,.282,-.07)],
      bronze).material('metal'));
  }
  b('bellYoke','钟冠',m.taper(.197,.151,.057,guardianGold,12).at(x,y+.262,z).material('metal'));
  b('bellYoke','提梁',m.extrude([[-.143,0],[-.144,.115],[-.125,.137],[.126,.137],[.145,.115],[.145,0],
    [.079,0],[.08,.068],[.072,.077],[-.072,.077],[-.08,.068],[-.079,0]],.061,bronze).at(0,2.067,z).material('metal'));
  for(const side of sideNames){
    const d=side==='R'?-1:1,arm=`arm${side}` as const;
    b('head','怒眉'+side,m.hull([[d*.008,1.727,.289],[d*.012,1.693,.327],[d*.12,1.709,.289],
      [d*.104,1.753,.261],[d*.038,1.729,.251]],guardianInk));
    b('head','鎏金瞳'+side,m.ball(.027,0xffbc50,0).scale(1.43,.604,1).turn(0,0,d*14).at(d*.064,1.682,.297).glow());
    b('bellYoke','窗沿'+side,m.limb(wall(d*edge,.353,-.274),wall(d*edge,.256,.061),.029,bronze,
      {end:.021,sides:5}).material('metal'));
    b('bellYoke','悬钟销'+side,m.prism(.076,.118,bronze,8).turn(0,0,90).at(d*.345,1.534,z).material('metal'));
    b('bellYoke','销心'+side,m.prism(.042,.04,gold,6).turn(0,0,90).at(d*.405,1.534,z).material('metal'));
    b('spine','负钟背带'+side,m.limb([d*.09,1.078,-.174],[d*.242,1.526,-.314],.051,bronze,{sides:5}));
    b('spine','交叉束绳'+side,m.limb([d*.221,1.479,.17],[-d*.038,1.187,.224],.05,bronze,{sides:5}));
    b('spine','带扣'+side,m.box(.121,.086,.046,guardianGold).turn(0,d*14,-d*39).at(d*.095,1.343,.247).material('metal'));
    b(arm,'肩木',m.limb([d*.277,1.327,0],p[arm],.096,guardianWood,{end:.106,sides:6}));
    // The upper course spreads across the pin. Frayed lower points hang clear
    // of the crossed harness and travel on the upper arm during a swing.
    for(const j of [0,1,2,3,4,7]){
      const angle=j*Math.PI*.25;
      const at=(a:number,w:number,r:number,h:number):Vec3=>[d*(w+r*Math.sin(a)),h,.907*r*Math.cos(a)];
      const mid=angle+.46;
      b(arm,'散肩布'+j,m.hull([at(angle,.317,.094,1.421),at(angle,.289,.11,1.471),
        at(angle+.876,.312,.122,1.451),at(angle,.381,.204,1.29),at(angle+.876,.372,.219,1.266),
        at(mid,.348,.234,1.054+.109*(j%3)/2)],j%2?0x362e2c:0x50433f));
      b(arm,'披肩上缘'+j,m.hull([at(angle,.281,.109,1.469),at(angle+.876,.278,.115,1.466),
        at(angle,.391,.197,1.361),at(angle+.876,.432,.219,1.34),at(mid,.416,.195,1.411),
        at(mid,.425,.23,1.213+.101*(j%2))],j%2?0x936c4f:0xb28a65));
    }
    for(let i=0;i<2;i++){
      b(`elbow${side}`,'缚腕铜环'+i,m.prism(.101-i*.009,.05,bronze,6).turn(-38,0,d*17)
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
    worn=[];standIns=new Set();
    makers[id](m,skeletons[id],(j,label,part)=>part.name(j+'/'+label));
    carving[id]=m.partsOf();
    strands[id]={list:worn,standIns};
  })
]));
