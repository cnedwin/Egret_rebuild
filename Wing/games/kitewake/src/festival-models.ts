import { defineModel, type ModelGrain } from './kit/model3d.ts';

/** The weave of the silk on a kite. It lies on the cloth, so it dips and banks with the sail. */
export const silkGrain:ModelGrain={surface:'cloth',scale:34,strength:.3,bump:.35};

type Point = [number,number];
type PaperCut = {
  paper:number; shadow:number; silk:number; ink:number;
  /** The dyed silk of the bands that stream from the kart: strong enough to follow at speed. */
  band:number;
  outline:Point[]; stamp:Point[]; width:number; height:number;
};
// Coordinates describe one half of a sheet, from the lower binding to the crown.
// The same woodblock is printed on the compact folded sheet and the deployed wing.
export const paperCuts:Record<string,PaperCut>={
  sui:{paper:0xe44435,shadow:0xb32d37,silk:0xffc25d,ink:0x973946,band:0xe8391f,width:.64,height:1.08,
    outline:[[0,0],[1,.58],[0,1]],stamp:[[.10,.46],[.44,.58],[.19,.75],[.30,.59]]},
  yan:{paper:0x326368,shadow:0x213e47,silk:0xeac384,ink:0x344261,band:0x2487b8,width:.65,height:.96,
    outline:[[0,0],[.82,.29],[1,.83],[.67,.98],[0,.92]],stamp:[[.15,.34],[.67,.47],[.67,.77],[.54,.76],[.54,.55],[.15,.45]]},
  lin:{paper:0x538578,shadow:0x285854,silk:0xf6d668,ink:0x315b48,band:0x1fa083,width:.63,height:1.13,
    outline:[[0,0],[.64,.31],[1,.94],[.4,.76],[0,1]],stamp:[[.12,.31],[.46,.49],[.69,.74],[.37,.61]]},
  tong:{paper:0xec873b,shadow:0xad5034,silk:0xffe1a0,ink:0x78462e,band:0xf07a1c,width:.78,height:.88,
    outline:[[0,0],[.92,.40],[1,.72],[.77,.94],[.42,.87],[0,1]],stamp:[[.17,.24],[.65,.70],[.78,.66],[.49,.45]]},
  xiu:{paper:0x98503f,shadow:0x573d36,silk:0xffcf9c,ink:0x49342e,band:0xcf2350,width:.78,height:.97,
    outline:[[0,0],[.57,.24],[.8,.13],[.74,.50],[1,.80],[.69,1],[0,.70]],stamp:[[.22,.58],[.44,.74],[.75,.76],[.57,.55],[.38,.49]]},
  ge:{paper:0xd18868,shadow:0x995339,silk:0xffebcd,ink:0x724934,band:0xf0506c,width:.71,height:1.03,
    outline:[[0,0],[.54,.36],[.94,.10],[.78,.62],[1,.91],[.43,.79],[0,1]],stamp:[[.11,.63],[.63,.52],[.73,.66],[.39,.65],[.19,.72]]},
  lu:{paper:0xb9543b,shadow:0x813c38,silk:0xffcd88,ink:0x563842,band:0xd8481f,width:.67,height:1.09,
    outline:[[0,0],[.68,.22],[.83,.49],[1,.68],[.76,.69],[.86,.91],[.40,.8],[0,1]],stamp:[[.12,.47],[.35,.67],[.50,.57],[.68,.69],[.47,.42],[.34,.52]]},
  cen:{paper:0x52827b,shadow:0x345b59,silk:0xd8a761,ink:0x28515a,band:0x2490a0,width:.76,height:.91,
    outline:[[0,0],[.47,.25],[.86,.36],[1,.63],[.72,.64],[.87,.84],[.53,.84],[0,1]],stamp:[[.12,.46],[.39,.62],[.58,.59],[.72,.65],[.56,.48],[.38,.50],[.13,.37]]}
};
export function openSail(id:string,pilot=false){
  const cut=paperCuts[id]??paperCuts.sui!;
  const wide=2.12*cut.width/.69;
  const tall=2.15*cut.height;
  const base=.34;
  return defineModel('kite-open-'+id+(pilot?'-pilot':''),m=>{
    const binding=m.box(.32,.14,.22,cut.ink,{bevel:.035}).ground().name('binding');
    m.taper(.092,.06,base+.1,0xcb965b,6).on(binding).sink(.14).name('bamboo-socket');
    function sheet(points:Point[],color:number,depth:number,z:number,name:string){
      const outline:Point[]=points.map(([x,y])=>[x*wide,base+y*tall]);
      const xs=outline.map(p=>p[0]),ys=outline.map(p=>p[1]);
      return m.extrude(outline,depth,color).at((Math.min(...xs)+Math.max(...xs))/2,
        (Math.min(...ys)+Math.max(...ys))/2,z).name(name);
    }
    // The dark selvedge shows the cut of each wing even against a bright sky or a neighbouring kart.
    for(let i=1;i<cut.outline.length;i++){
      const [ax,ay]=cut.outline[i-1], [bx,by]=cut.outline[i];
      const hem=m.limb([ax*wide,base+ay*tall,0],[bx*wide,base+by*tall,0],
        .043,0x253e47,{sides:5}).name('bound-wing-edge');
      m.mirror('x',hem);
    }
    // Matte paper takes the changing light during launch. The gilt print and
    // pale underside binding stay legible in the darker lake reflection.
    sheet(cut.outline,cut.paper,.066,0,'right-dyed-paper');
    const left=sheet(cut.outline.map(([x,y])=>[-x,y]),pilot?0xffecc1:cut.shadow,.066,0,'left-folded-facing');
    if(pilot)left.glow();
    // The reverse is backed with a wide strip of unbleached paper, visible when the wing banks.
    // Along the water it separates the dyed tips, the central spine and their mirrored silhouettes.
    const lining:Point[]=cut.outline.map(([x,y])=>[x*.81,.48+(y-.48)*.84]);
    const light=sheet(lining,0xffdda0,.014,.039,'mulberry-paper-lining').glow();
    m.mirror('x',light);
    const print=sheet(cut.stamp,cut.ink,.021,.059,'reverse-block-print');
    m.mirror('x',print);
    if(pilot){
      // The pilot turns a corner of the pale lining over the top and stamps it
      // with the artisan's own block. One light panel identifies their sail in a warm-coloured pack.
      const fold:Point[]=cut.outline.map(([x,y])=>[x*.42,.48+(y-.48)*.91]);
      sheet(fold,0xffedba,.019,-.062,'turned-paper-facing').glow();
      sheet(cut.stamp.map(([x,y])=>[-x,y]),0x263f47,.024,-.084,'pilot-block').glow();
    }
    const mark=sheet(cut.stamp,cut.silk,.032,-.041,'woodblock-print');
    if(!pilot)m.mirror('x',mark);
    const shoulder=cut.outline.reduce((outer,p)=>p[0]>outer[0]?p:outer);
    const crown=base+tall*cut.outline[cut.outline.length-1]![1];
    for(const face of [-1,1]){
      const z=face*.056;
      const sprig:Point[]=[[.12,.51],[.23,.64],[.41,.71],[.33,.60]];
      const leaf=sheet(sprig,cut.silk,.025,(face>0 ? .053 : face*.043),"silk-leaf-print");
      m.mirror("x",leaf);
      m.limb([0,base,z],[0,crown,z],.043,0xffdd94,{end:.022,sides:5}).name('split-bamboo-spine');
      const spar=m.limb([0,base+tall*.43,z],[wide*shoulder[0],base+tall*shoulder[1],z],
        .044,0xffdc90,{end:.018,sides:5}).name('arched-bamboo-spar');
      m.mirror('x',spar);
      m.box(.15,.12,.051,0x394247,{bevel:.015})
        .at(0,base+tall*.43,face*.080).name('cross-lashing');
    }
    type TailSection=[number,number,number,number];
    function ribbon(a:TailSection,b:TailSection,color:number,name:string){
      const corners:[number,number,number][]=[];
      for(const [x,y,z,w] of [a,b])for(const side of [-1,1])for(const face of [-1,1])
        corners.push([x+side*w,y+face*.012,z]);
      const strip=m.hull(corners,color).name(name);
      m.mirror('x',strip);
    }
    // The pale reverse-side binding makes the wing tips readable in the lake mirror.
    const hem=m.limb([0,base+.06,.035],[wide*shoulder[0],base+tall*shoulder[1],.035],
      .049,cut.silk,{end:.031,sides:4}).glow().name('silk-faced-rib');
    m.mirror('x',hem);
    const root:TailSection=[wide*.30,base+tall*.28,-.026,.09];
    const fold:TailSection=[wide*.45,base+tall*.14,-.39,.13];
    const tip:TailSection=[wide*.41,base-.09,-.87,.10];
    ribbon(root,fold,cut.silk,'ribbon-tie');
    ribbon(fold,tip,cut.paper,'trailing-silk');
    ribbon(tip,[wide*.60,base-.21,-1.22,.018],cut.silk,'silk-tail-tip');
    // The spread sail supports the kart almost horizontally. Its reverse and silken
    // hems remain broad in the planar water view, including on the last turn into the pier.
    // The bent bow pulls each tip away from the keel. Bend the paper, print and
    // bamboo together so their shared seam stays closed on either face.
    for(const part of m.partsOf()){
      const vertices=part.points;
      for(let i=0;i<vertices.length;i+=3)vertices[i+2]+=Math.abs(vertices[i])*.42;
    }
    m.all().turn(81,0,0).ground(.72);
    // In the game a moving band of silk takes the place of each tail (src/streamers.ts). It is tied to the wing tip.
    const tails=new Set(['ribbon-tie','trailing-silk','silk-tail-tip']);
    const tips=new Map<number,[number,number,number]>();
    for(const {name,points} of m.partsOf())if(name==='silk-faced-rib')for(let i=0;i<points.length;i+=3){
      const side=Math.sign(points[i]!);
      if(Math.abs(points[i]!)>Math.abs(tips.get(side)?.[0]??0))tips.set(side,[points[i]!,points[i+1]!,points[i+2]!]);
    }
    for(const part of m.partsOf())if(tails.has(part.name)){
      const side=Math.sign(part.points[0]!);
      part.swivel={name:side<0?'tail-left':'tail-right',at:tips.get(side)!};
    }
    const [x,y,z]=binding.middle;
    const line=m.limb([.25,.01,-.12],[x+.085,y,z],.027,0xffdf93,{end:.021,sides:5}).name('bridle-cord');
    m.mirror('x',line);
  },{grain:silkGrain});
}
/** Sunset passes through the thin paper of a flying kite: the colours of its lit and its shaded half. */
export const backlit:Record<string,[number,number]>={
  sui:[0xff874c,0xc83239],yan:[0x69b9ad,0x285e6a],lin:[0xd9ba55,0x667741],tong:[0xffbc50,0xc75a27],
  xiu:[0xe97d61,0x923d49],ge:[0xf2ad87,0xbb5a50],lu:[0xf09255,0xa14a39],cen:[0x81bb9d,0x367c7c]
};
/** The same printed silk, stretched upright by a single flying line after the race. */
export function releasedKite(id:string){
  const cut=paperCuts[id]??paperCuts.sui!;
  return defineModel('festival-sail-'+id,m=>{
    const width=1.56*cut.width/.69,height=2.18*cut.height;
    // Bake the lit and shaded folds into its two faces.
    const [warm,dyed]=backlit[id]??backlit.sui;
    function panel(points:Point[],ink:number,z:number,name:string,depth=.065){
      const xs=points.map(p=>p[0]),ys=points.map(p=>p[1]);
      return m.extrude(points,depth,ink).at((Math.max(...xs)+Math.min(...xs))/2,
        (Math.max(...ys)+Math.min(...ys))/2,z).glow().name(name);
    }
    const wing:Point[]=cut.outline.map(([x,y])=>[width*x,height*(y-.48)]);
    const mirrored=(points:Point[]):Point[]=>points.map(([x,y])=>[-x,y]);
    panel(wing,warm,0,'sunlit-silk');
    panel(mirrored(wing),dyed,0,'dyed-silk');
    const shoulder=wing.reduce((outer,p)=>p[0]>outer[0]?p:outer);
    const crown=wing[wing.length-1]![1],foot=wing[0]![1],joint=height*.045;
    const print:Point[]=cut.stamp.map(([x,y])=>[width*x,height*(y-.48)]);
    const stamp=panel(print,cut.silk,-.044,'woodblock-mark',.032);m.mirror('x',stamp);
    // These widths give even the farthest bamboo bow a full pixel against the lit silk.
    const rib=m.limb([0,joint,-.063],[shoulder[0],shoulder[1],-.063],.076,0x613d35,
      {end:.060,sides:5}).glow().name('bound-bow');m.mirror('x',rib);
    const bamboo=m.limb([0,joint,-.128],[shoulder[0],shoulder[1],-.116],.054,0xffdb8a,
      {end:.046,sides:5}).glow().name('bamboo-crossbar');m.mirror('x',bamboo);
    m.limb([0,foot,-.07],[0,crown,-.07],.083,0x663f34,{end:.063,sides:5}).glow().name('bamboo-keel');
    m.limb([0,foot,-.13],[0,crown,-.13],.051,0xffe4a1,{end:.044,sides:5}).glow().name('split-keel');
    m.box(.20,.13,.12,0x69433e,{bevel:.023}).at(0,joint,-.14).glow().name('knotted-crossing');
    // The lower line and the two forked tails hang in the plane of the sail, visible from the finish bank.
    panel([[-.09,foot+.11],[.12,foot+.12],[.25,foot-.32],[.12,foot-.69],[-.02,foot-.58],[.06,foot-.30]],
      cut.silk,-.014,'tail-binding');
    panel([[.12,foot-.51],[.24,foot-.44],[.36,foot-.82],[.12,foot-1.19],[-.12,foot-1.09],[.12,foot-.78]],
      cut.paper,-.018,'long-forked-tail');
    panel([[.10,foot-.61],[.17,foot-.65],[.04,foot-.97],[-.37,foot-1.15],[-.21,foot-.88]],
      warm,-.030,'windward-tail');
    // In the game one long band with paper bows takes the place of these three (src/streamers.ts).
    const tails=new Set(['tail-binding','long-forked-tail','windward-tail']);
    for(const part of m.partsOf())if(tails.has(part.name))part.swivel={name:'tail',at:[0,foot+.05,-.05]};
  },{floats:true,shade:0});
}
export function barrierModel(kind:string){
  return defineModel('obstacle-'+kind,m=>{
    const reed=0xd4944c, newCut=0xffcc70, cord=0x713a31, red=0xe8472c, cream=0xffeaac;
    if(kind==='basket'){
      // Turn back down the inside of the rim so the camera sees an empty basket.
      m.lathe([[0,0],[.411,0],[.591,.214],[.675,.52],[.605,.52],[.52,.23],[.381,.072],[0,.072]],
        0xb76d37,12).scale(1,1,.524).ground().name('open-reed-basket');
      for(let i=0;i<12;i++){
        const a=(i+.5)*Math.PI/6,x=Math.cos(a),z=Math.sin(a)*.53;
        m.limb([.415*x,.028,.415*z],[.681*x,.50,.681*z],.023,newCut,{sides:4}).name('willow-rib');
      }
      for(const [y,r] of [[.12,.534],[.27,.624],[.367,.661],[.479,.697]]){
        const join=(i:number):[number,number,number]=>{
          const a=(i+.5)*Math.PI/6;
          return [Math.cos(a)*r,y,Math.sin(a)*r*.52];
        };
        for(let i=0;i<12;i++)m.limb(join(i),join(i+1),.034,y===.367?red:newCut,
          {sides:4}).name('woven-band');
      }
      for(const s of [-1,1]){
        m.extrude([[-.183,0],[-.155,.116],[-.087,.175],[.087,.175],[.155,.116],[.183,0],
          [.123,0],[.079,.114],[-.079,.114],[-.123,0]],.051,cord)
          .turn(0,90,0).at(.576*s,.573,0).name('braided-loop');
      }
      return;
    }
    for(const side of [-1,1]){
      const x=.843*side;
      m.extrude([[-.341,0],[.341,0],[.23,.132],[.07,.213],[-.098,.213],[-.234,.116]],.147,cord)
        .turn(0,90,0).at(x,.1065,0).name('splinter-foot');
      m.taper(.086,.066,1.054,reed,7).ground(.04).move(x,0,0).name('split-post');
      for(const y of [.247,.918]){
        m.prism(.10,.118,red,6).at(x,y,0).name('dyed-binding');
        for(const face of [-1,1])
          m.limb([x-.065,y+.068,.102*face],[x+.065,y-.068,.102*face],.022,cord,{sides:4}).name('diagonal-tie');
      }
    }
    for(const y of [.247,.918]){
      m.prism(.074,2.14,reed,8).turn(0,0,90).at(0,y,.053).name('hollow-cane');
      for(const side of [-1,1])
        m.prism(.082,.063,newCut,8).turn(0,0,90).at(.973*side,y,.053).name('bamboo-node');
    }
    if(kind==='rack'){
      const cloth=m.extrude([[-.72,.35],[.72,.35],[.7,-.302],[.422,-.38],[.12,-.313],
        [.025,-.17],[-.069,-.386],[-.367,-.36],[-.68,-.286]],.067,red).at(0,.58,0).name('tearaway-silk');
      m.box(1.42,.045,.087,newCut).at(0,.786,0).name('woven-stripe');
      m.extrude([[0,.185],[.223,0],[.052,.043],[0,-.185],[-.052,.043],[-.223,0]],.086,cream)
        .at(0,cloth.middle[1]-.026,0).name('kite-print');
      for(const s of [-1,1])
        m.box(.122,.252,.081,cord).turn(0,0,s*28).at(s*.54,.55,0).name('maker-mark');
    }else{
      for(let i=-1;i<=1;i++){
        const x=i*.543;
        for(const dir of [-1,1])
          m.limb([x-.272*dir,.227,dir*.068],[x+.272*dir,.949,dir*.068],.031,cord,{sides:5}).name('hemp-cross');
        m.box(.127,.127,.215,red).turn(0,0,45).at(x,.585,0).name('break-knot');
      }
      for(const x of [-.54,0,.54])m.taper(.054,.04,.893,newCut,5).turn(0,0,8*x).at(x,.59,0).name('picket');
    }
  });
}

