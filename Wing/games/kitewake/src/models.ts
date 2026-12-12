import { defineModel, type ModelBuilder } from './kit/model3d.ts';

const wood = 0x773d30, bamboo = 0xd59857, brass = 0xffc46b, modelsPaper = 0xffe6ad, modelsInk = 0x222c36, lacquer = 0xc94635;
type V3 = [number, number, number];

// ———————————————————————————————————————————— shared kart parts ————————————————————————————————————————————

const bambooNode = 0xa86f3a, rope = 0x5b3b2a, leather = 0x4a2a24, leatherDark = 0x2e1c19, bronze = 0xd89b52;

/** A bamboo pole with darker node rings and brass end caps, from one point to another. */
function bambooPole(m:ModelBuilder,from:V3,to:V3,radius:number,name:string,nodes:readonly number[]=[.33,.67],caps=true){
  const pole=m.limb(from,to,radius,bamboo,{sides:6}).name(name);
  const at=(t:number):V3=>[from[0]+(to[0]-from[0])*t,from[1]+(to[1]-from[1])*t,from[2]+(to[2]-from[2])*t];
  const d=Math.hypot(to[0]-from[0],to[1]-from[1],to[2]-from[2]);
  const ring=(t:number,r:number,len:number,color:number,label:string,metal=false)=>{
    const half=len/d/2,a=at(Math.max(0,t-half)),b=at(Math.min(1,t+half));
    const piece=m.limb(a,b,r,color,{sides:6}).name(label);
    if(metal)piece.material('metal');
    return piece;
  };
  for(const t of nodes)ring(t,radius*1.15,.032,bambooNode,name+'-node');
  if(caps){ring(.012,radius*1.13,.042,bronze,name+'-cap',true);ring(.988,radius*1.13,.042,bronze,name+'-cap',true);}
  return pole;
}

/** A segmented leather steering rim, three brass spokes, steering column and bent bamboo cockpit stays. */
function cockpit(m:ModelBuilder,deck:number){
  const hubY=deck+.42,hubZ=.16;
  const tiltDeg=-58, cosT=Math.cos(58*Math.PI/180), sinT=Math.sin(58*Math.PI/180);
  for(const side of [-1,1]){
    m.limb([side*.60,deck,.80],[side*.46,hubY+.04,.44],.038,bamboo,{sides:6}).name('bent-cockpit-stay');
    m.limb([side*.46,hubY+.04,.44],[side*.60,deck,-.30],.038,bamboo,{sides:6}).name('bent-cockpit-stay');
    m.limb([side*.46,hubY+.04,.44],[0,hubY-.05,hubZ+.10],.024,wood,{sides:5}).name('steering-brace');
  }
  m.limb([0,deck+.06,.56],[0,hubY,hubZ],.032,leatherDark,{end:.026,sides:6}).name('steering-column');
  m.prism(.056,.058,brass,8).turn(tiltDeg,0,0).at(0,hubY,hubZ).material('metal').name('steering-boss');
  // 8-segment closed leather ring (individual limbs keep the centre truly hollow to checkModel).
  const rimR=.232, segs=8;
  const rimPt=(a:number):V3=>[Math.cos(a)*rimR,hubY+Math.sin(a)*rimR*sinT,hubZ+Math.sin(a)*rimR*cosT];
  for(let i=0;i<segs;i++){
    const a0=i*2*Math.PI/segs-.05, a1=(i+1)*2*Math.PI/segs+.05;
    m.limb(rimPt(a0),rimPt(a1),.024,0x3c221c,{sides:6}).name('steering-rim');
  }
  for(const [ax,az] of [[1,0],[-1,0],[0,-1]] as const){
    const r=.224,tip:V3=[ax*r,hubY+az*r*sinT,hubZ+az*r*cosT];
    m.limb([0,hubY,hubZ],tip,.017,brass,{end:.014,sides:5}).material('metal').name('wheel-spoke');
  }
  m.box(.046,.046,.046,lacquer,{bevel:.012}).at(0,hubY+rimR*sinT,hubZ+rimR*cosT).name('wheel-top-mark');
}

/** Lower wishbones, an upright and a brass coilover on each side of one axle. */
function suspension(m:ModelBuilder,z:number,track:number,hubY:number,chassisY:number,prefix:string){
  for(const s of [-1,1]){
    m.limb([s*.44,chassisY,z+.15],[s*track,hubY-.04,z],.024,0x34424a,{sides:5}).material('metal').name(prefix+'-arm-a');
    m.limb([s*.44,chassisY,z-.15],[s*track,hubY-.04,z],.024,0x34424a,{sides:5}).material('metal').name(prefix+'-arm-b');
    m.prism(.048,.17,0x3b4952,6).at(s*track,hubY,z).material('metal').name(prefix+'-upright');
    m.limb([s*.42,chassisY+.20,z],[s*(track-.08),hubY,z],.034,brass,{end:.028,sides:6}).material('metal').name(prefix+'-coilover');
  }
}

/** A quilted leather bucket seat whose cushion sits at `top`, centred on z. */
function bucketSeat(m:ModelBuilder,top:number,z:number,colour:number,quilt:number){
  const base=m.box(.66,.11,.58,colour,{bevel:.04}).at(0,top-.055,z).name('seat-cushion');
  const back=m.box(.66,.52,.12,colour,{bevel:.04}).turn(-12,0,0).at(0,top+.24,z-.31).name('seat-back');
  for(const h of [-.13,-.01,.11]){
    const y=top+.24+h,fz=z-.31+.059-.208*h;
    m.limb([-.24,y,fz],[.24,y,fz],.028,quilt,{sides:5}).name('seat-quilt-roll');
  }
  const bolster=m.box(.10,.22,.50,leatherDark).on(base,{x:.30}).sink(.05).name('seat-bolster');
  m.mirror('x',bolster);
  m.box(.40,.14,.11,leatherDark,{bevel:.035}).turn(-12,0,0).at(0,top+.56,z-.38).name('headrest');
  void back;
}

