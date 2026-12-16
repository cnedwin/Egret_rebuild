// SPDX-License-Identifier: Apache-2.0
// Keep the portrait's gold eye, long crown, and S-neck visible against the ink cape.
// All the washes are vertex colour. No external mesh or runtime texture readback.
import { defineModel, type ModelBuilder } from './kit/model3d.ts';
import { mix, stroke, wash } from './ink-surface.ts';
type Vec3 = [number,number,number];

const sides = [-1,1] as const;
const pearl=0xf5f0e2, paper=0xfffcf4, moon=0xb8c8ca, fog=0x72898f;
const jade=0x4acebd, lake=0x116663, night=0x10171d, ink=0x070a10, slate=0x364550;
const across:Vec3=[1,0,0], high:Vec3=[0,1,0];
const sin=Math.sin;

function head(m:ModelBuilder) {
  wash(m,'回锋 · 玉颈',[
    [0,1.12,.12,0,0],[0,1.31,.24,.27,.29],[-.018,1.47,.415,.199,.211],
    [-.056,1.61,.493,.153,.151],[-.074,1.70,.47,.128,.131],
    [-.087,1.79,.335,.118,.125],[-.094,1.87,.157,.105,.116],
    [-.066,1.974,.049,.097,.11],[-.015,2.077,.047,.102,.11],
    [.055,2.163,.154,.118,.123],[.101,2.209,.31,.153,.153],
    [.128,2.212,.442,.143,.15],[.122,2.185,.552,.103,.128],[.095,2.155,.669,0,0]
  ],across,16,(t,u,v)=>mix(moon,paper,.72+u*.25-.18*v+.11*sin(t*13)));
  for(const s of sides) {
    const x=.123+s*.151;
    stroke(m,'墨眼线',[.11+s*.054,2.272,.204],[.10+s*.049,2.173,.763],[s*.084,.004,0],
      high,.058,.022,ink);
    m.ball(.041,0xe9ac31,1).at(x+s*.007,2.226,.498).scale(.58,1.02,1.3).name('鎏金眼');
    m.ball(.021,ink,1).at(x+s*.024,2.227,.511).name('瞳');
    m.ball(.009,paper,0).at(x+s*.041,2.238,.523).name('眼中天光');
    // Coverts sweep past the nape, tapering to isolated dry-brush tips.
    for(let i=0;i<7;i++) {
      const l=i/6;
      stroke(m,'风冠 '+s+'/'+i,[.15+s*.028,2.284-l*.115,.50],
        [-.205+s*(.09+l*.177),2.378-.394*l+.066*sin(4*i),-.726+.54*l+.09*sin(i*4+s)],
        [s*.105,(.216-.168*l)*(.91+.191*sin(s*4+i*8)),-.036],[s*.7,1,0],.058-.011*l,.012,
        (t,u)=>mix(i===5?fog:moon,paper,.77-.3*u*s-t*.31),4);
    }
    stroke(m,'眉锋',[.12+s*.064,2.247,.584],[-.068+s*.141,2.41,-.25],
      [s*.069,.072,0],high,.042,.035,pearl);
  }
  stroke(m,'冠尾青丝',[.1,2.321,.39],[-.41,2.247,-.87],[.034,.297,-.028],
    high,.012,.013,lake,9,4);
  wash(m,'剑喙',[[.13,2.154,.44,0,0],[.114,2.17,.56,.074,.068],
    [.084,2.124,.771,.045,.047],[-.026,2.029,1.222,.014,.018],[-.08,1.97,1.433,0,0]],
    across,10,(_t,_u,v)=>mix(ink,slate,Math.max(0,v)));
  m.limb([.103,2.232,.637],[-.08,1.97,1.433],.009,fog,{end:.001,sides:4}).name('喙脊');
}