export const forkFlag=defineModel('fork-reed',m=>{
  m.taper(.062,.039,2,0xa8572c,7).ground().name('reed-staff');
  m.lathe([[.078,0],[.074,.067],[0,.172]],0xffc459,7).at(0,1.964,0).name('spear-leaf');
  m.extrude([[0,0],[.418,-.034],[.872,.063],[.598,.289],[.919,.565],[.412,.487],[0,.534]],.052,0xf7b12c)
    .at(.451,1.643,0).name('reed-swallowtail');
  m.extrude([[-.191,.19],[.082,.142],[.227,0],[.082,-.146],[-.191,-.187],[.005,0]],.066,0xc53e29)
    .at(.344,1.613,0).name('fork-chevron');
  for(const y of [1.386,1.871])m.prism(.071,.081,0xd73b29,6).at(0,y,0).name('red-knot');
});
export function prizeTail(id:string,color:number){
  return defineModel('ribbon-tail-'+id,m=>{
    const clasp=m.box(.23,.11,.16,0xf4ba63).ground().name('clasp');
    const band=m.box(.21,.045,.72,color).beside(clasp,'back').sink(.07).name('reward-ribbon');
    const edge=m.box(.023,.015,.65,0xffe6ad).on(band,{x:.083}).sink(.007).name('selvedge');m.mirror('x',edge);
    // In the game a moving band takes the place of the still ribbon behind the clasp (src/streamers.ts).
    for(const part of m.partsOf())if(part.name=='clasp')part.swivel={name:'prize',at:[0,.055,-.07]};
  });
}

