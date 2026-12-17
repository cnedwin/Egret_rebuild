import {defineModel,type ModelBuilder,type Vec3} from './kit/model3d.ts';

const riverInk=0x163543, riverRed=0xc74230, riverGold=0xffc369, riverCedar=0x743933;

/** Each course of tiles follows the same concave profile. Pull in the ridge and
 * lift the outer corners of the courses together so that the seams stay shut. */
export function riverRoof(m:ModelBuilder,y:number,w:number,d:number,h:number,clay=false){
  const pitch:[number,number][]=[[-1,0],[-.51,.27],[0,1],[.51,.27],[1,0]];
  const section:[number,number][]=pitch.map(([u,v])=>[u*d,v*h]);
  const outline=section.concat(section.slice().reverse().map(([z,dy])=>[z,dy-.15] as [number,number]));
  const courses=w>4?16:8, step=2*w/courses, drawIn=Math.min(w*.26,d*.46);
  const lift=Math.min(.44,h*.52);
  for(let k=0;k<courses;k++){
    const tile=m.extrude(outline,step,[0x214253,0x29505c,0x294858][k%3]!)
      .turn(0,90,0).at((k+.5)*step-w,y+(h-.15)/2,0).name('swept-glazed-tiles');
    const p=tile.partsOf()[0]!.points;
    for(let i=0;i<p.length;i+=3){
      const u=p[i]/w, v=Math.abs(p[i+2])/d;
      p[i]-=u*(1-v)*drawIn;
      p[i+1]+=lift*u**6*(.25+.75*v);
    }
  }
  const r=w-drawIn;
  m.extrude([[-d*.85,-.20],[d*.85,-.20],[d*.51,h*.235],[0,h*.96],[-d*.51,h*.235]],
    r*2-.18,0x743832).turn(0,90,0).at(0,y+(h*.96-.20)/2,0).name('gable-boards');
  m.box(r*2+.12,.18,.24,clay?0xd65f3f:riverInk).at(0,y+h+.02,0).name('ridge-tree');
  m.box(r*2,.062,.17,0xd78e4d).at(0,y+h+.12,0).name('ridge-gilding');
  for(const side of [-1,1]){
    m.extrude([[-.38,-.09],[.08,-.09],[.32,.26],[.26,.39],[.12,.17],[-.38,.06]],.25,
      clay?0xcd5231:riverInk).scale(side,1,1).at(side*(r-.07),y+h+.15,0).name('swallow-ridge-end');
    // One line of honey-coloured fascia low on each eave, visible from below.
    for(let i=-2;i<2;i++){
      const end=(u:number):Vec3=>[w*u,y-.108+lift*u**6,side*d];
      m.limb(end(i/2),end((i+1)/2),.049,0xd78e4d,{sides:4}).name('bent-fascia');
    }
    for(const face of [-1,1]){
      m.limb([side*(w-drawIn*.49),y+.27*h+.15*lift,face*d*.51],
        [side*w,y+lift+.07,face*d],.080,riverInk,{end:.12,sides:5}).name('corner-ridge');
    }
  }
}

/** Gourd lamps have a lit body and opaque wood caps so they still read against open sky. */
export function riverLamp(m:ModelBuilder,x:number,y:number,z:number,r:number,paper=0xff9e42){
  m.lathe([[.51,0],[.94,.41],[1,1.17],[.90,1.93],[.51,2.3]],paper,8)
    .scale(r).at(x,y-1.46*r,z).glow().name('lit-paper');
  for(const t of [.22,2.67])
    m.prism(.62*r,.46*r,riverRed,6).at(x,y-t*r,z).name('lacquer-lamp-cap');
  m.taper(.20*r,.084*r,.92*r,0xf45030,5).at(x,y-3.32*r,z).name('knotted-fringe');
}

function riverMast(m:ModelBuilder,x:number,top:number,paint:number){
  m.lathe([[.45,0],[.45,.16],[.34,.42],[.35,.57]],0x526066,8).at(x,.285,0).name('quay-shoe');
  m.taper(.21,.147,top-.44,paint,8).at(x,(top+.44)/2,0).name('stepped-pillar');
  for(const y of [.64,top-.84])m.prism(.237,.115,riverGold,8).at(x,y,0).name('gilt-hoop');
}

