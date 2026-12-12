import { defineModel, type ModelBuilder } from './kit/model3d.ts';

const wood = 0x773d30, bamboo = 0xd59857, brass = 0xffc46b, modelsPaper = 0xffe6ad, modelsInk = 0x222c36, lacquer = 0xc94635;

/** Sculpted leather-wrapped three-spoke brass steering wheel, angled steering column and bamboo cockpit stays. */
function bambooCockpit(m:ModelBuilder,deck:number){
  const hubY=deck+.42, hubZ=.16;
  for(const side of [-1,1]){
    m.tube([[side*.64,deck,.84],[side*.48,hubY+.05,.46],[side*.64,deck,-.34]],.048,bamboo,8).name('bent-cockpit-stay');
    m.limb([side*.48,hubY+.05,.46],[0,hubY-.04,hubZ+.10],.034,wood,{sides:6}).name('steering-brace');
  }
  // Angled steering shaft from front bulkhead to wheel hub
  m.limb([0,deck+.04,.58],[0,hubY,hubZ],.038,wood,{end:.032,sides:8}).name('steering-column');
  m.prism(.062,.055,brass,10).turn(62,0,0).at(0,hubY,hubZ).material('metal').name('steering-boss');
  // Three brass spokes at 9 o'clock, 3 o'clock and 6 o'clock
  for(const a of [0, Math.PI, -Math.PI/2]){
    const rx=.225*Math.cos(a), ry=.205*Math.sin(a), rz=.095*Math.sin(a);
    m.limb([0,hubY,hubZ],[rx,hubY+ry,hubZ+rz],.022,brass,{end:.018,sides:6}).material('metal').name('wheel-spoke');
  }
  const loop:[number,number,number][]=[];
  for(let i=0;i<=16;i++){
    const a=i*Math.PI/8;
    loop.push([.235*Math.cos(a),hubY+.215*Math.sin(a),hubZ+.10*Math.sin(a)]);
  }
  m.tube(loop,.034,0x4a2922,8).name('steering-hoop');
  // Vermilion top center marker on steering wheel rim
  m.box(.048,.052,.052,lacquer,{bevel:.012}).at(0,hubY+.215,hubZ+.10).name('wheel-center-mark');
}

/** Exposed double-wishbone suspension A-arms and angled brass coilover shock struts. */
function wishboneSuspension(m:ModelBuilder,z:number,trackHalf:number,hubY:number,chassisY:number,prefix:string){
  for(const s of [-1,1]){
    // Lower front & rear wishbone arms
    m.limb([s*.46,chassisY-.03,z+.16],[s*trackHalf,hubY-.05,z],.028,0x34424a,{sides:6}).material('metal').name(prefix+'-lower-arm-a');
    m.limb([s*.46,chassisY-.03,z-.16],[s*trackHalf,hubY-.05,z],.028,0x34424a,{sides:6}).material('metal').name(prefix+'-lower-arm-b');
    // Upper wishbone arm
    m.limb([s*.42,chassisY+.08,z+.11],[s*(trackHalf-.03),hubY+.06,z],.023,wood,{sides:6}).name(prefix+'-upper-arm');
    // Upright steering/hub knuckle
    m.prism(.058,.18,0x3b4952,8).at(s*trackHalf,hubY,z).material('metal').name(prefix+'-upright');
    // Angled brass coilover shock spring
    m.limb([s*.44,chassisY+.18,z],[s*(trackHalf-.09),hubY-.02,z],.042,brass,{end:.038,sides:8}).material('metal').name(prefix+'-coilover');
  }
}

/** Builds a rounded-shoulder vulcanized kart wheel with recessed brass dish and 8 radial spokes. */
function buildSpokedWheel(m:ModelBuilder,radius:number,width:number,ferry:boolean,grounded:boolean){
  const hw=width*.5, rimR=radius*.60, shoulderR=radius*.90;
  // Smooth rounded-shoulder tire profile turned around axle
  const profile:[number,number][]=[
    [rimR*.78,-hw*.76],
    [rimR,-hw*.92],
    [shoulderR,-hw],
    [radius,-hw*.74],
    [radius,hw*.74],
    [shoulderR,hw],
    [rimR,hw*.92],
    [rimR*.78,hw*.76]
  ];
  const tire=m.lathe(profile,modelsInk,14).turn(0,0,90);
  if(grounded)tire.ground(); else tire.at(0,0,0);
  tire.name('tread');
  const cy=tire.middle[1];
  // Inner brass hub barrel
  m.prism(rimR*.82,width*.72,ferry?0xb97e4a:0x6d3e2e,12).turn(0,0,90).at(0,cy,0).name('wheel-barrel');
  // Outer & inner bronze/brass rim beads
  for(const s of [-1,1]){
    m.prism(rimR*1.04,.026,brass,14).turn(0,0,90).at(s*(hw*.84),cy,0).material('metal').name('rim-lip');
    m.prism(radius*.25,.052,brass,10).turn(0,0,90).at(s*(hw*.80),cy,0).material('metal').name('hub-boss');
    m.prism(radius*.11,.046,lacquer,8).turn(0,0,90).at(s*(hw*.92),cy,0).name('axle-nut');
  }
  // 8 radial brass spokes (4 diametral bars at 0, 45, 90, 135 deg) so wheel spin is vividly readable!
  for(let k=0;k<4;k++){
    const deg=k*45;
    for(const s of [-1,1]){
      m.box(.036,rimR*1.84,.036,brass).turn(deg,0,0).at(s*(hw*.68),cy,0).material('metal').name('spoke-'+k);
    }
  }
  // 6 subtle tread shoulder lugs so tire rotation reads clearly on asphalt and dirt
  for(let k=0;k<6;k++){
    const a=k*Math.PI/3;
    m.box(width*.76,.024,.048,0x34434e).turn(a*180/Math.PI,0,0)
      .at(0,cy+Math.cos(a)*(radius-.004),Math.sin(a)*(radius-.004)).name('tread-lug');
  }
}