/** Five curved seed stalks and folded jade blades share a root at the waterline. */
export const reedClump=defineModel('reeds-bank',m=>{
  for(let i=0;i<5;i++){
    const a=i*2.4,u=Math.cos(a),v=Math.sin(a),h=[1.08,1.31,1.00,1.22,.91][i]!;
    const x=u*.338,z=v*.30;
    m.loft([[x*.13,0,z*.13,.032,.027],[x*.39,h*.58,z*.39,.021,.019],[x,h,z,.019,.017]],
      0x41604f,{sides:4,steps:1}).ground().move(x*.565,0,z*.565).name('green-stalk');
    m.limb([x*.97,h-.027,z*.97],[x*1.31,h+.22,z*1.31],.039,0xc87d39,{end:.067,sides:6}).name('reed-spike');
    m.limb([x*1.19,h+.128,z*1.19],[x*1.46,h+.31,z*1.46],.075,0xfbd579,{end:.008,sides:6}).name('seed-fluff');
    for(const s of [-1,1]){
      const dx=.47*u+.39*v*s,dz=.41*v-.35*u*s;
      m.hull([[x*.21,.095,z*.21],[dx*.54,h*.66,dz*.54],[dx*.33,h*.40,dz*.33],
        [dx*.42+v*.072,h*.52,dz*.42-u*.072],[dx*.42-v*.072,h*.52,dz*.42+u*.072],[dx,h*.76,dz]],
        s>0?0x68905a:0x2e7063).name('folded-blade');
    }
  }
});
