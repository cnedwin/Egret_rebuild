import { defineModel, type ModelBuilder } from './kit/model3d.ts';

const wood = 0x773d30, bamboo = 0xd59857, brass = 0xffc46b, modelsPaper = 0xffe6ad, modelsInk = 0x25303c, lacquer = 0xc64837;

function bambooCockpit(m:ModelBuilder,deck:number){
  const hub=deck+.48;
  for(const side of [-1,1]){
    m.tube([[side*.65,deck,.83],[side*.46,hub+.07,.47],[side*.65,deck,-.32]],.05,bamboo,6).name('bent-cockpit-stay');
    m.tube([[side*.46,hub+.07,.47],[0,hub,.24]],.036,wood,6).name('steering-brace');
    m.tube([[0,hub,.24],[side*.24,hub+.105,.30]],.024,brass,6).material('metal').name('wheel-spoke');
  }
  const loop:[number,number,number][]=[];
  for(let i=0;i<=12;i++){
    const a=i*Math.PI/6;
    loop.push([.28*Math.cos(a),hub+.21*Math.sin(a),.24+.12*Math.sin(a)]);
  }
  m.tube(loop,.039,wood,7).name('steering-hoop');
}

/** Modelling-kit mesh faces +Z, matching the route tangent from course.ts. */
export const carModel = defineModel('kart-stave', m => {
  const keel = m.box(1.46, .25, 2.65, wood, { bevel:.09 }).ground(.24).name('bamboo-keel');
  const binding=m.box(.19,.038,1.40,modelsPaper).turn(0,-24,0).under(keel,{x:.31}).sink(.015).glow().name('under-keel-binding');
  m.mirror('x',binding);
  const shell = m.box(1.40,.26,2.30,lacquer,{bevel:.10}).on(keel).sink(.08).name('lacquer-hull');
  const bonnet=m.wedge(1.31,.29,.89,0xa33229,{ridge:'back'}).on(shell,{z:.69}).sink(.055).name('silk-bonnet');
  bambooCockpit(m,shell.top);
  // Lay the gilt cloud scroll directly on the sloped lacquer face.
  const scroll:[number,number][]=[[.03,.87],[.19,.74],[.37,.76],[.49,.69],[.51,.58],
    [.43,.51],[.34,.54],[.32,.61],[.38,.64]];
  const gilt=m.tube(scroll.map(([x,z])=>[x,bonnet.top-(z-(bonnet.middle[2]-.445))*.29/.89+.008,z]),.033,0xffce81,6);
  m.mirror('x',gilt.name('paired-cloud-scroll'));
  const rail=m.prism(.108,2.55,bamboo,9).turn(90,0,0).on(shell,{x:.70}).sink(.05).name('split-bamboo-rail');
  m.mirror('x',rail);
  for(const z of [-1.05,-.87,.55,.74]){
    const knot=m.prism(.126,.088,0x583b32,8).turn(90,0,0).on(shell,{x:.70,z}).sink(.066).name('rail-lashing');
    m.mirror('x',knot);
  }
  const hem=m.box(.09,.07,2.23,0xb73924,{bevel:.025}).on(rail).sink(.035).name('vermilion-rail-trim');
  m.mirror('x',hem);
  m.box(.84,.13,.77,modelsInk,{bevel:.05}).on(shell,{z:-.18}).sink(.03).name('seat');
  m.box(.78,.50,.15,0x7c342e,{bevel:.045}).on(shell,{z:-.56}).sink(.07).name('seat-back');
  const rear=m.prism(.365,.36,modelsInk,14).turn(0,0,90).beside(keel,'right',{z:-1.03}).move(.065,0,0).ground().name('rear-tread');
  m.mirror('x',rear);
  const rim=m.prism(.371,.045,bamboo,14).turn(0,0,90).beside(rear,'right').sink(.055).name('binding-rim');
  m.mirror('x',rim);
  m.box(1.97,.14,.14,wood).at(0,.365,-1.03).name('rear-axle');
  m.box(1.79,.11,.13,wood).at(0,.32,.81).name('front-axle');
  for(const s of [-1,1]){
    m.prism(.206,.035,brass,10).turn(0,0,90).at(s*1.16,.365,-1.03).material('metal').name('hub');
    m.prism(.086,.053,wood,7).turn(0,0,90).at(s*1.18,.365,-1.03).name('pin');
  }
  // The sloping bonnet ends in a point. Seat the glass in the flat lacquer nose instead.
  const lamp=m.box(.22,.115,.085,0xffcd79,{bevel:.018}).beside(shell,'front',{x:.41}).sink(.035).glow().name('headlight');
  m.mirror('x',lamp);
  const tail=m.box(.27,.085,.045,0xff764b).beside(shell,'back',{x:.44}).sink(.02).glow().name('heat-light');
  m.mirror('x',tail);
  m.box(.81,.27,.36,bamboo,{bevel:.06}).on(shell,{z:-.87}).sink(.06).name('kite-locker');
});