/** The timing rope sags under a sequence of split silk tails. Leave the gap
 * between the two low lamps free for the pack and the chase camera. */
export const gateModel=defineModel('gate-sails',m=>{
  for(const side of [-1,1]){
    riverMast(m,side*5.66,4.81,riverRed);
    m.lathe([[.24,0],[.22,.14],[.13,.2],[.21,.38],[0,.63]],riverGold,8)
      .at(side*5.66,4.99,0).name('flame-tip');
    m.limb([side*5.66,3.64,0],[side*4.72,4.54,0],.075,riverCedar).name('short-stay');
    riverLamp(m,side*5.03,4.54,0,.265);
  }
  const sag=(x:number)=>4.23+.016*x*x;
  for(let i=-5;i<=5;i++){
    const x=1.04*i;
    m.limb([x-.53,sag(x-.53),0],[x+.53,sag(x+.53),0],.057,0x603b35).name('hemp-line');
    if(Math.abs(i)===5)continue;
    const h=.66-Math.abs(i)*.074;
    const tail=m.extrude([[-.45,0],[.45,0],[.34,-.84*h],[.04,-.65*h],[-.34,-h]],.038,
      [riverRed,0xffdd96,0x247273,0xf19a32][(i+4)%4]!).at(0,-h/2,0).name('swallowtail');
    const seal=m.extrude([[0,.12],[.14,0],[0,-.12],[-.14,0]],.062,
      Math.abs(i)%2?riverRed:0xffe6a8).at(0,-.32*h,0).name('dyer-seal');
    m.group(tail,seal).turn(-9-i%3*5,0,x*1.82).move(x,sag(x),.07);
  }
});

export const firGate=defineModel('gate-fir',m=>{
  for(const s of [-1,1]){
    riverMast(m,s*5.4,4.89,0x8d4830);
    m.limb([s*5.4,2.96,0],[s*3.62,4.47,0],.16,0xac613a,{end:.105,sides:6}).name('fir-knee');
    m.limb([s*5.4,3.54,0],[s*4.18,4.52,0],.065,riverGold).name('cut-sapwood');
    m.box(.68,.17,.66,riverRed).at(s*5.4,4.24,0).name('corbel');
    m.limb([s*3.16,4.57,0],[0,5.53,0],.112,0xc88844,{sides:6}).name('ridge-strut');
    m.limb([s*1.36,4.49,0],[s*.66,5.27,0],.09,riverRed).name('gable-strut');
  }
  m.extrude([[-5.99,.49],[-5.6,0],[5.6,0],[5.99,.49],[4.85,.31],[-4.85,.31]],.42,0x164147)
    .at(0,4.56,0).name('notched-lintel');
  m.box(10.9,.072,.47,0x6f9d85).at(0,4.55,0).name('green-inlay');
  for(const side of [-1,1]){
    const seal=m.extrude([[0,.61],[.59,0],[0,-.61],[-.59,0]],.18,riverGold)
      .at(0,4.78,side*.285).name('survey-diamond');
    m.extrude([[0,.35],[.32,0],[.14,.024],[.26,-.18],[0,-.10],[-.26,-.18],[-.14,.024],[-.32,0]],.04,riverInk)
      .beside(seal,side<0?'back':'front').sink(.018).name('fir-seal');
  }
});

export const lanternGate=defineModel('gate-lantern',m=>{
  for(const s of [-1,1]){
    riverMast(m,s*5.12,4.46,riverRed);
    for(const row of [0,1])m.box(.76+row*.6,.17,.60+row*.21, row?riverCedar:riverGold)
      .at(5.12*s,4.00+row*.14,0).name('step-bracket');
    riverLamp(m,4.36*s,4.19,0,.31,0xf86634);
    riverLamp(m,3.48*s,4.19,0,.232,0xffc350);
  }
  m.box(11.12,.33,.80,riverRed).at(0,4.31,0).name('gallery-beam');
  m.box(10.5,.09,.84,riverGold).at(0,4.28,0).name('gilt-thread');
  riverRoof(m,4.54,5.78,.81,.56);
});

