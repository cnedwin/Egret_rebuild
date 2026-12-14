// SPDX-License-Identifier: Apache-2.0
import { defineModel, type ModelBuilder, type Vec3 } from './kit/model3d.ts';

const char = 0x2f2930, cedar = 0x664239, lacquer = 0x87372a, bronze = 0xc48a50;
const slate = 0x243846, snow = 0xdce7dc, blueSnow = 0x99b4c2;

// 灯笼内收的两端包朱绸，中间留透光的纸面。吊索和流苏与灯都合入建筑的批次。
export function paperLamp(m: ModelBuilder, x: number, y: number, z: number, s: number) {
  const rim = (h: number, r: number, thick: number, color: number) =>
    m.prism(r*s, thick*s, color, 8).at(x, y+h*s, z);
  m.taper(.16*s, .23*s, .13*s, 0xff6a27, 8).at(x, y-.19*s, z).glow().name('灯底绢');
  rim(0, .23, .26, 0xffb455).glow().name('灯心纸');
  m.taper(.23*s, .16*s, .13*s, 0xff762d, 8).at(x, y+.19*s, z).glow().name('灯肩绢');
  for (const sign of [-1, 1]) {
    rim(sign*.26, .173, .052, char).name('灯口漆圈');
    rim(sign*.136, .24, .016, 0xa43821).name('篾箍');
  }
  for (let i=0;i<6;i++) {
    const a=i*Math.PI/3;
    m.box(.014*s,.278*s,.014*s,0xa7422b).at(x+.224*s*Math.sin(a),y,z+.224*s*Math.cos(a)).name('灯骨');
  }
  m.taper(.065*s, .021*s, .23*s, 0xb73421, 5).at(x, y-.394*s, z).name('朱穗');
  rim(-.338, .043, .045, bronze).name('穗头');
}

// 两圈瓦垄转折处压低，四角沿两条坡线挑起。檐口留一线深瓦，屋脊上的雪更亮。
export function snowRoof(m: ModelBuilder, y: number, w: number, d: number, ridge: number, depth: number, rise: number) {
  const edge = [[1,1],[.69,1],[0,1],[-.69,1],[-1,1],[-1,0],
    [-1,-1],[-.69,-1],[0,-1],[.69,-1],[1,-1],[1,0]];
  const section = (inset: number, h: number, lift: number) => edge.map(([u,v]):Vec3 => {
    const wing = Math.abs(u*v)**6;
    return [u*(w+(ridge-w)*inset), y+h+lift*wing, v*(d+(depth-d)*inset)];
  });
  const foot = section(0, 0, .43), bend = section(.39, rise*.16, .16), peak = section(1, rise, .052);
  const strip = (a: Vec3[], b: Vec3[], i: number, thickness: number, color: number, name: string) => {
    const j = (i+1)%edge.length;
    const top = [a[i],a[j],b[j],b[i]];
    m.hull([...top, ...top.map(([x,h,z]):Vec3 => [x,h-thickness,z])], color).name(name);
  };
  const drift = section(.024, .049, .43);
  for (let i=0; i<edge.length; i++) {
    strip(foot, bend, i, .15, slate, '飞檐阴瓦');
    strip(drift, bend, i, .053, i%3 ? blueSnow : 0xb1c6cc, '吹积檐雪');
    strip(bend, peak, i, .105, i%4 ? 0xb8cdd0 : 0xaac3ce, '向脊雪坡');
  }
  if (depth>.2) return;
  m.box(2*ridge+.32, .16, .20, slate).at(0,y+rise+.02,0).name('正脊');
  m.box(2*ridge+.29, .068, .21, snow).at(0,y+rise+.123,0).name('脊雪');
  for (const s of [-1,1]) {
    m.limb([s*ridge,y+rise+.01,0],[s*(ridge+.26),y+rise+.36,0],.134,slate,{end:.03}).name('鸱吻');
    for (const t of [-1,1]) {
      const corner: Vec3 = [s*w,y+.419,t*d];
      m.limb(corner,[s*(w+.15),y+.609,t*(d+.07)],.077,slate,{end:.019}).name('戗脊翘尾');
    }
  }
}