/** A punt-inspired chassis. A broad planked bow and copper rubbing strakes distinguish it from silk and bamboo. */
export const ferryModel=defineModel('kart-ferry',m=>{
  const keel=m.box(1.48,.22,2.64,0x643e37,{bevel:.075}).ground(.22).name('punt-keel');
  for(const z of [-.49,.49])
    m.box(1.36,.038,.19,brass).under(keel,{z}).sink(.015).glow().name('punt-bamboo-band');
  const hull=m.box(1.59,.22,2.36,0x995c43,{bevel:.085}).on(keel).sink(.06).name('planked-hull');
  const prow=m.box(1.74,.16,.86,0xbd7950,{bevel:.07}).on(hull,{z:.72}).sink(.045).name('wide-bow');
  bambooCockpit(m,hull.top);
  for(const x of [-.57,-.28,0,.28,.57])
    m.box(.025,.033,.69,0x744638).on(prow,{x}).sink(.016).name('plank-seam');
  const rail=m.box(.105,.20,2.30,0xe2a064,{bevel:.032}).beside(hull,'right').sink(.042).material('metal').name('copper-strake');
  m.mirror('x',rail);
  const spar=m.prism(.097,1.72,bamboo,8).turn(90,0,0).on(hull,{x:.75,z:-.31}).sink(.034).name('punt-bamboo-rail');
  m.mirror('x',spar);
  for(const z of [-1.01,-.84,.33]){
    const binding=m.prism(.115,.083,modelsInk,8).turn(90,0,0).on(hull,{x:.75,z}).sink(.052).name('punt-rope-binding');
    m.mirror('x',binding);
  }
  const lamp=m.box(.26,.09,.075,0xffcf83,{bevel:.012}).beside(prow,'front',{x:.53}).sink(.032).glow().name('bow-lantern');
  m.mirror('x',lamp);
  const rear=m.prism(.365,.34,modelsInk,14).turn(0,0,90).beside(keel,'right',{z:-1.03}).move(.065,0,0).ground().name('rear-wheel');
  m.mirror('x',rear);
  const rim=m.prism(.371,.045,brass,14).turn(0,0,90).beside(rear,'right').sink(.055).material('metal').name('ferry-rim');
  m.mirror('x',rim);
  m.box(1.97,.14,.14,wood).at(0,.365,-1.03).name('rear-axle');
  m.box(1.79,.11,.13,wood).at(0,.32,.81).name('front-axle');
  for(const x of [-1.154,1.154])
    m.prism(.166,.055,0xc88e5b,10).turn(0,0,90).at(x,.365,-1.03).material('metal').name('copper-boss');
  for(const z of [-.92,.28]){
    const tie=m.prism(.122,.072,0xe8c486,8).turn(90,0,0).on(hull,{x:.75,z}).sink(.055).name('woven-cross-binding');
    m.mirror('x',tie);
  }
  const seat=m.box(.81,.14,.65,0x364b4b,{bevel:.035}).on(hull,{z:-.14}).sink(.045).name('woven-seat');
  m.box(.85,.45,.14,0x37605e,{bevel:.05}).on(seat,{z:-.28}).sink(.10).name('seat-back');
  m.box(1.06,.24,.45,0x89533e,{bevel:.045}).on(hull,{z:-.92}).sink(.06).name('recessed-locker');
});

