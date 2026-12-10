import { defineModel, type ModelBuilder, type ModelPiece, type Vec3 } from './kit/model3d.ts';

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
const ink=0x26323c, leather=0x654439, vermilion=0xb59a73, brass=0xce8b55, reed=0x927d57, reedLight=0xcbb281, reedBlack=0x344745;
function figure(m:ModelBuilder,pole:boolean) {
  // 每块雕面用「骨骼/材质细节」命名。预览整模与实际可动网格复用同一份轮廓、握点和着色。
  const bind=(bone:Joint,name:string,p:ModelPiece)=>{
    if(pole&&bone==='head'&&/面|目|芦结/.test(name))p.move(0,.10,0);
    return p.name(bone+'/'+name);
  };
  const joints=pole?polePivots:pivots;
  const pants=pole?reedBlack:ink;
  for(const side of ['R','L'] as const){
    const s=side==='R'?-1:1;
    bind(`thigh${side}`,'裤褶',m.limb(pivots[`thigh${side}`],pivots[`shin${side}`],pole?.047:.105,pants,{end:pole?.037:.125}));
    bind(`shin${side}`,'护胫',m.limb(pivots[`shin${side}`],[s*.19,.095,-.025],pole?.031:.068,pole?0x374444:0x51454a,{end:pole?.026:.060}));
    bind(`shin${side}`,'落足',m.box(.14,.12,pole?.21:.25,pole?reedBlack:0x292b36,{bevel:.045}).ground().move(s*.19,0,.037));
    bind(`shin${side}`,'缚带',m.prism(pole?.05:.071,.035,pole?0xa88a54:0xb99876,7).at(s*.169,.356,.003));
    // Shape the sleeve around the fixed chain, extending its diagonal contour toward the sheet.
    const armFrom:Vec3=pole?joints[`arm${side}`]:[s*.31,1.47,0];
    const armTo:Vec3=pole?joints[`elbow${side}`]:[s*.51,1.25,.06];
    const foreTo:Vec3=pole?joints[`hand${side}`]:[s*.62,1.105,.22];
    const upper=bind(`arm${side}`,'袖',m.limb(armFrom,armTo,pole?.046:.069,pole?0x354246:side==='R'?ink:vermilion,{end:pole?.049:.052}));
    bind(`elbow${side}`,'小臂',m.limb(armTo,foreTo,pole?.042:.044,pole?0x715039:0x6b5148,{end:pole?.045:.040}));
    bind(`hand${side}`,'掌',m.ball(pole?.050:.051,pole?0xb67b48:0xf0c393,1).scale(pole?1:1.8,pole?1:.82,pole?1:.85).at(...joints[`hand${side}`]));
    if(pole){
      bind(`thigh${side}`,'芦芯',m.limb([s*.18,.84,.07],[s*.19,.46,.08],.042,reedLight,{sides:5}));
      bind(`arm${side}`,'篙节',m.prism(.068,.035,reedBlack,6).on(upper).sink(.066));
    }else{
      bind(`thigh${side}`,'袍角',m.hull([[s*.04,.91,-.13],[s*.25,.91,-.13],[s*.04,.91,.15],[s*.25,.91,.15], [s*.025,.65,-.20],[s*.30,.65,-.20],[s*.025,.65,.19],[s*.30,.65,.19], [s*.08,.38,-.10],[s*.24,.38,-.10],[s*.08,.38,.12],[s*.24,.38,.12]],side==='R'?0x38454b:0x40484a));
    }
  }
  const waist=bind('root','腰',m.taper(.155,.15,.30,pole?reedBlack:ink,8).scale(1,1,1.13).at(0,.97,0));
  const chest=bind('spine','胸',m.taper(.15,.235,.41,pole?0x2e4140:0x394751,8).scale(1,1,.85).on(waist).sink(.046));
  bind('root','束腰',m.prism(.164,.09,pole?0x5e513b:leather,8).scale(1,1,1.02).on(waist).sink(.112));
  if(!pole){
    // 斜披的焦橙油布、铜色补肩与深色后襟在远镜仍能辨认。
    bind('spine','半肩披',m.taper(.32,.17,.22,vermilion,7).scale(1.12,1,.63).turn(0,0,12).at(.018,1.50,-.004));
    bind('armL','铜补肩',m.ball(.15,brass,1).material('metal').scale(1,.55,.91).at(.294,1.425,.015));
    // 油布由领口向肩骨张开，背面九片阔折汇成斜下摆，执剑侧止在肘上。
    const clothPoint=(a:number,band:number):Vec3=>{
      const x=Math.sin(a),back=Math.cos(a),wind=0;
      const width=[.14,.38,.51][band],depth=[.10,.19,.16][band];
      const y=band===0?1.65:band===1?1.51:1.25+.065*Math.abs(x)-.025*Math.max(0,back)+.022*Math.sin(8*a);
      return [x*width+wind,y,-back*depth-wind];
    };
    for(let i=0;i<9;i++){
      const l=-2.12+i*.47,r=l+.48,mid=(l+r)*.5;
      const ridge=clothPoint(mid,1);
      const raised:Vec3=[ridge[0]+.061*Math.sin(mid),ridge[1]-.04,ridge[2]-.03*Math.cos(mid)];
      bind('spine','蜡染油衣裁片'+i,m.hull([clothPoint(l,0),clothPoint(r,0),clothPoint(l,1),clothPoint(r,1),clothPoint(l,2),clothPoint(r,2),raised],
        [0x996d49,0xc79864,0xb98753,0x9f7048,0xd1a672,0xa97b51,0xc19568,0x916746,0xb58b60][i]));
    }
    bind('spine','长襟随风',m.extrude([[-.14,.50],[.15,.47],[.19,.14],[.13,-.17],[.04,-.28],[-.01,-.47],[-.09,-.36],[-.19,-.48],[-.12,-.11]],.034,0x874735).scale(.48,.70,.65).turn(5,-8,-4).at(-.15,.84,-.13));
    bind('spine','围巾飘尾',m.hull([[-.06,1.55,-.13],[-.09,1.49,-.14],[-.15,1.44,-.18],[-.17,1.48,-.19],[-.19,1.45,-.22],[-.22,1.35,-.23]],0x9c4937));
    bind('spine','襟线',m.limb([.22,1.43,.143],[-.14,1.14,.155],.025,brass,{sides:5}));
    const face=bind('head','脸',m.ball(.191,0xe2b58b,1).scale(1.02,1.11,.52).at(0,1.675,.014));
    bind('head','鼻梁',m.limb([0,1.707,.15],[0,1.66,.201],.034,0xf4c398,{end:.026,sides:5}));
    bind('elbowR','护腕阳面',m.limb([-.475,1.23,.081],[-.581,1.135,.222],.050,brass,{end:.036,sides:5}).material('metal'));
    const hair=bind('head','发冠',m.dome(.237,0x292831).scale(1,.84,.79).at(0,1.835,-.019));
    bind('head','束髻',m.ball(.103,ink,1).at(0,1.95,-.04));
    bind('head','额带',m.prism(.174,.047,vermilion,8).scale(1,1,.62).at(0,1.735,.005));
    bind('head','鬓',m.taper(.045,.075,.235,0x352f32).scale(1.2,1,1).at(-.155,1.682,-.028));
    bind('head','领巾',m.prism(.153,.125,0x7f3e2d,8).at(0,1.54,-.004));
    for(let i=0;i<5;i++){
      const x=(i-2)*.045;
      bind('head','后发束'+i,m.limb([x,1.845,-.115],[x-.02,1.54+(i%3)*.024,-.14],.055, i%2?0x30363a:0x252c31,{end:.014,sides:5}));
    }
    bind('head','赤色束绳',m.tube([[-.07,1.83,-.12],[-.16,1.75,-.25],[-.17,1.66,-.32],[-.25,1.63,-.38]],.024,0x8e563e,5));
    bind('head','垂发',m.limb([.115,1.79,.043],[.141,1.562,.185],.057,0x302d30,{end:.012,sides:5}));
    for(let i=0;i<3;i++){
      bind('armL','铜甲叠片'+i,m.taper(.155-i*.013,.147-i*.012,.079,[0xc38a57,0xb87542,0x99603b][i],7).material('metal').scale(1.16,1,.95).turn(-9,0,17).at(.32+i*.024,1.413-i*.063,.006+i*.012));
    }
    bind('root','左侧长衣',m.extrude([[-.15,.31],[.07,.29],[.15,.08],[.15,-.16],[.08,-.31],[-.03,-.24],[-.12,-.35],[-.17,-.10]],.28,0x3a4651).turn(3,5,4).at(.13,.785,-.025));
    bind('root','右侧长衣',m.extrude([[-.08,.30],[.15,.31],[.17,.04],[.12,-.24],[.04,-.34],[-.06,-.27],[-.15,-.18],[-.16,.08]],.27,0x394249).turn(3,-5,-4).at(-.13,.79,-.035));
    bind('head','眉',m.box(.066,.014,.014,ink).at(-.060,1.695,.152));
    bind('head','另一眉',m.box(.066,.014,.014,ink).at(.060,1.695,.152));
    bind('handR','缠柄',m.limb([-.55,1.07,.10],[-.55,1.16,.365],.034,leather)).held();
    bind('handR','并钉剑镡',m.box(.208,.049,.061,brass,{bevel:.015}).at(-.55,1.155,.319)).held();
    bind('handR','剑身',m.limb([-.55,1.155,.322],[-.55,1.49,1.23],.060,0xb8c7c1,{end:.007,sides:4}).material('metal')).held();
    bind('handR','剑脊',m.limb([-.594,1.169,.343],[-.558,1.48,1.18],.016,0xf4dfb6,{end:.005,sides:4}).glow()).held();
  }else{
    // 蓑衣由两个错开的裙摆构成。湿青内衬露在流苏间，近处的芦束保留宽的受光脊。
    bind('spine','湿青布衬',m.taper(.28,.15,.24,0x293e40,9).scale(1,1,.76).at(0,1.415,0));
    // A continuous inner skirt closes the oversized gaps between the separate straw bundles.
    bind('root','蓑裙内衬',m.lathe([[.22,.50],[.27,.65],[.24,.87],[.18,1.13]],reedBlack,10).scale(1,1,.72).at(0,.795,0));
    const colors=[[0x625942,0x766147,0x413e33],[0xb3976d,0x917654,0xa58560]];
    for(let tier=0;tier<2;tier++){
      const bundles=tier?16:18;
      for(let i=0;i<bundles;i++){
        const a=(i+tier*.5)*Math.PI*2/bundles,x=Math.cos(a),z=Math.sin(a);
        const h=tier?1.72:1.15,lo=(tier?1.36:.44)+.055*Math.sin(i*2.3);
        const top=tier?.18:.155,edge=tier?.43:.285;
        const mid=(top+edge)*.53,wide=tier?.059:.048;
        const at=(r:number,y:number,offset=0):Vec3=>[r*x-offset*z,y,.72*r*z+offset*x];
        const ribs=[at(top,h,-.026),at(top,h,.026),at(mid,(h+lo)*.53,-wide),
          at(mid+.024,(h+lo)*.52),at(mid,(h+lo)*.53,wide),at(edge,lo,.025+.025*Math.sin(i))];
        bind('spine','垂蓑束'+tier+'-'+i,m.hull(ribs,colors[tier][(i*7)%3]));
      }
    }
    // 赭红绳跨过双肩，在胸前结拢；侧面也有一道横向色带将长束分开。
    for(const s of [-1,1]){
      bind('spine','肩缆'+s,m.tube([[s*.23,1.49,-.12],[s*.34,1.46,.015],[s*.26,1.40,.19],[s*.05,1.32,.251]],.032,0xa95436,5));
    }
    bind('spine','系结',m.ball(.077,0xbe6841,1).scale(1.07,.89,.66).at(0,1.32,.259));
    bind('spine','束腰绳',m.prism(.175,.062,0xa46747,9).scale(1,1,.78).at(0,1.04,0));
    bind('head','芦颈',m.prism(.169,.31,reedBlack,7).scale(1,1,.92).at(0,1.565,0));
    bind('head','面壳',m.taper(.091,.185,.294,0x253231,8).scale(.95,1,.83).at(0,1.66,.028));
    for(const s of [-1,1]){
      bind('head','面框'+s,m.tube([[s*.14,1.766,.103],[s*.154,1.686,.103],[s*.08,1.576,.146],[0,1.53,.131]],.023,0xbd9767,4));
      bind('head','目缝'+s,m.limb([s*.075,1.708,.170],[s*.150,1.73,.103],.016,0xf8c17f,{end:.013,sides:4}).glow());
    }
    bind('head','芦结',m.tube([[.097,1.61,.10],[.15,1.58,.15],[.12,1.55,.19],[.087,1.58,.16],[.097,1.61,.10]],.022,0xac8056,5));
    // 青箬面、淡色径骨与黑帽沿组成三段明度。宽檐压在眉上，面具的嘴部留出整块暗面。
    bind('head','宽蓑帽',m.taper(.40,.04,.23,0x76654c,14).scale(1,1,.815).at(0,2.015,-.018));
    bind('head','湿帽顶',m.taper(.055,.03,.075,0xba875b,8).at(0,2.159,-.018));
    const band=(radius:number,y:number,color:number,thick:number,name:string)=>{
      const pts=Array.from({length:15},(_,j):Vec3=>[radius*Math.cos(j*Math.PI/7),y,-.018+.815*radius*Math.sin(j*Math.PI/7)]);
      for(let j=1;j<pts.length;j++)bind('head',name+j,m.limb(pts[j-1],pts[j],thick,color,{sides:4}));
    };
    band(.40,1.90,0x313c3b,.021,'深箬帽沿');
    // 横箍贴着帽面：帽身在 y=1.99 处半径约 .259，前后同帽身一样压成 .815。
    band(.262,1.99,0x977052,.017,'横箍');
    for(const [i,z] of [-.10,-.16].entries())bind('head','帽后飘带'+i,m.hull([[.04,2.12-i*.03,z],[.20,2.07-i*.02,z],[.34,2.02-i*.06,z-.04],[.46-i*.04,1.98-i*.04,z-.07],[.27,2.035-i*.04,z-.035]],i?reedBlack:0xa95436));
    for(let i=0;i<14;i++){
      const a=i*Math.PI/7,x=Math.cos(a),z=Math.sin(a);
      const rim:Vec3=[.40*x,1.90,-.018+.326*z];
      bind('head','帽篾'+i,m.limb([.040*x,2.13,-.018+.038*z],rim,.018,i%3===0?0x725b44:0xc3a576,{end:.024,sides:4}));
      bind('head','草梢'+i,m.limb(rim,[rim[0]+.028*x,1.87-(i%3)*.012,rim[2]+.028*z],.023,i%2?0xaf946a:0x564e3c,{end:.005,sides:4}));
    }
    // 深色桨叶斜立，沿侧缘嵌一条铜片。即使近乎侧视，桨面也保有可辨的宽度。
    const [gx,gy,gz]=polePivots.handR;
    const blade=(t:number,cross=0,thick=0):Vec3=>[gx+.45*cross+thick,gy+t*.18+cross,gz+t];
    bind('handR','桨柄',m.limb(blade(-.81),blade(.79),.046,0x493c33,{sides:6})).held();
    const edge=[blade(.63),blade(.81,.102),blade(1.21,.144),blade(1.48,.084),blade(1.42,-.057),blade(.96,-.100)];
    bind('handR','通桨',m.hull([...edge,blade(.99,.02,.046),blade(1.02,0,-.041)],0x4d3e34)).held();
    for(let i=1;i<4;i++)bind('handR','桨叶铜缘'+i,m.limb(edge[i-1],edge[i],.022,0xe4ae74,{end:.017,sides:4}).material('metal')).held();
    for(const t of [.51,.61])bind('handR','桨箍'+t,m.limb(blade(t),blade(t+.046),.061,0xc68b57,{sides:7}).material('metal')).held();
  }
  carving[pole?'pole':'hero']=m.partsOf();
}
export const heroModel=defineModel('hero',m=>figure(m,false));
export const poleModel=defineModel('boss-pole',m=>figure(m,true));