/** Modelling-kit mesh faces +Z, matching the route tangent from course.ts. */
export const carModel = defineModel('kart-stave', m => {
  const keel = m.box(1.16, .20, 2.58, wood, { bevel:.07 }).ground(.21).name('bamboo-keel');
  const binding=m.box(.18,.038,1.42,modelsPaper).turn(0,-22,0).under(keel,{x:.29}).sink(.016).glow().name('under-keel-binding');
  m.mirror('x',binding);
  // Streamlined vermilion lacquer hull + tapered boat-prow nose cone + bronze front nose-wing
  const shell = m.box(1.24,.23,2.24,lacquer,{bevel:.095}).on(keel).sink(.06).name('lacquer-hull');
  const bonnet=m.wedge(1.14,.26,.92,0xb3362a,{ridge:'back'}).on(shell,{z:.66}).sink(.055).name('silk-bonnet');
  const prowCone=m.hull([
    [-.54,shell.bottom+.04,1.06],[.54,shell.bottom+.04,1.06],
    [-.46,bonnet.bottom+.09,1.06],[.46,bonnet.bottom+.09,1.06],
    [-.20,shell.bottom+.06,1.48],[.20,shell.bottom+.06,1.48],
    [0,shell.bottom+.16,1.54]
  ],lacquer).name('prow-nose');
  // Bronze front aerodynamic nose-wing splitter
  const wingMain=m.box(1.48,.048,.26,0xd89b52,{bevel:.018}).under(prowCone,{z:.02,y:.03}).sink(.02).material('metal').name('bronze-nose-wing');
  const endplate=m.extrude([[0,0],[.28,.02],[.24,.15],[0,.11]],.04,lacquer).turn(0,90,0).on(wingMain,{x:.72}).sink(.02).name('wing-endplate');
  m.mirror('x',endplate);

  bambooCockpit(m,shell.top);
  // Gilt auspicious cloud scroll on sloped bonnet
  const scroll:[number,number][]=[[.04,.94],[.18,.80],[.34,.82],[.44,.74],[.46,.63],[.38,.56],[.30,.59],[.29,.66]];
  const gilt=m.tube(scroll.map(([x,z])=>[x,bonnet.top-(z-(bonnet.middle[2]-.46))*.26/.92+.012,z]),.028,0xffd482,6).material('metal');
  m.mirror('x',gilt.name('paired-cloud-scroll'));

  // Twin-tier elongated green-gold bamboo side bumper pods & woven sidepods
  for(const tier of [0,1]){
    const rail=m.prism(.082-.01*tier,2.38-.18*tier,tier?0x9ab065:bamboo,10).turn(90,0,0)
      .at(.72-.03*tier,shell.bottom+.10+tier*.14,-.04).name('split-bamboo-rail-'+tier);
    m.mirror('x',rail);
  }
  const sidePod=m.box(.22,.19,1.38,0x9e6338,{bevel:.055}).beside(shell,'right',{z:-.06}).sink(.06).name('woven-sidepod');
  m.mirror('x',sidePod);
  for(const z of [-.98,-.52,.36,.76]){
    const knot=m.box(.18,.27,.082,0x493129,{bevel:.02}).at(.70,shell.bottom+.16,z).name('rail-lashing');
    m.mirror('x',knot);
  }

  // Bolstered dark-leather racing bucket seat
  const seatBase=m.box(.78,.12,.74,modelsInk,{bevel:.045}).on(shell,{z:-.18}).sink(.03).name('seat');
  const bolster=m.box(.13,.21,.68,0x332424,{bevel:.04}).on(seatBase,{x:.34}).sink(.04).name('seat-bolster');
  m.mirror('x',bolster);
  const seatBack=m.box(.74,.54,.15,0x6e2b26,{bevel:.05}).turn(-10,0,0).on(seatBase,{z:-.33}).sink(.06).name('seat-back');
  m.box(.46,.16,.13,0x3a2422,{bevel:.04}).on(seatBack,{z:-.02}).sink(.03).name('headrest');

  // Double-wishbone front and rear suspension arms & brass coilovers
  wishboneSuspension(m,.81,.76,.32,keel.middle[1],'front');
  wishboneSuspension(m,-1.03,.80,.365,keel.middle[1],'rear');

  // Glowing twin headlamps & rear ember lamps + bamboo kite-locker
  const lamp=m.prism(.075,.09,0xffe094,10).turn(90,0,0).at(.42,shell.middle[1]+.03,1.10).glow().name('headlight');
  m.mirror('x',lamp);
  const lampRing=m.prism(.092,.05,brass,10).turn(90,0,0).at(.42,shell.middle[1]+.03,1.08).material('metal').name('headlight-bezel');
  m.mirror('x',lampRing);
  const tail=m.box(.24,.082,.05,0xff6e42,{bevel:.015}).beside(shell,'back',{x:.40}).sink(.02).glow().name('heat-light');
  m.mirror('x',tail);
  m.box(.82,.28,.38,bamboo,{bevel:.065}).on(shell,{z:-.88}).sink(.06).name('kite-locker');
},{floats:true});