// 前轮以自己的轮心转向。轮缘两面的铜盖让左右轮共用同一模型。
export const steerWheelModel=defineModel('kart-front-wheel',m=>{
  const tread=m.prism(.32,.28,modelsInk,12).turn(0,0,90).ground().name('tread');
  const hub=m.prism(.18,.038,brass,10).turn(0,0,90).beside(tread,'right').sink(.012).material('metal').name('hub');
  m.mirror('x',hub);
  const pin=m.prism(.065,.033,wood,7).turn(0,0,90).beside(hub,'right').sink(.01).name('axle-pin');
  m.mirror('x',pin);
});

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
  const rib=m.limb([.60,.14,.098],[1.04,.79,.098],.043,brass,{end:.017}).name('fin-spar');
  m.mirror('x',rib);
});
export const braceModel=defineModel('part-brace',m=>{
  const timber=m.box(1.88,.17,.35,0x37544d,{bevel:.025}).ground().name('rear-crossmember');
  const post=m.box(.18,.57,.29,0xa36e42,{bevel:.027}).on(timber,{x:.82}).sink(.035).name('end-block');
  m.mirror('x',post);
  const strut=m.limb([-.82,.15,0],[.82,.65,0],.087,0xf3c07a,{end:.078,sides:6}).name('crossed-bamboo');
  m.mirror('x',strut);
  m.box(.22,.16,.19,0x355548,{bevel:.018}).at(0,.40,0).name('lash');
});

export const foldedModel=defineModel('kite-folded',m=>{
  const joint=m.box(.49,.15,.25,wood,{bevel:.04}).ground().name('clasp');
  const fold=m.extrude([[-.04,0],[.13,.09],[.50,.85],[.17,.72]],.08,lacquer).on(joint,{x:.18}).sink(.08).name('silk-fold');
  m.mirror('x',fold);
  const trim=m.limb([.11,.08,.03],[.48,.87,.03],.027,brass,{end:.015}).name('bamboo-spar');
  m.mirror('x',trim);
  m.taper(.095,.046,.61,modelsPaper,5).on(joint).sink(.08).name('spine');
});

