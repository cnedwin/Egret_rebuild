// SPDX-License-Identifier: Apache-2.0
import {defineModel, type ModelBuilder, type ModelGrain, type ModelPiece, type Vec3} from './kit/model3d.ts';
import {paperCuts,silkGrain} from './festival-models.ts';

const kartInk=0x192f3d, kartRed=0xa31a20, kartGold=0xe8963d, kartSilk=0xffdf95;
const kartJade=0x105458, kartCane=0xc6742e, kartCord=0x59272a;
const kartVarnish={roughness:.385,metallic:.15};
/** Bamboo and lacquered planks: their grain runs from bow to stern and rides with the kart. */
const kartGrain:ModelGrain={surface:'wood',scale:17,strength:.42,bump:.3,along:'z'};

// Stations run from stern to bow, or left to right. Neighbouring sections share
// corners so the kit can smooth the varnish without rounding over a cut edge.
type KartSection=[along:number,radius:number,low:number,high:number,offset?:number];
function kartShell(m:ModelBuilder,name:string,paint:number,rows:KartSection[],across=false,sides=8){
  const along=(rows[0]![0]+rows[rows.length-1]![0])*.5;
  const wide=(Math.min(...rows.map(row=>(row[4]??0)-row[1]))+Math.max(...rows.map(row=>(row[4]??0)+row[1])))*.5;
  const y=(Math.min(...rows.map(row=>row[2]))+Math.max(...rows.map(row=>row[3])))*.5;
  // Even rings with a horizontal edge at the crown need a taller radius.
  const vertical=sides%4===0?1:Math.cos(Math.PI/sides);
  const shell=m.loft(rows.map(([z,r,low,high,offset=0])=>
    [across?-offset:offset,z,-(low+high)*.5,r,(high-low)*.5/vertical]),paint,{sides,steps:1});
  return shell.turn(90,across?90:0,0).at(across?along:wide,y,across?wide:along).name(name);
}

function kartCaneRail(m:ModelBuilder,a:Vec3,b:Vec3,r:number,name:string){
  m.limb(a,b,r,kartCane,{sides:8,end:r*.91}).name(name);
  const at=(t:number):Vec3=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])];
  for(const t of [.14,.85]){
    m.limb(at(t-.055),at(t+.055),r*1.45,kartCord,{sides:4}).name('silk-whipping');
    if(t<.5)m.limb(at(t+.053),at(t+.091),r*1.55,kartGold,{sides:4}).name('cane-node');
  }
}

/** A dipped leather seat, a cane dash and a three-spoke wheel. The two grips
 * meet the driver's hands 0.34 ahead and 0.42 above the seat origin. */
function kartCab(m:ModelBuilder,seat:number,ferry:boolean){
  const trim=ferry?0x36797a:0x98332b;
  kartShell(m,'saddle',kartInk,[[-.48,.28,seat-.17,seat],[-.3,.36,seat-.18,seat],[.05,.33,seat-.11,seat]]);
  m.extrude([[-.30,0],[.30,0],[.36,.35],[.29,.52],[.14,.57],[-.14,.57],[-.29,.52],[-.36,.35]],.13,kartInk)
    .turn(-8,0,0).at(0,seat+.22,-.444).name('hide-seat-back');
  for(const x of [-.21,-.07,.07,.21]){
    m.limb([x,seat,-.351],[x,seat+.42,-.403],.074,trim,{sides:5,end:.065}).name('padded-flute');
  }
  const crown=seat+.42;
  for(const s of [-1,1]){
    kartCaneRail(m,ferry?[s*.36,.745,.717]:[s*.55,.42,.87],[s*.355,crown-.045,.32],.042,'bent-bamboo-dash');
    m.limb([s*.36,crown-.045,.32],[0,crown-.08,.254],.032,kartCord).name('steering-yoke');
  }
  m.limb([0,crown-.27,.51],[0,crown,.16],.042,kartInk,{sides:6}).name('column');
  m.limb([0,crown-.06,.222],[0,crown+.03,.13],.071,kartGold,{sides:6}).name('steering-boss');
  const grip=(a:number):Vec3=>[.232*Math.cos(a),crown+.192*Math.sin(a),.16+.13*Math.sin(a)];
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6;
    m.limb(grip(a-.035),grip(a+Math.PI/6+.035),.028,kartInk,{sides:4}).name('wrapped-rim');
    if(i===0||i===6||i===9)m.limb([0,crown,.16],grip(a),.026,kartGold,{end:.018,sides:4}).name('steering-spoke');
  }
  // Each upright ends inside a wheel hub. Only the wheels rotate in world.ts.
  for(const front of [true,false]){
    const z=front?.81:-1.03, y=front?.32:.365;
    for(const s of [-1,1]){
      const x=s*(front?.782:.808);
      for(const offset of [-.165,.165]){
        m.limb([s*.39,.265,z+offset],[x,y-.046,z],.034,kartInk,{sides:4}).name('wishbone');
      }
      m.limb([s*.45,.49,z],[x,y,z],.039,kartGold,{end:.023,sides:5}).name('damper');
      m.limb([x,y-.078,z],[x,y+.068,z],.046,trim,{sides:5}).name('wheel-upright');
    }
  }
}

