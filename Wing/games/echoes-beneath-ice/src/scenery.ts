// SPDX-License-Identifier: Apache-2.0
import { defineModel, type ModelKind, type Vec3 } from './kit/model3d.ts';
import { dockModel, postModel, hallModel, shoreModel, pineModel, plumModel, paperLamp, snowRoof } from './shoreline.ts';
import { hollowBell } from './guardians.ts';
import { createGeometry3D,createUnlitMaterial3D,Mesh3D,type Material3D,type Play3DGame,type PlayThing3D } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { catalog,type arenaFor } from './data.ts';
import { landingRadius,postObscuresDuel,postOpacity,type StandingBounds,type ViewPoint } from './sightlines.ts';

const stone = 0x475966, wood = 0x533332, red = 0x87372a, brass = 0xce9250, snow = 0xd5e5e4, ink = 0x273138;

const gauge = defineModel('gauge-post', m => {
  m.box(.936,.182,.912,stone,{bevel:.076}).ground().name('水尺础');
  m.taper(.43,.294,.156,0x616e6d,8).at(0,.243,0).name('覆莲');
  m.box(.39,2.19,.39,0x849b9b,{bevel:.046}).at(0,1.394,0).name('凿石量水柱');
  for (const y of [.356,2.383]) m.box(.428,.069,.428,ink).at(0,y,0).name('铁箍');
  // 第六、七凿之间正对涨水留环。从尺线或寺门望去，都能读出长短刻度。
  for (let side=0;side<4;side++) {
    const a=side*Math.PI/2;
    for (let i=0;i<11;i++) {
      const major = i%3===0;
      m.box(major?.282:.15,major?.051:.035,.034,major?0x4a2c23:0x283b42)
        .turn(0,side*90,0).at(.199*Math.sin(a),.478+i*.18,.199*Math.cos(a)).name('深浅凿痕');
    }
  }
  m.box(.474,.078,.474,brass,{bevel:.016}).at(0,1.468,0).material('metal').name('涨水留环');
  for (const s of [-1,1]) {
    m.ball(.044,brass,0).at(.238*s,1.468,0).material('metal').name('铜钮');
    m.rock(.35,.085,.46,snow,{seed:s+12}).at(.282*s,.194,.189).name('积霜');
  }
  m.box(.506,.081,.506,ink,{bevel:.015}).at(0,2.486,0).name('冠托');
  m.taper(.422,.145,.131,0xa4663a,4).turn(0,45,0).at(0,2.578,0).material('metal').name('铜表冠');
  m.taper(.362,.122,.131,snow,4).turn(0,45,0).at(0,2.625,0).name('四阿冠雪');
  m.taper(.075,.026,.16,brass,6).at(0,2.76,0).material('metal').name('冠顶');
});

const capstan = defineModel('capstan', m => {
  m.prism(1.18,.221,stone,12).ground().name('条石基座');
  m.taper(.82,.655,.282,ink,10).at(0,.328,0).name('覆盆盘座');
  m.ring(12,.822,()=>m.box(.138,.147,.18,0x514849).at(0,.248,0).material('metal').name('止退铁棘齿'));
  for (const x of [-.62,.64]) m.rock(.54,.118,.49,snow,{seed:x<0?2:5}).at(x,.245,.658).name('盘下积雪');
  const hub = m.prism(.50,.95,wood,12).at(0,.822,0).name('倾斜盘芯');
  const parts = [hub];
  for (const y of [.521,1.176]) parts.push(m.prism(.625,.088,brass,12).at(0,y,0).material('metal').name('青铜束环'));
  for (let j=0;j<4;j++) parts.push(m.taper(.587,.574,.128,j%2?0xa47c52:0xb2885a,12)
    .at(0,.632+j*.133,0).name('盘绳'));
  parts.push(m.tube([[.52,1.055,.18],[.429,.957,.451],[.254,.852,.597],[.363,.689,.548],[.506,.721,.359],
    [.397,.95,.458],[.237,.957,.576],[.146,.67,.607]],.066,0xcba16b,5).name('绞缆结'));
  parts.push(m.taper(.84,.806,.154,0x774b34,12).at(0,1.282,0).name('压盘'));
  for (let i=0;i<3;i++) {
    const angle=i*Math.PI/3;
    parts.push(m.box(2.37,.126,.132,0x694330,{bevel:.023}).turn(0,60*i,0).at(0,1.386,0).name('扳梢横木'));
    for (const s of [-1,1]) parts.push(m.box(.135,.143,.149,brass).turn(0,60*i,0)
      .at(s*1.151*Math.cos(angle),1.386,-s*1.151*Math.sin(angle)).material('metal').name('铜包梢'));
  }
  parts.push(m.taper(.216,.151,.343,brass,10).at(0,1.5,0).material('metal').name('盘轴'));
  parts.push(m.dome(.158,snow,8).scale(1,.55,1).at(0,1.689,0).name('新雪'));
  m.group(...parts).turn(-4,0,8);
});