const uniforms:Record<string,[number,number,number]> = {
  sui:[0xdf842d,0x98372f,0x412a32],yan:[0x253f57,0xd3a15d,0x202e37],lin:[0x244c3d,0xf0bf65,0x182a34],
  tong:[0xc46d45,0xf0a95c,0xb99a70],xiu:[0xa7442d,0xf2ca92,0x49342d],ge:[0xbc684e,0xe9a27c,0x342e2b],
  lu:[0xa84d3b,0xe2aa71,0x402f32],cen:[0x3e7272,0xcda65d,0x343735]
};
export function driverModel(id:string){
  return defineModel('driver-'+id,m=>{
    const [cloth,trim,hair]=uniforms[id]??uniforms.sui!;
    const hips=m.box(.48,.18,.40,modelsInk,{bevel:.05}).ground().name('lap');
    const coat=m.taper(.30,.34,.43,cloth,8).scale(1,1,.79).on(hips).sink(.06).name('jacket');
    m.box(.16,.38,.073,trim,{bevel:.018}).turn(0,0,-29).beside(coat,'back',{y:.01}).sink(.052).name('cross-body-kite-strap');
    m.taper(.30,.27,.105,trim,8).scale(1,1,.79).on(coat).sink(.04).name('collar');
    const head=m.ball(id==='lin'?.271:.254,id==='lin'?0xe2a168:0xe1a077,id==='lin'?2:1).scale(.92,1.07,.90).on(coat,{z:.04}).sink(.072).name('face');
    const nose=m.wedge(.087,.113,.093,0xd28f64,{ridge:'back'}).beside(head,'front',{y:-.025}).sink(.048).name('nose');
    const brow=m.limb([.032,.034,.014],[.139,.054,-.017],.018,hair,{end:.013}).beside(nose,'right',{y:.091,z:-.035}).sink(.03).name('brow');m.mirror('x',brow);
    m.limb([-.20,.61,.084],[.09,.24,.21],.037,trim,{end:.022,sides:4}).name('crossed-collar');
    const knee=m.ball(.133,modelsInk,1).scale(.9,.8,1.32).beside(hips,'front',{x:.16}).sink(.076).name('bent-knee');m.mirror('x',knee);
    const cap=m.ball(id==='lin'?.275:.252,hair,id==='lin'?2:1).scale(1,.71,.98).on(head,{z:-.03}).sink(id==='lin'?.27:.18).name('hair');
    const band=m.prism(.249,.10,id==='lin'?hair:trim,9).scale(1,1,.93).on(cap).sink(.13).name('headband');
    switch(id){
      case 'yan': {
        const bun=m.ball(.157,hair,1).on(cap,{x:-.04,z:-.11}).sink(.083).name('ink-bun');
        m.box(.38,.23,.09,0x334657,{bevel:.025}).beside(coat,'front',{y:-.035}).sink(.055).name('printing-apron');
        const clip=m.box(.255,.17,.14,0x304251,{bevel:.025}).beside(bun,'right').sink(.092).name('square-printing-clasp');
        m.box(.16,.055,.038,trim).beside(clip,'back').sink(.015).name('clasp-inlay');
        break;
      }
      case 'lin': {
        const [hx,hy,hz]=head.middle;
        const lid=m.extrude([[-.064,-.003],[-.018,.031],[.042,.031],[.069,.008],[.021,.002],[-.021,.012]],.031,0x352a24)
          .turn(0,21,8).at(hx+.095,hy+.028,hz+.209).name('laughing-eye');
        m.mirror('x',lid);
        const smile=m.extrude([[-.104,.027],[-.036,.006],[.050,.011],[.103,.035],[.076,-.021],[.013,-.041],[-.048,-.032]],.041,0x793c31)
          .at(hx,hy-.091,hz+.219).name('open-smile');
        m.extrude([[-.076,.013],[.081,.021],[.051,-.005],[-.035,-.011]],.022,0xffdfab)
          .beside(smile,'front',{y:.009}).sink(.011).name('smile-highlight');
        const fringe=m.ball(.16,hair,2).scale(1.28,.47,.57).turn(0,-18,17)
          .at(hx-.065,hy+.162,hz+.151).name('swept-fringe');
        m.limb([hx-.16,hy+.18,hz+.18],[hx+.06,hy+.25,hz+.10],.019,0xb78a44,{end:.009}).name('ochre-hair-tie');
        const lock=m.taper(.026,.082,.17,hair,6).beside(fringe,'left',{y:-.05,z:-.075}).sink(.08).name('temple-lock');
        m.mirror('x',lock);
        for(const side of [-1,1]){
          m.extrude([[0,0],[.11,.12],[.10,.23],[.03,.17]],.035,trim).turn(0,0,side*22).beside(coat,'back',{x:side*.13}).sink(.018).name('embroidered-bamboo-leaf');
        }
        const fan=m.prism(.16,.09,trim,7).turn(0,0,90).beside(head,'right',{y:.025}).sink(.055).name('bamboo-ear-fan');
        m.mirror('x',fan);
        for(const a of [-65,-33,0,33,65]){
          const slat=m.box(.025,.245,.025,0x9c652d).turn(a,0,0).beside(fan,'right').sink(.013).name('fan-weave');m.mirror('x',slat);
        }
        const boss=m.prism(.061,.032,0x475c44,6).turn(0,0,90).beside(fan,'right').sink(.012).name('fan-boss');
        m.mirror('x',boss);
        break;
      }
      case 'tong': {
        m.taper(.39,.25,.185,trim,8).scale(1,1,.83).on(coat).sink(.124).name('copper-shoulder-cape');
        for(const x of [-.146,0,.146])
          m.ball(.115,hair,0).on(cap,{x,z:-.045}).sink(.083).name('silver-curl');
        const curls=m.ball(.11,hair,0).beside(cap,'right',{z:-.03}).sink(.076).name('temple-curl');
        m.mirror('x',curls);
        break;
      }
      case 'xiu': {
        const root=m.ball(.12,hair,1).beside(cap,'left',{z:.015}).sink(.055).name('braid-root');
        const mid=m.ball(.098,hair,0).under(root,{x:.041,z:-.014}).sink(.052).name('braid');
        const end=m.taper(.038,.088,.20,hair,6).under(mid,{x:.035}).sink(.04).name('braid-tail');
        m.prism(.055,.04,trim,7).under(end).sink(.064).name('braid-cord');
        const lens=m.extrude([[-.11,.017],[.096,.053],[.071,-.026],[0,-.058],[-.086,-.035]],.071,0x718f99)
          .beside(head,'front',{x:.09,y:.025}).sink(.055).name('crescent-lens');
        m.mirror('x',lens);
        break;
      }
      case 'ge': {
        const knot=m.ball(.168,hair,1).on(cap,{x:.155,z:-.06}).sink(.084).name('twin-knot');
        m.mirror('x',knot);
        const tie=m.limb([.23,.93,.02],[.34,.66,.01],.031,0xdc7956,{end:.014}).name('bun-ribbon');m.mirror('x',tie);
        break;
      }
      case 'lu': {
        const crown=m.prism(.232,.28,0x72543a,10).on(cap).sink(.10).name('comb-crown');
        m.box(.53,.093,.32,trim,{bevel:.017}).on(cap,{z:.085}).sink(.082).name('comb-brim');
        for(const x of [-.18,-.09,0,.09,.18])m.box(.049,.142-.22*Math.abs(x),.065,0xe9b857).on(crown,{x,z:.025}).sink(.025).material('metal').name('comb-tooth');
        break;
      }
      case 'cen': {
        const brim=m.prism(.42,.058,0xccac74,10).on(cap).sink(.091).name('reed-brim');
        m.cone(.36,.205,0xc29359,10).on(brim).sink(.025).name('woven-crown');
        m.taper(.406,.24,.214,0x669b94,8).scale(1,1,.79).on(coat,{z:-.033}).sink(.153).name('wind-cape');
        break;
      }
      default: {
        const kerchief=m.wedge(.48,.21,.42,0xf0ac40,{ridge:'back'}).on(cap,{z:-.014}).sink(.074).name('folded-kerchief');
        m.limb([-.19,.89,-.12],[-.36,.63,-.22],.061,0xf2b14f,{end:.023,sides:4}).name('kerchief-knot');
        m.wedge(.17,.13,.23,0xc88628,{ridge:'back'}).on(kerchief,{x:-.07,z:-.02}).sink(.072).name('kerchief-tip');
      }
    }
    const upper=m.limb([.23,.48,.01],[.35,.28,.07],.099,cloth,{end:.078}).name('bent-elbow');m.mirror('x',upper);
    const cuff=m.limb([.35,.28,.07],[.34,.255,.29],.082,id==='ge'?0xe19b79:id==='lin'?modelsPaper:cloth,{end:.064}).name('driving-cuff');m.mirror('x',cuff);
    const hand=m.ball(.076,0xe1a077,0).at(.34,.245,.29).name('glove');m.mirror('x',hand);
    if(id!=='xiu'&&id!=='lin') {
      const eye=m.box(.039,.028,.045,modelsInk).beside(head,'front',{x:.083,y:.012}).sink(.028).name('eye');m.mirror('x',eye);
    }
  });
}