/** Alternating printed bolts curve out in the wind, weighted with a copper roller. */
export const shedModel=defineModel('shed-silk',m=>{
  m.box(6.32,.42,3.46,0x65676b,{bevel:.095}).ground().name('dye-yard');
  m.box(6.54,.18,3.64,0xb57043).ground(.39).name('cedar-floor');
  m.box(2.6,.22,.61,0x887f70,{bevel:.05}).ground().move(.35,0,1.91).name('quay-stair');
  for(const s of [-1,1]){
    for(const x of [-2.75,0,2.75]){
      m.prism(.135,2.81,riverCedar,8).at(x,1.91,s*1.46).name('fir-post');
      m.box(.57,.21,.43,riverRed).at(x,2.99,s*1.46).name('tenon');
    }
    m.box(6.26,.26,.31,riverCedar).at(0,3.19,s*1.46).name('purlin');
    m.box(.14,2.47,2.9,0xffdfa2).at(2.73*s,1.79,0).name('limewash');
    m.box(.22,.18,2.92,0x985139).at(2.73*s,1.11,0).name('dado');
    m.box(.18,1.37,1.51,riverInk).at(2.8*s,2.09,0).name('side-window');
    for(const z of [-.48,0,.48])
      m.box(.054,1.03,.31,0xffb052).at(2.89*s,2.1,z).glow().name('window-paper');
    const vat=m.lathe([[.32,0],[.49,.16],[.51,.54],[.42,.69]],0x854735,10).at(2.06*s,.9,.52).name('dye-vat');
    m.prism(.47,.082,0x29445c,10).on(vat).sink(.04).name('indigo-bath');
    m.prism(.53,.082,0xe4a552,10).at(2.06*s,1,.52).name('binding');
    m.prism(.067,5.93,riverGold,6).turn(0,0,90).at(0,2.93,1.62*s).name('silk-rod');
    for(let i=0;i<4;i++){
      const x=(i-1.5)*1.20,h=[1.48,1.98,1.62,2.21][i]!,z=1.62*s;
      const bolt=m.extrude([[0,0],[.16,h*.46],[.47,h*.92],[.46,h],[.39,h],[.37,h*.93],[.08,h*.46],[-.07,0]],
        .96,[0xbf322e,0xffbb52,0x22747a,0xe26836][i]!).turn(0,90*s,0).at(x,2.93-h/2,z+.20*s).name('billowing-silk');
      m.prism(.075,1.08,0xdb9250,7).turn(0,0,90).under(bolt,{z:.22*s}).sink(.098).name('roller');
      m.extrude([[0,.29],[.3,0],[.09,.04],[0,-.29],[-.09,.04],[-.3,0]],.044,0xffe2a1)
        .turn(-s*10,0,0).at(x,2.59,z+(.066+.11/h)*s).name('silk-swallow');
    }
  }
  m.box(5.98,.16,3.44,0xe1ab61).at(0,3.35,0).name('beam-fillet');
  riverRoof(m,3.52,3.61,2.31,1.21);
});