/** A punt-inspired broad wood-joinery chassis with bronze front splitter, wood-lattice wind boxes and twin tail rudders. */
export const ferryModel=defineModel('kart-ferry',m=>{
  const keel=m.box(1.30,.20,2.60,0x5d3932,{bevel:.07}).ground(.21).name('punt-keel');
  for(const z of [-.48,.48])
    m.box(1.24,.038,.18,brass).under(keel,{z}).sink(.015).glow().name('punt-bamboo-band');
  const hull=m.box(1.44,.23,2.34,0x94563d,{bevel:.085}).on(keel).sink(.06).name('planked-hull');
  const prow=m.wedge(1.56,.20,.92,0xba754c,{ridge:'back'}).on(hull,{z:.72}).sink(.05).name('wide-bow');
  // Bronze-shod battering front splitter with corner guards
  const shovel=m.box(1.68,.075,.32,0xd59656,{bevel:.024}).beside(prow,'front',{y:-.06}).sink(.08).material('metal').name('bronze-prow-splitter');
  const horn=m.box(.18,.16,.24,brass,{bevel:.035}).on(shovel,{x:.74,z:.02}).sink(.03).material('metal').name('bronze-corner-guard');
  m.mirror('x',horn);

  bambooCockpit(m,hull.top);
  for(const x of [-.54,-.27,0,.27,.54])
    m.box(.026,.034,.74,0x6b3e30).on(prow,{x}).sink(.018).name('plank-seam');

  // Wooden lattice side wind-boxes & copper rubbing strakes
  const windBox=m.box(.24,.24,1.62,0x784634,{bevel:.04}).beside(hull,'right',{z:-.08}).sink(.05).name('lattice-wind-box');
  m.mirror('x',windBox);
  for(let k=-2;k<=2;k++){
    const slat=m.box(.26,.042,.12,bamboo).at(.82,windBox.middle[1],-.08+k*.30).name('lattice-slat');
    m.mirror('x',slat);
  }
  const strake=m.box(.09,.085,2.24,0xe2a064,{bevel:.025}).on(windBox,{x:-.04}).sink(.03).material('metal').name('copper-strake');
  m.mirror('x',strake);

  // Reinforced bamboo gunwale beam
  const spar=m.prism(.088,1.86,bamboo,10).turn(90,0,0).on(hull,{x:.68,z:-.22}).sink(.04).name('punt-bamboo-rail');
  m.mirror('x',spar);
  for(const z of [-.96,-.42,.38]){
    const tie=m.prism(.108,.078,modelsInk,8).turn(90,0,0).on(hull,{x:.68,z}).sink(.055).name('punt-rope-binding');
    m.mirror('x',tie);
  }

  // Twin vertical tail wind-rudders
  const rudder=m.extrude([[0,0],[.34,.04],[.42,.48],[.08,.42]],.055,0x2c5659).turn(0,90,0)
    .on(hull,{x:.58,z:-1.02}).sink(.05).name('tail-wind-rudder');
  m.mirror('x',rudder);
  const rudderTrim=m.limb([.58,hull.top+.02,-.86],[.58,hull.top+.44,-1.18],.025,brass,{sides:6}).material('metal').name('rudder-rib');
  m.mirror('x',rudderTrim);

  // Double-wishbone suspension
  wishboneSuspension(m,.81,.78,.32,keel.middle[1],'ferry-front');
  wishboneSuspension(m,-1.03,.82,.365,keel.middle[1],'ferry-rear');

  const lamp=m.box(.26,.095,.08,0xffd688,{bevel:.016}).beside(prow,'front',{x:.52}).sink(.04).glow().name('bow-lantern');
  m.mirror('x',lamp);
  const seat=m.box(.82,.13,.70,0x2f4648,{bevel:.04}).on(hull,{z:-.16}).sink(.04).name('woven-seat');
  m.box(.82,.50,.15,0x375f5d,{bevel:.05}).turn(-8,0,0).on(seat,{z:-.30}).sink(.07).name('seat-back');
  m.box(1.02,.25,.42,0x85503b,{bevel:.05}).on(hull,{z:-.90}).sink(.06).name('recessed-locker');
},{floats:true});

// 前轮立足 y=0 兼容槽位规范，车轮中心位于 y=0.32，带八辐黄铜轮毂与圆肩黑胎。
export const steerWheelModel=defineModel('kart-front-wheel',m=>{
  buildSpokedWheel(m,.32,.27,false,true);
});

// 独立左右后轮模型，轮心置于局部原点 (0,0,0)，按真实轮速绕 X 轴自转。
export function rearWheelModel(ferry:boolean){
  return defineModel(ferry?'kart-rear-wheel-ferry':'kart-rear-wheel-stave',m=>{
    buildSpokedWheel(m,.365,.35,ferry,false);
  },{floats:true});
}

/** Replaceable rear equipment shares an underside socket at local y=0. */
export const plainModel=defineModel('part-plain',m=>{
  const wrap=m.box(1.70,.18,.40,0xbb8c55,{bevel:.045}).ground().name('linen-wrap');
  for(const x of [-.77,-.58,-.39,.39,.58,.77])m.box(.085,.06,.45,0x844b32).on(wrap,{x}).sink(.016).name('woven-ridge');
  const buckle=m.box(.37,.112,.43,0xd89b51,{bevel:.027}).on(wrap).sink(.038).material('metal').name('strap-clasp');
  m.box(.19,.058,.032,modelsInk,{bevel:.012}).beside(buckle,'back').sink(.016).name('clasp-slot');
});
export const finModel=defineModel('part-fin',m=>{
  const yoke=m.box(1.85,.18,.36,0x713b2e,{bevel:.035}).ground().name('fin-clamp');
  const vane=m.extrude([[0,0],[.32,0],[.62,.76],[.09,.52]],.19,0xdf4b2d).on(yoke,{x:.79}).sink(.065).name('lacquered-paper-fin');
  m.mirror('x',vane);
  const rib=m.limb([.60,.14,.098],[1.04,.79,.098],.043,brass,{end:.017}).material('metal').name('fin-spar');
  m.mirror('x',rib);
});
export const braceModel=defineModel('part-brace',m=>{
  const timber=m.box(1.88,.17,.35,0x37544d,{bevel:.025}).ground().name('rear-crossmember');
  const post=m.box(.18,.57,.29,0xa36e42,{bevel:.027}).on(timber,{x:.82}).sink(.035).name('end-block');
  m.mirror('x',post);
  const strut=m.limb([-.82,.15,0],[.82,.65,0],.087,0xf3c07a,{end:.078,sides:8}).name('crossed-bamboo');
  m.mirror('x',strut);
  m.box(.22,.16,.19,0x355548,{bevel:.018}).at(0,.40,0).name('lash');
});

export const foldedModel=defineModel('kite-folded',m=>{
  const joint=m.box(.49,.15,.25,wood,{bevel:.04}).ground().name('clasp');
  const fold=m.extrude([[-.04,0],[.13,.09],[.50,.85],[.17,.72]],.08,lacquer).on(joint,{x:.18}).sink(.08).name('silk-fold');
  m.mirror('x',fold);
  const trim=m.limb([.11,.08,.03],[.48,.87,.03],.027,brass,{end:.015}).material('metal').name('bamboo-spar');
  m.mirror('x',trim);
  m.taper(.095,.046,.61,modelsPaper,8).on(joint).sink(.08).name('spine');
});