/** A bamboo racer with an open waist, pointed silk cowl and paired swallow wings. */
export const carModel=defineModel('kart-stave',m=>{
  kartShell(m,'keel',kartInk,[
    [-1.23,.40,.255,.47],[-.87,.53,.196,.51],[.25,.53,.18,.54],[1.12,.4,.22,.46],[1.39,.18,.31,.42]
  ]);
  kartShell(m,'lacquer-shell',0x74232a,[
    [-1.27,.48,.35,.63],[-.83,.60,.285,.65],[-.46,.58,.29,.55],[.225,.51,.30,.555]
  ]).material('gem',kartVarnish);
  kartShell(m,'nose',kartRed,[
    [.192,.39,.356,.489],[.46,.52,.303,.807],[.71,.52,.31,.795],
    [1.04,.46,.34,.695],[1.31,.31,.355,.555],[1.405,.125,.36,.46]
  ]).material('gem',kartVarnish);
  kartShell(m,'ivory-silk-hood',kartSilk,[
    [.38,.19,.642,.76],[.50,.268,.693,.838],[.71,.244,.68,.829],[1.04,.134,.618,.729],[1.33,.019,.513,.558]
  ]);
  kartShell(m,'sun-drop',kartInk,[
    [.473,.016,.804,.845],[.621,.145,.816,.867],[.746,.112,.79,.844],[1.066,.008,.692,.728]
  ]).material('gem',kartVarnish);
  m.prism(.083,.032,kartGold,10).turn(14,0,0).at(0,.858,.671).name('sun-disc');
  for(const s of [-1,1]){
    kartCaneRail(m,[s*.53,.39,-.85],[s*.528,.38,.93],.073,'laminated-longeron');
    kartCaneRail(m,[s*.39,.855,-.59],[s*.535,.461,.36],.049,'saddle-rail');
    m.limb([s*.426,.774,-.54],[s*.617,.425,-.55],.053,kartCord,{sides:6}).name('roll-stay');
    m.limb([s*.268,.471,1.102],[s*.451,.543,1.233],.087,kartInk,{end:.107,sides:8}).name('lantern-cup');
    m.limb([s*.446,.55,1.17],[s*.446,.55,1.265],.121,kartGold,{sides:8,end:.112}).name('gilt-lamp-rim');
    m.limb([s*.446,.55,1.25],[s*.446,.55,1.283],.084,0xffedac,{sides:8,end:.07}).glow().name('lantern-glass');
  }
  // The side silk turns up over the seat stays, clear of the steering arc.
  const cheek=kartShell(m,'swept-saddle-cheek',kartRed,[
    [-.665,.06,.425,.79,.492],[-.45,.166,.31,.72,.54],[-.18,.202,.285,.606,.58],[.14,.163,.332,.541,.59],[.395,.058,.39,.49,.549]
  ]).material('gem',kartVarnish);
  const stripe=kartShell(m,'side-feather',kartSilk,[
    [-.544,.028,.55,.636,.626],[-.30,.068,.46,.574,.687],[-.117,.045,.429,.501,.744],[.27,.026,.435,.46,.662]
  ],false,6);
  m.mirror('x',cheek,stripe);
  const wing=kartShell(m,'swallow-shoulder',kartRed,[
    [.24,.203,.54,.705,.926],[.43,.217,.581,.758,.968],[.62,.186,.683,.80,.867],
    [.855,.175,.713,.815,.81],[1.062,.097,.743,.863,.68],[1.181,.021,.846,.889,.55]
  ],true).material('gem',kartVarnish);
  const shadow=kartShell(m,'ink-underwing',kartInk,[
    [.335,.092,.503,.595,1.051],[.456,.123,.525,.626,1.07],[.63,.121,.638,.739,.939],
    [.843,.133,.659,.759,.865],[1.054,.073,.706,.811,.689],[1.182,.015,.824,.871,.553]
  ],true,6);
  const gilt=kartShell(m,'wing-leading-edge',kartGold,[
    [.362,.045,.581,.658,1.137],[.503,.045,.635,.708,1.144],[.65,.039,.71,.761,1.032],
    [.855,.041,.736,.782,.976],[1.066,.028,.789,.839,.764],[1.18,.014,.859,.887,.57]
  ],true,4);
  const feather=kartShell(m,'forked-flight-feather',kartSilk,[
    [.565,.122,.703,.768,.818],[.742,.099,.692,.762,.671],[.965,.017,.744,.786,.432]
  ],true,6);
  m.mirror('x',wing,shadow,gilt,feather);
  const bumper=kartShell(m,'split-bamboo-chin',kartCane,[
    [0,.077,.281,.394,1.367],[.32,.077,.27,.389,1.327],[.542,.057,.293,.40,1.253],[.652,.037,.39,.444,1.19]
  ],true,6);
  m.mirror('x',bumper);
  for(const s of [-1,1])m.limb([s*.385,.33,1.297],[s*.458,.34,1.27],.083,kartCord,{sides:6}).name('chin-binding');
  kartShell(m,'arched-kite-case',0x914229,[
    [-1.262,.507,.52,.754],[-1.051,.578,.472,.851],[-.713,.46,.501,.927],[-.575,.35,.61,.83]
  ]);
  for(const x of [-.308,.308]){
    m.limb([x,.681,-1.27],[x,.857,-.643],.054,kartGold,{sides:6}).name('case-strap');
  }
  kartCab(m,.58,false);
},{floats:true,shade:.18,grain:kartGrain});