export const dockModel=defineModel('dock-house',m=>{
  for(const side of [-1,1]){
    for(const x of [-2.88,0,2.88])m.prism(.26,.62,0x565964,5).ground().move(x,0,side*1.84).name('mooring-pile');
    m.box(6.64,.19,.34,riverCedar).at(0,.49,side*1.84).name('tie-sill');
  }
  m.box(6.78,.18,4.5,0xb76a3c,{bevel:.035}).ground(.54).name('pier-deck');
  for(const s of [-1,1]){
    for(const face of [-1,1]){
      const x=s*2.32,z=1.42*face;
      m.prism(.23,.17,0x59646a,8).at(x,.795,z).name('pillar-shoe');
      m.prism(.158,2.09,riverRed,8).at(x,1.83,z).name('vermilion-post');
      m.box(.55,.17,.54,0xd7924d).at(x,2.48,z).name('gilt-corbel');
      m.limb([x,2.03,z],[s*1.63,2.68,z],.11,riverCedar,{sides:4}).name('arch-brace');
      riverLamp(m,2.94*s,2.83,1.88*face,.225);
      m.prism(.12,.84,riverCedar,6).at(3.13*s,1.09,face*1.84).name('rail-post');
    }
    m.box(5.86,.23,.39,riverCedar).at(0,2.655,1.42*s).name('architrave');
    m.box(.19,.19,3.18,riverCedar).at(2.32*s,2.65,0).name('tie-beam');
    m.box(.45,.14,3.66,riverRed).at(2.96*s,1.03,0).name('long-seat');
    m.box(.13,.113,3.86,riverRed).at(3.13*s,1.41,0).name('handrail');
    for(let i=-2;i<=2;i++)
      m.box(.072,.57,.31,0xbe6235).turn(20,0,-s*14).at(3.08*s,1.18,i*.60).name('sloping-rail');
    m.box(1.46,.48,.155,riverInk).at(0,2.43,1.66*s).name('hanging-plaque');
    for(const x of [-.37,0,.37])m.box(.175,.175,.07,riverGold).turn(0,0,45).at(x,2.43,s*1.756).name('ferry-stamp');
  }
  m.box(5.9,.18,3.91,riverRed).at(0,2.798,0).name('soffit');
  riverRoof(m,2.99,3.61,2.28,.68);
  m.box(3.82,.75,2.14,riverCedar).at(0,3.62,0).name('clerestory');
  for(const s of [-1,1]){
    for(let k=-2;k<=2;k++)m.box(.48,.36,.12,0xffb23f).at(.68*k,3.75,1.074*s).glow().name('high-window');
    for(let k=-1;k<=1;k++)m.box(.12,.36,.41,0xffb23f).at(1.91*s,3.73,.57*k).glow().name('end-window');
  }
  m.box(4.33,.20,2.60,riverRed).at(0,3.96,0).name('upper-beam');
  riverRoof(m,4.135,2.72,1.78,.61);
});

/** Windswept cedars. The leader bends back into the light. Unequal side
 * sprays overlap at the branch fork and split apart at their tips. */
export const firModel=defineModel('tree-fir',m=>{
  const bole:Vec3[]=[[0,0,0],[-.14,1.14,.04],[.14,2.20,.10],[-.08,3.37,-.08],[.19,4.64,0]];
  for(let i=0;i<4;i++){
    const trunk=m.limb(bole[i]!,bole[i+1]!,.212-.044*i,i?0x794932:0x583834,{end:.17-.043*i,sides:7}).name('pine-bole');
    if(i===0)trunk.ground();
  }
  // Height, azimuth and reach. Leave a window above each long, low branch.
  const branches=[
    [1.04,.24,1.21],[1.36,2.74,1.24],[1.64,4.48,1.26],
    [2.09,1.40,1.12],[2.25,3.40,1.25],[2.57,5.93,1.10],
    [2.94,2.13,1.06],[3.12,4.76,1.12],[3.53,.53,.92],
    [3.76,3.28,.98],[4.05,1.81,.73],[4.26,5.12,.72]
  ];
  for(const [y,angle,reach] of branches){
    const joint=bole.findIndex(p=>p[1]>y);
    const [x0,y0,z0]=bole[joint-1]!,[x1,y1,z1]=bole[joint]!;
    const t=(y-y0)/(y1-y0),x=x0+(x1-x0)*t,z=z0+(z1-z0)*t;
    const u=Math.cos(angle),v=Math.sin(angle);
    const at=(along:number,h:number,across=0):Vec3=>[
      x+reach*(along*u-across*v),y+h,z+reach*(along*v+across*u)
    ];
    m.limb(at(0,0),at(.61,.18),.076*reach,0x704234,{end:.033,sides:4}).name('cedar-bough');
    const tier=Math.floor(y-1);
    const ink=[0x164648,0x19534c,0x266454,0x40765a][tier]!;
    const light=[0x37735b,0x508558,0x709758,0x96ac60][tier]!;
    // A dark skirt, two lifted fingers and a high pad along the sunward edge.
    m.hull([at(.05,.22),at(.42,.09,-.25),at(.78,.06,-.37),at(.94,.16,.02),
      at(.72,.09,.4),at(.34,.17,.32),at(.47,.51),at(.65,.41,-.13)],ink).name('needle-skirt');
    for(const side of [-1,1]){
      const tip=side<0?1:.87;
      m.hull([at(.31,.26),at(.63,.17,.12*side),at(tip,.18,.31*side),
        at(.76,.29,.49*side),at(.50,.37,.44*side),at(.58,.53,.23*side),
        at(.81,.42,.27*side)],side<0?ink:light).name('forked-spray');
    }
    m.hull([at(.02,.33),at(.28,.32,-.28),at(.67,.34,-.19),at(.75,.39,.06),
      at(.41,.37,.27),at(.33,.68,-.08),at(.52,.57,.08)],light).name('sunward-pad');
  }
  m.hull([[.09,4.34,0],[-.34,4.58,.12],[.11,4.65,.36],[.51,4.61,.03],
    [.22,4.56,-.33],[.18,4.97,.02]],0x66925b).name('top-spray');
  m.hull([[.12,4.65,0],[.51,4.81,.12],[.35,4.87,-.21],[-.09,4.78,.06],
    [.31,5.12,-.05]],0xa4b861).name('terminal-shoot');
});