const basin = defineModel('basin', m => {
  m.taper(.895,.725,.255,stone,8).ground().name('八角承盘');
  m.prism(.756,.038,snow,8).at(0,.245,0).name('承盘积雪');
  m.taper(.35,.47,.136,0x467166,10).at(0,.797,0).name('盏托');
  for (let i=0;i<3;i++) {
    const a=i*Math.PI*2/3, dx=Math.cos(a), dz=Math.sin(a);
    m.limb([dx*.57,.214,dz*.57],[dx*.348,.847,dz*.348],.119,0x72543d,{end:.092,sides:8}).name('三足兽腿');
    m.prism(.142,.052,brass,8).at(dx*.456,.529,dz*.456).material('metal').name('足节铜箍');
  }
  // 逐瓣围成真空腔，断口在朝湖的一瓣，补钉和釉下的胎土都能从侧面看见。
  const point=(k:number,r:number,h:number):Vec3 => [r*Math.sin(k*Math.PI/8),h,r*Math.cos(k*Math.PI/8)];
  for (let i=0;i<16;i++) {
    const broken = i===2;
    const band=(y:number,r:number,h:number,r2:number,color:number) =>
      m.hull([i,i+1].flatMap(k=>[point(k,r,y),point(k,r-.072,y),point(k,r2,h),point(k,r2-.072,h)]),color);
    band(.817,.423,1.09,.82,0x508a83).material('gem').name('影青弧腹');
    band(1.09,.82,broken?1.307:1.415,broken?.917:.967,i%3?0x84b9aa:0x94c4b7).material('gem').name('上釉');
    if (broken) band(1.305,.917,1.333,.918,0xb78162).name('缺口陶胎');
    else band(1.405,.982,1.462,.987,0xe0ddbd).name('口沿白釉');
  }
  m.prism(.847,.031,0x3e6e7a,16).at(0,1.273,0).material('gem').name('盏中寒泉');
  m.rock(.45,.057,.39,0xabbfc2,{seed:6}).at(.255,1.297,-.14).name('浮冰');
  for (const i of [2,3]) m.limb(point(i,.80,1.041),point(i,.949,1.321),.025,brass,{sides:5}).material('metal').name('锔盏');
});