/** The ferry rides in a jade punt. Its ends rise clear of the axle, with
 * copper over the gunwales and a single low lantern under a curled prow. */
export const ferryModel=defineModel('kart-ferry',m=>{
  const teak=0x8c371e, copper=0xd8792c;
  kartShell(m,'punt-keel',kartInk,[
    [-1.28,.56,.294,.47],[-.803,.636,.198,.49],[.18,.585,.185,.5],[.91,.54,.223,.45],[1.328,.42,.361,.56]
  ]);
  kartShell(m,'planked-floor',teak,[
    [-1.237,.569,.385,.575],[-.64,.63,.331,.521],[.16,.595,.334,.507],[.528,.546,.374,.51]
  ]);
  const bulwark=kartShell(m,'jade-bulwark',kartJade,[
    [-1.30,.115,.487,.829,.525],[-.731,.165,.322,.765,.521],[-.484,.209,.282,.738,.62],
    [-.146,.242,.271,.72,.631],[.239,.17,.337,.749,.635],[.516,.105,.36,.774,.47],[1.199,.12,.44,.86,.444]
  ]).material('gem',kartVarnish);
  const gunwale=kartShell(m,'copper-gunwale',copper,[
    [-1.324,.054,.777,.874,.543],[-.695,.082,.694,.821,.55],[-.436,.084,.649,.789,.651],
    [.15,.082,.652,.79,.645],[.531,.082,.7,.815,.487],[.93,.084,.751,.874,.493],[1.342,.062,.82,.956,.45]
  ],false,6);
  const strake=kartShell(m,'raked-plank',teak,[
    [-.63,.089,.384,.479,.672],[-.425,.092,.312,.433,.738],[-.08,.112,.308,.43,.747],[.316,.071,.421,.494,.704]
  ],false,6);
  m.mirror('x',bulwark,gunwale,strake);
  for(const [z,rail] of [[-.39,.767],[-.154,.829],[.094,.789]] as const){
    const rib=m.loft([[0,.374,0,.028,.034],[.026,.487,-.026,.028,.035],
      [-.014,.596,-.06,.033,.034],[-.13,.729,-.107,.044,.05]],copper,{sides:4,steps:1})
      .at(rail,.5515,z-.062).name('copper-rib');
    m.mirror('x',rib);
  }
  kartShell(m,'river-bow',0x113a49,[
    [.377,.482,.431,.719],[.76,.544,.372,.768],[1.095,.579,.337,.839],
    [1.256,.597,.364,.882],[1.351,.497,.434,.92],[1.417,.334,.581,.952]
  ],false,10).material('gem',kartVarnish);
  kartShell(m,'foredeck',teak,[[.434,.249,.629,.748],[.713,.362,.64,.81],[1.192,.355,.744,.912],[1.374,.206,.821,.964]]);
  for(const sx of [-1,1]){
    m.limb([sx*.126,.748,.485],[sx*.144,.926,1.339],.021,kartGold,{sides:5}).name('wooden-deck-inlay');
  }
  m.prism(.122,.046,kartInk,10).turn(-12,0,0).at(0,.851,.911).name('compass-dish');
  m.extrude([[0,-.139],[.072,.016],[0,.148],[-.072,.016]],.029,kartGold)
    .turn(-102,0,0).at(0,.879,.904).name('gilt-compass');
  const brow=kartShell(m,'rising-thwart',kartJade,[
    [0,.124,.739,.931,1.335],[.437,.116,.664,.902,1.297],[.635,.116,.634,.929,1.254],
    [.782,.113,.677,.985,1.195],[.898,.058,.84,1.058,1.122]
  ],true).material('gem',kartVarnish);
  const shoe=kartShell(m,'bronze-waterline',copper,[
    [0,.046,.375,.484,1.352],[.30,.055,.345,.445,1.341],[.55,.052,.41,.523,1.301],
    [.692,.038,.534,.696,1.266],[.824,.028,.734,.805,1.252]
  ],true,6);
  const lip=kartShell(m,'gilded-crest',kartGold,[
    [0,.066,.893,.985,1.42],[.424,.061,.845,.932,1.342],[.686,.068,.884,.956,1.283],
    [.832,.054,.963,1.043,1.171],[.92,.031,1.012,1.087,1.114]
  ],true,6);
  m.mirror('x',brow,shoe,lip);
  const curl=m.extrude([[0,0],[.17,.066],[.218,.192],[.161,.283],[.045,.293],[-.052,.238],
    [-.022,.17],[.067,.217],[.124,.181],[.105,.12],[-.002,.096],[-.13,.145],[-.062,.033]],.108,kartGold)
    .turn(0,-31,-17).at(.818,.991,1.183).name('river-scroll');
  m.mirror('x',curl);
  // The bright lozenge is framed by the two carved ripples on the bow.
  const ripple=m.extrude([[0,0],[.17,.073],[.40,.062],[.61,.208],[.508,.047],[.34,-.022],[.141,-.03]],.047,kartSilk)
    .turn(0,17,0).at(.432,.708,1.382).name('wave-inlay');
  m.mirror('x',ripple);
  m.lathe([[0,-.102],[.157,-.091],[.188,-.02],[.167,.061],[.147,.098],[0,.098]],copper,8)
    .turn(90,0,0).at(0,.698,1.414).name('prow-lantern-frame');
  m.prism(.128,.052,0xffeca0,8).turn(90,0,0).at(0,.698,1.514).glow().name('lit-paper');
  for(const x of [-.048,.048]){
    m.limb([x,.577,1.546],[x,.821,1.546],.011,kartCord,{sides:4}).name('lantern-bar');
  }
  kartShell(m,'slatted-locker',teak,[
    [-1.267,.522,.454,.702],[-1.02,.565,.469,.781],[-.664,.564,.467,.746],[-.54,.425,.411,.625]
  ]);
  for(const s of [-1,1]){
    m.limb([s*.27,.61,-1.312],[s*.31,.754,-.67],.046,copper,{sides:6}).name('locker-rib');
    m.limb([s*.49,.517,-.788],[s*.59,.93,-1.18],.056,kartInk,{sides:6}).name('sternpost');
    m.limb([s*.58,.88,-1.14],[s*.60,.961,-1.211],.076,kartGold,{sides:6}).name('mooring-cleat');
  }
  kartCab(m,.56,true);
},{floats:true,shade:.18,grain:kartGrain});

