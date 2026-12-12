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
    bind(`hand${side}`,'掌',m.ball(pole?.050:.051,pole?0xb67b48:0xf0c393,pole?0:1).scale(pole?1:1.8,pole?1:.82,pole?1:.85).at(...joints[`hand${side}`]));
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
    // 双面菱脊寒铁佩剑：青铜剑首与微垂朱穗、交错缠绳剑柄、双钉吞口剑格护手与分段菱脊寒刃。
    const swordPt=(t:number,xOff=0,nOff=0):Vec3=>[-.55+xOff,1.156+.3452*t+.9385*nOff,.322+.9385*t-.3452*nOff];
    const diamondSection=(t:number,w:number,h:number):Vec3[]=>[
      swordPt(t,-w,0),swordPt(t,w,0),swordPt(t,0,h),swordPt(t,0,-h)
    ];
    bind('handR','乌木柄芯',m.limb(swordPt(-.252),swordPt(-.010),.021,0x36241e,{end:.024,sides:10}).scale(1.24,.88,1)).held();
    for(const [idx,t] of [-.228,-.188,-.056,-.022].entries()){
      bind('handR','缠绳柄箍'+idx,m.limb(swordPt(t-.011),swordPt(t+.011),.027,idx%2?0x6f4838:0x523428,{sides:10}).scale(1.22,.88,1)).held();
    }
    bind('handR','剑首束箍',m.limb(swordPt(-.268),swordPt(-.242),.029,0xb47a46,{end:.025,sides:10}).material('metal')).held();
    bind('handR','青铜剑首',m.limb(swordPt(-.294),swordPt(-.264),.043,0xd4965a,{end:.034,sides:10}).scale(1.16,.92,1).material('metal')).held();
    const pommelTip=swordPt(-.298);
    bind('handR','剑首尾环',m.ball(.022,0xebc189,1).at(...pommelTip).material('metal')).held();
    const knotAt:Vec3=[pommelTip[0],pommelTip[1]-.018,pommelTip[2]-.012];
    bind('handR','剑穗丝结',m.ball(.020,0xa8382b,1).at(...knotAt)).held();
    bind('handR','微垂主剑穗',m.limb(knotAt,[knotAt[0]-.016,knotAt[1]-.108,knotAt[2]-.026],.014,0x9e3226,{end:.023,sides:8})).held();
    bind('handR','微垂副剑穗',m.limb(knotAt,[knotAt[0]+.015,knotAt[1]-.094,knotAt[2]-.036],.012,0xbc4736,{end:.019,sides:8})).held();
    bind('handR','吞口剑镡盘',m.hull([
      ...diamondSection(-.022,.072,.029),
      swordPt(-.010,-.084,.018),swordPt(-.010,.084,.018),swordPt(-.010,-.084,-.018),swordPt(-.010,.084,-.018),
      ...diamondSection(.022,.068,.026)
    ],brass).material('metal')).held();
    for(const s of [-1,1]){
      bind('handR','船钉护翼'+s,m.limb(swordPt(.002,s*.056,0),swordPt(.016,s*.132,.004),.021,0xe2a96e,{end:.009,sides:6}).material('metal')).held();
      bind('handR','护翼铜座'+s,m.box(.024,.034,.036,0x9e683b,{bevel:.006}).at(...swordPt(.002,s*.068,0)).material('metal')).held();
    }
    bind('handR','雕纹吞口',m.hull([...diamondSection(.016,.050,.022),...diamondSection(.082,.038,.017)],0xdca165).material('metal')).held();
    bind('handR','寒铁剑根',m.hull([...diamondSection(.074,.036,.016),...diamondSection(.445,.032,.0145)],0xc6d8de).material('metal')).held();
    bind('handR','寒铁剑腹',m.hull([...diamondSection(.437,.032,.0145),...diamondSection(.785,.024,.011)],0xdbeaf0).material('metal')).held();
    bind('handR','寒铁剑锋',m.hull([...diamondSection(.777,.024,.011),swordPt(.968)],0xebf6fa).material('metal')).held();
    bind('handR','玄铁血槽',m.hull([...diamondSection(.080,.009,.0178),...diamondSection(.510,.004,.0152)],0x4e646e).material('metal')).held();
  }else{
    // 蓑衣由两个错开的裙摆构成。湿青内衬露在流苏间，近处的芦束保留宽的受光脊。
    bind('spine','湿青布衬',m.taper(.28,.15,.24,0x293e40,9).scale(1,1,.76).at(0,1.415,0));
    // A continuous inner skirt closes the oversized gaps between the separate straw bundles.
    bind('root','蓑裙内衬',m.lathe([[.22,.50],[.27,.65],[.24,.87],[.18,1.13]],reedBlack,8).scale(1,1,.72).at(0,.795,0));
    const colors=[[0x625942,0x766147,0x413e33],[0xb3976d,0x917654,0xa58560]];
    for(let tier=0;tier<2;tier++){
      const bundles=tier?14:16;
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
    bind('spine','系结',m.ball(.077,0xbe6841,0).scale(1.07,.89,.66).at(0,1.32,.259));
    bind('spine','束腰绳',m.prism(.175,.062,0xa46747,9).scale(1,1,.78).at(0,1.04,0));
    bind('head','芦颈',m.prism(.169,.31,reedBlack,7).scale(1,1,.92).at(0,1.565,0));
    bind('head','面壳',m.taper(.091,.185,.294,0x253231,8).scale(.95,1,.83).at(0,1.66,.028));
    for(const s of [-1,1]){
      bind('head','面框'+s,m.tube([[s*.14,1.766,.103],[s*.154,1.686,.103],[s*.08,1.576,.146],[0,1.53,.131]],.023,0xbd9767,4));
      bind('head','目缝'+s,m.limb([s*.075,1.708,.170],[s*.150,1.73,.103],.016,0xf8c17f,{end:.013,sides:4}).glow());
    }
    bind('head','芦结',m.tube([[.097,1.61,.10],[.15,1.58,.15],[.12,1.55,.19],[.087,1.58,.16],[.097,1.61,.10]],.022,0xac8056,5));
    // 青箬面、淡色径骨与黑帽沿组成三段明度。宽檐压在眉上，面具的嘴部留出整块暗面。
    bind('head','宽蓑帽',m.taper(.40,.04,.23,0x76654c,12).scale(1,1,.815).at(0,2.015,-.018));
    bind('head','湿帽顶',m.taper(.055,.03,.075,0xba875b,8).at(0,2.159,-.018));
    const band=(radius:number,y:number,color:number,thick:number,name:string)=>{
      const pts=Array.from({length:11},(_,j):Vec3=>[radius*Math.cos(j*Math.PI/5),y,-.018+.815*radius*Math.sin(j*Math.PI/5)]);
      for(let j=1;j<pts.length;j++)bind('head',name+j,m.limb(pts[j-1],pts[j],thick,color,{sides:4}));
    };
    band(.40,1.90,0x313c3b,.021,'深箬帽沿');
    // 横箍贴着帽面：帽身在 y=1.99 处半径约 .259，前后同帽身一样压成 .815。
    band(.262,1.99,0x977052,.017,'横箍');
    for(const [i,z] of [-.10,-.16].entries())bind('head','帽后飘带'+i,m.hull([[.04,2.12-i*.03,z],[.20,2.07-i*.02,z],[.34,2.02-i*.06,z-.04],[.46-i*.04,1.98-i*.04,z-.07],[.27,2.035-i*.04,z-.035]],i?reedBlack:0xa95436));
    for(let i=0;i<10;i++){
      const a=i*Math.PI/5,x=Math.cos(a),z=Math.sin(a);
      const rim:Vec3=[.40*x,1.90,-.018+.326*z];
      bind('head','帽篾'+i,m.limb([.040*x,2.13,-.018+.038*z],rim,.018,i%3===0?0x725b44:0xc3a576,{end:.024,sides:4}));
      bind('head','草梢'+i,m.limb(rim,[rim[0]+.028*x,1.87-(i%3)*.012,rim[2]+.028*z],.023,i%2?0xaf946a:0x564e3c,{end:.005,sides:4}));
    }
    // 圆润曲木长桨、双层铆钉铜箍、流线弧面分水桨叶与晶莹冰凌挂饰。
    const [gx,gy,gz]=polePivots.handR;
    const blade=(t:number,cross=0,thick=0):Vec3=>[gx+.45*cross+thick,gy+t*.18+cross,gz+t];
    const shaftArch=(t:number):Vec3=>{
      const arch=.016*Math.sin(((t+.82)/1.48)*Math.PI);
      return blade(t,arch*.7,-arch*.45);
    };
    bind('handR','桨尾圆头',m.ball(.054,0x5a473a,1).scale(1.28,.95,.88).at(...shaftArch(-.82))).held();
    bind('handR','桨尾铜帽',m.limb(shaftArch(-.81),shaftArch(-.75),.048,0xc48a54,{end:.044,sides:9}).material('metal')).held();
    bind('handR','后段曲木桨杆',m.limb(shaftArch(-.76),shaftArch(-.24),.042,0x4c3d33,{end:.045,sides:9})).held();
    bind('handR','中段曲木桨杆',m.limb(shaftArch(-.25),shaftArch(.26),.045,0x534237,{end:.044,sides:9})).held();
    bind('handR','前段曲木桨杆',m.limb(shaftArch(.25),blade(.67),.044,0x493a30,{end:.041,sides:9})).held();
    bind('handR','握把熟麻绳',m.limb(shaftArch(-.07),shaftArch(.11),.049,0x9d835d,{sides:9})).held();
    for(const [idx,t] of [-.10,.50,.61].entries()){
      const p0=t<.3?shaftArch(t):blade(t),p1=t<.3?shaftArch(t+.048):blade(t+.048);
      bind('handR','桨杆铜箍'+idx,m.limb(p0,p1,.058,0xd69c63,{sides:9}).material('metal')).held();
    }
    const charmRoot=blade(.525,-.052,-.012);
    bind('handR','挂饰铜扣',m.ball(.021,0xd89e66,0).at(...charmRoot).material('metal')).held();
    bind('handR','主冰凌挂坠',m.limb(charmRoot,[charmRoot[0]-.012,charmRoot[1]-.148,charmRoot[2]+.016],.020,0xc6f3fc,{end:.004,sides:6}).material('gem')).held();
    bind('handR','副冰凌挂坠',m.limb(charmRoot,[charmRoot[0]+.018,charmRoot[1]-.104,charmRoot[2]-.014],.015,0x8fd9ec,{end:.004,sides:6}).material('gem')).held();
    bind('handR','分水桨脊',m.limb(blade(.64),blade(1.19,.014),.039,0x5a473b,{end:.015,sides:8})).held();
    const wingSec=(t:number,up:number,down:number,halfThick:number):Vec3[]=>[
      blade(t,up,0),blade(t,down,0),
      blade(t,(up+down)*.52,halfThick),blade(t,(up+down)*.52,-halfThick)
    ];
    bind('handR','弧面桨叶后段',m.hull([
      ...wingSec(.63,.038,-.036,.028),
      ...wingSec(.84,.108,-.082,.024),
      ...wingSec(1.08,.148,-.104,.020)
    ],0x4d3e34)).held();
    bind('handR','弧面桨叶前锋',m.hull([
      ...wingSec(1.06,.148,-.104,.020),
      ...wingSec(1.31,.128,-.086,.014),
      blade(1.48,.082,0),blade(1.45,.012,.009),blade(1.45,.012,-.009),blade(1.41,-.055,0)
    ],0x42352c)).held();
    const upperEdge=[blade(.64,.038),blade(.84,.108),blade(1.08,.148),blade(1.31,.128),blade(1.48,.082),blade(1.41,-.055)];
    for(let i=1;i<upperEdge.length;i++){
      bind('handR','桨叶包铜刃'+i,m.limb(upperEdge[i-1],upperEdge[i],i===upperEdge.length-1?.016:.019,0xe4ae74,{end:.015,sides:6}).material('metal')).held();
    }
  }
  carving[pole?'pole':'hero']=m.partsOf();
}
export const heroModel=defineModel('hero',m=>figure(m,false));
export const poleModel=defineModel('boss-pole',m=>figure(m,true));