const gate = defineModel('gate', m => {
  for (const s of [-1,1]) {
    const x=1.78*s;
    m.box(.86,.254,.966,stone,{bevel:.06}).ground().move(x,0,0).name('须弥墩');
    m.box(.844,.052,.922,snow).at(x,.253,0).name('墩上薄雪');
    m.taper(.417,.297,.237,0x687878,8).at(x,.385,0).name('莲瓣柱础');
    m.prism(.195,2.286,red,8).at(x,1.58,0).name('朱柱');
    for (const y of [.552,2.354]) m.prism(.215,.081,brass,8).at(x,y,0).material('metal').name('包铜');
    m.box(.465,.182,.575,wood).at(x,2.711,0).name('栌斗');
    m.box(.775,.128,.852,0x956649).at(x,2.829,0).name('华栱');
    m.box(.54,.182,1.241,wood).at(x,2.948,0).name('昂嘴');
    m.limb([x,2.06,0],[s*1.162,2.516,0],.102,wood,{end:.067}).name('雀替');
    m.box(.157,.272,.677,brass).at(s*2.155,3.016,0).material('metal').name('铜包梁头');
    m.prism(.021,.28,wood,5).at(s*1.131,2.719,.303).name('悬索');
    paperLamp(m,s*1.131,2.268,.303,1.16);
  }
  m.box(3.964,.184,.344,wood).at(0,2.523,0).name('额枋');
  m.box(4.44,.223,.65,wood).at(0,3.04,0).name('承檐梁');
  m.box(1.393,.574,.214,0x293f43,{bevel:.034}).at(0,2.751,.244).name('寒玉匾');
  for (const y of [2.496,3.006]) m.box(1.396,.048,.059,brass).at(0,y,.348).name('铜压边');
  m.box(.215,.215,.04,brass).turn(0,0,45).at(0,2.746,.352).name('方胜');
  snowRoof(m,3.05,2.771,.935,1.834,.06,.65);
});

const gallery = defineModel('gallery', m => {
  m.box(2.618,.268,5.998,stone,{bevel:.053}).ground().name('廊台');
  m.box(2.635,.054,5.986,0xaabec6).at(0,.255,0).name('雪沿');
  m.box(2.34,.083,5.993,0x695044).at(0,.309,0).name('木地栿');
  for (const s of [-1,1]) {
    const x=.83*s;
    for (const z of [-2.43,2.43]) {
      m.taper(.264,.195,.231,0x727b79,8).at(x,.429,z).name('柱础');
      m.prism(.144,2.18,red,8).at(x,1.572,z).name('廊柱');
      m.prism(.165,.074,brass,8).at(x,.646,z).name('铜束脚');
      m.limb([x,2.08,z],[x,2.68,z*.72],.078,0x774531,{end:.109}).name('雀替斜撑');
      m.box(.44,.19,.502,wood).at(x,2.633,z).name('斗栱');
      m.box(.82,.157,.329,0x936649).at(x,2.782,z).name('横栱');
    }
    m.box(.143,.116,4.915,wood).at(x,.496,0).name('横槛');
    m.row(9,[0,0,.46],() => m.box(.078,.44,.084,red).at(x,.69,0).name('栏杆'));
    m.box(.17,.091,4.879,0x794434).at(x,.909,0).name('美人靠');
    m.box(.179,.046,4.828,snow).at(x,.967,0).name('扶栏积雪');
  }
  m.box(2.19,.247,5.981,wood).at(0,2.902,0).name('檐下枋');
  for (const z of [-1.74,1.74]) {
    m.prism(.021,.24,wood,4).at(-.88,2.685,z).name('灯索');
    paperLamp(m,-.88,2.278,z,1.06);
  }
  // 内外两道坡面在高窗间错开。每一跨的出挑都止于下一跨的梁端。
  m.box(.94,.543,5.982,0x462d2a).at(.048,3.202,0).name('夹层');
  m.box(.046,.224,5.842,0xe48946).at(-.439,3.298,0).glow().name('天窗纸');
  m.row(11,[0,0,.54],() => m.box(.056,.305,.068,wood).at(-.466,3.307,0).name('天窗格'));
  for (const s of [-1,1]) {
    const h=s<0?2.958:2.871;
    m.box(1.541,.147,5.996,ink).turn(0,0,-s*11).at(.944*s,h+.13,0).name('廊下檐');
    m.box(1.481,.047,5.993,0xb5c9cf).turn(0,0,-s*11).at(.956*s,h+.223,0).name('瓦上积雪');
    m.box(1.276,.146,5.996,ink).turn(0,0,-s*18).at(.568*s,3.593,0).name('廊上檐');
    m.box(1.237,.063,5.991,snow).turn(0,0,-s*18).at(.568*s,3.686,0).name('上檐覆雪');
    for (const z of [-2.74,2.74]) m.limb([s*1.54,h,z*.92],[s*1.83,h+.28,z*1.081],
      .076,ink,{end:.028}).name('翘角');
  }
  m.box(.19,.19,5.995,ink).at(0,3.857,0).name('廊脊');
  m.box(.158,.056,5.994,snow).at(0,3.973,0).name('脊雪');
});