const uniforms:Record<string,[number,number,number,number]> = {
  sui:[0xe0822a,0x9e342b,0x252c36,0xefb58c],
  yan:[0x24425c,0xd6a45c,0x1a2630,0xf2be97],
  lin:[0x265442,0xefc062,0x1d2828,0xe8ab7c],
  tong:[0xcf5f2c,0xf2a855,0xd8d5ce,0xd9915f],
  xiu:[0x7e2c44,0xf0c58c,0x4c1f30,0xf0b992],
  ge:[0xd47269,0xf4dfc4,0x271e24,0xf6c29d],
  lu:[0x983d2c,0xd89b52,0x231d1b,0xdf9b6a],
  cen:[0x366e6e,0xd6ae63,0x222a2c,0xe6ac7c]
};

export function driverModel(id:string){
  return defineModel('driver-'+id,m=>{
    const [cloth,trim,hair,skin]=uniforms[id]??uniforms.sui!;
    const hips=m.box(.48,.16,.42,modelsInk,{bevel:.05}).ground().name('lap');
    const knee=m.ball(.12,modelsInk,1).scale(.88,.78,1.35).beside(hips,'front',{x:.155}).sink(.07).name('bent-knee');
    m.mirror('x',knee);
    const sash=m.taper(.28,.29,.12,id==='sui'?0xa63329:trim,10).scale(1,1,.82).on(hips).sink(.03).name('waist-sash');
    const coat=m.taper(.28,.33,.38,cloth,10).scale(1,1,.82).on(sash).sink(.03).name('jacket');
    // Cross-collar lapels & back kite harness strap
    m.limb([-.18,.57,.12],[.08,.24,.19],.038,trim,{end:.024,sides:5}).name('crossed-collar-left');
    m.limb([.18,.57,.12],[-.04,.34,.18],.034,modelsPaper,{end:.022,sides:5}).name('crossed-collar-right');
    m.box(.15,.36,.07,trim,{bevel:.018}).turn(0,0,-28).beside(coat,'back',{y:.01}).sink(.05).name('cross-body-kite-strap');
    const collar=m.taper(.26,.22,.095,id==='sui'?0x1d3949:trim,10).scale(1,1,.82).on(coat).sink(.035).name('collar');
    const neck=m.prism(.095,.10,skin,10).on(collar,{z:.02}).sink(.04).name('neck');

    // Smooth high-subdivision head with expressive brows, eyes, nose & smile
    const head=m.ball(.238,skin,2).scale(.92,1.05,.93).on(neck,{z:.025}).sink(.045).name('face');
    const [hx,hy,hz]=head.middle;
    const ear=m.ball(.058,skin,1).scale(.55,1.0,.75).beside(head,'right',{y:-.01,z:-.02}).sink(.025).name('ear');
    m.mirror('x',ear);
    const nose=m.wedge(.066,.092,.075,0xcf895e,{ridge:'back'}).beside(head,'front',{y:-.018}).sink(.042).name('nose');
    const brow=m.limb([hx+.036,hy+.068,hz+.205],[hx+.128,hy+.082,hz+.175],.018,id==='tong'?0xb5b2ac:hair,{end:.012,sides:6}).name('brow');
    m.mirror('x',brow);
    if(id!=='xiu'){
      const sclera=m.ball(.038,0xfff8ee,1).scale(1.18,.78,.55).at(hx+.082,hy+.024,hz+.202).name('eye-white');
      m.mirror('x',sclera);
      const pupil=m.ball(.025,0x1d1718,1).scale(1,.95,.6).at(hx+.084,hy+.024,hz+.214).name('eye-iris');
      m.mirror('x',pupil);
    }
    const mouth=m.box(.088,.024,.035,id==='lin'||id==='tong'||id==='ge'?0xfff2dc:0xb84a3c,{bevel:.008})
      .at(hx,hy-.078,hz+.202).name('mouth');
    void mouth;

    const cap=m.ball(.248,hair,2).scale(1.02,.76,1.0).on(head,{z:-.03}).sink(.19).name('hair');
    m.prism(.236,.082,id==='lin'?0xc99c52:trim,12).scale(1,1,.94).on(cap).sink(.11).name('headband');

    switch(id){
      case 'yan': {
        const bun=m.ball(.138,hair,2).on(cap,{x:-.02,z:-.09}).sink(.07).name('ink-bun');
        m.box(.18,.11,.10,brass,{bevel:.02}).beside(bun,'right').sink(.07).material('metal').name('square-printing-clasp');
        m.box(.34,.22,.075,0x2b4d66,{bevel:.02}).beside(coat,'front',{y:-.03}).sink(.05).name('printing-apron');
        break;
      }
      case 'lin': {
        const fan=m.prism(.145,.075,trim,10).turn(0,0,90).beside(head,'right',{y:.015}).sink(.05).name('bamboo-ear-fan');
        m.mirror('x',fan);
        for(const a of [-56,-28,0,28,56]){
          const slat=m.box(.022,.22,.022,0x8d5826).turn(a,0,0).beside(fan,'right').sink(.012).name('fan-weave');
          m.mirror('x',slat);
        }
        break;
      }
      case 'tong': {
        m.taper(.38,.24,.18,0xdf6a2e,10).scale(1,1,.85).on(coat).sink(.12).name('copper-shoulder-cape');
        for(const [cx,cz] of [[-.14,-.05],[0,-.07],[.14,-.05],[-.18,.02],[.18,.02]])
          m.ball(.098,hair,1).on(cap,{x:cx,z:cz}).sink(.075).name('silver-wave');
        m.box(.14,.065,.06,hair,{bevel:.02}).at(hx,hy-.115,hz+.195).name('silver-beard');
        break;
      }
      case 'xiu': {
        const goggle=m.prism(.072,.055,brass,10).turn(90,0,0).at(hx+.080,hy+.088,hz+.176).material('metal').name('goggle-rim');
        m.mirror('x',goggle);
        const lens=m.prism(.056,.058,0x497380,10).turn(90,0,0).at(hx+.080,hy+.088,hz+.184).material('gem').name('crescent-lens');
        m.mirror('x',lens);
        const eye=m.ball(.026,0x23151c,1).at(hx+.082,hy+.024,hz+.206).name('eye');
        m.mirror('x',eye);
        for(let b=0;b<4;b++)
          m.ball(.080-.01*b,hair,1).at(hx-.17-.018*b,hy-.03-.088*b,hz-.04+.02*b).name('braid-'+b);
        break;
      }
      case 'ge': {
        const knot=m.ball(.135,hair,2).on(cap,{x:.155,z:-.05}).sink(.07).name('twin-knot');
        m.mirror('x',knot);
        const ribbon=m.limb([.20,.88,-.02],[.31,.64,-.08],.032,0xe46d64,{end:.014,sides:5}).name('bun-ribbon');
        m.mirror('x',ribbon);
        break;
      }
      case 'lu': {
        const crown=m.box(.24,.17,.16,0xa86838,{bevel:.025}).on(cap,{z:.01}).sink(.06).name('comb-crown');
        for(const x of [-.08,-.04,0,.04,.08])
          m.box(.018,.13,.17,brass).on(crown,{x}).sink(.11).material('metal').name('comb-tooth');
        m.box(.15,.05,.055,hair,{bevel:.015}).at(hx,hy-.11,hz+.195).name('beard');
        break;
      }
      case 'cen': {
        const brim=m.cone(.44,.19,0xc79a5e,14).on(cap,{z:.01}).sink(.08).name('reed-hat');
        m.prism(.44,.028,0x8f6639,14).under(brim).sink(.02).name('reed-brim');
        m.ball(.082,hair,1).on(brim).sink(.04).name('topknot');
        m.taper(.39,.23,.21,0x4e8983,10).scale(1,1,.82).on(coat,{z:-.03}).sink(.14).name('wind-cape');
        break;
      }
      default: {
        // Suilan: folded amber kerchief + trailing ribbons + collar goggles
        const kerchief=m.wedge(.44,.19,.40,0xf2aa3c,{ridge:'back'}).on(cap,{z:-.01}).sink(.08).name('folded-kerchief');
        m.limb([-.14,.86,-.12],[-.32,.64,-.24],.052,0xf2aa3c,{end:.020,sides:5}).name('kerchief-tail-a');
        m.limb([-.10,.84,-.14],[-.24,.60,-.28],.044,0xd28524,{end:.018,sides:5}).name('kerchief-tail-b');
        m.wedge(.18,.09,.18,0xffe296,{ridge:'back'}).on(kerchief,{z:.07}).sink(.06).name('kerchief-fold');
        const goggle=m.prism(.052,.048,brass,8).turn(90,0,0).beside(collar,'front',{x:.058,y:-.01}).sink(.024).material('metal').name('neck-goggle');
        m.mirror('x',goggle);
      }
    }

    // Articulated shoulders, elbows & forearms reaching forward to grip the steering wheel rim at (±0.225, 0.38, 0.33)!
    const shoulder=m.ball(.088,cloth,1).at(.22,.48,.02).name('shoulder');
    m.mirror('x',shoulder);
    const upper=m.limb([.22,.48,.02],[.27,.36,.16],.078,cloth,{end:.066,sides:8}).name('upper-arm');
    m.mirror('x',upper);
    const sleeveColor=id==='lin'||id==='lu'?modelsPaper:id==='ge'?0xe5988c:cloth;
    const forearm=m.limb([.27,.36,.16],[.225,.38,.32],.068,sleeveColor,{end:.054,sides:8}).name('driving-cuff');
    m.mirror('x',forearm);
    const bracer=m.limb([.245,.37,.23],[.228,.38,.30],.062,trim,{end:.056,sides:8}).name('wrist-bracer');
    m.mirror('x',bracer);
    const hand=m.ball(.058,skin,1).at(.222,.38,.33).name('glove');
    m.mirror('x',hand);
  });
}