/** Rolled brass rims and swept wooden spokes. The tread corners lie on the
 * rolling circle, so a spun wheel never grows past the suspension radius. */
function kartWheel(m:ModelBuilder,r:number,half:number,ferry:boolean){
  const rim=r*.687, face=half*.92;
  const brass={metallic:.47,roughness:.415};
  m.lathe([
    [0,-face],[rim,-face],[r*.836,-half],[r*.958,-half*.786],[r,-half*.58],
    [r,half*.58],[r*.958,half*.786],[r*.836,half],[rim,face],[0,face]
  ],0x263442,16).turn(0,0,90).turn(11.25,0,0).name('rounded-tyre');
  for(let i=0;i<16;i++){
    const theta=(i+.5)*Math.PI/8;
    // The diagonal blocks are sunk up to the facets between the tread corners.
    const side=i%2?1:-1;
    const lug=m.box(half*.91,.016,r*.174,0x394958).name('tread');
    lug.turn(0,side*16,0).turn(theta*180/Math.PI,0,0)
      .at(half*.224*side,(r*.979-.005)*Math.cos(theta),(r*.979-.005)*Math.sin(theta));
  }
  const seat=m.lathe([[0,-.017],[rim,-.017],[rim*1.04,.005],[rim,.02],[rim*.85,.021],[rim*.803,.002],[0,.002]],
    0xf0ac51,16).turn(0,0,-90).at(face+.007,0,0).material('metal',brass).name('rolled-brass-rim');
  const inset=m.prism(rim*.824,.022,0x152331,16).turn(0,0,90).at(face+.017,0,0).name('recessed-hub');
  const count=ferry?6:5;
  for(let i=0;i<count;i++){
    const angle=i*2*Math.PI/count;
    const point=(rad:number,sweep:number,x:number):Vec3=>[face+x,rim*rad*Math.cos(angle+sweep),rim*rad*Math.sin(angle+sweep)];
    const spoke=m.hull([
      point(.192,-.36,.029),point(.192,.38,.029),point(.891,.30,.016),point(.883,.06,.016),
      point(.267,.1,.047),point(.714,.282,.046),point(.894,.227,.036)
    ],kartGold).material('metal',brass).name('swept-spoke');
    m.mirror('x',spoke);
  }
  const hub=m.taper(rim*.387,rim*.31,.031,ferry?kartJade:kartRed,10).turn(0,0,-90).at(face+.038,0,0).name('lacquer-hub');
  const nut=m.prism(rim*.162,.026,kartSilk,6).turn(0,0,-90).at(face+.061,0,0).name('axle-nut');
  m.mirror('x',seat,inset,hub,nut);
}