/** A wheel: rounded-shoulder vulcanized tyre with chevron lugs, proud brass dish, 5 lacquer spokes, red hub cap and brass nut. */
function buildWheel(m:ModelBuilder,radius:number,width:number,grounded:boolean){
  const hw=width/2,tyreR=radius-.012,rimR=tyreR*.64;
  const tire=m.lathe([[rimR,-hw*.86],[tyreR*.90,-hw],[tyreR,-hw*.70],[tyreR,hw*.70],[tyreR*.90,hw],[rimR,hw*.86],[rimR,-hw*.86]],0x262b31,14)
    .turn(0,0,90).at(0,0,0).name('tyre');
  void tire;
  for(let k=0;k<12;k++){
    const a=k*Math.PI/6,side=k%2?1:-1;
    m.box(width*.50,.026,.070,0x3a4049,{bevel:.006}).turn(a*180/Math.PI,side*14,0)
      .at(side*hw*.22,Math.cos(a)*(tyreR-.002),Math.sin(a)*(tyreR-.002)).name('tread-lug');
  }
  m.lathe([[0,-(hw+.014)],[rimR*.38,-(hw+.014)],[rimR*.60,-hw*.78],[rimR*1.02,-hw*.88],[rimR*1.02,hw*.88],[rimR*.60,hw*.78],[rimR*.38,hw+.014],[0,hw+.014]],0xc99a52,12)
    .turn(0,0,90).at(0,0,0).material('metal').name('brass-dish');
  for(const s of [-1,1]){
    for(let k=0;k<5;k++){
      const a=k*2*Math.PI/5+.3;
      m.limb([s*(hw+.010),Math.cos(a)*rimR*.28,Math.sin(a)*rimR*.28],[s*(hw*.84),Math.cos(a)*rimR*.96,Math.sin(a)*rimR*.96],.017,lacquer,{sides:4}).name('lacquer-spoke');
    }
    m.prism(rimR*.30,.042,lacquer,10).turn(0,0,90).at(s*(hw+.03),0,0).name('hub-cap');
    m.prism(rimR*.12,.032,brass,6).turn(0,0,90).at(s*(hw+.062),0,0).material('metal').name('axle-nut');
  }
  if(grounded)m.all().ground();
}

/** The bamboo-stave kart: glossy vermilion lacquer tub, black-lacquer gilt cowl, bamboo side rails and quilted seat. Faces +Z. */
export const carModel = defineModel('kart-stave', m => {
  const tubRed=0xc23a2c, tubBlack=0x1e1b22, gold=0xf0c06a;
  m.box(1.08,.12,2.46,0x4a2c24,{bevel:.04}).ground(.21).move(0,0,-.02).name('floor-pan');
  const ring=(y:number,s:number,nose:number):V3[]=>[[-.54*s,y,-1.22],[.54*s,y,-1.22],[-.60*s,y,-.40],[.60*s,y,-.40],[-.60*s,y,.30],[.60*s,y,.30],
    [-.44*s,y,.85],[.44*s,y,.85],[-.16*s,nose,1.34],[.16*s,nose,1.34]];
  m.hull([...ring(.30,1,.30),...ring(.56,.96,.48)],tubRed).material('gem').name('lacquer-tub');
  const lip:V3[]=[[.52,.565,-1.18],[.58,.565,.30],[.43,.545,.84],[.16,.49,1.30]];
  for(const s of [-1,1])for(let i=0;i+1<lip.length;i++){
    const a=lip[i]!,b=lip[i+1]!;
    m.limb([s*a[0]*1.018,a[1],a[2]],[s*b[0]*1.018,b[1],b[2]],.012,gold,{sides:4}).material('metal').name('gilt-pinstripe');
  }
  m.hull([[-.50,.55,.24],[.50,.55,.24],[-.40,.55,.95],[.40,.55,.95],[-.14,.53,1.27],[.14,.53,1.27],
    [-.34,.84,.30],[.34,.84,.30],[-.30,.78,.55],[.30,.78,.55],[-.20,.66,.95],[.20,.66,.95],[-.08,.60,1.20],[.08,.60,1.20]],tubBlack).material('gem').name('black-lacquer-cowl');
  // Cowl top slopes linearly from y=.84 at z=.30 down to y=.60 at z=1.20; keep gilt ornament proudly seated on it.
  const cowlY=(z:number)=>.84-(z-.30)*.24/.90;
  m.extrude([[0,.17],[.12,0],[0,-.21],[-.12,0]],.020,gold).turn(-75,0,0).at(0,cowlY(.70)+.014,.70).material('metal').name('kite-crest');
  m.extrude([[0,.095],[.065,0],[0,-.115],[-.065,0]],.022,tubRed).turn(-75,0,0).at(0,cowlY(.70)+.021,.702).name('kite-crest-inlay');
  const scrollPts:readonly [number,number][]=[[.07,.44],[.17,.52],[.22,.64],[.17,.74]];
  for(const s of [-1,1])for(let i=0;i+1<scrollPts.length;i++){
    const [x0,z0]=scrollPts[i]!, [x1,z1]=scrollPts[i+1]!;
    m.limb([s*x0,cowlY(z0)+.018,z0],[s*x1,cowlY(z1)+.018,z1],.014,gold,{sides:4}).material('metal').name('gilt-cloud-scroll');
  }
  m.box(1.06,.04,.22,bronze,{bevel:.012}).at(0,.31,1.25).material('metal').name('bronze-splitter');
  bambooPole(m,[-.56,.40,1.38],[.56,.40,1.38],.045,'nose-bumper',[.5]);
  for(const s of [-1,1])m.limb([s*.16,.38,1.30],[s*.30,.40,1.38],.026,wood,{sides:5}).name('bumper-strut');
  for(const s of [-1,1]){
    m.limb([s*.24,.48,1.08],[s*.40,.55,1.13],.02,brass,{sides:5}).material('metal').name('lamp-bracket');
    m.prism(.066,.11,brass,8).turn(90,0,0).at(s*.42,.58,1.14).material('metal').name('lamp-housing');
    m.prism(.054,.02,0xffe08a,8).turn(90,0,0).at(s*.42,.58,1.20).glow().name('lamp-lens');
  }
  for(const s of [-1,1]){
    for(const [y,r] of [[.40,.055],[.53,.046]] as const)bambooPole(m,[s*.75,y,-.62],[s*.75,y,.42],r,'side-rail');
    for(const z of [-.44,.24]){
      m.limb([s*.58,.44,z],[s*.75,.44,z],.03,wood,{sides:5}).name('rail-strut');
      m.prism(.064,.07,rope,6).turn(90,0,0).at(s*.75,.465,z).name('rope-lashing');
    }
    m.box(.035,.10,.98,0xb07a44).at(s*.75,.465,-.10).name('woven-side-panel');
    for(const z of [-.26,-.08,.10])m.box(.05,.11,.025,0x7d5230).at(s*.75,.465,z).name('weave-stripe');
  }
  bucketSeat(m,.63,-.22,leather,0x6e2b26);
  // 3-piece bamboo roll hoop with node rings (no redundant joint balls).
  m.limb([-.40,.55,-.72],[-.36,1.20,-.74],.040,bamboo,{sides:6}).name('roll-hoop');
  m.limb([-.38,1.19,-.74],[.38,1.19,-.74],.040,bamboo,{sides:6}).name('roll-hoop');
  m.limb([.36,1.20,-.74],[.40,.55,-.72],.040,bamboo,{sides:6}).name('roll-hoop');
  for(const s of [-1,1])m.limb([s*.38,.86,-.732],[s*.38,.90,-.733],.047,bambooNode,{sides:6}).name('roll-hoop-node');
  const chest=m.box(.84,.26,.40,0xb88a50,{bevel:.04}).at(0,.68,-1.00).name('wind-chest');
  for(const x of [-.27,-.09,.09,.27])m.box(.10,.025,.36,0x7d5230).on(chest,{x}).sink(.012).name('chest-slat');
  for(const s of [-1,1])m.box(.07,.27,.07,brass).at(s*.40,.68,-.80).material('metal').name('chest-corner');
  for(const s of [-1,1]){
    m.box(.20,.07,.05,0xff6a3d).at(s*.36,.46,-1.235).glow().name('tail-lamp');
    m.box(.24,.10,.04,brass).at(s*.36,.46,-1.215).material('metal').name('tail-lamp-bezel');
  }
  bambooPole(m,[-.56,.40,-1.34],[.56,.40,-1.34],.045,'rear-bumper',[.5]);
  for(const s of [-1,1])m.limb([s*.30,.38,-1.20],[s*.32,.40,-1.34],.026,wood,{sides:5}).name('bumper-strut');
  cockpit(m,.58);
  suspension(m,.81,.76,.32,.30,'front');
  suspension(m,-1.03,.80,.365,.30,'rear');
},{floats:true});