export const gateModel=defineModel('gate-sails',m=>{
  for(const s of [-1,1]){
    const foot=m.taper(.42,.31,.48,0x7e6961,8).ground().move(s*5.66,0,0).name('foot');
    const pole=m.taper(.12,.082,4.28,wood,10).on(foot).sink(.09).name('mast');
    m.prism(.12,.36,brass,10).on(pole).sink(.28).material('metal').name('finial');
  }
  const cable=m.box(11.52,.11,.12,wood).at(0,4.48,0).name('crossbeam');
  for(const x of [-4.98,4.98]){
    const cap=m.prism(.29,.09,wood,10).under(cable,{x}).sink(.025).name('lantern-cap');
    const shade=m.taper(.23,.28,.52,0xffad3b,10).under(cap).sink(.025).glow().name('amber-paper-lantern');
    const base=m.prism(.24,.07,brass,10).under(shade).sink(.02).material('metal').name('lantern-base');
    m.taper(.055,.025,.24,lacquer,8).under(base).sink(.018).name('silk-tassel');
  }
  for(let i=-4;i<=4;i++) {
    const h=.36+(4-Math.abs(i))*.085;
    m.extrude([[-.44,0],[.44,0],[.32,-h*.68],[0,-h],[-.32,-h*.68]],.04,[lacquer,modelsPaper,0x2e5359][(i+6)%3]!)
      .under(cable,{x:i*1.12}).sink(.035).name('silk-pennant');
  }
});

export const firGate=defineModel('gate-fir',m=>{
  for(const side of [-1,1]){
    const foot=m.box(.80,.50,.78,0x586460,{bevel:.09}).move(side*5.4,0,0).ground().name('stone-shoe');
    const post=m.taper(.24,.16,4.32,0x714e37,10).on(foot).sink(.10).name('fir-post');
    m.limb([side*5.4,3.05,0],[side*3.84,4.49,0],.14,bamboo,{sides:8}).name('knee-brace');
    m.prism(.25,.22,modelsPaper,10).on(post).sink(.22).name('timber-cap');
  }
  const lintel=m.box(11.7,.30,.38,0x394f4e,{bevel:.04}).at(0,4.52,0).name('notched-lintel');
  for(const side of [-1,1])
    m.limb([side*2.24,4.62,0],[0,5.35,0],.12,bamboo,{sides:8}).name('gable');
  m.extrude([[-.38,0],[0,.38],[.38,0],[0,-.38]],.13,brass).beside(lintel,'front').sink(.05).material('metal').name('survey-mark');
});

