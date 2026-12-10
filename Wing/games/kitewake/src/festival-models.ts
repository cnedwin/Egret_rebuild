import { defineModel } from './kit/model3d.ts';

type Point = [number,number];
type PaperCut = {
  paper:number; shadow:number; silk:number; ink:number;
  outline:Point[]; stamp:Point[]; width:number; height:number;
};
// Coordinates describe one half of a sheet, from the lower binding to the crown.
// The same woodblock is printed on the compact folded sheet and the deployed wing.
const paperCuts:Record<string,PaperCut>={
  sui:{paper:0xe44435,shadow:0xb32d37,silk:0xffc25d,ink:0x973946,width:.64,height:1.08,
    outline:[[0,0],[1,.58],[0,1]],stamp:[[.10,.46],[.44,.58],[.19,.75],[.30,.59]]},
  yan:{paper:0x326368,shadow:0x213e47,silk:0xeac384,ink:0x344261,width:.65,height:.96,
    outline:[[0,0],[.82,.29],[1,.83],[.67,.98],[0,.92]],stamp:[[.15,.34],[.67,.47],[.67,.77],[.54,.76],[.54,.55],[.15,.45]]},
  lin:{paper:0x538578,shadow:0x285854,silk:0xf6d668,ink:0x315b48,width:.63,height:1.13,
    outline:[[0,0],[.64,.31],[1,.94],[.4,.76],[0,1]],stamp:[[.12,.31],[.46,.49],[.69,.74],[.37,.61]]},
  tong:{paper:0xec873b,shadow:0xad5034,silk:0xffe1a0,ink:0x78462e,width:.78,height:.88,
    outline:[[0,0],[.92,.40],[1,.72],[.77,.94],[.42,.87],[0,1]],stamp:[[.17,.24],[.65,.70],[.78,.66],[.49,.45]]},
  xiu:{paper:0x98503f,shadow:0x573d36,silk:0xffcf9c,ink:0x49342e,width:.78,height:.97,
    outline:[[0,0],[.57,.24],[.8,.13],[.74,.50],[1,.80],[.69,1],[0,.70]],stamp:[[.22,.58],[.44,.74],[.75,.76],[.57,.55],[.38,.49]]},
  ge:{paper:0xd18868,shadow:0x995339,silk:0xffebcd,ink:0x724934,width:.71,height:1.03,
    outline:[[0,0],[.54,.36],[.94,.10],[.78,.62],[1,.91],[.43,.79],[0,1]],stamp:[[.11,.63],[.63,.52],[.73,.66],[.39,.65],[.19,.72]]},
  lu:{paper:0xb9543b,shadow:0x813c38,silk:0xffcd88,ink:0x563842,width:.67,height:1.09,
    outline:[[0,0],[.68,.22],[.83,.49],[1,.68],[.76,.69],[.86,.91],[.40,.8],[0,1]],stamp:[[.12,.47],[.35,.67],[.50,.57],[.68,.69],[.47,.42],[.34,.52]]},
  cen:{paper:0x52827b,shadow:0x345b59,silk:0xd8a761,ink:0x28515a,width:.76,height:.91,
    outline:[[0,0],[.47,.25],[.86,.36],[1,.63],[.72,.64],[.87,.84],[.53,.84],[0,1]],stamp:[[.12,.46],[.39,.62],[.58,.59],[.72,.65],[.56,.48],[.38,.50],[.13,.37]]}
};
export function personalLivery(id:string){
  const dye=paperCuts[id]??paperCuts.sui!;
  return defineModel('livery-'+id,m=>{
    const apron=m.box(1.52,.32,.14,dye.ink,{bevel:.046}).ground().name('woven-apron');
    const cloth=m.box(1.42,.22,.068,dye.paper,{bevel:.022}).beside(apron,'back').sink(.030).name('dyed-weft');
    const cap=m.box(.33,.24,.85,dye.paper,{bevel:.075}).beside(apron,'right',{z:.31}).sink(.16).name('mudguard');m.mirror('x',cap);
    const piping=m.box(.095,.040,.66,dye.silk,{bevel:.014}).on(cap).sink(.020).name('mudguard-selvedge');m.mirror('x',piping);
    for(const x of [-.48,-.26,.26,.48]){
      m.box(.066,.20,.035,dye.silk).turn(0,0,x>0?-32:32).beside(cloth,'back',{x}).sink(.014).name('woven-diagonal');
    }
  });
}
export const wheelTally=defineModel('wheel-tally',m=>{
  const axle=m.extrude([[-1,.54],[1,.54],[.94,.08],[.77,.17],[.61,0],[.54,.16],
    [-.54,.16],[-.61,0],[-.77,.17],[-.94,.08]],.12,0x102935).ground().name('indigo-axle-standard');
  for(const x of [-.60,-.31]){
    const feather=m.extrude([[-.21,.148],[-.022,.148],[.213,0],[-.022,-.148],[-.21,-.148],[.017,0]],
      .035,0xffecac).beside(axle,'back',{x,y:.038}).sink(.011).glow().name('ivory-feather');
    m.mirror('x',feather);
  }
  const end=m.extrude([[-.08,.12],[.09,.12],[.055,-.09],[0,-.04],[-.055,-.10]],.032,0xffedbc)
    .beside(axle,'back',{x:.825,y:-.035}).sink(.012).glow().name('pale-outer-tally');
  m.mirror('x',end);
  m.extrude([[-.105,0],[0,.11],[.105,0],[0,-.11]],.047,0xf2ae55)
    .beside(axle,'back',{y:.029}).sink(.023).name('amber-kite-seal');
  m.box(1.89,.055,.10,0x456377).on(axle).sink(.028).name('woven-top-edge');
  m.all().turn(30,0,0).ground();
});
export function personalKite(id:string,opened=false,pilot=false){
  const cut=paperCuts[id]??paperCuts.sui!;
  const wide=opened ? 2.12*cut.width/.69 : cut.width*1.05;
  const tall=opened ? 2.15*cut.height : cut.height;
  const base=opened?.34:.085;
  return defineModel((opened?'kite-open-':'kite-folded-')+id+(pilot?'-pilot':''),m=>{
    const binding=m.box(opened?.32:.45,.14,.22,cut.ink,{bevel:.035}).ground().name('binding');
    if(opened)m.taper(.092,.06,base+.1,0xcb965b,6).on(binding).sink(.14).name('bamboo-socket');
    function sheet(points:Point[],color:number,depth:number,z:number,name:string){
      const outline:Point[]=points.map(([x,y])=>[x*wide,base+y*tall]);
      const xs=outline.map(p=>p[0]),ys=outline.map(p=>p[1]);
      return m.extrude(outline,depth,color).at((Math.min(...xs)+Math.max(...xs))/2,
        (Math.min(...ys)+Math.max(...ys))/2,z).name(name);
    }
    // The dark selvedge shows the cut of each wing even against a bright sky or a neighbouring kart.
    if(opened){
      for(let i=1;i<cut.outline.length;i++){
        const [ax,ay]=cut.outline[i-1], [bx,by]=cut.outline[i];
        const hem=m.limb([ax*wide,base+ay*tall,0],[bx*wide,base+by*tall,0],
          .043,0x253e47,{sides:5}).name('bound-wing-edge');
        m.mirror('x',hem);
      }
    }else{
      const edged:Point[]=cut.outline.map(([x,y])=>[x*1.065,.5+(y-.5)*1.06]);
      const border=sheet(edged,0x283941,.052,0,'indigo-selvedge');m.mirror('x',border);
    }
    // Matte paper takes the changing light during launch. The gilt print and
    // pale underside binding stay legible in the darker lake reflection.
    sheet(cut.outline,cut.paper,.066,0,'right-dyed-paper');
    const left=sheet(cut.outline.map(([x,y])=>[-x,y]),pilot?0xffecc1:cut.shadow,.066,0,'left-folded-facing');
    if(pilot)left.glow();
    if(opened){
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
    }
    if(pilot && !opened){
      // Keep the same light paper and dark stamp when the player's kite folds.
      sheet(cut.stamp.map(([x,y])=>[-x,y]),0x244654,.032,-.041,'folded-pilot-block').glow();
    }
    const mark=sheet(cut.stamp,cut.silk,.032,-.041,'woodblock-print');
    if(!pilot)m.mirror('x',mark);
    const shoulder=cut.outline.reduce((outer,p)=>p[0]>outer[0]?p:outer);
    const crown=base+tall*cut.outline[cut.outline.length-1]![1];
    for(const face of [-1,1]){
      const z=face*.056;
      const sprig:Point[]=[[.12,.51],[.23,.64],[.41,.71],[.33,.60]];
      const leaf=sheet(sprig,cut.silk,.025,(opened && face>0 ? .053 : face*.043),"silk-leaf-print");
      m.mirror("x",leaf);
      m.limb([0,base,z],[0,crown,z],opened?.043:.034,0xffdd94,{end:.022,sides:5}).name('split-bamboo-spine');
      const spar=m.limb([0,base+tall*.43,z],[wide*shoulder[0],base+tall*shoulder[1],z],
        opened?.044:.035,0xffdc90,{end:.018,sides:5}).name('arched-bamboo-spar');
      m.mirror('x',spar);
      m.box(opened?.15:.095,opened?.12:.077,.051,0x394247,{bevel:.015})
        .at(0,base+tall*.43,face*.080).name('cross-lashing');
    }
    // Print both faces of the silk. The water sees the underside of the open kite.
    if(!opened){
      const frontPrint=sheet(cut.stamp,cut.silk,.028,.042,'outer-woodblock-print');
      m.mirror('x',frontPrint);
    }
    // Cut cloth in a zigzag so its broad face reads from the rear and from the garage's side.
    // Each folded tail starts in the paper, crosses the back of the locker and streams into free air.
    type TailSection=[number,number,number,number];
    function ribbon(a:TailSection,b:TailSection,color:number,name:string){
      const corners:[number,number,number][]=[];
      for(const [x,y,z,w] of [a,b])for(const side of [-1,1])for(const face of [-1,1])
        corners.push([x+side*w,y+face*.012,z]);
      const strip=m.hull(corners,color).name(name);
      m.mirror('x',strip);
    }
    if(!opened){
      const knot:TailSection=[wide*.58,base+tall*.53,-.042,.057];
      const first:TailSection=[wide*.80,base+tall*.39,-.28,.080];
      const bend:TailSection=[wide*.70,base+tall*.45,-.57,.077];
      const end:TailSection=[wide*1.10,base+tall*.27,-.90,.013];
      ribbon(knot,first,cut.silk,'silk-tail-knot');
      ribbon(first,bend,cut.paper,'dyed-silk-tail');
      ribbon(bend,end,cut.silk,'turning-tail-tip');
    }
    if(opened){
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
      const [x,y,z]=binding.middle;
      const line=m.limb([.25,.01,-.12],[x+.085,y,z],.027,0xffdf93,{end:.021,sides:5}).name('bridle-cord');
      m.mirror('x',line);
    }
  });
}
/** The same printed silk, stretched upright by a single flying line after the race. */
export function releasedKite(id:string){
  const cut=paperCuts[id]??paperCuts.sui!;
  return defineModel('festival-sail-'+id,m=>{
    const width=1.56*cut.width/.69,height=2.18*cut.height;
    // Sunset passes through the thin paper. Bake the lit and shaded folds into its two faces.
    const backlit:Record<string,[number,number]>={
      sui:[0xff874c,0xc83239],yan:[0x69b9ad,0x285e6a],lin:[0xd9ba55,0x667741],tong:[0xffbc50,0xc75a27],
      xiu:[0xe97d61,0x923d49],ge:[0xf2ad87,0xbb5a50],lu:[0xf09255,0xa14a39],cen:[0x81bb9d,0x367c7c]
    };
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
  },{floats:true,shade:0});
}
export function barrierModel(kind:string){
  return defineModel('obstacle-'+kind,m=>{
    if(kind==='basket'){
      const bowl=m.taper(.40,.68,.58,0xb87a44,10).scale(1,1,.77).ground().name('reed-body');
      m.prism(.67,.085,0xe9b968,10).scale(1,1,.77).on(bowl).sink(.05).name('woven-rim');return;
    }
    const rail=m.box(2.1,.14,.28,0xc68b49).ground(.17).name('crossbar');
    const upright=m.box(.13,.94,.15,0x925a37).on(rail,{x:.91}).sink(.32).name('stake');m.mirror('x',upright);
    m.box(2.14,.13,.18,0xe6b066).on(upright,{x:-.91}).sink(.06).name('upper-bar');
    if(kind==='rack')m.box(1.23,.68,.055,0xc95c4a).on(rail).sink(.04).name('silk-panel');
  });
}
export const forkFlag=defineModel('fork-reed',m=>{
  const post=m.prism(.07,2.05,0xac713c,6).ground().name('reed-staff');
  m.extrude([[0,0],[.93,.19],[.60,.36],[.94,.57],[0,.55]],.04,0xf3b643).on(post,{x:.43}).sink(.61).name('forked-streamer');
});
export function prizeTail(id:string,color:number){
  return defineModel('ribbon-tail-'+id,m=>{
    const clasp=m.box(.23,.11,.16,0xf4ba63).ground().name('clasp');
    const band=m.box(.21,.045,.72,color).beside(clasp,'back').sink(.07).name('reward-ribbon');
    const edge=m.box(.023,.015,.65,0xffe6ad).on(band,{x:.083}).sink(.007).name('selvedge');m.mirror('x',edge);
  });
}


/** Five reeds share a root at the waterline; the seed heads turn amber in the setting light. */
export const reedClump=defineModel('reeds-bank',m=>{
  for(let i=0;i<5;i++){
    const a=i*2.4,x=.48*Math.sin(a),z=.41*Math.cos(a),y=1.12+(i%3)*.21;
    m.limb([x*.12,0,z*.12],[x,y,z],.035,0x60795c,{end:.018,sides:4}).name('stem-'+i);
    m.limb([x*.87,y-.18,z*.87],[x*1.05,y+.09,z*1.05],.064,0xc69052,{end:.035,sides:5}).name('seed-'+i);
    m.limb([x*.44,y*.41,z*.44],[x*1.35,y*.72,z*1.35],.075,0x6f8556,{end:.006,sides:3}).name('blade-'+i);
  }
});