function mantle(m:ModelBuilder) {
  wash(m,'墨衣',[[0,.54,-.36,0,0],[0,.735,-.256,.224,.285],
    [0,.99,-.139,.254,.327],[0,1.214,-.113,.36,.446],[0,1.379,-.032,.386,.369],
    [0,1.507,.044,.271,.326],[0,1.562,.22,0,0]],across,16,
    (t,u,v)=>mix(ink,slate,.19+t*.46-.236*v+.12*sin(u*21)));
  for (const s of sides) {
    for(let i=0;i<7;i++) {
      const t=i/6;
      stroke(m,'胸前雪缨',[s*.04,1.538,.343],[s*(.046+t*.337),.947+t*.38,.419-.36*t*t],
        [s*.074,.006,.163-t*.075],[1,s*.43,0],.072,.041,
        (a,u)=>mix(i===6?slate:moon,pearl,.84-a*.59+u*.25),3);
    }
    // The open coat makes a dark triangle at the hips. An inner wash catches
    // blue light in the folds instead of outlining every feather in gold.
    for(let i=0;i<7;i++) {
      const t=i/6;
      stroke(m,'衣摆墨痕 '+i,[s*(.08+.19*t),1.235,-.21+.329*t],
        [s*(.052+.595*t),.243+.15*t+.114*sin(i*4),-1.73+1.482*t*t],
        [s*.113,-.05,-.163],[1,s*.46,-s*t],.169-.04*t,.052,
        (a,u)=>mix(ink,i===6?lake:slate,.49+.2*sin(4*i)-.41*a+.28*u*s),3);
    }
    stroke(m,'白肩领',[s*.059,1.508,.31],[s*.299,1.033,-.735],
        [s*.121,.166,-.012],[1,-s*.23,0],.119,.043,(a,u)=>mix(moon,night,.19+a*.81),5);
    m.articulated(s<0?'step-left':'step-right',[s*.128,.886,-.17],()=>{
      m.limb([s*.109,.94,-.19],[s*.186,.621,-.177],.121,night,{end:.05,sides:8}).name('腿羽');
      m.limb([s*.186,.623,-.177],[s*.158,.074,s*.075],.042,ink,{end:.025,sides:7}).name('跗骨');
      for(const j of [-1,0,1,2])m.limb([s*.158,.074,s*.075],[s*.16+(j===2?0:.129*j),.018,
        s*.075+(j===2?-.109:.285-.065*Math.abs(j))],.024,night,{end:.006,sides:5}).name('趾');
    });
    stroke(m,'交领青绸',[s*.286,1.25,.108],[-s*.215,1.016,.209],
      [s*.06,.063,.138],high,.052,.041,(a,u)=>mix(lake,jade,.4+.3*u-.25*a));
  }
  m.ball(.078,0xb39a68,1).scale(1,1,.55).at(.063,1.112,.335).name('铜扣');
  m.ball(.047,lake,1).at(.063,1.112,.363).name('青玉');
  m.articulated('ink-streamers',[0,1.256,-.51],()=>{
    for(const s of sides) {
      for(let i=0;i<5;i++) {
        const l=i/4;
        stroke(m,'长墨尾',[s*.15,1.336,-.34],[s*(.07+.46*l),.43+.24*l,
          -2.178+.951*l+.125*sin(i*5)],[s*.097,.13,-.086],[1,s*.22,0],.129,.031,
          (t,u)=>mix(ink,i===1?0x6f8380:slate,.62-t*.5+u*s*.27),5);
      }
      wash(m,'青绦',[[s*.028,1.41,-.229,0,0],[s*.129,1.358,-.511,.051,.021],
        [s*.205,1.232,-.774,.066,.018],[s*.224,1.193,-1.123,.075,.019],
        [s*.154,1.133,-1.419,.067,.017],[s*.192,.988,-1.74,.05,.016],
        [s*.362,.811,-2.11-.123*s,.032,.008],[s*.484,.807,-2.548-.191*s,0,0]],
        [1,.24*s,0],6,(t,u)=>mix(lake,0x60d7c4,.52+.26*sin(t*14)+.36*u*s));
    }
  });
}