export const dockModel = defineModel('dock', m => {
  for (const s of [-1,1]) {
    for (const z of [-1.53,1.53]) {
      const foot = m.taper(.148,.123,.94,0x493837,8).ground().move(.9*s,0,z).name('盐蚀桩脚');
      m.taper(.22,.159,.1,blueSnow,7).on(foot).sink(.44).name('水线冰圈');
      m.prism(.122,.41,cedar,7).at(s*.9,1.135,z).name('带缆桩');
      m.prism(.154,.093,0xab8459,7).at(s*.9,1.21,z).name('盘麻');
      m.rock(.28,.108,.27,snow,{seed:z>0?9:4}).at(s*.9,1.352,z).name('压桩雪');
    }
    m.box(.23,.235,4.22,cedar).at(.84*s,.73,0).name('桥腹长枋');
    m.box(.104,.081,4.15,char).at(.96*s,1.003,0).name('压板边木');
    for (let j=0;j<6;j++) {
      const z = -1.89+j*.69;
      m.rock(.18+.13*Math.sin(j*3.54+s),.092,.77,snow,{seed:j+9})
        .at(.93*s,1.05,z).name('桥边风积雪');
      m.prism(.032,.034,bronze,5).at(.64*s,.978,z).name('铆钉');
    }
    const cable: Vec3[] = [];
    for (let i=-3;i<=3;i++) cable.push([s*.90,1.074+.016*i*i,.51*i]);
    m.tube(cable,.035,0xb0956f,4).name('沾水扶缆');
  }
  for (const z of [-1.53,0,1.53]) {
    m.box(2.2,.145,.18,0x48342c).at(0,.798,z).name('出榫横枋');
    for (const s of [-1,1]) m.box(.036,.19,.09,0xb2895c).at(1.05*s,.816,z).name('榫楔');
  }
  m.row(13,[0,0,.321],i =>
    m.box(2.07+.05*Math.sin(i*3.7),.125,.302,i===0?0xb6a087:[0x795f50,0x7a6255,0x846a55,0x675249][i%4])
      .at(0,.919,0).name('旧木渡板'));
  for (const [i,[x,z]] of [[-.51,-1.04],[.22,.18],[-.66,1.28],[.64,1.54]].entries())
    m.rock(.61,.074,.54,snow,{seed:i+2}).at(x,.99,z).name('半融板雪');

  // 四角的岸灯由表格落位。高挑灯在栈桥另一头，垂索避开灯柱。
  m.taper(.107,.079,2.38,cedar,7).at(-.87,2.08,.84).name('挑灯竿');
  m.box(.19,.152,1.65,char).at(-.87,3.18,.371).name('挑灯横担');
  m.limb([-.87,2.76,.84],[-.87,3.16,.29],.045,cedar).name('角撑');
  m.box(.185,.055,1.67,snow).at(-.87,3.275,.371).name('横担覆雪');
  for (const h of [1.24,1.36,2.92,3.04]) m.prism(.12,.062,0xaf8960,7).at(-.87,h,.84).name('麻绳结');
  m.prism(.021,.272,char,4).at(-.87,3,-.18).name('悬灯绳');
  paperLamp(m,-.87,2.55,-.18,1.18);
});