/** The punt-built ferry kart: varnished planks, a bronze-shod bow, lattice wind boxes and twin tail rudders. Faces +Z. */
export const ferryModel=defineModel('kart-ferry',m=>{
  const plank=0x9a5b3e,plankLight=0xb36e48,teal=0x2c5659;
  m.box(1.22,.14,2.56,0x4d2f29,{bevel:.04}).ground(.21).name('punt-keel');
  const hull=m.box(1.30,.22,2.30,plank,{bevel:.05}).at(0,.44,-.04).material('gem').name('varnished-hull');
  for(let i=0;i<6;i++){
    const x=-.55+i*.22;
    m.box(.19,.02,2.10,i%2?plankLight:plank).on(hull,{x}).sink(.008).material('gem').name('deck-plank');
  }
  for(const z of [-.70,.10,.80])for(const s of [-1,1])m.box(.032,.018,.032,brass).at(s*.60,.558,z).material('metal').name('plank-rivet');
  const bow=m.hull([[-.65,.34,1.06],[.65,.34,1.06],[-.62,.56,1.04],[.62,.56,1.04],[-.50,.36,1.40],[.50,.36,1.40],[-.44,.50,1.36],[.44,.50,1.36]],plankLight).material('gem').name('wide-bow');
  m.box(1.40,.07,.26,bronze,{bevel:.02}).beside(bow,'front',{y:-.04}).sink(.10).material('metal').name('bronze-prow-shoe');
  for(const s of [-1,1])m.box(.16,.15,.22,brass,{bevel:.025}).at(s*.62,.44,1.38).material('metal').name('bronze-corner-guard');
  for(const s of [-1,1]){
    const box=m.box(.20,.22,1.00,0x784634,{bevel:.03}).at(s*.74,.44,-.10).name('lattice-wind-box');
    for(let k=-2;k<=2;k++)m.box(.22,.035,.10,bamboo).at(s*.74,.44,-.10+k*.20).name('lattice-slat');
    m.box(.07,.06,1.04,0xe2a064).on(box).sink(.02).material('metal').name('copper-strake');
    bambooPole(m,[s*.70,.62,-.72],[s*.70,.62,.50],.048,'gunwale-rail');
    for(const z of [-.50,.30])m.limb([s*.62,.56,z],[s*.70,.62,z],.03,wood,{sides:5}).name('gunwale-post');
  }
  for(const s of [-1,1]){
    m.extrude([[0,0],[.34,.04],[.42,.48],[.08,.42]],.05,teal).turn(0,90,0).at(s*.50,.78,-1.06).name('tail-wind-rudder');
    m.limb([s*.50,.56,-.88],[s*.50,1.00,-1.20],.022,brass,{sides:5}).material('metal').name('rudder-rib');
  }
  m.box(.30,.10,.07,0xffd688).at(0,.42,1.44).glow().name('bow-lantern');
  m.box(.36,.14,.05,brass).at(0,.42,1.415).material('metal').name('bow-lantern-frame');
  bucketSeat(m,.62,-.20,0x2f4648,0x3f6a66);
  m.box(1.00,.24,.40,0x85503b,{bevel:.04}).at(0,.66,-.98).name('recessed-locker');
  for(const s of [-1,1])m.box(.18,.06,.05,0xff6a3d).at(s*.40,.46,-1.20).glow().name('tail-lamp');
  bambooPole(m,[-.56,.40,-1.30],[.56,.40,-1.30],.045,'rear-bumper');
  for(const s of [-1,1])m.limb([s*.30,.38,-1.16],[s*.32,.40,-1.30],.026,wood,{sides:5}).name('bumper-strut');
  cockpit(m,.58);
  suspension(m,.81,.78,.32,.30,'ferry-front');
  suspension(m,-1.03,.82,.365,.30,'ferry-rear');
},{floats:true});