function wings(m:ModelBuilder,s:number,snow:boolean,outer:boolean) {
  const teal=snow?0x94cdff:0x60c4b8;
  const p=(x:number,y:number,z:number):Vec3=>[x*s,y,z];
  const mantleEdge=(t:number)=>p(.126+1.638*t,1.376+.61*t+.113*sin(3.4*t),.09-.29*t*t);
  const vanes:Vec3[]=[
    [.297,1.032,-.988],[.414,1.01,-1.09],[.551,1.043,-1.133],[.713,1.026,-1.19],
    [.91,1.008,-1.30],[1.064,1.061,-1.326],[1.198,1.048,-1.29],[1.356,1.112,-1.32],
    [1.602,1.169,-1.26],[1.762,1.228,-1.222],[1.893,1.279,-1.203],[2.132,1.33,-1.169],
    [2.244,1.396,-1.155],[2.487,1.508,-1.073],[2.634,1.655,-.919],[2.713,1.778,-.837],
    [2.726,1.901,-.651],[2.692,2.078,-.508],[2.516,2.187,-.398],[2.273,2.213,-.279]
  ];
  const pigments=[ink,0x0d1720,0x17232e,0x090d13,0x182129];
  // The wrist carries only the long primaries. The inner rows overlap the
  // fold at rest and hide its hinge as the tip feathers spread in flight.
  for(let i=outer?12:0;i<(outer?vanes.length:12);i++) {
    const [x,y,z]=vanes[i],t=i/(vanes.length-1);
    const a=mantleEdge(t), b=p(x+.058*sin(i*5.32),y+.044*sin(i*11),z+.067*sin(i*2.86));
    const axis=p(1-t*.54,.14+t*.31,.07+t*.811);
    const at=(f:number,k:number):Vec3=>[a[0]+(b[0]-a[0])*f,
      a[1]+(b[1]-a[1])*f+k,a[2]+(b[2]-a[2])*f];
    const pigment=pigments[(i+3)%5],tip=i>11;
    const name=s+'/'+i;
    stroke(m,'长翎 '+name,a,b,p(-.037-.045*t,.118-.112*t,-.037),axis,
      .178-.081*t,.026,(k,u,v)=>mix(pigment,0x637284,.12+.085*sin(i*2.3)-k*.146+.145*v+.173*u*s),5);
    if(tip || i%2) {
      // The slits run with the grain. Breaking the outline is more important than
      // drawing a uniform perimeter along every primary.
      const barb=at(.923+.086*sin(i*7.9),-.003);
      barb[0]-=s*.076; barb[1]-=.037; barb[2]-=.073;
      stroke(m,'缺锋 '+name,at(.36,.022),barb,p(.032,.027,.01),axis,.038,.008,pigment,3,4);
    }
    const mark=at(.589+.096*sin(2.69*i),.057);
    stroke(m,'石青 '+name,at(-.034,.008),mark,p(.039,.12-.057*t,0),axis,.15-.039*t,
      .031,(k,u)=>mix(0x0d202d,teal,.20+.65*sin(k*2.72)-.38*k-.15*u*s+.187*sin(i*4.5)),4);
    const cover=at(.512+.087*sin(4.2*i)-.23*t,.103);
    stroke(m,'霞光 '+name,p(.082+1.55*t,a[1]+.013,a[2]-.02),cover,p(.034,.092,.032),axis,
      .147-.029*t,.039,(k,u)=>mix(moon,i>16?fog:paper,.64+.27*sin(i*4)-.51*k+.34*s*u),4);
    if(i>=7 && i%3!==1) {
      const edge=at(.76+.135*sin(i*4.84),.011);
      stroke(m,'飞白 '+name,at(.33,.12),edge,p(-.031,.021,-.03),axis,.013,.009,
        (a)=>mix(i%4===1 ? moon:teal,night,.16+a*.85),3,4);
    }
    if(i>0 && i<16) {
      const end=at(.481+.12*sin(i*4),-.033);
      stroke(m,'翼里 '+name,at(-.084,.018),end,p(.009,-.041,0),axis,.153,.026,
        (t,u)=>mix(i<6?moon:0x367d7a,pearl,.731-.56*t+.152*u),2,4);
    }
  }
}

export function moyuPlumage(snow:boolean) {
  return defineModel(snow?'moyu-snow-plumage':'hero-moyu',m=>{
    mantle(m);
    // Snow at the shoulder, a dark gap and a single kingfisher clasp on
    // the spine. These marks are on the side the player actually sees.
    for(const s of sides) {
      for(let i=0;i<3;i++) {
        const z=-.30-i*.085;
        stroke(m,'鹭背雪缨',[s*.215,1.49-i*.057,z+.116],[s*.028,1.174-i*.112,z-.33],
          [s*.02,.088,-.05],[1,s*.24,0],.115-i*.01,.035,
          (t,u)=>mix(i===2 ? lake : fog, i===2 ? jade : paper,.72-t*.55+u*s*.22),3,5);
      }
    }
    stroke(m,'背玉',[0,1.362,-.505],[0,.828,-1.062],[0,.057,-.12],across,
      .079,.046,(t,u)=>mix(lake,0xb8fff4,.81-.43*t+.42*u),4,6);
    m.articulated('ink-nape',[0,1.283,.223],()=>head(m));
    for (const s of sides) {
      m.articulated(s<0?'pinion-left':'pinion-right',[s*.19,1.25,-.06],()=>wings(m,s,snow,false));
      m.articulated(s<0?'quills-left':'quills-right',[s*1.205,1.87,-.036],()=>wings(m,s,snow,true));
    }
    m.all().ground();
  },{shade:.14,brush:true,budget:12500});
}
