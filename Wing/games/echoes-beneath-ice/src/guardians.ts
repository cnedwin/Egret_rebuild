import { defineModel, type ModelBuilder, type ModelPiece, type Vec3 } from './kit/model3d.ts';
import { carving, pivots, polePivots, type Joint } from './models.ts';

type Skeleton=Record<Joint,Vec3>;
const bones=(values:Partial<Skeleton>):Skeleton=>({...pivots,...values});
export const skeletons:Record<string,Skeleton>={
 pole:polePivots,
 heron:bones({root:[0,.91,-.08],spine:[0,1.16,-.13],head:[0,1.94,.32],armR:[-.20,1.33,-.12],armL:[.20,1.33,-.12],elbowR:[-.34,1.15,-.31],elbowL:[.34,1.15,-.31],handR:[-.35,1.03,-.46],handL:[.35,1.03,-.46],thighR:[-.12,.99,-.10],thighL:[.12,.99,-.10],shinR:[-.15,.51,.07],shinL:[.15,.51,.07]}),
 // The lower drum body has its own leg, pincer and jaw anchors.
 winch:bones({root:[0,.43,0],spine:[0,.72,-.10],head:[0,.60,.20],armR:[-.40,.55,.10],armL:[.40,.55,.10],elbowR:[-.53,.43,.25],elbowL:[.53,.43,.25],handR:[-.35,.29,.34],handL:[.35,.29,.34],thighR:[-.30,.50,0],thighL:[.30,.50,0],shinR:[-.49,.39,0],shinL:[.49,.39,0]}),
 cup:bones({head:[0,1.56,.09],armR:[-.40,1.38,0],armL:[.40,1.38,0],elbowR:[-.50,1.10,.07],elbowL:[.50,1.10,.07],handR:[-.56,.98,.25],handL:[.56,.98,.25]}),
 eave:bones({head:[0,1.59,.02],armR:[-.40,1.46,0],armL:[.40,1.46,0],elbowR:[-.50,1.23,.08],elbowL:[.50,1.23,.08],handR:[-.61,1.09,.22],handL:[.61,1.09,.22]}),
 bell:bones({root:[0,.83,0],spine:[0,1.08,0],head:[0,1.68,.13],armR:[-.48,1.44,.02],armL:[.48,1.44,.02],elbowR:[-.64,1.19,.13],elbowL:[.64,1.19,.13],handR:[-.69,.99,.27],handL:[.69,.99,.27]})
};
type KeeperJoint='neck'|'jawR'|'jawL'|'bellYoke';
export type FigureJoint=Joint|KeeperJoint;
type Hinge={id:KeeperJoint;parent:Joint;at:Vec3};
export const hinges:Partial<Record<string,Hinge[]>>={
 heron:[{id:'neck',parent:'spine',at:[0,1.58,.29]}],
 winch:[{id:'jawR',parent:'handR',at:[-.41,.29,.42]},
        {id:'jawL',parent:'handL',at:[.41,.29,.42]}],
 bell:[{id:'bellYoke',parent:'spine',at:[0,1.43,-.10]}]
};
type Bind=(joint:FigureJoint,label:string,piece:ModelPiece)=>ModelPiece;
const ivory=0xc9d4bf,teal=0x487c76,guardianInk=0x2a3942,guardianGold=0xc78c51,guardianWood=0x6e4e3c,steel=0x687b7b;
const sideNames=['R','L'] as const;
function limbs(m:ModelBuilder,p:Skeleton,b:Bind,scale:number,material:number,boot:number){
 for(const side of sideNames){const d=side==='R'?-1:1,th='thigh'+side as Joint,sh='shin'+side as Joint,arm='arm'+side as Joint,el='elbow'+side as Joint,hand='hand'+side as Joint;
   const foot:Vec3=[p[sh][0]+d*.035,.08,p[sh][2]-.04];
   // 盏使的腿瓷、檐羽的长袍和负钟君的宽裤都整个裹住大腿，所以不另做股骨，腿从膝下的胫骨起。
   b(sh,'胫骨',m.limb(p[sh],foot,(p===skeletons.cup?.083:.115)*scale,boot,{end:(p===skeletons.cup?.058:.077)*scale,sides:10}));
   b(sh,'足座',m.box(.20*scale,.14,.31*scale,boot,{bevel:.035}).ground().move(foot[0],0,foot[2]+.04));
   const longSleeve=p===skeletons.eave;
   const elbow:Vec3=longSleeve?[p[el][0],p[el][1],p[el][2]+.045]:p[el];
   const wrist:Vec3=longSleeve?[p[hand][0],p[hand][1],p[hand][2]+.15]:p[hand];
   b(arm,'上臂',m.limb(p[arm],elbow,(longSleeve?.095:.12)*scale,material,{end:(longSleeve?.075:.085)*scale,sides:10}));
   b(el,'腕骨',m.limb(elbow,wrist,(longSleeve?.077:.10)*scale,material,{end:(longSleeve?.060:.072)*scale,sides:10}));
   b(hand,'掌',m.ball(.09*scale,boot,1).scale(1,1,longSleeve?2.5:1).at(...p[hand]));
 }
}
/** 铸钟用离散铜瓣做薄壳，口沿有空腔，钟舌从顶冠贯入。既用于负钟君背负的钟，也用于终殿钟架。 */
export const backBellCenter:Vec3=[0,1.73,-.04];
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
 b('spine','水鸟胸廓',m.ball(.32,0xa6b9ae,2).scale(.84,1.30,1.04).at(0,1.045,-.11));
 b('spine','颈根',m.limb([0,1.32,.06],[0,1.58,.23],.133,ivory,{end:.122,sides:10}));
 b('neck','折颈上节',m.tube([[0,1.56,.23],[0,1.72,.035],[0,1.88,.10],[0,1.98,.30]],.116,ivory,10));
 b('head','鹭首',m.ball(.155,0xe2dfc9,2).scale(.74,.85,.93).at(0,1.99,.36));
 b('head','量水喙',m.limb([0,1.98,.46],[0,1.90,1.34],.082,0xe3ae6b,{end:.006,sides:6}).scale(.78,1.05,1).material('metal'));
 b('head','尺喙中脊',m.limb([0,2.044,.48],[0,1.922,1.28],.022,0xf7d399,{end:.005,sides:4}).material('metal'));
 b('head','尺喙下叶',m.limb([0,1.945,.48],[0,1.78,1.21],.052,0xb57846,{end:.009,sides:6}).scale(.76,1,1).material('metal'));
 for(let i=0;i<5;i++){
   const z=.57+i*.117, y=1.98-(z-.46)*.091;
   const radius=.082-.076*(z-.46)/.88;
   for(const d of [-1,1])b('head','喙侧尺刻'+d+i,m.limb([d*radius*.76,y+radius*.27,z],[d*radius*.88,y-radius*.23,z],.011,guardianInk,{sides:6}));
 }
 for(const side of sideNames){const d=side==='R'?-1:1,th='thigh'+side as Joint,sh='shin'+side as Joint,arm='arm'+side as Joint,el='elbow'+side as Joint;
   b(th,'鹭腿上节',m.limb(p[th],p[sh],.068,0x777059,{end:.052,sides:9}).scale(1,1,1.5));
   b(sh,'鹭膝铜节',m.ball(.052,0xb58654,1).at(...p[sh]).material('metal'));
   b(sh,'细胫',m.limb(p[sh],[d*.19,.065,-.01],.038,0x7c6e55,{end:.030,sides:9}));
   for(let k=-1;k<=1;k++)b(sh,'蹼趾'+k,m.limb([d*.19,.069,-.02],[d*.19+k*.19,.025,.45-Math.abs(k)*.09],.025,0x9d8054,{end:.009,sides:6}).ground());
   b('head','尺根铜铰',m.prism(.075,.033,0xd49658,14).turn(0,0,90).at(d*.12,2.005,.402).material('metal'));
   b('head','铰心铜铆',m.prism(.036,.042,0xf0c288,10).turn(0,0,90).at(d*.122,2.005,.402).material('metal'));
   b('head','眼纹',m.limb([d*.128,2.023,.41],[d*.132,2.00,.36],.031,guardianInk,{sides:6}));b('head','琥珀眼',m.ball(.025,0xffd488,0).at(d*.141,2.013,.401).glow());
   b('head','枕翎',m.limb([d*.077,2.077,.31],[d*.116,2.02,-.02],.034,guardianInk,{end:.005,sides:6}));
   b(arm,'折翼肩',m.ball(.21,0x8ca5a1,2).scale(.63,1.12,.74).at(d*.255,1.26,-.12));
   for(let j=0;j<5;j++)b(el,'水翎'+j,m.limb([d*(.24+.018*j),1.35-.065*j,-.11],[d*(.24+.017*j),.64+.035*j,-.27+.025*j],.071, j%2===0?0xb6c6bb:0x788e90,{end:.005,sides:6}));
 }
 b('spine','墨尾',m.limb([0,1.08,-.23],[0,.40,-.36],.136,guardianInk,{end:.055,sides:8}));
}
function winch(m:ModelBuilder,p:Skeleton,b:Bind){
 // Broad low shell, with a horizontal axle across the back, not a vertical capstan.
 b('root','蟹甲腹',m.ball(.47,guardianInk,2).scale(1.06,.61,.77).at(0,.43,0));
 b('spine','绞盘底',m.box(.65,.11,.34,guardianWood,{bevel:.04}).at(0,.72,-.10));
 b('spine','卷轴',m.limb([-.38,.88,-.10],[.38,.88,-.10],.035,guardianGold,{sides:10}).material('metal'));
 b('spine','铜盘毂',m.prism(.145,.47,guardianGold,12).turn(0,0,90).at(0,.88,-.10).material('metal'));
 // 缆绳一圈圈缠在铜盘毂外面，比毂粗一点才露得出来。
 for(let i=0;i<9;i++)b('spine','盘缆绳股'+i,m.prism(.162,.045,0xaf8b57,12).turn(0,0,90).at(-.20+i*.05,.88,-.10));
 for(const d of [-1,1]){
   b('spine','卷筒缘'+d,m.prism(.19,.04,guardianWood,12).turn(0,0,90).at(d*.25,.88,-.10));
   b('spine','轴架'+d,m.limb([d*.27,.64,-.10],[d*.27,1.06,-.10],.037,guardianGold,{sides:8}).material('metal'));
 }
 for(const side of sideNames){const d=side==='R'?-1:1,th='thigh'+side as Joint,sh='shin'+side as Joint,arm='arm'+side as Joint,el='elbow'+side as Joint,hand='hand'+side as Joint;
   for(let j=0;j<3;j++){const z=-.28+j*.24,heel:Vec3=[d*.49,.39,z],toe:Vec3=[d*.55,.045,z+.03];
     b(th,'缆脚梁'+j,m.limb([d*.30,.50,z],heel,.067,guardianGold,{end:.055,sides:8}).material('metal'));
     b(sh,'吃冰齿'+j,m.limb(heel,toe,.058,steel,{end:.045,sides:8}).material('metal'));
     b(sh,'落爪'+j,m.box(.11,.07,.14,guardianInk,{bevel:.018}).ground().move(toe[0],0,toe[2]));
   }
   b(arm,'钳根',m.limb(p[arm],p[el],.072,guardianWood,{end:.065,sides:8}));
   b(el,'铜关节',m.limb(p[el],p[hand],.075,guardianGold,{end:.07,sides:10}).material('metal'));
   const at=p[hand];b(hand,'钳掌',m.ball(.14,guardianGold,2).scale(1,.8,1.1).at(...at).material('metal'));
   for(const jaw of [-1,1])b(jaw===d?(side==='R'?'jawR':'jawL'):hand,'钩钳'+jaw,m.tube([[at[0]+jaw*.06,at[1],at[2]+.08],[at[0]+jaw*.13,at[1]+.01,at[2]+.22],[at[0]+jaw*.08,at[1]+.02,at[2]+.32]],.045,guardianGold,8).material('metal'));
 }
}
function cup(m:ModelBuilder,p:Skeleton,b:Bind){
 limbs(m,p,b,.80,ivory,guardianInk);
 b('root','盏腹骨',m.prism(.19,.48,ivory,14).scale(1,1,1.16).at(0,1.12,0).material('gem'));
 for(let i=0;i<3;i++){
 b('root','叠釉腹片'+i,m.taper(.225,.265,.055,ivory,14).scale(1,1,.85).at(0,1.01+i*.115,0).material('gem'));
 b('root','釉口'+i,m.prism(.27,.018,guardianGold,14).scale(1,1,.85).at(0,1.035+i*.115,0).material('metal'));
 }
 b('root','腹盏',m.taper(.19,.28,.16,guardianInk,14).scale(1,1,.87).at(0,.91,0).material('gem'));
 b('root','束腰绳',m.prism(.235,.09,guardianWood,12).scale(1,1,.8).at(0,.80,0));
 b('spine','瓷胸',m.taper(.195,.225,.29,ivory,14).scale(1,1,.90).at(0,1.37,0).material('gem'));
 for(const side of sideNames){const d=side==='R'?-1:1,arm='arm'+side as Joint,th='thigh'+side as Joint;
 b(arm,'倒扣肩盏',m.taper(.18,.08,.15,guardianInk,14).scale(1,1,.89).turn(0,0,d*15).at(d*.32,1.43,0).material('gem'));
 b(arm,'釉唇',m.prism(.185,.025,guardianGold,14).scale(1,1,.89).turn(0,0,d*15).at(d*.33,1.36,0).material('metal'));
 b(th,'腿瓷',m.limb(p[th],p['shin'+side as Joint],.115,ivory,{end:.10,sides:10}).material('gem'));
 }
 for(let i=0;i<10;i++){const a=i*Math.PI/5,n=a+Math.PI/5,pt=(t:number,r:number,y:number):Vec3=>[Math.sin(t)*r,y,Math.cos(t)*r*.8];
 b('root','破裙'+i,m.hull([pt(a,.23,.80),pt(n,.23,.80),pt(a,.28,.54),pt(n,.28,.55),pt((a+n)/2,.26,.43+.045*(i%3))],guardianWood));}
 b('head','领盏',m.taper(.16,.25,.17,guardianInk,14).scale(1,1,.62).at(0,1.55,.025).material('gem'));
 b('head','瓷面',m.ball(.186,ivory,2).scale(.99,1.04,.99).at(0,1.76,.055).material('gem'));
 b('head','束髻',m.ball(.081,guardianWood,1).at(0,1.975,-.015));
 for(const i of [0,1])b('head','髻后红绳'+i,m.tube([[.025,1.98,-.02],[.13+i*.025,1.94,-.18],[.24-i*.025,1.83+i*.06,-.34]],.015,guardianWood,6));
 b('head','瓷须',m.taper(.012,.07,.16,ivory,10).scale(1,1,.55).at(0,1.60,.18).material('gem'));
 b('handR','长盏柄',m.limb([-.56,.96,.15],[-.58,1.24,.85],.037,guardianWood,{sides:10})).held();
 b('handR','柄头铜箍',m.limb([-.577,1.20,.76],[-.58,1.23,.83],.044,guardianGold,{sides:10}).material('metal')).held();
 b('handR','舀水瓢',m.lathe([[0,-.07],[.07,-.065],[.145,-.01],[.172,.07],[.152,.07],[.125,.005],[0,-.045]],teal,14).turn(-28,0,0).at(-.58,1.24,.86).material('gem')).held();
}
function eave(m:ModelBuilder,p:Skeleton,b:Bind){
 limbs(m,p,b,.65,guardianInk,guardianInk);
 b('root','灰袍',m.taper(.275,.19,1.12,guardianInk,12).scale(1,1,.92).at(0,.79,0));
 b('spine','木梁胸',m.taper(.19,.255,.40,guardianWood,10).scale(1,1,.65).at(0,1.32,0));
 b('head','颈',m.prism(.075,.18,ivory,10).at(0,1.55,0));
 b('head','檐下垂发',m.taper(.105,.125,.38,guardianInk,10).scale(1,1,.72).at(0,1.64,-.085));
 b('head','脊兽面',m.taper(.115,.155,.26,ivory,10).scale(1,1,.85).at(0,1.69,.03));
 // Two pagoda roofs, each with upturned corners.
 for(let tier=0;tier<2;tier++){const y=1.81+tier*.13,r=tier?.39:.40,top=tier?.045:.16;
 for(let i=0;i<8;i++){const a=i*Math.PI/4,n=a+Math.PI/4,pt=(t:number,rad:number,h:number):Vec3=>[Math.sin(t)*rad,h,Math.cos(t)*rad*.83];
 b('head','瓦帽'+tier+'-'+i,m.hull([pt(a,r,y+.045*Math.abs(Math.sin(2*a))),pt(n,r,y+.045*Math.abs(Math.sin(2*n))),pt(a,r*.63,y+.045),pt(n,r*.63,y+.045),pt(a,top,y+.12),pt(n,top,y+.12)],guardianInk));}}
 // 帽圈坐在脊兽面顶上、藏在下层瓦檐下面，托住两层瓦帽和帽脊芯，帽子才不悬空。
 b('head','帽圈',m.prism(.168,.12,guardianInk,12).scale(1,1,.83).at(0,1.86,0));
 b('head','帽脊芯',m.prism(.042,.27,guardianGold,10).at(0,1.995,0).material('metal'));
 // 宝顶比帽脊芯粗，包住它的顶端，帽子不因此变高，设定图的上色仍然对得上。
 b('head','宝顶',m.ball(.052,guardianGold,2).at(0,2.078,0).material('metal'));
 // Five overlapping courses form the long asymmetric tile mantle.
 for(let tier=0;tier<5;tier++)for(let i=0;i<7;i++){
 const a=-1.8+i*.52,n=a+.52,upper=1.51-tier*.22,lower=upper-.30,r=.25+tier*.012,edge=.38+tier*.006;
 const pt=(t:number,rad:number,y:number):Vec3=>[Math.sin(t)*rad,y,-Math.cos(t)*rad*.90];
 // 每片瓦朝里有一面，下一层瓦的上沿顶着它，五层瓦连成一整件披肩。
 b('spine','叠瓦披'+tier+'-'+i,m.hull([pt(a,r,upper),pt(n,r,upper),pt(a,r+.02,lower+.10),pt(n,r+.02,lower+.10),pt(a,edge,lower+.025),pt(n,edge,lower),pt((a+n)/2,edge+.012,lower+.13)],tier%2?guardianWood:0x936346));
 }
 for(const side of sideNames){
   const d=side==='R'?-1:1,hand='hand'+side as Joint,tipPt:Vec3=[d*.73,1.21,d<0?1.01:.75];
   b(hand,'檐刃护格',m.prism(.072,.028,guardianGold,8).at(p[hand][0],p[hand][1]+.02,p[hand][2]+.06).material('metal')).held();
   b(hand,'檐刃',m.limb(p[hand],tipPt,.062,0xc5d6dc,{end:.006,sides:4}).scale(.52,1.18,1).material('metal')).held();
 }
}
function bell(m:ModelBuilder,p:Skeleton,b:Bind){
 limbs(m,p,b,.88,guardianWood,guardianInk);
 b('root','沉木身',m.taper(.255,.23,.44,guardianWood,10).scale(1,1,.78).at(0,1.02,0));
 b('spine','负钟甲',m.taper(.235,.32,.37,guardianWood,10).scale(1,1,.70).at(0,1.32,0));
 for(const side of sideNames){const d=side==='R'?-1:1,th='thigh'+side as Joint;
 b(th,'宽裤',m.limb(p[th],[d*.16,.43,.02],.168,guardianInk,{end:.15,sides:10}).scale(1,1,1.22));
 b('spine','破肩布'+side,m.taper(.15,.11,.29,guardianWood,10).scale(1,1,.8).at(d*.32,1.32,0));}
 for(let i=0;i<10;i++){const a=i*Math.PI/5,n=a+Math.PI/5,pt=(t:number,r:number,y:number):Vec3=>[Math.sin(t)*r,y,Math.cos(t)*r*.78];
 b('root','长袍'+i,m.hull([pt(a,.24,1.00),pt(n,.24,1.00),pt(a,.29,.62),pt(n,.29,.64),pt((a+n)/2,.27,.55+.035*(i%3))],guardianInk));}
 b('head','沉木面',m.taper(.11,.135,.26,guardianWood,10).scale(1,1,.75).at(0,1.65,.22));
 // Thin bell shell sits over and behind the head, leaving a face window.
 const [x,y,z]=backBellCenter,pt=(a:number,r:number,h:number):Vec3=>[x+Math.sin(a)*r,y+h,z+Math.cos(a)*r];
 for(let i=0;i<12;i++){const a=i*Math.PI/6,n=a+Math.PI/6;
 for(const [lo,hi,rb,rt] of [[-.36,-.15,.37,.33],[-.15,.10,.33,.27],[.10,.27,.27,.20]]){
 if((i===0||i===11)&&lo<.10)continue;
 b('bellYoke','背负悬钟'+i+'-'+lo,m.hull([pt(a,rb,lo),pt(n,rb,lo),pt(a,rt,hi),pt(n,rt,hi),pt(a,rb-.025,lo),pt(n,rb-.025,lo),pt(a,rt-.025,hi),pt(n,rt-.025,hi)],lo<-.2?0xb88b5d:steel).material('metal'));}}
 b('bellYoke','钟冠',m.prism(.20,.055,guardianGold,14).at(x,y+.29,z).material('metal'));
 b('bellYoke','提梁',m.tube([[-.167,y+.31,z],[-.167,y+.41,z],[.167,y+.41,z],[.167,y+.31,z]],.025,guardianGold,8).material('metal'));
 for(const d of [-1,1])b('spine','负钟背带',m.limb([d*.18,1.05,-.18],[d*.25,1.46,-.24],.032,guardianWood,{sides:8}));
 b('handR','槌柄',m.limb([-.70,.96,.17],[-.71,1.26,.86],.056,guardianWood,{sides:10})).held();
 b('handR','引钟槌',m.prism(.14,.35,0x9e7950,12).turn(74,0,0).at(-.71,1.25,.83)).held();
 for(const s of [-1,1])b('handR','撞槌铜箍'+s,m.prism(.148,.042,guardianGold,12).turn(74,0,0).at(-.71,1.25+s*.032,.83+s*.11).material('metal')).held();
}
const makers:Record<string,(m:ModelBuilder,p:Skeleton,b:Bind)=>void>={heron,winch,cup,eave,bell};
export const guardianModels=Object.fromEntries(Object.keys(makers).map(id=>[id,defineModel('boss-'+id,m=>{
 makers[id](m,skeletons[id],(j,label,part)=>part.name(j+'/'+label));carving[id]=m.partsOf();
})]));