// Wing rotates the grounded steering slot about y=.32. Rear axles rotate
// about their local origins. Neither wheel bakes a directional shadow.
export const steerWheelModel=defineModel('kart-front-wheel',m=>{
  kartWheel(m,.32,.126,false);
  m.all().ground();
},{shade:0});

export function rearWheelModel(ferry:boolean){
  return defineModel(ferry?'kart-rear-wheel-ferry':'kart-rear-wheel-stave',
    m=>kartWheel(m,.365,.171,ferry),{floats:true,shade:0});
}

/** All three fittings sit on the same transverse socket at the back of the kite case. */
function kartCrossbar(m:ModelBuilder,paint:number){
  kartShell(m,'cambered-yoke',paint,[
    [-.93,.08,.106,.211],[-.78,.145,.041,.24],[-.38,.148,0,.18],[.38,.148,0,.18],[.78,.145,.041,.24],[.93,.08,.106,.211]
  ],true);
  for(const x of [-.76,.76]){
    m.prism(.139,.088,kartCord,8).scale(1,.99,1.27).turn(0,0,90).at(x,.131,0).name('bound-end');
    m.prism(.143,.023,kartGold,8).scale(1,1,1.27).turn(0,0,90).at(x,.131,0).name('thread');
  }
}

export const plainModel=defineModel('part-plain',m=>{
  kartCrossbar(m,0xe2ab62);
  for(const s of [-1,1]){
    for(const x of [.355,.438,.523]){
      m.limb([s*x,.055,-.142],[s*(x+.045),.17,-.086],.024,kartSilk,{sides:4}).name('woven-hoop');
    }
  }
  m.prism(.154,.378,kartInk,8).scale(1,1,1.235).turn(0,0,90).at(0,.131,0).name('indigo-clasp');
  m.extrude([[-.112,0],[0,.091],[.112,0],[0,-.091]],.039,kartGold).at(0,.132,-.17).name('woven-seal');
  m.all().ground();
},{grain:kartGrain});