export const postModel = defineModel('reed-post', m => {
  m.taper(.313,.21,.29,0x4a5658,8).ground().name('浸水青石础');
  m.taper(.28,.19,.082,blueSnow,8).at(0,.282,0).name('冻霜');
  m.taper(.148,.102,1.22,0x715143,7).at(0,.83,0).name('引渡篙');
  for (let i=0;i<5;i++) {
    const a = i*1.257;
    m.limb([.124*Math.cos(a),.3,.124*Math.sin(a)],[.143*Math.cos(a),.76+i*.11,.143*Math.sin(a)],
      .028,0xb28b57,{end:.014,sides:4}).name('缚篙芦秆');
  }
  for (const y of [.51,.64,1.28]) m.prism(.166,.073,0xa07f55,7).at(0,y,0).name('缠麻');
  m.taper(.15,.21,.098,char,6).at(0,1.39,0).name('座托');
  m.prism(.163,.311,0xffad55,6).at(0,1.588,0).glow().name('渡灯');
  for (let i=0;i<6;i++) {
    const a=i*Math.PI/3;
    m.box(.026,.323,.026,char).at(.16*Math.cos(a),1.588,.16*Math.sin(a)).name('镂空灯棂');
  }
  m.taper(.297,.172,.096,char,6).at(0,1.782,0).name('攒尖檐帽');
  m.cone(.254,.18,snow,6).at(0,1.9,0).name('雪笠');
  m.taper(.053,.019,.145,bronze,6).at(0,1.99,0).name('顶饰');
});

export const hallModel = defineModel('bell-hall', m => {
  m.box(6.68,.53,3.73,0x35424a,{bevel:.08}).ground().name('石座');
  m.box(6.92,.12,3.94,blueSnow).at(0,.54,0).name('覆雪殿台');
  for (let i=0;i<3;i++) m.box(2.70-i*.17,.124+i*.164,.34,0x738d94)
    .ground().move(0,0,2.69-.298*i).name('入水石阶');
  m.box(5.38,1.94,1.55,0x392e30).at(0,1.54,-.49).name('钟室暗壁');
  for (const x of [-1.83,0,1.83]) {
    m.box(1.28,1.40,.09,x?0xb95529:0xf59449).at(x,1.51,.307).glow().name('隔扇暖窗');
    for (const t of [-2,-1,0,1,2]) m.box(.071,1.44,.084,cedar).at(x+t*.276,1.51,.38).name('直棂');
    for (const h of [1.14,1.91]) m.box(1.33,.087,.094,cedar).at(x,h,.38).name('横棂');
  }
  for (const z of [-1.39,1.39]) for (const x of [-2.82,-.84,.84,2.82]) {
    m.taper(.206,.143,.194,0x696e69,6).at(x,.68,z).name('柱础');
    m.prism(.13,1.96,lacquer,7).at(x,1.71,z).name('丹柱');
    m.box(.51,.19,.46,0x8b543c).at(x,2.574,z).name('斗栱');
  }
  m.box(6.19,.30,3.36,cedar).at(0,2.772,0).name('穿枋');
  m.box(5.55,.108,.12,bronze).at(0,2.792,1.68).name('铜包枋');
  snowRoof(m,2.93,3.94,2.33,2.7,1.24,.55);
  m.box(5.57,.76,2.71,0x512e2d).at(0,3.289,0).name('夹层木枋');
  snowRoof(m,3.718,3.21,1.71,1.99,.065,.76);
  for (const x of [-1.87,1.87]) {
    m.prism(.022,.23,char,4).at(x,2.54,1.53).name('悬索');
    paperLamp(m,x,2.11,1.53,1.27);
  }
});