const frame = defineModel('bell-frame', m => {
  m.box(5.695,.384,2.373,stone,{bevel:.083}).ground().name('殿后钟台');
  m.box(5.69,.098,2.369,0xacbfc5).at(0,.372,0).name('霜台');
  for (const s of [-1,1]) {
    const x=s*1.946;
    m.taper(.426,.324,.243,0x637477,8).at(x,.512,0).name('钟架础');
    m.prism(.228,3.52,red,8).at(x,2.36,0).name('钟柱');
    m.limb([x,2.927,0],[s*1.147,3.839,0],.106,wood,{end:.074}).name('八字撑');
    for (const t of [-1,1]) m.limb([x,.38,.936*t],[x,1.936,0],.095,wood,{end:.073}).name('夹柱');
    for (const y of [.756,.925,3.536]) m.prism(.251,.079,brass,8).at(x,y,0).material('metal').name('铜箍');
    m.box(.488,.464,.659,wood).at(x,3.984,0).name('抱梁斗');
    m.box(.185,.424,.554,brass).at(s*2.409,3.969,0).material('metal').name('梁头');
    m.limb([s*2.36,4.031,0],[s*2.74,4.357,0],.161,wood,{end:.061}).name('卷云抱头');
    m.prism(.027,.399,red,5).at(s*2.414,3.598,0).name('朱绳');
    paperLamp(m,s*2.414,3.093,0,1.13);
  }
  m.box(5.231,.369,.49,wood,{bevel:.04}).at(0,3.977,0).name('承钟横轴');
  m.box(5.185,.089,.495,snow).at(0,4.191,0).name('梁上残雪');
  m.prism(.139,.584,brass,8).at(0,3.572,0).material('metal').name('悬钟索');
  hollowBell(m,0,2.572,0,2.22,0).name('钟瓣与悬舌');
});
export const landmarkModels:Record<string,ModelKind>={'gauge-post':gauge,capstan,basin,gate,gallery,'bell-frame':frame,dock:dockModel,'reed-post':postModel,'bell-hall':hallModel};
type Arena=ReturnType<typeof arenaFor>;

// 按岸线切向落石。负角在西，开局的横镜从东岸看过去，正对西侧空出的水道。
type Bank = [angle:number, tree?:'pine'|'plum', size?:number, setback?:number];
const banks:Record<string,Bank[]> = {
  pole: [[-2.37,'pine',1.32],[-2.02,'pine',.87],[-1.736,'pine',.61,3.3],[-1.12],[-.742,'plum',.931],[-.21,'pine',1.11],[.68,'pine',.92],[1.35],[2.61,'pine',.76]],
  heron: [[-2.23,'pine',1.44],[-1.84,'pine',.76,1.1],[-1.46],[-.738,'plum',1.01],[-.39,'pine',.94],[.44],[.91,'pine',1.04],[2.27]],
  winch: [[-2.29,'plum',1.11],[-1.76],[-1.53,'pine',1.38,2.3],[-1.16],[-.82,'pine',.86],[-.54,'pine',1.26,2],[.22],[1.72,'pine',.78],[2.8]],
  cup: [[-2.3,'pine',1.33],[-1.91,'plum',1.14],[-1.49],[-1.04,'plum',.83],[-.63,'plum',1.29],[.59,'plum',1.24],[.89,'pine',1.31],[1.36],[2.03,'plum',.76]],
  eave: [[-2.68,'plum',.98],[-2.16,'pine',1.27],[-1.64],[-1.01,'pine',1.12],[-.51,'plum',1.16],[-.04],[.39,'pine',1.25],[1.36,'plum',1.17],[2.86,'pine',.95]],
  bell: [[-1.63,'pine',.79],[-1.18,'plum',.92],[-.84,'pine',1.39],[-.51,'pine',.9],[.51,'plum',1.21],[.83,'pine',1.37],[1.19,'pine',.86],[1.66],[2.56,'plum',.89]]
};