export const finModel=defineModel('part-fin',m=>{
  kartCrossbar(m,kartInk);
  const fin=m.extrude([[0,0],[.276,.059],[.412,.311],[.383,.288],[.581,.746],[.255,.605],[.108,.433]],
    .068,kartRed).turn(0,20,0).at(.787,.49,0).name('lacquered-fin');
  const cut=m.extrude([[0,0],[.132,.171],[.299,.521],[.046,.328]],.077,kartGold)
    .turn(0,20,0).at(.766,.528,.007).name('fin-print');
  const rib=m.limb([.53,.142,.079],[1.066,.86,-.099],.036,kartCane,{sides:6,end:.018}).name('fin-rib');
  m.mirror('x',fin,cut,rib);
  m.all().ground();
},{grain:kartGrain});

export const braceModel=defineModel('part-brace',m=>{
  kartCrossbar(m,0x28605f);
  for(const s of [-1,1]){
    m.limb([s*.762,.155,0],[s*.869,.612,0],.074,kartCord,{sides:6}).name('spring-post');
    m.prism(.088,.074,kartGold,8).at(s*.867,.632,0).name('end-cap');
    kartCaneRail(m,[-s*.795,.129,s*.047],[s*.866,.598,s*.047],.054,'crossed-split-cane');
  }
  m.prism(.099,.236,kartRed,8).turn(90,0,0).at(0,.351,0).name('cross-knot');
  m.prism(.053,.043,kartGold,6).turn(90,0,0).at(0,.351,-.126).name('centre-pin');
  m.all().ground();
},{grain:kartGrain});

/** The cut of the silken apron follows the driver's own woodblock. Its two
 * brows rise over the rear tyres before dipping back to meet the kite case. */
