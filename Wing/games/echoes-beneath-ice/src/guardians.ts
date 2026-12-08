import { defineModel, type ModelBuilder, type ModelPiece, type Vec3 } from './kit/model3d.ts';
import { carving, pivots, polePivots, type Joint } from './models.ts';

type Skeleton=Record<Joint,Vec3>;
const bones=(values:Partial<Skeleton>):Skeleton=>({...pivots,...values});
export const skeletons:Record<string,Skeleton>={
 pole:polePivots,
 heron:bones({root:[0,.91,-.08],spine:[0,1.16,-.13],head:[0,1.94,.32],armR:[-.20,1.33,-.12],armL:[.20,1.33,-.12],elbowR:[-.34,1.15,-.31],elbowL:[.34,1.15,-.31],handR:[-.35,1.03,-.46],handL:[.35,1.03,-.46],thighR:[-.12,.99,-.10],thighL:[.12,.99,-.10],shinR:[-.15,.51,.07],shinL:[.15,.51,.07]}),
 winch:bones({root:[0,.51,0],spine:[0,.65,0],head:[0,.78,.31],armR:[-.58,.67,.12],armL:[.58,.67,.12],elbowR:[-.93,.54,.32],elbowL:[1.01,.55,.27],handR:[-1,.66,.57],handL:[1.09,.77,.49],thighR:[-.32,.56,0],thighL:[.32,.56,0],shinR:[-.66,.34,-.06],shinL:[.66,.34,-.06]}),
 cup:bones({head:[0,1.56,.09],armR:[-.40,1.38,0],armL:[.40,1.38,0],elbowR:[-.50,1.10,.07],elbowL:[.50,1.10,.07],handR:[-.56,.98,.25],handL:[.56,.98,.25]}),
 eave:bones({head:[0,1.59,.02],armR:[-.40,1.46,0],armL:[.40,1.46,0],elbowR:[-.50,1.23,.08],elbowL:[.50,1.23,.08],handR:[-.61,1.09,.22],handL:[.61,1.09,.22]}),
 bell:bones({root:[0,.83,0],spine:[0,1.08,0],head:[0,1.68,.13],armR:[-.48,1.44,.02],armL:[.48,1.44,.02],elbowR:[-.64,1.19,.13],elbowL:[.64,1.19,.13],handR:[-.69,.99,.27],handL:[.69,.99,.27]})
};
type KeeperJoint='neck'|'jawR'|'jawL'|'bellYoke';
export type FigureJoint=Joint|KeeperJoint;
type Hinge={id:KeeperJoint;parent:Joint;at:Vec3};
export const hinges:Partial<Record<string,Hinge[]>>={
 heron:[{id:'neck',parent:'spine',at:[0,1.58,.29]}],
 winch:[{id:'jawR',parent:'handR',at:[-1.067,.66,.67]},
        {id:'jawL',parent:'handL',at:[1.189,.77,.59]}],
 bell:[{id:'bellYoke',parent:'spine',at:[0,1.68,-.37]}]
};
type Bind=(joint:FigureJoint,label:string,piece:ModelPiece)=>ModelPiece;
const ivory=0xc9d4bf,teal=0x487c76,guardianInk=0x2a3942,guardianGold=0xc78c51,guardianWood=0x6e4e3c,steel=0x687b7b;
const sideNames=['R','L'] as const;
function limbs(m:ModelBuilder,p:Skeleton,b:Bind,scale:number,material:number,boot:number){
 for(const side of sideNames){const d=side==='R'?-1:1,th='thigh'+side as Joint,sh='shin'+side as Joint,arm='arm'+side as Joint,el='elbow'+side as Joint,hand='hand'+side as Joint;
   const foot:Vec3=[p[sh][0]+d*.035,.08,p[sh][2]-.04];
   b(th,'股骨',m.limb(p[th],p[sh],.13*scale,material,{end:.095*scale,sides:6}));
   b(sh,'胫骨',m.limb(p[sh],foot,.115*scale,boot,{end:.077*scale,sides:6}));
   b(sh,'足座',m.box(.20*scale,.14,.31*scale,boot,{bevel:.035}).ground().move(foot[0],0,foot[2]+.04));
   b(arm,'上臂',m.limb(p[arm],p[el],.12*scale,material,{end:.085*scale,sides:7}));
   b(el,'腕骨',m.limb(p[el],p[hand],.10*scale,material,{end:.072*scale,sides:6}));
   b(hand,'掌',m.ball(.09*scale,boot,0).at(...p[hand]));
 }
}
/** 铸钟用离散铜瓣做薄壳，口沿有空腔，钟舌从顶冠贯入。既用于负钟君背负的钟，也用于终殿钟架。 */
export const backBellCenter:Vec3=[0,1.39,-.73];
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
 shell.push(m.limb([x,y+.33*s,z],[x,y-.45*s,z],.043*s,guardianWood),
   m.ball(.102*s,0xa3825d,1).at(x,y-.49*s,z).material('metal'));
 return m.group(...shell).turn(tilt,0,0);
}
function heron(m:ModelBuilder,p:Skeleton,b:Bind){
 b('spine','水鸟胸廓',m.ball(.32,0xa6b9ae,1).scale(.79,1.03,1.53).turn(-12,0,0).at(0,1.19,-.13));
 b('spine','颈根',m.limb([0,1.32,.06],[0,1.58,.29],.091,ivory,{end:.086,sides:7}));
 b('neck','折颈上节',m.tube([[0,1.56,.28],[0,1.72,.14],[0,1.88,.20],[0,1.98,.34]],.086,ivory,7));
 b('head','鹭首',m.ball(.155,0xe2dfc9,1).scale(.81,.94,1.24).at(0,1.99,.36));
 b('head','量水喙',m.limb([0,1.98,.46],[0,1.90,1.34],.082,0xe3ae6b,{end:.006,sides:4}).material('metal'));
 b('head','尺喙下叶',m.limb([0,1.945,.48],[0,1.78,1.21],.052,0xb57846,{end:.009,sides:4}).material('metal'));
 for(let i=0;i<5;i++){
   const z=.57+i*.117, y=1.98-(z-.46)*.091;
   const radius=.082-.076*(z-.46)/.88;
   for(const d of [-1,1])b('head','喙侧尺刻'+d+i,m.limb([d*radius*.76,y+radius*.27,z],[d*radius*.88,y-radius*.23,z],.010,guardianInk,{sides:4}));
 }
 for(const side of sideNames){const d=side==='R'?-1:1,th='thigh'+side as Joint,sh='shin'+side as Joint,arm='arm'+side as Joint,el='elbow'+side as Joint;
   b(th,'鹭腿上节',m.limb(p[th],p[sh],.055,0x777059,{end:.042,sides:5}));
   b(sh,'细胫',m.limb(p[sh],[d*.19,.065,-.01],.045,0x7c6e55,{end:.030,sides:5}));
   for(let k=-1;k<=1;k++)b(sh,'蹼趾'+k,m.limb([d*.19,.069,-.02],[d*.19+k*.105,.032,.24-Math.abs(k)*.06],.032,0x9d8054,{end:.009,sides:4}));
   b('head','尺根铜铰',m.prism(.073,.031,0xc78c51,12).turn(0,0,90).at(d*.12,2.005,.402).material('metal'));
   b('head','眼纹',m.limb([d*.128,2.023,.41],[d*.132,2.00,.36],.031,guardianInk,{sides:4}));b('head','琥珀眼',m.ball(.024,0xffd082,0).at(d*.141,2.013,.401).glow());
   b('head','枕翎',m.limb([d*.077,2.077,.31],[d*.116,2.02,-.02],.034,guardianInk,{end:.005,sides:4}));
   b(arm,'折翼肩',m.ball(.21,0x8ca5a1,1).scale(.51,.89,1.84).at(d*.223,1.28,-.18));
   for(let j=0;j<5;j++)b(el,'水翎'+j,m.limb([d*(.24+.018*j),1.36-.052*j,-.20],[d*(.30+.027*j),1.17-.062*j,-.70+.035*j],.071, j%2===0?0xb6c6bb:0x788e90,{end:.005,sides:4}));
 }
 b('spine','墨尾',m.limb([0,1.29,-.42],[0,1.18,-.90],.104,guardianInk,{end:.01,sides:5}));
}
function winch(m:ModelBuilder,p:Skeleton,b:Bind){
 b('root','蟹甲腹',m.ball(.54,0x45504d,1).scale(1.25,.62,.95).at(0,.62,-.01));
 b('spine','绞盘底',m.prism(.39,.13,guardianWood,10).at(0,.86,-.07));b('spine','铜盘毂',m.prism(.14,.28,0xa68857,8).at(0,.97,-.07));
 const rope:Vec3[]=[];for(let i=0;i<=48;i++){const a=i*.39,r=.16+.0038*i;rope.push([Math.sin(a)*r,.93+.018*Math.sin(i*.19),-.07+Math.cos(a)*r]);}
 b('spine','盘缆绳股',m.tube(rope,.041,0xaf8b57,5));
 for(const side of sideNames){const d=side==='R'?-1:1,th='thigh'+side as Joint,sh='shin'+side as Joint,arm='arm'+side as Joint,el='elbow'+side as Joint,hand='hand'+side as Joint;
   for(let j=0;j<3;j++){const z=-.40+j*.24,heel:Vec3=[d*(.74+j*.054),.46,z-.09],toe:Vec3=[d*(1.0+j*.062),.004,z-.20];
     b(th,'缆脚梁'+j,m.limb([d*.35,.56,z],heel,.075,0x715b46,{end:.061,sides:5}));
     b(sh,'吃冰齿'+j,m.limb(heel,toe,.069,steel,{end:.012,sides:5}));
   }
   b(arm,'钳根',m.limb(p[arm],p[el],.143,guardianWood,{end:.102,sides:7}));b(el,'铜关节',m.limb(p[el],p[hand],.119,guardianGold,{end:.10,sides:6}));
   const at=p[hand],big=side==='L'?1.24:.84;b(hand,'钳掌',m.ball(.197*big,0x985c38,1).scale(1,.70,1.37).at(...at));
   for(const jaw of [-1,1])b(jaw===d?(side==='R'?'jawR':'jawL'):hand,'钩钳'+jaw,m.tube([[at[0]+jaw*.08*big,at[1],at[2]+.10],[at[0]+jaw*.20*big,at[1]+.04,at[2]+.34*big],[at[0]+jaw*.13*big,at[1]+.07,at[2]+.52*big]],.062*big,0xb48653,5).material('metal'));
   b('head','眼梗',m.limb([d*.16,.72,.31],[d*.26,.93,.43],.044,guardianWood));b('head','灯眼',m.ball(.058,0xab7d55,0).at(d*.26,.94,.43).glow());
 }
}
function cup(m:ModelBuilder,p:Skeleton,b:Bind){
 limbs(m,p,b,1.17,0x554a45,0x4a4e47);
 b('root','盏腹骨',m.taper(.32,.29,.53,0x615951,8).scale(1,1,.79).at(0,1.03,.015));
 for(let i=0;i<3;i++)b('root','叠釉腹片'+i,m.taper(.19,.33-i*.016,.15,[0xd4c7a7,0xb8c2a8,0xe2d6b5][i],9).scale(1,1,.83).at(0,.88+i*.128,.036));
 b('spine','瓷胸',m.taper(.27,.38,.30,teal,10).scale(1,1,.73).at(0,1.39,0));
 for(const side of sideNames){const d=side==='R'?-1:1,arm='arm'+side as Joint;
   b(arm,'倒扣肩盏',m.taper(.265,.103,.19,0xb3c2aa,9).turn(0,0,d*18).at(d*.35,1.43,0));
   b(arm,'釉唇',m.prism(.266,.046,teal,9).turn(0,0,d*18).at(d*.365,1.35,0));
 }
 b('head','瓷面',m.ball(.203,0xe1d8bd,1).scale(.81,1.10,.84).at(0,1.66,.11));
 b('head','钵冠',m.taper(.14,.224,.15,0x597b75,9).at(0,1.85,.06));
 b('head','钵中暗釉',m.prism(.195,.019,guardianInk,9).at(0,1.924,.06));
 for(const d of [-1,1])b('head','闭睑',m.limb([d*.035,1.667,.274],[d*.103,1.685,.246],.013,guardianInk,{sides:4}));
 b('head','面上金缮',m.tube([[.068,1.81,.217],[.052,1.75,.24],[.085,1.735,.246],[.079,1.70,.261]],.009,guardianGold,4));
 b('handR','长盏柄',m.limb([-.56,.96,.15],[-.58,1.24,.85],.037,guardianWood));
 b('handR','舀水瓢',m.taper(.06,.168,.14,teal,8).turn(-28,0,0).at(-.58,1.24,.86));
}
function eave(m:ModelBuilder,p:Skeleton,b:Bind){
 limbs(m,p,b,.94,0x4b4a48,guardianInk);
 b('root','灰袍',m.taper(.33,.22,.64,0x3e4c57,7).scale(1,1,.67).at(0,.93,0));
 b('spine','木梁胸',m.taper(.22,.37,.47,0x676256,7).scale(1,1,.65).at(0,1.31,0));
 b('head','脊兽面',m.taper(.114,.170,.32,0x9c9d8d,7).scale(1,1,.85).at(0,1.72,.02));
 b('head','压眉瓦',m.wedge(.46,.15,.35,guardianInk).turn(0,9,12).at(0,1.82,.05));
 b('head','断脊',m.limb([-.1,1.87,0],[-.19,2.02,-.07],.041,0x9faa99,{end:.012}));
 for(const side of sideNames){const d=side==='R'?-1:1,arm='arm'+side as Joint,hand='hand'+side as Joint,len=d<0?.82:.59;
   b(arm,'袖檐',m.wedge(len,.21,.51,0x3b5260).turn(0,0,d*18).at(d*.47,1.45,.01));
   for(let j=-2;j<=2;j++)b(arm,'滴水瓦'+j,m.limb([d*.28,1.53,j*.09],[d*(.46+len*.43),1.36,j*.09],.034,j%2?0x6e8284:0x526771,{sides:5}));
   b(hand,'檐刃',m.limb(p[hand],[d*.73,1.21,d<0?1.01:.75],.065,steel,{end:.007,sides:4}));
 }
}
function bell(m:ModelBuilder,p:Skeleton,b:Bind){
 limbs(m,p,b,1.38,0x635546,0x4e5d59);
 b('root','沉木身',m.taper(.34,.29,.45,guardianWood,8).at(0,1.04,0));b('spine','负钟甲',m.taper(.28,.49,.46,0x766b51,8).scale(1,1,.71).at(0,1.36,0));
 b('spine','贯耳肩轴',m.limb([-.6,1.48,-.06],[.6,1.48,-.06],.11,0xa18a60,{sides:8}));
 b('bellYoke','背负悬钟',hollowBell(m,...backBellCenter,1.04,17));
 for(const d of [-1,1])b('spine','负钟背带',m.group(m.limb([d*.29,1.34,.28],[d*.35,1.64,.13],.046,0x8d5d3d,{sides:5}),m.limb([d*.35,1.64,.13],[d*.35,1.64,-.27],.046,0x8d5d3d,{sides:5}),m.limb([d*.35,1.64,-.27],[d*.20,1.67,-.58],.046,0x8d5d3d,{sides:5})));
 b('head','沉木面',m.taper(.15,.185,.31,0x695746,6).at(0,1.70,.18));
 for(const d of [-1,1]){b('head','铸铜钟耳',m.tube([[d*.13,1.75,.14],[d*.23,1.90,.12],[d*.24,2.05,.04],[d*.14,2.08,.00]],.046,guardianGold,5));
   b('head','目缝',m.box(.069,.022,.021,0xab7d55).at(d*.071,1.73,.331).glow());}
 b('handR','槌柄',m.limb([-.70,.96,.17],[-.71,1.26,.86],.063,guardianWood));b('handR','引钟槌',m.prism(.14,.35,0x9e7950,8).turn(74,0,0).at(-.71,1.25,.83));
}
const makers:Record<string,(m:ModelBuilder,p:Skeleton,b:Bind)=>void>={heron,winch,cup,eave,bell};
export const guardianModels=Object.fromEntries(Object.keys(makers).map(id=>[id,defineModel('boss-'+id,m=>{
 makers[id](m,skeletons[id],(j,label,part)=>part.name(j+'/'+label));carving[id]=m.partsOf();
})]));