/** 槽模型共用材质。每根柱只在半透明期间换上自己的副本，完整显示时仍参加原材质的批次。 */
function fadingPost(thing:PlayThing3D) {
 let opacity=1;
 const surfaces=new Map<Mesh3D,{solid:Mesh3D['material'];fade:Mesh3D['material'];shadow:boolean}>();
 const paints=new Map<Material3D,Material3D>();
 function translucent(solid:Material3D) {
   const known=paints.get(solid);
   if(known)return known;
   const fade=solid.clone();
   fade.alphaMode='blend';fade.depthWrite=false;
   paints.set(solid,fade);
   return fade;
 }
 return {
   update(blocked:boolean,dt:number){
     const next=postOpacity(opacity,blocked,dt);
     if(next===opacity)return;
     // 已换入的网格也可能在淡出半途才挂到槽节点。按实例登记，无须动其他桩的共享材质。
     if(next<1)thing.node.traverse(node=>{
       if(!(node instanceof Mesh3D)||surfaces.has(node))return;
       const solid=node.material;
       const fade=Array.isArray(solid)?solid.map(translucent):translucent(solid);
       surfaces.set(node,{solid,fade,shadow:node.castShadow});
       node.material=fade;node.castShadow=false;
     });
     if(opacity===1 || next===1)for(const [mesh,s] of surfaces){
       mesh.material=next===1?s.solid:s.fade;
       mesh.castShadow=next===1 && s.shadow;
     }
     opacity=next;
     thing.visible=opacity>0;
     for(const [original,fade] of paints)fade.opacity=original.opacity*opacity;
   },
   dispose(){
     for(const [mesh,s] of surfaces){mesh.material=s.solid;mesh.castShadow=s.shadow;}
     for(const material of paints.values())material.dispose();
   }
 };
}
// The bank carries its own reed bed. Root deltas are zero, even in the strongest gust.
// Morph targets keep the geometry resident while the entire shore shares two wind weights.
function winterReeds(){
 const positions:number[]=[],colors:number[]=[],bend:number[]=[],flutter:number[]=[];
 const vertex=(x:number,y:number,z:number,weight:number,hue:number,variation:number)=>{
   positions.push(x,y,z);
   const tint=(hue>>16&255)/255,green=(hue>>8&255)/255,blue=(hue&255)/255;
   colors.push(tint**2.2,green**2.2,blue**2.2);
   bend.push(.148*weight,-.031*weight,-.049*weight);
   flutter.push(.064*variation*weight,0,.051*variation*weight);
 };
 for(const [k,[cx,cz]] of [[-.93,.38],[-1.43,-.15],[.82,-.39],[1.55,-.08]].entries()){
   for(let j=0;j<23;j++){
     const a=j*2.4+k*2,dx=Math.cos(a),dz=Math.sin(a);
     const x=cx+dx*(.1+.16*(j%6)/5),z=cz+dz*.19;
     const h=(.42+.59*(.5+.5*Math.sin(j*38.1+k)))*(k===3?.75:1);
     const w=j%3===0?.041:.025;
     const reed=(u:number,side:number,width:number,tint:number)=>{
       const sway=u*u,wide=width*side;
       vertex(x+(.16+dx*.28)*sway-dz*wide,.91+h*u,z+dz*.26*sway+dx*wide,sway,tint,dx);
     };
     const stalk=j%4===0,tip=stalk?0xf2cd8a:j%3?0xa58458:0xcab67c;
     reed(0,-1,w,0x473e39);reed(0,1,w,0x473e39);reed(.61,-1,w*.57,0x97714d);
     reed(.61,-1,w*.57,0x97714d);reed(0,1,w,0x473e39);reed(.61,1,w*.57,0xb29361);
     reed(.61,-1,w*.57,0x967342);reed(.61,1,w*.57,0xb1975e);reed(1,0,0,tip);
     if(stalk){
       reed(.86,0,0,0x9a7144);reed(1,-1,.045,tip);reed(1,1,.045,tip);
       reed(1,-1,.045,tip);reed(1,1,.045,tip);reed(1.19,0,0,0xffedc0);
     }
   }
 }
 const geometry=createGeometry3D({positions,colors});
 geometry.setMorphTargets([{name:'wind',position:new Float32Array(bend)},{name:'gust',position:new Float32Array(flutter)}]);
 const material=createUnlitMaterial3D({vertexColors:true,side:'double'});
 const clumps:Mesh3D[]=[];
 let clock=0;
 return {
   plant(bank:PlayThing3D){
     const clump=new Mesh3D(geometry,material);
     clump.name='风苇';clump.castShadow=true;
     // 变换的轴心在根部，长短不同的苇丛仍落在同一雪壳上。
     const h=.91+.19*Math.sin(clumps.length*2.37);
     clump.setScale(1,h,1);
     clump.setPosition(0,.91*(1-h),0);
     bank.node.addChild(clump);clumps.push(clump);
   },
   sway(dt:number,quiet:boolean){
     if(!quiet)clock+=dt;
     for(let i=0;i<clumps.length;i++){
       const phase=clock*1.68+i*1.81;
       clumps[i].morphWeights[0]=quiet?.24:.45+.24*Math.sin(phase)+.21*Math.sin(phase*.63);
       clumps[i].morphWeights[1]=quiet?0:.49+.45*Math.sin(phase*2.81);
     }
   },
   dispose(){for(const clump of clumps)clump.removeFromParent();geometry.dispose();material.dispose();}
 };
}
export function shoreLayout(game:Play3DGame,w:WingContext<Play3DGame>,arena:Arena){
 const obstacles:(StandingBounds & {thing:PlayThing3D;tree?:PlayThing3D;post?:ReturnType<typeof fadingPost>})[]=[];
 const grass=winterReeds();
 for(const [i,p] of arena.landmarks.entries()){
   const m=landmarkModels[p.slot];if(!m)continue;
   const [width,height,depth]=m.size,opts={id:arena.id+'-'+p.slot+'-'+i,width,height,depth,fallback:()=>m.add(game)};
   // 字面槽名让 Wing 能逐型替换；位置、重复次数和选择均取自这一关的数据行。
   const thing=w.slot3d(p.slot,opts);
   thing.x=p.x;thing.z=p.z;thing.y=p.slot==='dock'?-.88:p.slot==='reed-post'?-.21:-.08;
   if('scale' in p && typeof p.scale==='number')thing.scale=p.scale;
   thing.rotationY=p.slot==='gallery'&&p.x<0?180:p.slot==='dock'&&arena.bossId==='winch'?31:p.slot==='bell-hall'?-10:0;
   obstacles.push({x:p.x,z:p.z,r:Math.hypot(width,depth)*.50*thing.scale,bottom:thing.y,top:thing.y+height*thing.scale,thing,
       post:p.slot==='gauge-post'||p.slot==='reed-post'?fadingPost(thing):undefined});
   if(['bell-hall','bell-frame','basin','gate','capstan'].includes(p.slot))game.lamp(0xeab67d,{x:p.x,y:1.7,z:p.z+.72},{range:4.6,intensity:p.slot==='bell-hall'?.64:1.75});
 }

 const natural = !w.asset('shore');
 for (const [i,[a,tree,size=1,extra=0]] of (banks[arena.bossId]??banks.pole).entries()) {
   const rock=w.slot3d('shore',{id:'shore-'+i,width:6.2,height:1,depth:3.07,fallback:()=>shoreModel.add(game)});
   const offset=extra+(arena.shape==='rect'?2.25:0);
   rock.x=Math.sin(a)*(arena.halfX+4.7+offset);
   rock.z=-Math.cos(a)*(arena.halfZ+4.9+offset);
   rock.y=-.79+(i%3)*.046;
   rock.rotationY=-a*180/Math.PI+9*Math.sin(i*7.3);
   rock.scaleX=1.046+(i%3)*.13;
   // 树保持独立的长宽比，但和脚下的岸石一起避让镜头，避免石岸消失后露出悬空的根。
   const bank:typeof obstacles[number]={x:rock.x,z:rock.z,r:Math.hypot(6.4*rock.scaleX,3.2)*.5,
     bottom:rock.y,top:rock.y+1.36,thing:rock};
   obstacles.push(bank);
   if (!natural) continue;
   grass.plant(rock);
   if (!tree) continue;
   const model=tree==='pine'?pineModel:plumModel;
   const plant=model.add(game);
   plant.x=rock.x; plant.z=rock.z; plant.y=rock.y+.871;
   plant.scale=size; plant.rotationY=rock.rotationY+(tree==='pine'?i*97:i%2?180:0);
   const [width,height,depth]=model.size;
   bank.tree=plant;
   bank.r=Math.max(bank.r,Math.hypot(width,depth)*size*.55);
   bank.top=plant.y+height*size;
 }
 // 远岸副殿借用钟殿的瓦脊和格窗，换装时与主殿共用一个槽。
 if (arena.bossId==='pole') {
   const [width,height,depth]=hallModel.size;
   const shrine=w.slot3d('bell-hall',{id:'wharf-west-hall',width,height,depth,fallback:()=>hallModel.add(game)});
   shrine.x=-21.4;shrine.z=-3.42;shrine.y=-.36;shrine.rotationY=66;shrine.scale=.78;
   obstacles.push({x:shrine.x,z:shrine.z,r:Math.hypot(width,depth)*.5*shrine.scale,bottom:shrine.y,top:shrine.y+height*shrine.scale,thing:shrine});
 }
 return {obstacles,sway:grass.sway,clearView(camera:ViewPoint,hx:number,hz:number,bx:number,bz:number,dt:number,duel:boolean){
   const {x:cx,z:cz}=camera;
   const landing=landingRadius(catalog.playerStats[0]);
   // 镜头到剑手、首领各取一条逐渐加宽的通道，涵盖出刀距离和脚下的裂冰，包含相机落在建筑包围圆内的情形。
   const blocked=(o:typeof obstacles[number],x:number,z:number)=>{
     const dx=x-cx,dz=z-cz,len=Math.hypot(dx,dz)||1;
     const along=((o.x-cx)*dx+(o.z-cz)*dz)/len;
     if(along< -o.r||along>len+o.r*.35)return false;
     const t=Math.max(0,Math.min(1,along/len)),gap=Math.hypot(o.x-cx-dx*t,o.z-cz-dz*t);
     return gap<o.r+.55+1.65*t;
   };
   for(const o of obstacles){
     if(o.post && duel){
       o.post.update(postObscuresDuel(camera,o,hx,hz,bx,bz,landing),dt);
     }else{
       const visible=!(blocked(o,hx,hz)||blocked(o,bx,bz));
       o.thing.visible=visible;
       if(o.tree)o.tree.visible=visible;
     }
   }
 },dispose(){for(const o of obstacles)o.post?.dispose();grass.dispose();}};
}