export const shoreModel = defineModel('shore', m => {
  // 雪沿高低不齐，苇丛和树的根都埋在中央雪壳内。
  const rim = [[-3.01,-.26],[-2.04,-1.08],[-.46,-1.4],[1.4,-1.19],[2.91,-.58],
    [3.05,.17],[2.01,1.01],[.42,1.26],[-1.28,1.16],[-2.48,.74]];
  const crown = rim.map(([x,z],i):Vec3 => [x*.91,.767+.079*Math.sin(i*3.7),z*.92]);
  m.hull([...rim.map(([x,z]):Vec3 => [x,0,z]),...crown],0x34444a).name('水下页岩');
  m.hull([...crown,...crown.map(([x,y,z]):Vec3 => [x*.86,y+.163,z*.88]),[0,1.01,0]],blueSnow).name('风蚀雪壳');
  for (let i=0;i<rim.length;i++) {
    const [x,z]=rim[i];
    const r=.75+.24*Math.cos(i*2.41), h=.36+.30*Math.sin(i*4.52);
    const stone=m.rock(1.41*r,.53+Math.abs(h),.86*r,i%3?0x485963:0x293941,{seed:i+78,corners:13})
      .turn(-7,Math.atan2(z,-x)*57+90,9).at(x*.912,.59+h*.2,z*.902).name('断岸石');
    m.rock(1.23*r,.24,.73*r,i%2?snow:0xa5bec5,{seed:i+51}).turn(-4,Math.atan2(z,-x)*57+90,9)
      .on(stone).sink(.18).name('石顶残雪');
  }
  for (const [i,[x,z]] of [[-1.82,.26],[-1.21,-.66],[.83,.62],[1.49,.43],[1.7,-.67]].entries()) {
    m.rock(.67,.55,.59,0x45545a,{seed:i+23}).at(x,.91,z).name('苇根青石');
    m.rock(.57,.19,.54,snow,{seed:i+54}).at(x,1.112,z).name('青石积雪');
  }
});

type Knot = readonly [x:number,y:number,z:number,radius:number];
function branch(m:ModelBuilder, path:Knot[], bark:number) {
  for (let i=1;i<path.length;i++) {
    const [x,y,z,r]=path[i-1], [tx,ty,tz,end]=path[i];
    m.limb([x,y,z],[tx,ty,tz],r,bark,{end,sides:r>.08?6:4}).name('木节');
  }
}

// 松枝分层朝不同方向出挑。每簇针叶的下缘碎开，雪从枝根往末梢变薄。
export const pineModel = defineModel('snow-pine', m => {
  const bark = 0x392e30;
  const trunk: Knot[] = [[0,.006,0,.19],[.23,.97,-.03,.152],[.15,2.03,.09,.119],
    [-.24,2.73,0,.085],[-.16,3.47,-.06,.05],[-.41,4.02,.095,.018]];
  branch(m,trunk,bark);
  const spray = (x:number,y:number,z:number,r:number,angle:number) => {
    const c=Math.cos(angle),s=Math.sin(angle);
    const p = (u:number,v:number,h:number):Vec3 => [x+(c*u-s*v)*r,y+h*r*.58,z+(s*u+c*v)*r];
    const light = angle>0 ? 0x2b4946 : 0x203a3e;
    for (let k=-1;k<=1;k++) {
      const u=k===0?.31:.07*Math.sin(x*4.6+k), v=k*.333, h=k===0?.10:-.07+.18*Math.cos(z*6+k);
      const leaf = (a:number,b:number,t:number) => p(u+a,v+b,h+t);
      m.hull([leaf(-.69,0,-.21),leaf(-.28,-.32,-.14),leaf(.46,-.22,-.21),
        leaf(.87,0,-.29),leaf(.43,.21,-.18),leaf(-.34,.29,-.14),leaf(0,.02,-.32),leaf(-.12,0,.19)],
        k===0?light:0x172e34).name('披针松叶');
      m.hull([leaf(-.57,0,-.103),leaf(-.28,-.27,-.079),leaf(.36,-.196,-.114),
        leaf(.68,0,-.15),leaf(.43,.158,-.098),leaf(-.34,.24,-.08),leaf(-.14,.01,.244),leaf(.21,0,.19)],
        k===0?0xbdd0d1:0x87a4af).name('枝雪');
      for (const sign of [-1,1]) {
        m.hull([leaf(.23,0,-.17),leaf(.73,0,-.19),leaf(.37,sign*.22,-.20),
          leaf(.87,sign*.24,-.33-.28*Math.cos(k*5.47+x)**2)],0x20373a).name('垂针');
      }
    }
  };
  for (let i=0;i<11;i++) {
    const level = Math.floor(i/3), [x,y,z]=trunk[1+level];
    const a=i*2.39+2.91,r=(1.21-.176*level)*(.83+.22*Math.cos(i*4.41));
    const tx=x+Math.cos(a)*r,ty=y+.36+.21*(i%3),tz=z+Math.sin(a)*r;
    branch(m,[[x,y,z,.08],[x*.4+tx*.6,y+.17,z*.4+tz*.6,.048],[tx,ty,tz,.028]],bark);
    spray(tx,ty+.04,tz,.94-.091*level,a);
  }
  spray(-.39,4.061,.1,.8,3.1);
  m.all().ground();
}, {shade:.38});