export const lanternGate=defineModel('gate-lantern',m=>{
  for(const side of [-1,1]){
    const base=m.box(.74,.44,.72,0x4f595b,{bevel:.07}).move(side*5.12,0,0).ground().name('quay-stone');
    m.prism(.21,4.16,lacquer,10).on(base).sink(.08).name('market-post');
  }
  const beam=m.box(10.96,.26,.42,wood,{bevel:.04}).at(0,4.43,0).name('lamp-rail');
  m.wedge(11.34,.46,1.06,0x28484e).on(beam).sink(.04).name('tiled-cap');
  for(const x of [-4.4,-3.35,3.35,4.4]){
    const cap=m.prism(.28,.12,brass,10).under(beam,{x}).sink(.02).material('metal').name('lamp-cap');
    const shade=m.taper(.32,.26,.68,Math.abs(x)>4?0xffac45:0xf66a37,10).under(cap).sink(.04).glow().name('paper-lantern');
    const rim=m.prism(.31,.09,wood,10).under(shade).sink(.035).name('lamp-rim');
    m.taper(.045,.07,.24,lacquer,8).under(rim).sink(.02).name('silk-tassel');
  }
});

/** 江南晒绢染坊 (shed-silk)：青石阶台基、穿斗式圆木梁柱、黛瓦双坡悬山顶与博风悬鱼、高耸晾绢竹架垂落彩绸长卷、染缸与暖光竹灯笼 */
export const shedModel=defineModel('shed-silk',m=>{
  const slateRoof=0x2d4c55, slateDark=0x1e363e, stone=0x6f6963;
  // Bluestone stepped terrace plinth & front steps
  const base=m.box(6.2,.48,3.7,stone,{bevel:.10}).ground().move(0,0,-.32).name('bluestone-plinth');
  m.box(2.4,.24,.58,0x857d75,{bevel:.05}).ground().beside(base,'front',{y:-.12}).sink(.08).name('front-step');
  const floor=m.box(6.4,.16,3.88,0xb88450,{bevel:.04}).on(base).sink(.03).name('timber-deck');

  // Chuandou round timber columns & corbel brackets (托木)
  for(const x of [-2.68,0,2.68]){
    for(const z of [-1.88,1.26]){
      const col=m.prism(.14,2.68,wood,10).on(floor,{x,z:z+.31}).sink(.06).name('round-column');
      m.box(.54,.16,.18,0x8f4e39,{bevel:.03}).on(col).sink(.05).name('corbel-bracket');
    }
    // Chuandou tie-beam across depth
    m.box(.15,.18,3.34,wood).at(x,2.62,-.31).name('tie-beam');
  }
  // Half-height rear & side whitewashed Jiangnan plaster dado wall inside workshop
  const rearWall=m.box(5.36,1.85,.18,0xefe4cf).on(floor,{z:-1.52}).sink(.05).name('plaster-wall');
  m.box(5.42,.18,.22,0x493d38).on(rearWall).sink(.03).name('wall-wainscot-cap');

  // Overhanging dual-pitch Xuanshan dark-tile gable roof with tile ribs & hanging-fish bargeboards
  const purlin=m.box(6.5,.22,3.56,wood).at(0,3.26,-.31).name('eave-purlin');
  const lowerSlope=m.wedge(7.05,.62,4.46,slateDark).on(purlin).sink(.07).name('lower-eave-slope');
  const upperSlope=m.wedge(6.96,1.12,3.28,slateRoof).on(lowerSlope).sink(.16).name('upper-roof-pitch');
  m.prism(.13,7.16,0x1a2f36,8).turn(0,0,90).on(upperSlope).sink(.08).name('main-ridge');
  for(const s of [-1,1]){
    m.box(.20,.36,.24,brass,{bevel:.04}).on(upperSlope,{x:s*3.42}).sink(.08).material('metal').name('ridge-owl-finial');
    // Xuanshan gable hanging-fish ornament (博风板悬鱼)
    m.extrude([[-.12,0],[.12,0],[.18,-.32],[0,-.52],[-.18,-.32]],.08,ModelsGold).at(s*3.46,upperSlope.top-.18,-.31).name('hanging-fish');
  }
  // Tile ridge ribs across roof
  for(let i=-5;i<=5;i++){
    for(const side of [-1,1]){
      m.limb([i*.58,upperSlope.top-.06,-.31],[i*.58,lowerSlope.bottom+.12,-.31+side*2.16],.042,0x3d626c,{sides:5}).name('tile-rib');
    }
  }

  // Tall bamboo silk-drying frame in front yard + catenary sweeping bolts of dyed silk!
  for(const s of [-1,1]){
    const postFoot=m.box(.34,.26,.34,stone,{bevel:.05}).ground().at(s*2.48,.13,1.88).name('rack-stone');
    m.taper(.088,.072,3.45,bamboo,8).on(postFoot).sink(.06).name('drying-pole');
    m.limb([s*2.48,2.55,1.88],[s*2.68,2.55,1.57],.06,bamboo,{sides:6}).name('rack-brace');
  }
  const topBar=m.prism(.075,5.36,bamboo,8).turn(0,0,90).at(0,3.42,1.88).name('silk-crossbar');
  const silkColors=[0xd94e3c,0xf4be58,0x3c848c];
  for(let i=-1;i<=1;i++){
    const sx=i*1.52, col=silkColors[i+1]!;
    // Upper drape hanging from bamboo bar & sweeping forward in river breeze
    const upperBolt=m.box(1.14,1.38,.055,col,{bevel:.018}).turn(14,0,0).under(topBar,{x:sx,z:.16}).sink(.06).name('dyed-silk-upper');
    const lowerBolt=m.box(1.12,1.16,.052,col,{bevel:.018}).turn(28,0,0).under(upperBolt,{z:.34}).sink(.12).name('dyed-silk-catenary');
    m.prism(.058,1.20,wood,8).turn(0,0,90).under(lowerBolt,{z:.18}).sink(.06).name('silk-weight-roller');
  }

  // Indigo dye vat & warm bamboo lanterns
  const vat=m.taper(.46,.56,.66,0x583c2e,10).on(floor,{x:-2.1,z:.88}).sink(.04).name('dye-vat');
  m.prism(.50,.08,0x1f495e,10).on(vat).sink(.05).material('gem').name('indigo-dye-liquor');
  for(const s of [-1,1]){
    const cap=m.prism(.22,.09,wood,8).under(lowerSlope,{x:s*2.86,z:1.56}).sink(.04).name('lantern-cap');
    const lamp=m.taper(.19,.24,.48,0xffad42,10).under(cap).sink(.03).glow().name('bamboo-lantern');
    m.prism(.17,.06,brass,8).under(lamp).sink(.02).material('metal').name('lantern-foot');
  }
});
const ModelsGold = 0xffcb74;