export function personalLivery(id:string){
  const dye=paperCuts[id]??paperCuts.sui!;
  return defineModel('livery-'+id,m=>{
    kartShell(m,'woven-transom',dye.ink,[
      [-.722,.074,.105,.35],[-.466,.121,.032,.32],[0,.146,0,.315],[.466,.121,.032,.32],[.722,.074,.105,.35]
    ],true);
    const stripe=kartShell(m,'silk-stripe',dye.paper,[
      [0,.035,.048,.245,-.129],[.29,.036,.081,.241,-.119],[.543,.038,.11,.26,-.097],[.697,.024,.208,.313,-.065]
    ],true,6);
    const brow=kartShell(m,'wheel-arch',dye.shadow,[
      [-.167,.043,.116,.21,.81],[-.078,.151,.221,.355,.866],[.089,.187,.331,.451,.88],
      [.281,.164,.37,.484,.887],[.485,.1,.315,.432,.817],[.622,.05,.273,.361,.708]
    ]).material('gem',kartVarnish);
    const band=kartShell(m,'braided-edging',dye.silk,[
      [-.113,.023,.219,.275,.869],[.095,.041,.421,.474,.88],[.281,.04,.447,.506,.887],
      [.462,.024,.42,.459,.824],[.577,.012,.366,.393,.755]
    ],false,6);
    const hinge=m.limb([.548,.21,0],[.798,.375,-.006],.071,dye.ink,{sides:6,end:.038}).name('mudguard-stay');
    const light=m.extrude([[-.128,-.065],[.054,-.021],[.13,.088],[-.069,.035]],.047,0xff7946)
      .turn(0,-9,0).at(.484,.17,-.145).glow().name('tail-light');
    m.mirror('x',stripe,brow,band,hinge,light);
    m.extrude(dye.stamp,.024,dye.silk).scale(.48,.34,1).at(0,.146,-.172).name('maker-mark');
  });
}

/** The pilot alone carries this paired ivory fletching and lozenge. */
export const wheelTally=defineModel('wheel-tally',m=>{
  const panel=m.extrude([[0,.031],[.223,.109],[.603,.081],[.775,.056],[1,.436],[.651,.381],[.423,.326],[.18,.337],[0,.422]],
    .091,0x142f42).at(.5,.2265,0).name('indigo-wing');
  const line=m.extrude([[0,.012],[.218,.068],[.593,.042],[.756,.012],[.808,.096],[.58,.073],[.218,.107]],
    .025,kartGold).at(.404,.087,-.054).name('gilded-hem');
  const tip=m.extrude([[0,0],[.143,.035],[.235,.205],[.074,.141]],.035,kartSilk)
    .at(.778,.245,-.054).glow().name('outer-feather');
  const leaf=m.extrude([[0,.05],[.118,.16],[.305,.208],[.181,.082],[.263,0],[.117,.007]],.035,0xffefc3)
    .at(.312,.211,-.054).glow().name('inner-feather');
  const quill=m.extrude([[0,.041],[.095,.137],[.235,.168],[.104,.008]],.035,0xffefc3)
    .at(.554,.216,-.054).glow().name('middle-feather');
  const stay=m.limb([.494,.254,.025],[.471,.162,.343],.053,kartCane,{sides:6}).name('rear-stay');
  m.mirror('x',panel,line,tip,leaf,quill,stay);
  m.extrude([[-.214,0],[0,.25],[.214,0],[0,-.217]],.057,kartGold).at(0,.2335,-.065).name('gilt-diamond');
  m.extrude([[-.151,0],[0,.174],[.151,0],[0,-.158]],.026,kartRed).at(0,.228,-.102).name('vermilion-inlay');
  m.prism(.071,.043,kartSilk,8).turn(-90,0,0).at(0,.227,-.124).glow().name('sun-pearl');
  m.all().turn(11,0,0).ground();
},{shade:.08});

/** Fold each half about the central spar, keeping the woven edge and both
 * impressions of the maker's block on the same plane as their silk. */