export const gateModel=defineModel('gate-sails',m=>{
  for(const s of [-1,1]){
    const foot=m.taper(.39,.29,.44,0x7e6961,6).ground().move(s*5.66,0,0).name('foot');
    const pole=m.taper(.107,.075,4.25,wood,8).on(foot).sink(.09).name('mast');
    m.prism(.107,.37,brass,8).on(pole).sink(.29).name('finial');
  }
  const cable=m.box(11.48,.094,.096,wood).at(0,4.45,0).name('crossbeam');
  for(const x of [-4.98,4.98]){
    const cap=m.prism(.28,.09,wood,8).under(cable,{x}).sink(.025).name('lantern-cap');
    const shade=m.taper(.22,.26,.50,0xffaa39,8).under(cap).sink(.025).glow().name('amber-paper-lantern');
    const base=m.prism(.23,.07,brass,8).under(shade).sink(.02).material('metal').name('lantern-base');
    m.taper(.055,.027,.21,lacquer,6).under(base).sink(.018).name('silk-tassel');
  }
  for(let i=-4;i<=4;i++) {
    const h=.34+(4-Math.abs(i))*.083;
    m.extrude([[-.44,0],[.44,0],[.32,-h*.68],[0,-h],[-.32,-h*.68]],.036,[lacquer,modelsPaper,0x2e5359][(i+6)%3]!)
      .under(cable,{x:i*1.12}).sink(.035).name('silk-pennant');
  }
});

// Ink-dark uprights frame the road. Warm cut timber and lantern paper catch the sunset.
export const firGate=defineModel('gate-fir',m=>{
  for(const side of [-1,1]){
    const foot=m.box(.78,.48,.76,0x586460,{bevel:.09}).move(side*5.4,0,0).ground().name('stone-shoe');
    const post=m.taper(.24,.16,4.30,0x714e37,7).on(foot).sink(.10).name('fir-post');
    m.limb([side*5.4,3.05,0],[side*3.84,4.49,0],.14,bamboo).name('knee-brace');
    m.prism(.245,.22,modelsPaper,7).on(post).sink(.22).name('timber-cap');
  }
  const lintel=m.box(11.7,.30,.38,0x394f4e).at(0,4.52,0).name('notched-lintel');
  for(const side of [-1,1])
    m.limb([side*2.24,4.62,0],[0,5.35,0],.12,bamboo).name('gable');
  m.extrude([[-.38,0],[0,.38],[.38,0],[0,-.38]],.13,brass).beside(lintel,'front').sink(.05).name('survey-mark');
});
export const lanternGate=defineModel('gate-lantern',m=>{
  for(const side of [-1,1]){
    const base=m.box(.72,.42,.70,0x4f595b,{bevel:.06}).move(side*5.12,0,0).ground().name('quay-stone');
    m.box(.31,4.14,.34,lacquer).on(base).sink(.08).name('market-post');
  }
  const beam=m.box(10.94,.26,.41,wood).at(0,4.43,0).name('lamp-rail');
  m.wedge(11.30,.44,1.02,0x28484e).on(beam).name('tiled-cap');
  for(const x of [-4.4,-3.35,3.35,4.4]){
    const cap=m.prism(.28,.12,brass,8).under(beam,{x}).name('lamp-cap');
    const shade=m.taper(.32,.26,.68,Math.abs(x)>4?0xffac45:0xf66a37,8).under(cap).sink(.04).glow().name('paper-lantern');
    const rim=m.prism(.31,.09,wood,8).under(shade).sink(.035).name('lamp-rim');
    m.taper(.04,.065,.23,lacquer,6).under(rim).name('silk-tassel');
  }
});