/** 临江重檐歇山渡亭 (dock-house)：挑出岸边木栈台与雕花木栏杆、青石系船缆桩、朱漆圆柱与美人靠长椅、格扇花窗、双层飞檐翘角黛瓦顶与描金木匾 */
export const dockModel=defineModel('dock-house',m=>{
  const roofSlate=0x26414b, roofDeep=0x192d35, vermilion=0xb63a2c, stone=0x66625e;
  // Waterfront stone piers & cantilevered timber pier deck
  for(const x of [-2.7,0,2.7])for(const z of [-1.8,1.8]){
    m.box(.46,.56,.46,stone,{bevel:.06}).ground().at(x,.28,z).name('pier-pile');
  }
  const deck=m.box(6.85,.22,4.68,0xba844e,{bevel:.05}).ground(.48).name('cantilever-pier-deck');
  // Bluestone mooring bollards on waterside corners
  for(const s of [-1,1]){
    const bollard=m.taper(.19,.15,.54,stone,8).on(deck,{x:s*3.12,z:2.05}).sink(.04).name('mooring-bollard');
    m.ball(.17,0x7d7770,1).on(bollard).sink(.05).name('bollard-cap');
  }

  // Carved wooden perimeter railings & Jiangnan "Beauty-Lean" benches (美人靠)
  for(const s of [-1,1]){
    const railPost=m.box(.14,.78,.14,vermilion).on(deck,{x:s*3.14,z:-1.98}).sink(.04).name('corner-rail-post');
    void railPost;
    // Side carved railings + tilted backrest bench
    m.box(.12,.10,3.88,vermilion).on(deck,{x:s*3.14,y:.58}).sink(.02).name('side-top-rail');
    m.box(.10,.24,3.84,0x8e4b36).on(deck,{x:s*3.14,y:.18}).sink(.02).name('carved-apron-panel');
    m.box(.44,.09,3.40,bamboo,{bevel:.02}).on(deck,{x:s*2.82,y:.34}).sink(.02).name('bench-seat');
    m.box(.09,.38,3.40,vermilion,{bevel:.02}).turn(0,0,s*-16).on(deck,{x:s*3.16,y:.50}).sink(.04).name('beauty-lean-back');
  }

  // 4 tall vermilion-lacquered round main columns + rear lattice flower-windows (格扇花窗)
  for(const s of [-1,1])for(const z of [-1.45,1.45]){
    const base=m.prism(.22,.14,stone,10).on(deck,{x:s*2.24,z}).sink(.03).name('column-drum');
    m.prism(.165,2.78,vermilion,12).on(base).sink(.05).name('vermilion-column');
  }
  const screenFrame=m.box(4.36,1.95,.12,wood).on(deck,{z:-1.45,y:.32}).sink(.04).name('lattice-window-frame');
  for(let k=-3;k<=3;k++){
    m.box(.06,1.88,.15,bamboo).at(k*.56,screenFrame.middle[1],-1.45).name('lattice-mullion');
  }
  for(const dy of [-.48,0,.48]){
    m.box(4.28,.06,.15,bamboo).at(0,screenFrame.middle[1]+dy,-1.45).name('lattice-transom');
  }

  // Lower tier Xieshan flying-eave roof + inscribed golden wooden plaque
  const lowerBeam=m.box(4.84,.24,3.20,vermilion).at(0,3.44,0).name('lower-ring-beam');
  const lowerEave=m.wedge(6.95,.68,4.82,roofDeep).on(lowerBeam).sink(.08).name('lower-flying-eave');
  // Inscribed gilt wooden plaque under upper eave
  const plaque=m.box(1.56,.46,.12,0x231a18,{bevel:.03}).turn(8,0,0).under(lowerEave,{z:1.68,y:.14}).sink(.08).name('dock-plaque');
  m.box(1.36,.32,.04,brass).turn(8,0,0).beside(plaque,'front').sink(.02).material('metal').name('plaque-gilt-face');

  // Upper tier clerestory neck & upper Xieshan hip-and-gable flying-eave roof!
  const clerestory=m.box(3.85,.72,2.46,vermilion,{bevel:.05}).on(lowerEave).sink(.22).name('upper-clerestory');
  for(let k=-2;k<=2;k++){
    m.box(.42,.42,.08,0xffcf78).beside(clerestory,'front',{x:k*.72}).sink(.04).glow().name('clerestory-lit-window');
  }
  const upperEave=m.wedge(5.68,1.18,3.88,roofSlate).on(clerestory).sink(.08).name('upper-xieshan-roof');
  m.prism(.12,5.42,roofDeep,8).turn(0,0,90).on(upperEave).sink(.07).name('upper-ridge');
  m.ball(.18,brass,1).on(upperEave).sink(.05).material('metal').name('treasure-top-finial');

  // 8 Upswept Flying Corners (上下双层飞檐翘角) + 4 warm hanging river lanterns!
  for(const sx of [-1,1])for(const sz of [-1,1]){
    m.tube([
      [sx*3.15,lowerEave.bottom+.12,sz*2.12],
      [sx*3.58,lowerEave.bottom+.24,sz*2.42],
      [sx*3.92,lowerEave.bottom+.58,sz*2.68]
    ],.095,roofSlate,7).name('lower-upswept-horn');
    m.tube([
      [sx*2.52,upperEave.bottom+.10,sz*1.68],
      [sx*2.92,upperEave.bottom+.24,sz*1.96],
      [sx*3.22,upperEave.bottom+.56,sz*2.18]
    ],.085,roofSlate,7).name('upper-upswept-horn');

    const cap=m.prism(.20,.08,wood,8).under(lowerEave,{x:sx*2.96,z:sz*2.02}).sink(.04).name('dock-lamp-cap');
    const shade=m.taper(.18,.22,.44,0xff9e38,10).under(cap).sink(.03).glow().name('dock-lantern');
    m.taper(.04,.02,.18,vermilion,6).under(shade).sink(.02).name('dock-tassel');
  }
});