/** Narrow sheets of foliage curve over the bank. The tips trail downwind,
 * leaving the fork in the trunk readable through the gaps. */
export const willowModel=defineModel('tree-willow',m=>{
  const crotch:Vec3=[.24,1.47,.03];
  m.limb([0,0,0],[-.11,.73,.02],.29,0x55383a,{end:.19,sides:7}).ground().name('willow-root');
  m.limb([-.11,.60,.02],crotch,.21,0x664236,{end:.145,sides:7}).name('willow-knee');
  m.limb(crotch,[-.16,2.99,0],.151,0x754938,{end:.048,sides:7}).name('arched-leader');
  for(let i=0;i<6;i++){
    const a=i*Math.PI/3+.23,c=Math.cos(a),s=Math.sin(a),h=2.32+(i*5%4)*.16;
    m.limb(crotch,[.95*c,h,.70*s],.114,0x72463d,{end:.045,sides:6}).name('spreading-bough');
    m.rock(1.44,.91,1.12,[0x387567,0x427f69,0x558969][i%3]!,{seed:36+i,corners:15})
      .at(.74*c,h,.60*s).name('leaf-cloud');
    m.rock(1.33,.76,1.14,[0x649764,0x7caa68,0x72a46c][i%3]!,{seed:14+i,corners:17})
      .at(.55*c,h+.34,.40*s).name('sunlit-foliage');
    for(let j=-2;j<=2;j++){
      const theta=a+.183*j,u=Math.cos(theta),v=Math.sin(theta);
      const reach=1.37+(j%2)*.083, length=1.16+.135*((i*13+j+2)%6);
      const frond=m.extrude([[0,0],[.196,-.32],[.154,-.78],[.063,-.67],
        [.015,-1.12],[-.086,-.74],[-.139,-.82],[-.14,-.37]],.076,
        [0x4b8560,0x78a957,0x98b85a,0x438763,0x659653][(j+2+i)%5]!)
        .scale(.78+.13*(j%3),length,1).align('y','max',0).turn(0,90-theta*180/Math.PI,0)
        .name('trailing-willow-spray');
      const p=frond.partsOf()[0]!.points;
      for(let k=0;k<p.length;k+=3){
        const t=-p[k+1]/length, bow=reach-.58*Math.max(0,1-2.1*t)**2;
        p[k]+=u*bow+.19*t;
        p[k+1]+=h+.25-.058*Math.abs(j);
        p[k+2]+=v*bow*.87;
      }
    }
  }
  m.rock(1.47,.91,1.36,0x93ac5e,{seed:101,corners:19}).at(-.12,3.04,0).name('willow-crown');
});