// 老梅的主枝向风外斜伸，花集中在回折处，留出能看见天空的枝间空隙。
export const plumModel = defineModel('winter-plum', m => {
  const bark = 0x3a262b;
  const knee:Knot=[.48,1.04,-.09,.148], fork:Knot=[.13,1.54,.063,.128], elbow:Knot=[-.68,2.24,-.11,.087];
  branch(m,[[0,.02,0,.226],[.13,.65,.08,.187],knee,fork,[-.54,1.87,.09,.098],elbow],bark);
  const limbs:Knot[][] = [
    [knee,[.97,1.29,.05,.096],[1.1,1.69,.04,.07],[1.86,1.89,0,.046],[2.37,2.39,-.06,.032]],
    [fork,[.49,1.97,.24,.08],[.43,2.44,.44,.05],[.82,2.73,.54,.031]],
    [elbow,[-1.08,2.43,.02,.058],[-1.72,2.34,.18,.044],[-2.29,2.68,.19,.033]],
    [elbow,[-.61,2.87,-.34,.055],[-.89,3.28,-.27,.04],[-.62,3.74,-.39,.027]],
    [fork,[-.08,1.96,-.36,.087],[.21,2.11,-.79,.054],[.28,2.43,-1.21,.029]],
    [knee,[.45,1.21,.48,.066],[.87,1.45,.81,.046],[1.03,1.46,1.19,.03]],
    [elbow,[-.91,2.34,.38,.057],[-1.04,2.73,.68,.034],[-1.35,2.93,.87,.02]]
  ];
  const cluster = (x:number,y:number,z:number,i:number) => {
    for (let j=0;j<5;j++) {
      const a=i+j*1.257;
      m.rock(.174,.163,.153,[0xe43e33,0xa92221,0xed6448,0xbe2e2b][(i+j)%4],{seed:i*13+j,corners:6})
        .at(x+.084*Math.sin(a),y+.085*Math.cos(a),z+.041*Math.cos(a*2)).name('朱梅');
    }
    m.rock(.086,.086,.079,0xffba6b,{seed:i+2,corners:6}).at(x,y,z+.076).name('花蕊');
  };
  let k=0;
  for (const path of limbs) {
    branch(m,path,bark);
    for (let j=2;j<path.length;j++) {
      const [x,y,z]=path[j], [px,py,pz]=path[j-1];
      const a=2.4*k, dx=.38*Math.cos(a),dz=.38*Math.sin(a);
      const bud:Knot = [x+dx,y+.28+.12*Math.sin(j*5),z+dz,.013];
      const tip:Knot = [x+dx*1.15,y+.52,z+dz*1.18,.005];
      branch(m,[path[j],bud,tip],bark);
      if (k%2===0) {
        const spur:Knot = [x-dx*.76,y+.144,z-dz*.88,.016];
        branch(m,[path[j],spur,[x-dx*.84,y+.36,z-dz*1.44,.003]],bark);
        m.rock(.12,.15,.1,0xc32224,{seed:8,corners:6}).at(spur[0],spur[1],spur[2]).name('含苞');
      }
      cluster(x,y,z,k);
      cluster(bud[0],bud[1],bud[2],k+3);
      if (py+.3>y) m.limb([px,py+.035,pz],[x,y+.036,z],.065,snow,{end:.023,sides:4}).name('横枝积雪');
      k++;
    }
  }
  m.all().ground();
});