function kartFold(m:ModelBuilder,id:string,pilot:boolean){
  const cut=paperCuts[id]??paperCuts.sui!;
  const width=cut.width*.965,height=cut.height*.944,root=.078,angle=29;
  const sin=Math.sin(angle*Math.PI/180),cos=Math.cos(angle*Math.PI/180);
  const hub=root+height*.42;
  const [ox,oy]=cut.outline.reduce((far,p)=>p[0]>far[0]?p:far);
  // The tails of the kite: in the game a moving band takes their place at the same knot (src/streamers.ts).
  const tails:{name:string;knot:ModelPiece;ribbon:ModelPiece[]}[]=[];
  m.prism(.119,.374,kartCord,8).scale(1,1,.84).turn(0,0,90).at(0,.111,0).name('folding-hinge');
  m.limb([0,.094,0],[0,root+height*cut.outline[cut.outline.length-1]![1]+.025,0],.046,kartGold,
    {end:.024,sides:6}).name('bamboo-spine');
  for(const side of [-1,1]){
    const facing=pilot&&side<0;
    function panel(name:string,shape:[number,number][],color:number,thickness:number,z:number){
      const outline:[number,number][]=shape.map(([x,y])=>[side*x*width,root+y*height]);
      const xs=outline.map(([x])=>x),ys=outline.map(([,y])=>y);
      const x=(Math.min(...xs)+Math.max(...xs))*.5;
      const y=(Math.min(...ys)+Math.max(...ys))*.5;
      return m.extrude(outline,thickness,color).turn(0,side*angle,0)
        .at(x*cos+side*sin*z,y,z*cos-Math.abs(x)*sin).name(name);
    }
    panel('ink-hem',cut.outline.map(([x,y])=>[x*1.065,.5+(y-.5)*1.055]),kartInk,.027,0);
    panel('gold-border',cut.outline,cut.silk,.039,0);
    const inset:[number,number][]=cut.outline.map(([x,y])=>[x*.909,.47+(y-.47)*.876]);
    panel('turned-silk',inset,facing?kartSilk:side<0?cut.shadow:cut.paper,.051,0);
    panel('reverse-block',cut.stamp,facing?cut.ink:cut.silk,.023,-.031);
    panel('front-block',cut.stamp,facing?cut.ink:cut.silk,.023,.031);
    // A double-sided, kite-shaped cut just above the heel of the fold.
    panel('heel-print',[[.084,.162],[.242,.318],[.078,.373],[.12,.312]],facing?cut.paper:cut.silk,.062,0);
    const x=width*ox*cos,y=root+height*oy,z=-width*ox*sin;
    for(const face of [-1,1]){
      m.limb([0,hub,face*.034],[side*x,y,z+face*.034],.031,kartGold,{sides:5,end:.015}).name('folding-rib');
    }
    const knotX=x*.77,knotY=hub+(y-hub)*.77,knotZ=z*.77;
    const knot=m.limb([side*knotX,knotY-.042,knotZ],[side*knotX,knotY+.042,knotZ],.052,cut.ink,{sides:6}).name('tail-knot');
    const lift=Math.max(knotY+.134,.763);
    const rising=kartShell(m,'rising-ribbon',cut.silk,[
      [-.545,.067,lift-.108,lift-.048,side*(knotX+.157)],
      [-.445,.08,knotY+.026,knotY+.089,side*(knotX+.122)],
      [-.34,.071,knotY-.039,knotY+.018,side*(knotX+.082)],
      [knotZ,.041,knotY-.031,knotY+.02,side*knotX]
    ],false,6);
    const tip=kartShell(m,'dyed-ribbon-tip',cut.paper,[
      [-.788,.012,lift+.082,lift+.103,side*(knotX+.222)],
      [-.671,.075,lift+.014,lift+.068,side*(knotX+.128)],
      [-.607,.074,lift-.065,lift-.002,side*(knotX+.146)],
      [-.527,.072,lift-.122,lift-.048,side*(knotX+.155)]
    ],false,6);
    tails.push({name:side<0?'tail-left':'tail-right',knot,ribbon:[rising,tip]});
  }
  m.prism(.067,.127,kartCord,8).turn(90,0,0).at(0,hub,0).name('hinge-pin');
  m.prism(.043,.148,kartSilk,8).turn(90,0,0).at(0,hub,0).name('ivory-button');
  m.all().ground();
  for(const {name,knot,ribbon} of tails)
    for(const part of ribbon.flatMap(piece=>piece.partsOf()))part.swivel={name,at:knot.middle};
}

export const foldedModel=defineModel('kite-folded',m=>kartFold(m,'sui',false));

export function foldedSail(id:string,pilot:boolean){
  return defineModel('kite-folded-'+id+(pilot?'-pilot':''),m=>kartFold(m,id,pilot),{grain:silkGrain});
}