export const dockModel=defineModel('dock',m=>{
  for(const x of [-.83,.83]){
    const post=m.prism(.115,.81,0x55493e,7).ground().move(x,0,1.7).name('水浸桥脚');
    m.copy(post).move(0,0,-3.4).name('后桥脚');
    m.box(.19,.22,4.23,0x635345).on(post,{z:-1.7}).sink(.15).name('桥枋');
  }
  m.row(13,[0,0,.321],i=>m.box(2.05+(i%3)*.045,.105,.309,i===0?0xb9aa8e:[0x867465,0x907d68,0x80705f][i%3],{bevel:.012}).at(0,.93,0).name('横板'+i));
  for(const z of [-1.7,1.7]){
    const bitt=m.taper(.127,.11,.69,0x675444,7).at(-.83,1.27,z).name('系船短柱');
    m.prism(.136,.074,0xa78860,7).on(bitt).sink(.11).name('缚桩熟麻');
  }
  for(const side of [-1,1]){
    for(let i=0;i<9;i++){
      const z=(i-4)*.439;
      m.box(.066+.054*Math.cos(i*9),.023,.37,0xc7dfeb)
        .at(side*.98,.994,z).name('桥沿积雪'+side+'-'+i);
      m.prism(.024,.019,0x5c4733,5).at(side*.73,.988,z).material('metal').name('桥钉'+side+'-'+i);
    }
  }
  for(const z of [-1.7,1.7]){
    const lantern=m.taper(.103,.132,.32,0xff7636,8).at(-.83,1.79,z).glow().name('渡头朱灯');
    const crown=m.prism(.165,.045,0x542e29,8).on(lantern).name('罩檐');
    m.taper(.171,.057,.09,0xdeeff2,8).on(crown).name('灯上新雪');
    for(let j=0;j<3;j++)m.prism(.135,.012,0xffc06a,8).at(-.83,1.69+.092*j,z).name('灯箍'+j);
    m.taper(.08,.11,.23,0xa13e31,5).at(-.83,1.3,z).move(.137,0,0).name('渡缨');
  }
  m.tube([[-.83,1.52,-1.7],[-.84,1.37,-.7],[-.85,1.33,0],[-.84,1.37,.7],[-.83,1.52,1.7]],.030,0xb69262,5).name('湿缆扶手');
});
export const postModel=defineModel('reed-post',m=>{
  const footing=m.taper(.28,.215,.30,0x61615a,6).ground().name('石墩');
  const shaft=m.taper(.148,.112,1.31,0x786447,7).on(footing).sink(.059).name('篙柱');
  const collar=m.prism(.158,.072,0xb98546,7).on(shaft).sink(.085).name('束箍');
  const lamp=m.taper(.158,.17,.26,0xff9c48,8).on(collar).sink(.012).glow().name('漆隙灯');
  const roof=m.cone(.24,.161,0x573228,6).on(lamp).sink(.012).name('雨帽');
  m.cone(.21,.149,0xe4edf2,6).on(roof).sink(.115).name('雪笠');
  for(const side of [-1,1]){
    m.box(.028,.32,.028,0x824723).on(collar,{x:.16*side}).name('灯棂');
    m.box(.22,.047,.24,0xd7e6e8).on(footing,{x:side*.122}).name('墩边雪');
  }
  for(let i=0;i<4;i++){
    const a=i*1.8, dx=Math.cos(a),dz=Math.sin(a);
    m.limb([dx*.086,.31,dz*.086],[dx*(.14+.024*i),.77+.12*i,dz*(.13+.022*i)],.020,0xb6a478,{end:.008,sides:4}).name('束中芦茎'+i);
  }
});
export const hallModel=defineModel('bell-hall',m=>{
  const base=m.box(6.9,.52,3.93,0x536063,{bevel:.10}).ground().name('石座');
  const deck=m.box(6.58,.17,3.72,0x61777b).on(base).name('殿台');
  for(const z of [-1.38,1.38])for(const x of [-2.76,-.94,.94,2.76]){
    const foot=m.taper(.22,.165,.22,0x858580,7).on(deck,{x,z}).name('柱础');
    const col=m.prism(.132,1.88,0x615b53,8).on(foot).sink(.03).name('漆柱');
    m.box(.34,.19,.42,0x8b623e).on(col).name('斗栱');
  }
  const beam=m.box(6.37,.45,3.26,0x624c3e).at(0,3.04,0).name('穿枋');
  // 两层歇山檐各有压低的瓦腹与翘角，沿屋周放样，侧看也能读出雪脊和挑檐。
  const perimeter=[[-1,-.88],[-.83,-1],[0,-1],[.83,-1],[1,-.88],[1,0],[1,.88],[.83,1],[0,1],[-.83,1],[-1,.88],[-1,0]];
  function roofTier(label:string,y:number,w:number,d:number,innerW:number,innerD:number,height:number,upper:boolean){
    const foot=perimeter.map(([x,z]):Vec3=>[w*x,y+.30*Math.abs(x*z)**3,d*z]);
    const top=perimeter.map(([x,z]):Vec3=>[innerW*x,y+height+.065*Math.abs(x*z),innerD*z]);
    const waist=perimeter.map(([x,z]):Vec3=>[(w*.62+innerW*.38)*x,y+.20*height+.14*Math.abs(x*z)**2,(d*.62+innerD*.38)*z]);
    for(let i=0;i<foot.length;i++){
      const n=(i+1)%foot.length;
      const underside=(v:Vec3):Vec3=>[v[0],v[1]-.105,v[2]];
      const skirt=[foot[i],foot[n],waist[i],waist[n]];
      m.hull([...skirt,...skirt.map(underside)],i%3===1?0x42576a:0x35475b).name(label+'檐腹'+i);
      const pitch=[waist[i],waist[n],top[i],top[n]];
      m.hull([...pitch,...pitch.map(underside)],upper?0x293b50:0x34485a).name(label+'覆瓦'+i);
      if(Math.abs(foot[i][2])>.01&&Math.abs(foot[n][2])>.01)
        m.limb(foot[i],foot[n],upper?.052:.068,0xc0c8bc,{end:.045,sides:5}).name(label+'檐雪'+i);
    }
  }
  roofTier('下',3.05,3.94,2.40,2.66,1.26,.52,false);
  m.box(5.36,.38,2.55,0x785d48,{bevel:.065}).at(0,3.61,0).name('夹层木枋');
  roofTier('上',3.77,3.17,1.64,2.18,.085,.88,true);
  m.box(4.53,.16,.23,0xc2c8bc,{bevel:.069}).at(0,4.67,0).name('覆雪主脊');
  for(const x of [-1.85,1.85]){
    const hanger=m.limb([x,2.88,1.38],[x,2.62,1.38],.023,leather).name('灯索');
    const cap=m.prism(.225,.078,0x584538,8).under(hanger).sink(.015).name('灯盖');
    const lamp=m.taper(.18,.213,.46,0xab7d55,8).under(cap).sink(.02).glow().name('檐下纸灯');
    m.prism(.187,.068,0x684b3b,8).under(lamp).sink(.012).name('灯托');
  }
  m.taper(.47,.24,.76,0xa88c59,8).under(beam).sink(.064).name('空殿远钟');
});
export const shoreModel=defineModel('shore',m=>{
  const rim:[number,number][]=[[-2.98,-.12],[-2.30,-1.02],[-.83,-1.32],[.68,-1.19],[2.33,-.81],[3.03,.04],[2.07,.88],[.72,1.23],[-1.26,1.16],[-2.57,.67]];
  const top=rim.map(([x,z],i):Vec3=>[x*.91,.83+.075*Math.sin(2.37*i),z*.93]);
  m.hull([...rim.map(([x,z]):Vec3=>[x,.02,z]),...top],0x3c484a).name('露出水线的页岩');
  const crust=m.hull([...top, ...top.map(([x,y,z]):Vec3=>[x*.92,y+.12,z*.89])],0x9db8c9).name('风积雪沿');
  for(let i=0;i<rim.length;i+=2){
    const [x,y,z]=top[i],[xx,yy,zz]=top[(i+1)%top.length];
    m.hull([[x,y+.055,z],[xx,yy+.06,zz],[(x+xx)*.44,(y+yy)*.5+.14,(z+zz)*.44],
      [x*.38+xx*.62,(y+yy)*.5-.04,z*.38+zz*.62]],0xcad9db).name('断雪唇'+i);
  }
  for(const [i,[x,z]] of [[-.93,.38],[-1.43,-.15],[.82,-.39]].entries()){
    m.ball(.22,0x45575c,1).scale(1.32,.52,.87).on(crust,{x,z}).sink(.12).name('苇根青石'+i);
  }
});