export const dockModel=defineModel('dock',m=>{
  for(const x of [-.83,.83]){
    const post=m.taper(.128,.112,.82,0x55493e,8).ground().move(x,0,1.7).name('水浸桥脚');
    m.taper(.162,.122,.16,0xaecfdb,8).on(post).sink(.74).name('水线冻冰圈');
    const backPost=m.taper(.128,.112,.82,0x55493e,8).ground().move(x,0,-1.7).name('后桥脚');
    m.taper(.162,.122,.16,0xaecfdb,8).on(backPost).sink(.74).name('后脚冻冰圈');
    m.box(.19,.22,4.25,0x635345,{bevel:.022}).on(post,{z:-1.7}).sink(.15).name('纵桥枋');
  }
  for(const z of [-1.7,0,1.7]){
    const tie=m.box(2.04,.15,.16,0x5a4a3c).at(0,.77,z).name('穿枋横梁'+z);
    for(const side of [-1,1]){
      m.box(.11,.09,.10,0x745e4b).beside(tie,side>0?'right':'left').sink(.03).name('出头榫头'+z+'-'+side);
      m.box(.032,.13,.036,0x8f7358).at(side*1.03,.78,z).name('锁榫木楔'+z+'-'+side);
    }
  }
  m.row(13,[0,0,.321],i=>m.box(2.06+(i%3)*.042,.102,.292,i===0?0xbcae93:[0x877566,0x93806b,0x7d6d5c,0x8b7968][i%4],{bevel:i%4===0?.016:0}).at(0,.93,0).name('倒角横板'+i));
  for(const z of [-1.26,1.26]){
    const bitt=m.taper(.122,.104,.46,0x675444,8).at(.82,1.16,z).name('系船缆桩'+z);
    const cap=m.dome(.112,0xdcebf2,8).on(bitt).sink(.03).name('桩顶积雪'+z);
    m.prism(.134,.072,0xa78860,8).on(bitt).sink(.16).name('缚桩盘麻'+z);
    m.prism(.058,.026,0xc48f58,8).turn(0,0,90).at(.94,1.22,z).material('metal').name('系缆铜环'+z);
    void cap;
  }
  for(const z of [-1.7,1.7]){
    const lampPost=m.taper(.125,.108,.68,0x5f4d3f,8).at(-.83,1.27,z).name('立灯短柱'+z);
    m.prism(.136,.074,0xa78860,8).on(lampPost).sink(.12).name('灯柱熟麻'+z);
  }
  for(const side of [-1,1]){
    m.box(.09,.055,4.16,0x58473a).at(side*.97,.975,0).name('护边压木'+side);
    for(let i=1;i<8;i++){
      const z=(i-4)*.439;
      m.box(.085+.052*Math.cos(i*9),.028,.36,0xd5e8f2)
        .at(side*.97,1.012,z).name('桥沿覆雪'+side+'-'+i);
      m.prism(.025,.022,0x96734f,6).at(side*.68,.986,z).material('metal').name('桥板铜钉'+side+'-'+i);
    }
  }
  for(const [k,[sx,sz,sw,sd]] of [[-.44,-1.45,.44,.48],[.36,.22,.52,.60],[-.40,1.38,.44,.44]].entries()){
    m.box(sw,.022,sd,0xd9ecf4).at(sx,.988,sz).name('板面薄雪'+k);
  }
  for(const z of [-1.7,1.7]){
    const lantern=m.taper(.105,.134,.32,0xff823d,8).at(-.83,1.79,z).glow().name('渡头朱灯');
    const crown=m.taper(.195,.135,.058,0x542e29,8).on(lantern).sink(.012).name('挑角罩檐');
    m.cone(.185,.105,0xe2f1f6,8).on(crown).sink(.022).name('灯檐覆雪');
    for(let j=0;j<3;j++)m.prism(.138,.014,0xc88d52,8).at(-.83,1.69+.092*j,z).material('metal').name('灯笼铜箍'+j);
    for(let f=0;f<4;f++){
      const a=f*Math.PI/2;
      m.box(.016,.31,.018,0x492620).at(-.83+Math.sin(a)*.128,1.79,z+Math.cos(a)*.128).name('朱灯立棂'+z+'-'+f);
    }
    m.taper(.076,.106,.22,0xa63e30,6).at(-.695,1.30,z).name('渡头垂缨');
  }
  m.tube([[-.83,1.52,-1.7],[-.84,1.37,-.7],[-.85,1.33,0],[-.84,1.37,.7],[-.83,1.52,1.7]],.030,0xb69262,6).name('湿缆扶手');
});
export const postModel=defineModel('reed-post',m=>{
  const plinth=m.prism(.31,.11,0x585c57,8).ground().name('八角须弥底石');
  const waist=m.taper(.27,.22,.11,0x4b514e,8).on(plinth).sink(.015).name('雕花束腰石');
  const lotus=m.taper(.255,.195,.11,0x6b706a,8).on(waist).sink(.015).name('覆莲柱础');
  const shaft=m.taper(.146,.112,1.28,0x786447,10).on(lotus).sink(.045).name('圆木篙柱');
  m.prism(.156,.044,0xb88448,10).on(shaft).sink(.64).material('metal').name('中段铜束箍');
  const collar=m.prism(.164,.076,0xc58e50,10).on(shaft).sink(.082).material('metal').name('承灯青铜托座');
  const lampLower=m.taper(.148,.162,.09,0xe87b2e,8).on(collar).sink(.014).glow().name('下段琥珀灯肚');
  const lampCore=m.prism(.165,.11,0xffdf9a,8).on(lampLower).sink(.010).glow().name('暖金透光灯芯');
  const lamp=m.taper(.162,.152,.09,0xe87b2e,8).on(lampCore).sink(.010).glow().name('上段琥珀灯肚');
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3;
    m.box(.022,.25,.024,0x4e2b1d).at(Math.sin(a)*.172,1.69,Math.cos(a)*.172).name('镂空灯立棂'+i);
  }
  for(const y of [1.61,1.74]){
    m.prism(.178,.016,0x5c3322,8).at(0,y,0).name('镂空窗横格'+y);
  }
  const eaveSkirt=m.taper(.285,.175,.068,0x4d2c24,6).on(lamp).sink(.012).name('攒尖飞檐裙');
  const roof=m.cone(.205,.135,0x5b352a,6).on(eaveSkirt).sink(.018).name('攒尖小檐帽');
  m.taper(.272,.165,.042,0xdcebf2,6).on(eaveSkirt).sink(.022).turn(0,30,0).name('檐面新雪');
  const snowCap=m.cone(.178,.105,0xe8f3f8,6).on(roof).sink(.075).turn(0,30,0).name('攒尖雪笠');
  m.ball(.034,0xd49a5a,1).on(snowCap).sink(.012).material('metal').name('铜宝珠顶');
  for(const side of [-1,1]){
    m.box(.18,.046,.22,0xd7e8ef).on(plinth,{x:side*.21,z:.06}).sink(.012).name('础肩积雪'+side);
    m.limb([side*.24,1.81,.04],[side*.245,1.73,.042],.014,0xbcecf7,{end:.003,sides:6}).material('gem').name('檐角冰凌'+side);
  }
  for(let i=0;i<4;i++){
    const a=i*1.8, dx=Math.cos(a),dz=Math.sin(a);
    m.limb([dx*.105,.31,dz*.105],[dx*(.145+.022*i),.79+.12*i,dz*(.135+.020*i)],.020,0xb6a478,{end:.008,sides:6}).name('束中芦茎'+i);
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