function silkBuilding(kind:string,roof:number,workshop:boolean){
  return defineModel(kind,m=>{
    const base=m.box(6.3,.54,4.1,0x81665a,{bevel:.12}).ground().name('stone-base');
    const deck=m.box(6.55,.19,4.35,bamboo).on(base).name('veranda');
    for(const x of [-2.72,0,2.72])for(const z of [-1.73,1.73])
      m.box(.22,2.74,.22,wood).on(deck,{x,z}).sink(.07).name('column');
    const beam=m.box(5.9,.25,3.78,wood).at(0,3.38,0).name('beam');
    const eave=m.box(7.1,.19,4.65,0x403e4b,{bevel:.06}).on(beam).sink(.06).name('eaves');
    const roofPiece=m.wedge(7.2,1.57,4.73,roof).on(eave).sink(.07).name('pleated-roof');
    for(const x of [-1,1])for(const z of [-1,1]){
      m.tube([[x*3.37,eave.top-.06,z*2.17],[x*3.68,eave.top+.08,z*2.40],
        [x*4.04,eave.top+.50,z*2.65]],.12,0xb57945,7).name('upswept-corner');
      const cap=m.prism(.23,.10,wood,8).under(eave,{x:x*2.97,z:z*1.98}).sink(.035).name('lantern-cap');
      const lamp=m.taper(.19,.26,.50,0xffa43b,8).under(cap).sink(.035).glow().name('paper-lantern');
      m.prism(.16,.07,wood,8).under(lamp).sink(.025).name('lantern-foot');
    }
    m.box(7.45,.15,.19,brass,{bevel:.03}).on(roofPiece).sink(.075).name('ridge-cap');
    for(let i=-2;i<=2;i++){
      if(!workshop&&i===0) continue;
      const curtain=m.box(.89,workshop?1.35: .58,.065,[0xcf6b52,0xd6a560,0x294950][(i+3)%3]!).under(beam,{x:i*1.07,z:1.82}).sink(.04).name('dyed-silk');
      m.box(.79,.085,.07,modelsPaper).under(curtain).sink(.065).name('selvedge');
    }
  });
}
export const shedModel=silkBuilding('shed-silk',0x3a5c63,true);
export const dockModel=silkBuilding('dock-house',0x674c57,false);
export const firModel=defineModel('tree-fir',m=>{
  const trunk=m.taper(.27,.15,1.8,0x6f504a,7).ground().name('trunk');
  const a=m.cone(1.35,2.38,0x214851,7).on(trunk).sink(.86).name('lower-bough');
  const b=m.cone(1.03,1.96,0x326466,7).on(a).sink(.98).name('middle-bough');
  m.cone(.72,1.79,0x527978,7).on(b).sink(.93).name('crown');
});
export const willowModel=defineModel('tree-willow',m=>{
  const trunk=m.taper(.21,.13,2.4,0x775a4c,7).ground().name('trunk');
  const crown=m.ball(1.32,0x739575,0).scale(1.2,.65,.92).on(trunk).sink(.48).name('crown');
  for(let i=0;i<7;i++){
    const a=i*Math.PI*2/7;
    m.taper(.035,.25,1.28+(i%3)*.18, i%2?0x588478:0x739575,5).under(crown,{x:Math.sin(a)*.99,z:Math.cos(a)*.76}).sink(.43).name('hanging-leaves');
  }
});