// 前轮立足 y=0 兼容槽位规范，车轮中心位于 y=0.32：圆肩胶胎、人字胎纹、黄铜轮盘与朱漆辐条。
export const steerWheelModel=defineModel('kart-front-wheel',m=>{
  buildWheel(m,.32,.27,true);
});

// 独立左右后轮模型，轮心置于局部原点 (0,0,0)，按真实轮速绕 X 轴自转。
export function rearWheelModel(ferry:boolean){
  return defineModel(ferry?'kart-rear-wheel-ferry':'kart-rear-wheel-stave',m=>{
    buildWheel(m,.365,.35,false);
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

type DriverSpec = {
  readonly tunic: number;
  readonly sash: number;
  readonly hair: number;
  readonly skin: number;
  readonly sleeve: number;
  readonly forearm: number;
  readonly bracer: number;
  readonly lip: number;
  readonly smile?: boolean;
  readonly broad?: boolean;
};

// Palette and layering aligned directly with assets/portrait-{sui,yan,lin,tong,xiu,ge,lu,cen}.png.
const driverSpecs: Record<string, DriverSpec> = {
  sui:  { tunic: 0x2b4b5f, sash: 0xa63329, hair: 0x232026, skin: 0xf2be96, sleeve: 0xdd5828, forearm: 0x2b4b5f, bracer: 0xd89b52, lip: 0xc25546, smile: true },
  yan:  { tunic: 0x274b66, sash: 0x1a3146, hair: 0x1b2028, skin: 0xf3c29c, sleeve: 0x274b66, forearm: 0x1d3950, bracer: 0xc85535, lip: 0xc25b4e },
  lin:  { tunic: 0x2c565e, sash: 0x9b7240, hair: 0x222024, skin: 0xeab082, sleeve: 0xeae0c8, forearm: 0xeab082, bracer: 0x6b412c, lip: 0xfff0d8, smile: true },
  tong: { tunic: 0xeae0cc, sash: 0x6e4730, hair: 0xe2e4e6, skin: 0xdc996e, sleeve: 0xeae0cc, forearm: 0xeae0cc, bracer: 0x8a5b3c, lip: 0xfff0d8, smile: true, broad: true },
  xiu:  { tunic: 0xb03642, sash: 0x5c2232, hair: 0x4e2230, skin: 0xf3c09c, sleeve: 0x9c2e3a, forearm: 0x762432, bracer: 0xecdec4, lip: 0xc24c52 },
  ge:   { tunic: 0xe68884, sash: 0x26445c, hair: 0x281e22, skin: 0xf5c4a2, sleeve: 0xe68884, forearm: 0xf0a6a0, bracer: 0xf0bc66, lip: 0xfff0dc, smile: true },
  lu:   { tunic: 0x9c4228, sash: 0x4e2d20, hair: 0x251e1c, skin: 0xdf9c6d, sleeve: 0xeae0cc, forearm: 0xdf9c6d, bracer: 0x5c3626, lip: 0xb05842, broad: true },
  cen:  { tunic: 0x38586e, sash: 0x463a30, hair: 0x242224, skin: 0xe4aa7c, sleeve: 0x38586e, forearm: 0x38586e, bracer: 0x5c3e2c, lip: 0xb66850 }
};

/** Full sculpted cranium-hugging back hair & cheek locks kept strictly behind the face, brows and ears. */
function backHairVolume(m:ModelBuilder,hx:number,hy:number,hz:number,hair:number,length:number,flare=1.0){
  // Rounded crown cap enveloping the upper & back skull (front stays behind hz+.105 so forehead/eyes/ears stay 100% open!)
  m.ball(.198,hair,1).scale(1.02,.76,.80).at(hx,hy+.095,hz-.055).name('hair-crown');
  // Sculpted rear hair drape falling to the nape so chase view sees lush hair rather than a bare skull
  m.taper(.180*flare,.174,length,hair,10).scale(1.02,1,.54)
    .at(hx,hy-.035-length*.36,hz-.128).name('hair-back-drape');
  // Delicate temple side-locks framing the cheeks cleanly outside the ears
  const lock=m.limb([hx+.158,hy+.075,hz+.038],[hx+.150,hy-.095,hz+.072],.030,hair,{end:.017,sides:5}).name('cheek-lock');
  m.mirror('x',lock);
}

/** Expressive portrait-proportioned stylized head: tapered oval jawline, delicate nose, glossy eyes with catchlights, brows & mouth. */
function driverHead(m:ModelBuilder,neckTop:number,spec:DriverSpec,id:string){
  const skinShadow=spec.skin===0xf5c4a2?0xe2a888:spec.skin===0xf3c29c||spec.skin===0xf3c09c||spec.skin===0xf2be96?0xdba07a:0xc47e54;
  const headProfile:[number,number][]=[
    [0,-.205],[.078,-.196],[.136,-.148],[.174,-.072],[.190,.015],
    [.192,.095],[.170,.165],[.114,.208],[0,.224]
  ];
  const head=m.lathe(headProfile,spec.skin,12).scale(.96,1.02,.92)
    .at(0,neckTop+.195,.018).name('face');
  const [hx,hy,hz]=head.middle;

  const ear=m.ball(.044,spec.skin,1).scale(.48,.92,.72).at(hx+.182,hy-.012,hz-.008).name('ear');
  m.mirror('x',ear);
  m.limb([hx,hy+.018,hz+.166],[hx,hy-.036,hz+.188],.017,skinShadow,{end:.024,sides:5}).name('nose');

  const browTilt=id==='lu'?-.014:id==='yan'?.008:.012;
  const browR=spec.broad?.017:.012;
  const brow=m.limb([hx+.036,hy+.068,hz+.166],[hx+.114,hy+.068+browTilt,hz+.140],browR,spec.hair,{end:browR*.75,sides:5}).name('brow');
  m.mirror('x',brow);

  const sclera=m.ball(.034,0xfffaf2,1).scale(1.16,.76,.48).at(hx+.074,hy+.018,hz+.164).name('eye-white');
  m.mirror('x',sclera);
  const iris=m.ball(.024,0x201a20,1).scale(.95,.98,.52).at(hx+.076,hy+.018,hz+.175).material('gem').name('eye-iris');
  m.mirror('x',iris);
  const glint=m.ball(.009,0xffffff,0).at(hx+.084,hy+.027,hz+.184).glow().name('eye-glint');
  m.mirror('x',glint);
  const lash=m.limb([hx+.044,hy+.036,hz+.170],[hx+.106,hy+.033,hz+.152],.009,0x1d171c,{end:.007,sides:4}).name('eyelash');
  m.mirror('x',lash);

  if(id==='sui'||id==='ge'||id==='xiu'){
    const blush=m.ball(.028,0xea8b7a,0).scale(1.2,.55,.35).at(hx+.108,hy-.032,hz+.148).name('cheek-blush');
    m.mirror('x',blush);
  }

  if(spec.smile){
    m.box(.084,.026,.024,spec.lip,{bevel:.008}).at(hx,hy-.084,hz+.162).name('mouth');
  }else{
    m.box(.064,.018,.020,spec.lip,{bevel:.006}).at(hx,hy-.084,hz+.162).name('mouth');
  }
  return {head,hx,hy,hz};
}

export function driverModel(id:string){
  return defineModel('driver-'+id,m=>{
    const spec=driverSpecs[id]??driverSpecs.sui!;
    const wScale=spec.broad?1.10:1.0;

    // Seated hips, forward thighs & riding boots anchored on y = 0 inside the cockpit
    const hips=m.box(.42*wScale,.14,.36,modelsInk,{bevel:.045}).ground().name('lap');
    const thigh=m.limb([.135*wScale,.08,.08],[.155*wScale,.075,.34],.082,modelsInk,{end:.072,sides:8}).name('thigh');
    m.mirror('x',thigh);
    const boot=m.box(.125,.11,.19,0x362420,{bevel:.03}).ground().move(.155*wScale,0,.38).name('boot');
    m.mirror('x',boot);

    // Anatomically contoured waist-to-shoulder inner torso (slimmer waist, wider chest, sloped shoulders)
    const torsoProfile:[number,number][]=[
      [.165,0],[.158,.08],[.178,.17],[.212,.29],[.220,.37],[.186,.42],[.115,.445]
    ];
    const torso=m.lathe(torsoProfile,spec.tunic,12).scale(1.06*wScale,1,.70).at(0,.345,-.01).name('tunic');
    void torso;

    // Layered waist belt / sash sitting outside the waist
    const sash=m.taper(.205*wScale,.195*wScale,.095,spec.sash,12).scale(1.06,1,.74).at(0,.175,-.01).name('waist-sash');
    void sash;

    // Neck
    const neck=m.taper(.074,.068,.10,spec.skin,10).at(0,.585,.006).name('neck');
    const {hx,hy,hz}=driverHead(m,neck.top-.035,spec,id);

    // ———— Portrait-accurate character garments, hair & accessories ————
    switch(id){
      case 'yan': {
        // Coral-vermilion inner V-collar + deep indigo artisan bib apron & shoulder straps
        for(const s of [-1,1]){
          m.limb([s*.115,.555,.065],[0,.425,.148],.028,0xc85535,{end:.024,sides:6}).name('coral-collar');
          m.limb([s*.135,.555,.045],[s*.115,.435,.150],.026,0x1d3850,{end:.024,sides:6}).name('apron-strap');
        }
        m.box(.26,.25,.055,0x1d3850,{bevel:.018}).at(0,.315,.155).name('artisan-apron-bib');
        m.box(.27,.038,.062,0x355f7e,{bevel:.01}).at(0,.225,.158).name('apron-wave-band');
        // Sleek black hair + high bun + gold-rimmed square printing clasp + framing locks
        backHairVolume(m,hx,hy,hz,spec.hair,.22,.96);
        for(const s of [-1,1])m.limb([hx+s*.02,hy+.165,hz+.12],[hx+s*.155,hy+.075,hz+.095],.042,spec.hair,{end:.03,sides:6}).name('parted-bang');
        const bun=m.ball(.115,spec.hair,1).scale(1.02,.88,1.02).at(hx,hy+.255,hz-.045).name('high-bun');
        m.prism(.108,.044,0xc89a48,12).at(hx,hy+.198,hz-.045).material('metal').name('bun-gold-ring');
        m.box(.095,.085,.055,brass,{bevel:.014}).beside(bun,'right',{y:.01}).sink(.035).material('metal').name('square-clasp');
        break;
      }
      case 'lin': {
        // Cream inner cross-collar + bamboo-teal sleeveless vest lapels
        for(const s of [-1,1]){
          m.limb([s*.105,.555,.075],[0,.415,.152],.028,0xeae0c8,{end:.024,sides:6}).name('cream-inner-collar');
          m.limb([s*.155,.54,.075],[s*.045,.24,.155],.034,0x22464e,{end:.028,sides:6}).name('teal-vest-lapel');
          m.limb([s*.158,.525,.105],[s*.055,.26,.176],.015,0xc8a454,{end:.012,sides:5}).name('bamboo-trim');
        }
        // Spiky tousled dark hair poking above a knotted golden forehead headband + woven circular ear guards
        backHairVolume(m,hx,hy,hz,spec.hair,.18,1.02);
        m.prism(.204,.062,0xe4a23a,14).scale(.98,1,.94).at(hx,hy+.115,hz+.002).name('gold-headband');
        // Dynamic hair spikes fanning upward & outward above the headband
        const spikes:[V3,V3][]=[
          [[hx,hy+.14,hz+.12],[hx+.02,hy+.26,hz+.17]],
          [[hx-.07,hy+.14,hz+.11],[hx-.14,hy+.25,hz+.15]],
          [[hx+.07,hy+.14,hz+.11],[hx+.15,hy+.24,hz+.14]],
          [[hx-.13,hy+.13,hz+.02],[hx-.24,hy+.22,hz-.02]],
          [[hx+.13,hy+.13,hz+.02],[hx+.24,hy+.22,hz-.02]],
          [[hx,hy+.16,hz-.02],[hx,hy+.30,hz-.06]],
          [[hx-.08,hy+.14,hz-.10],[hx-.16,hy+.25,hz-.19]],
          [[hx+.08,hy+.14,hz-.10],[hx+.16,hy+.25,hz-.19]]
        ];
        for(const [a,b] of spikes)m.limb(a,b,.044,spec.hair,{end:.010,sides:5}).name('hair-spike');
        // Fluttering golden headband knot tails on the +X side
        m.limb([hx+.18,hy+.10,hz-.04],[hx+.30,hy+.02,hz-.14],.030,0xe4a23a,{end:.012,sides:5}).name('band-tail-a');
        m.limb([hx+.17,hy+.09,hz-.07],[hx+.27,hy-.04,hz-.18],.024,0xc98828,{end:.010,sides:5}).name('band-tail-b');
        // Twin woven circular straw-gold ear guards
        for(const s of [-1,1]){
          const guard=m.prism(.085,.046,0xc89848,12).turn(0,0,90).at(hx+s*.195,hy+.005,hz-.015).name('ear-guard');
          m.prism(.042,.056,0x8a5c28,8).turn(0,0,90).at(hx+s*.200,hy+.005,hz-.015).name('ear-guard-hub');
          void guard;
        }
        break;
      }
      case 'tong': {
        // Horizontal traditional Tang frog closures visible below the vermilion shoulder cape
        for(const fy of [.35,.26])m.box(.12,.018,.038,0x8a6e4c,{bevel:.005}).at(0,fy,.140).name('tang-frog');
        // Vibrant vermilion-orange silk shoulder cape knotted at the front collarbone with two gold-tasseled cords
        m.taper(.31,.215,.16,0xdc5822,12).scale(1.12,1,.78).at(0,.495,-.025).name('vermilion-cape');
        m.box(.38,.26,.085,0xc94a1b,{bevel:.035}).turn(12,0,0).at(0,.345,-.165).name('cape-back-drape');
        m.ball(.064,0xec6a2c,1).scale(1.25,.85,.80).at(0,.515,.155).name('cape-front-knot');
        for(const s of [-1,1]){
          m.limb([s*.03,.50,.165],[s*.095,.36,.175],.018,0xf2b858,{end:.014,sides:5}).name('cape-cord');
          m.taper(.026,.014,.06,0xdc5822,6).at(s*.10,.33,.178).name('cape-tassel');
        }
        // Full swept silver-white hair + connected jawline beard & mustache
        backHairVolume(m,hx,hy,hz,spec.hair,.24,1.08);
        for(const [a,b] of [
          [[hx,hy+.18,hz+.08],[hx-.04,hy+.23,hz-.06]],
          [[hx-.08,hy+.16,hz+.09],[hx-.21,hy+.18,hz-.04]],
          [[hx+.08,hy+.16,hz+.09],[hx+.21,hy+.18,hz-.04]],
          [[hx-.15,hy+.08,hz+.06],[hx-.22,hy+.02,hz-.07]],
          [[hx+.15,hy+.08,hz+.06],[hx+.22,hy+.02,hz-.07]]
        ] as [V3,V3][])m.limb(a,b,.052,spec.hair,{end:.022,sides:6}).name('silver-lock');
        // Sculpted full silver beard & mustache framing the joyful smile
        m.taper(.145,.175,.115,0xdcded8,12).scale(.96,1,.76).at(hx,hy-.135,hz+.052).name('silver-beard');
        for(const s of [-1,1])m.limb([hx,hy-.056,hz+.176],[hx+s*.085,hy-.072,hz+.158],.024,0xe8eae6,{end:.016,sides:5}).name('silver-mustache');
        break;
      }
      case 'xiu': {
        // Standing burgundy Mandarin collar + crossed cream-white kite harness straps & brass chest buckle
        m.prism(.11,.065,0x8a2432,12).at(0,.565,.006).name('mandarin-collar');
        m.limb([-.155,.545,.075],[.145,.215,.152],.026,0xecdec4,{end:.026,sides:5}).name('harness-strap-a');
        m.limb([.155,.545,.075],[-.145,.215,.152],.026,0xecdec4,{end:.026,sides:5}).name('harness-strap-b');
        m.box(.065,.065,.038,brass,{bevel:.01}).at(0,.39,.168).material('metal').name('harness-buckle');
        // Plum-auburn flowing hair + thick braided plait draped forward over her right (+X) shoulder with cream ribbon bow
        backHairVolume(m,hx,hy,hz,spec.hair,.24,1.02);
        for(const s of [-1,1])m.limb([hx+s*.02,hy+.16,hz+.11],[hx+s*.16,hy+.05,hz+.09],.042,spec.hair,{end:.026,sides:6}).name('swept-bang');
        for(let b=0;b<5;b++){
          m.ball(.064-.004*b,spec.hair,1).scale(1.0,.90,.95)
            .at(hx+.175-.014*b,hy-.05-.066*b,hz+.04+.024*b).name('front-braid-'+b);
        }
        m.box(.065,.035,.045,0xecdec4,{bevel:.008}).at(hx+.122,hy-.33,hz+.138).name('braid-ribbon');
        // Signature brass aviator goggles worn high on her forehead
        m.prism(.202,.042,0x4a2a24,14).scale(.98,1,.94).at(hx,hy+.132,hz-.008).name('goggle-strap');
        for(const s of [-1,1]){
          m.prism(.062,.052,brass,10).turn(82,0,0).at(hx+s*.074,hy+.140,hz+.152).material('metal').name('goggle-rim');
          m.prism(.046,.060,0x3d737e,10).turn(82,0,0).at(hx+s*.074,hy+.140,hz+.157).material('gem').name('goggle-lens');
        }
        m.box(.045,.022,.030,brass).at(hx,hy+.140,hz+.165).material('metal').name('goggle-bridge');
        break;
      }
      case 'ge': {
        // Gold-trimmed inner cross-collar + indigo-blue floral pinafore apron with straps & front bib
        for(const s of [-1,1]){
          m.limb([s*.105,.555,.075],[0,.430,.150],.025,0xf0bc66,{end:.022,sides:5}).name('gold-collar');
          m.limb([s*.135,.55,.055],[s*.115,.435,.150],.025,0x2c4e68,{end:.024,sides:5}).name('pinafore-strap');
        }
        m.box(.26,.25,.055,0x2c4e68,{bevel:.018}).at(0,.315,.155).name('indigo-pinafore');
        for(const [fx,fy] of [[-.065,.365],[.065,.345],[0,.275],[-.055,.235],[.065,.245]] as const){
          m.ball(.016,0xf2e8d8,0).at(fx,fy,.185).name('floral-dot');
        }
        // Dark brown hair + straight soft bangs + high twin side buns tied with fluttering coral-pink ribbons
        backHairVolume(m,hx,hy,hz,spec.hair,.20,.98);
        m.box(.24,.065,.055,spec.hair,{bevel:.022}).at(hx,hy+.142,hz+.130).name('front-bangs');
        for(const s of [-1,1]){
          const bun=m.ball(.112,spec.hair,1).at(hx+s*.175,hy+.195,hz-.035).name('twin-bun');
          m.prism(.092,.038,0xe87676,10).turn(0,0,s*-36).at(hx+s*.148,hy+.162,hz-.032).name('bun-ribbon-wrap');
          m.limb([hx+s*.21,hy+.16,hz-.04],[hx+s*.31,hy-.02,hz-.11],.026,0xe87676,{end:.012,sides:5}).name('ribbon-tail');
          void bun;
        }
        break;
      }
      case 'lu': {
        // Riveted reddish-brown leather cuirass with bronze trim & prominent 8-spoked golden wheel chest emblem
        m.box(.32,.29,.065,0x8e3820,{bevel:.026}).at(0,.375,.142).name('cuirass-plate');
        for(const s of [-1,1]){
          m.box(.095,.055,.22,bronze,{bevel:.016}).at(s*.185,.545,-.005).material('metal').name('shoulder-pauldron');
          for(const ry of [.46,.28])m.ball(.016,brass,0).at(s*.125,ry,.178).material('metal').name('cuirass-rivet');
        }
        // Iconic spoked wheel emblem on chest
        m.prism(.082,.024,brass,12).turn(90,0,0).at(0,.385,.178).material('metal').name('wheel-emblem-ring');
        m.prism(.030,.032,0x78321c,8).turn(90,0,0).at(0,.385,.180).name('wheel-emblem-hub');
        for(let k=0;k<4;k++)m.box(.016,.15,.028,brass).turn(0,0,k*45).at(0,.385,.181).material('metal').name('wheel-emblem-spoke');
        // Dark hair + tan-ochre forehead headband + carved toothed wood-and-brass comb crown + thick mustache & beard
        backHairVolume(m,hx,hy,hz,spec.hair,.20,1.02);
        m.prism(.202,.058,0xb8864c,14).scale(.98,1,.94).at(hx,hy+.115,hz+.002).name('tan-headband');
        m.limb([hx+.18,hy+.09,hz-.05],[hx+.28,hy+.01,hz-.15],.028,0xb8864c,{end:.012,sides:5}).name('headband-tail');
        const knot=m.ball(.105,spec.hair,1).at(hx,hy+.235,hz-.03).name('topknot');
        const crown=m.box(.18,.13,.11,0x9e6338,{bevel:.022}).on(knot,{z:.01}).sink(.055).name('comb-crown');
        for(const tx of [-.06,-.03,0,.03,.06])m.box(.014,.11,.125,brass).on(crown,{x:tx}).sink(.09).material('metal').name('comb-tooth');
        m.taper(.140,.172,.11,spec.hair,12).scale(.95,1,.76).at(hx,hy-.135,hz+.052).name('full-beard');
        for(const s of [-1,1])m.limb([hx,hy-.055,hz+.176],[hx+s*.090,hy-.072,hz+.156],.024,spec.hair,{end:.015,sides:5}).name('mustache');
        break;
      }
      case 'cen': {
        // Sea-teal wave cloak draped asymmetrically across shoulders & back, knotted at right (+X) shoulder with golden reed stalks
        m.taper(.31,.215,.16,0x4e8080,12).scale(1.10,1,.80).at(0,.495,-.02).name('teal-cloak');
        m.box(.38,.27,.08,0x3f6d6e,{bevel:.035}).turn(12,0,0).at(0,.34,-.16).name('cloak-back-fold');
        m.ball(.052,0xd8ae62,1).at(.13,.515,.125).name('cloak-knot');
        for(const [dx,dz] of [[.14,.09],[.18,.07],[.11,.06]] as const){
          m.limb([dx,.49,dz],[dx+.11,.66,dz-.04],.014,0xe4be62,{end:.006,sides:5}).name('shoulder-reed');
        }
        // Shaggy dark hair under a wide woven bamboo conical hat (douli) tilted slightly back so his face reads clearly
        backHairVolume(m,hx,hy,hz,spec.hair,.22,1.02);
        for(const s of [-1,1])m.limb([hx+s*.03,hy+.13,hz+.13],[hx+s*.13,hy+.06,hz+.14],.032,spec.hair,{end:.018,sides:5}).name('shaggy-bang');
        const hat=m.cone(.42,.18,0xc99c5e,16).turn(-16,0,0).at(hx,hy+.235,hz-.042).name('bamboo-douli');
        m.prism(.42,.024,0x8c6234,16).turn(-16,0,0).at(hx,hy+.152,hz-.020).name('douli-rim');
        m.ball(.055,0x6e4b28,1).on(hat).sink(.028).name('douli-crown');
        // Subtle mustache & chin goatee
        m.box(.085,.020,.025,spec.hair,{bevel:.006}).at(hx,hy-.062,hz+.168).name('thin-mustache');
        m.box(.052,.038,.032,spec.hair,{bevel:.010}).at(hx,hy-.138,hz+.148).name('chin-goatee');
        break;
      }
      default: {
        // Suilan (sui): open burnt-orange vest over slate-blue tunic + cream front lapels + gold hem + neck goggles + tied amber kerchief!
        for(const s of [-1,1]){
          m.box(.125,.31,.11,0xdd5828,{bevel:.03}).at(s*.155,.365,.095).name('orange-vest-front');
          m.box(.038,.30,.04,0xecd8b6,{bevel:.01}).at(s*.098,.365,.152).name('vest-cream-lapel');
          m.box(.13,.042,.12,0xf0b848,{bevel:.01}).at(s*.155,.225,.098).name('vest-gold-hem');
        }
        m.box(.38,.31,.085,0xdd5828,{bevel:.035}).at(0,.37,-.148).name('orange-vest-back');
        // Prominent brass wind goggles resting right around her neck/collar
        m.prism(.142,.038,0x5a3224,12).at(0,.545,.01).name('neck-goggle-strap');
        for(const s of [-1,1]){
          m.prism(.054,.048,brass,10).turn(72,0,0).at(s*.060,.532,.142).material('metal').name('neck-goggle-rim');
          m.prism(.040,.054,0x2e5864,10).turn(72,0,0).at(s*.060,.532,.148).material('gem').name('neck-goggle-lens');
        }
        // Dark espresso hair with parted bangs + golden-amber wrapped kerchief & twin fluttering tails on +X (viewer's left, matching portrait!)
        backHairVolume(m,hx,hy,hz,spec.hair,.21,1.0);
        for(const s of [-1,1])m.limb([hx+s*.02,hy+.145,hz+.125],[hx+s*.155,hy+.055,hz+.105],.034,spec.hair,{end:.022,sides:5}).name('parted-bang');
        const wrap=m.ball(.214,0xefa636,1).scale(1.04,.78,.90).at(hx,hy+.112,hz-.040).name('amber-kerchief');
        m.prism(.208,.048,0xd98a22,12).turn(-14,0,0).at(hx,hy+.135,hz-.004).name('kerchief-fold-band');
        m.ball(.064,0xefa636,1).at(hx+.205,hy+.045,hz-.055).name('kerchief-knot');
        m.limb([hx+.21,hy+.04,hz-.06],[hx+.36,hy-.11,hz-.16],.044,0xefa636,{end:.016,sides:5}).name('kerchief-tail-a');
        m.limb([hx+.20,hy+.02,hz-.08],[hx+.32,hy-.18,hz-.20],.036,0xd48520,{end:.014,sides:5}).name('kerchief-tail-b');
        void wrap;
      }
    }

    // Articulated shoulders, sleeves, bracers & hands positioned cleanly onto the steering wheel rim at (±0.225, 0.42, 0.34)
    const shoulder=m.ball(.078,spec.sleeve,1).at(.21*wScale,.475,.01).name('shoulder');
    m.mirror('x',shoulder);
    const upper=m.limb([.21*wScale,.475,.01],[.265*wScale,.385,.155],.068,spec.sleeve,{end:.056,sides:8}).name('upper-arm');
    m.mirror('x',upper);
    const forearm=m.limb([.265*wScale,.385,.155],[.228,.418,.325],.056,spec.forearm,{end:.046,sides:8}).name('forearm');
    m.mirror('x',forearm);
    const bracer=m.limb([.248,.402,.235],[.232,.416,.305],.054,spec.bracer,{end:.050,sides:8}).name('wrist-bracer');
    m.mirror('x',bracer);
    const hand=m.ball(.048,spec.skin,1).at(.225,.420,.340).name('hand');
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