/** 江杉 (tree-fir)：微曲苍劲带抓地树根的树干 + 6 层错落偏心、旋转交错、松枝分瓣裙摆的深浅青翠树冠 */
export const firModel=defineModel('tree-fir',m=>{
  const bark=0x68483e, barkDark=0x4f352d;
  // Gnarled root buttresses gripping y = 0
  const base=m.taper(.30,.22,.62,barkDark,9).ground().name('trunk-base');
  for(let r=0;r<4;r++){
    const a=r*Math.PI/2+.35;
    m.limb([Math.cos(a)*.16,.36,Math.sin(a)*.16],[Math.cos(a)*.48,.05,Math.sin(a)*.48],.095,barkDark,{end:.045,sides:6}).ground().name('root-'+r);
  }
  // Slightly curved sinuous main trunk rising through canopy
  m.limb([0,.48,0],[.10,1.65,.06],.21,bark,{end:.16,sides:9}).name('trunk-lower');
  m.limb([.10,1.58,.06],[-.05,2.95,-.04],.16,bark,{end:.11,sides:8}).name('trunk-mid');
  m.limb([-.05,2.88,-.04],[.03,4.25,.02],.11,bark,{end:.05,sides:7}).name('trunk-upper');

  // 6 eccentric, rotationally interleaved pine tiers with scalloped bough lobes
  const tiers:[number,number,number,number,number,number][]=[
    // [y, radius, height, offsetX, offsetZ, color]
    [1.35, 1.38, 1.15,  .09,  .06, 0x1b424b],
    [2.05, 1.22, 1.08, -.08,  .07, 0x235259],
    [2.72, 1.04, 1.00,  .07, -.08, 0x2e6466],
    [3.34,  .86,  .94, -.06, -.04, 0x3c7672],
    [3.92,  .66,  .88,  .04,  .05, 0x4e897e],
    [4.48,  .44,  .82,  .01,  .00, 0x67a08c]
  ];
  tiers.forEach(([ty,tr,th,ox,oz,col],idx)=>{
    m.cone(tr,th,col,9).turn(idx%2?4:-3,idx*37,idx%3===0?3:-4).at(ox,ty+th*.42,oz).name('fir-tier-'+idx);
    // 5 radiating scalloped pine-bough skirt lobes per tier
    const lobes=5;
    for(let k=0;k<lobes;k++){
      const a=idx*.68+k*Math.PI*2/lobes;
      const lx=ox+Math.cos(a)*tr*.76, lz=oz+Math.sin(a)*tr*.76;
      m.cone(tr*.44,th*.62,col,7).turn(Math.sin(a)*16,a*180/Math.PI,Math.cos(a)*-16)
        .at(lx,ty+th*.18,lz).name('fir-lobe-'+idx+'-'+k);
    }
  });
});

/** 堤柳 (tree-willow)：临水斜倚分叉主干与侧枝 + 6 团高细分柔顺蓬松柳叶云冠 + 18 缕沿冠周自然弧线垂落、深浅嫩绿交织的柳丝条 */
export const willowModel=defineModel('tree-willow',m=>{
  const bark=0x6e5143, barkDeep=0x533c31;
  const foot=m.taper(.30,.22,.52,barkDeep,9).ground().name('willow-foot');
  for(let r=0;r<3;r++){
    const a=r*2.1+.4;
    m.limb([Math.cos(a)*.15,.28,Math.sin(a)*.15],[Math.cos(a)*.44,.04,Math.sin(a)*.44],.085,barkDeep,{end:.04,sides:6}).ground().name('willow-root-'+r);
  }
  // Waterside leaning main trunk bifurcating into 3 graceful boughs
  m.limb([0,.42,0],[.22,1.48,.12],.21,bark,{end:.16,sides:9}).name('leaning-trunk');
  const boughs:[ [number,number,number], [number,number,number], [number,number,number], number ][]=[
    [[.20,1.40,.10], [ .72,2.38, .34], [ .78,2.52, .38], 0x5c8974],
    [[.20,1.42,.10], [-.48,2.46, .22], [-.54,2.58, .24], 0x6f9b78],
    [[.20,1.40,.10], [ .14,2.54,-.52], [ .16,2.66,-.56], 0x82ab7e]
  ];
  boughs.forEach(([from,to,cloudPos,col],i)=>{
    m.limb(from,to,.13,bark,{end:.075,sides:8}).name('bough-'+i);
    m.ball(.82,col,2).scale(1.18,.68,1.06).at(...cloudPos).name('canopy-cloud-'+i);
  });
  // Additional soft billowy upper & side foliage clouds (6 total)
  m.ball(.92,0x77a47c,2).scale(1.22,.66,1.12).at(.14,2.82,-.02).name('canopy-crown');
  m.ball(.70,0x558272,2).scale(1.15,.64,1.02).at(-.68,2.24,-.32).name('canopy-side-a');
  m.ball(.72,0x8ab382,2).scale(1.12,.64,1.05).at(.64,2.30,-.42).name('canopy-side-b');

  // 18 multi-segment gracefully arching weeping willow strands in alternating tender greens
  const strandPalette=[0x588875,0x74a37b,0x8ebb84,0x4c796c];
  for(let i=0;i<18;i++){
    const a=i*Math.PI*2/18 + (i%2)*.08;
    const startX=.14+Math.cos(a)*.58, startZ=-.02+Math.sin(a)*.52;
    const rx=.14+Math.cos(a)*(1.08+(i%3)*.11);
    const rz=-.02+Math.sin(a)*(.96+(i%2)*.12);
    const topY=2.56+(i%3)*.10;
    const midY=1.74-(i%2)*.12;
    const botY=.56+(i*5%4)*.15;
    const swayX=Math.cos(a)*.16+.05, swayZ=Math.sin(a)*.14;
    const col=strandPalette[i%strandPalette.length]!;
    m.limb([startX,topY,startZ],[rx,midY,rz],.052,col,{end:.038,sides:6}).name('willow-frond-top-'+i);
    m.limb([rx,midY+.05,rz],[rx+swayX,botY,rz+swayZ],.038,col,{end:.014,sides:5}).name('willow-frond-tip-'+i);
  }
});
