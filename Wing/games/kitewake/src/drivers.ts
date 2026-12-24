// SPDX-License-Identifier: Apache-2.0
import { defineModel, ModelPiece, type Vec3 } from './kit/model3d.ts';

/** The ends of a scarf or a headband that fly behind its wearer (src/streamers.ts): their colours from knot to tip. */
export const scarves:Partial<Record<string,readonly (readonly number[])[]>>={
  sui:[[0xffb629,0xffd668,0xff741c],[0xb43721,0xe8602c,0xb43721]],
  lin:[[0xffbe52,0xffe08c,0xffbe52],[0xef7822,0xffb04c]],
  lu:[[0xb46a32,0xe2a45c],[0x874228,0xb46a32]],
  cen:[[0xffbe52,0xffdc8c],[0xd5792c,0xf2a650]]
};

/** The same seated pose fits either cockpit. Measurements here are in millimetres from the cushion. */
export function driverModel(id:string){
  return defineModel('driver-'+id, m=>{
    const paper=0xffe4ac, gold=0xffbe52, ink=0x172e40, leather=0x59302a;
    const costumes:Record<string,readonly number[]>={
      // Coat, sleeve, undershirt, cuff, tie, hair shadow and light, skin.
      sui:  [0xe35524,0xee6223,0x2d5467,0xf6bd63,0xb83129,0x192134,0x354053,0xffbf86],
      yan:  [0x264f76,0x315d80,0x67969d,0xb93b25,0x173451,0x10192d,0x2e425e,0xffc797],
      lin:  [0x24746e,0xffe6bc,0xf1ac75,0x694033,0xac6b37,0x24202c,0x49363c,0xf1ae74],
      tong: [0xffe0a4,0xffe6bd,0xf2c58e,0x804333,0x7c3a22,0xd8d5c4,0xfff0cb,0xe69865],
      xiu:  [0xac233e,0xba3046,0x872642,0xffddab,0x5f2038,0x501c39,0x88334a,0xffbc92],
      ge:   [0xe57b82,0xf68183,0xffa395,0xffca79,0x31526e,0x261d2e,0x503444,0xffc39a],
      lu:   [0xae4627,0xffe3ae,0xe49864,0x583128,0x673331,0x221e29,0x49363a,0xe49a62],
      cen:  [0x33556c,0x325974,0x427b89,0x6d3d32,0x5b3b2c,0x192131,0x374150,0xeca571]
    };
    const [coat,sleeve,inner,cuff,sash,hair,sheen,skin]=costumes[id]??costumes.sui;
    const elder=id==='tong', joiner=id==='lu', broad=elder||joiner;
    const w=broad ? 1.13 : id==='ge' ? .92 : 1;
    const sides=[-1,1];

    // A tilted cross-section uses the same loft grid as the other pieces. Bend only the
    // newly created section rings, before the kit computes normals and batches by finish.
    function carve(name:string,colour:number,n:number,rows:number,at:(i:number,u:number,v:number)=>Vec3,
                   tip=false,caps=true){
      const piece=m.loft(Array.from({length:rows},(_,i):[number,number,number,number,number]=>{
        const r=tip&&i===rows-1?0:1;
        return [0,i,0,r,r];
      }),colour,{sides:n,steps:1,caps}).name(name);
      const p=piece.partsOf()[0].points;
      for(let k=0;k<p.length;k+=3){
        const point=at(Math.round(p[k+1]+(rows-1)/2),p[k],p[k+2]);
        p[k]=point[0];p[k+1]=point[1];p[k+2]=point[2];
      }
      return piece;
    }

    // Horizontal sections, from bottom to top. Move each ellipse independently to lean the body
    // forward, round the jaw or cut a diagonal fold into a band of cloth.
    type Row=[y:number,width:number,depth:number,z:number,x?:number,slope?:number,bias?:number];
    function form(name:string,colour:number,n:number,rows:Row[]){
      if(rows.some(r=>r[5]||r[6])){
        return carve(name,colour,n,rows.length,(i,u,v)=>{
          const [y,rx,rz,z,x=0,slope=0,bias=0]=rows[i];
          return [x+u*rx,y+slope*v+bias*u,z+rz*v];
        },!rows[rows.length-1][1]);
      }
      const sections=rows.map(([y,rx,rz,z,x=0]):[number,number,number,number,number]=>[x,y,z,rx,rz]);
      const middle=(c:number,r:number)=>(Math.min(...sections.map(p=>p[c]-p[r]))+
        Math.max(...sections.map(p=>p[c]+p[r])))/2;
      return m.loft(sections,colour,{sides:n,steps:1}).move(middle(0,3),
        (rows[0][0]+rows[rows.length-1][0])/2,middle(2,4)).name(name);
    }

    // Sweep a tapered section along a hand-drawn centre line. Keep one axis laid along the cloth
    // as it turns so the broad face stays in view even on a narrow lock or a ribbon in the wind.
    type Knot=[x:number,y:number,z:number,r:number,thickness?:number];
    const across:Vec3=[1,0,0], vertical:Vec3=[0,1,0];
    function cross(a:Vec3,b:Vec3):Vec3{
      const x=a[1]*b[2]-a[2]*b[1],y=a[2]*b[0]-a[0]*b[2],z=a[0]*b[1]-a[1]*b[0];
      const d=Math.hypot(x,y,z);
      return [x/d,y/d,z/d];
    }
    function sweep(name:string,colour:number,axis:Vec3,path:Knot[],n=6){
      const frames=path.map((_,i)=>{
        const a=path[Math.max(i-1,0)],b=path[Math.min(i+1,path.length-1)];
        const t:Vec3=[b[0]-a[0],b[1]-a[1],b[2]-a[2]];
        const normal=cross(axis,t);
        return [cross(t,normal),normal];
      });
      return carve(name,colour,n,path.length,(i,u,v)=>{
        const [x,y,z,r,h=r]=path[i],[a,b]=frames[i];
        return [x+u*r*a[0]+v*h*b[0],y+u*r*a[1]+v*h*b[1],z+u*r*a[2]+v*h*b[2]];
      },!path[path.length-1][3]);
    }

    // The knees clear the steering post. Shoulders roll forward into a dropped elbow, with both
    // thumbs hooked inside the leather rim at its widest points (±232, 420, 340).
    // The chassis covers the seat and footwell. Spend silhouette detail above the wheel.
    form('lap',ink,8,[[0,165,104,-8],[44,206,137,0],[145,178,124,0]]);
    form('tunic',coat,12,[[116,178*w,137,-6],[241,163*w,126,-4],[408,215*w,155,12],
      [479,218*w,153,27],[536,158*w,113,36],[564,85,82,46]]);
    form('waist-sash',sash,10,[[130,202*w,153,-3,0,-6],[189,187*w,148,0,0,4,-13]]);
    form('neck',skin,8,[[540,74,72,46],[679,80,85,65]]);
    if(!elder&&id!=='cen'){
      const edge=id==='sui'?inner:id==='ge'||id==='yan'?0xbf352a:id==='xiu'?0x84172d:paper;
      form('folded-collar',edge,10,[[517,128,126,39],[597,98,94,49,0,-32]]);
    }
    for(const side of sides){
      const x=side*w;
      sweep('thigh',ink,across,[[110*x,83,24,89,77],[139*x,117,246,83,75],[145*x,110,317,66,64]],6);
      form('boot',leather,6,[[0,71,110,365,144*x],[53,74,103,371,144*x],[119,63,67,317,144*x]]);
      sweep('short-sleeve',sleeve,across,[[142*x,465,10,65],[207*x,461,47,92],
        [245*x,426,100,94],[270*x,387,152,90]],8);
      sweep('sleeve-facing',id==='lin'||joiner?0xca8f57:gold,across,
        [[264*x,398,140,94],[270*x,388,154,95]],8);
      sweep('forearm',inner,across,[[263*x,394,144,78],[269*x,363,188,69],[side*(245+12*w),388,259,46]],8);
      m.limb([side*(148+117*w),378,224],[238*side,405,301],71,cuff,{end:54,sides:8}).name('wrist-bracer');
      form('hand',skin,8,[[362,26,32,317,232*side],[390,55,57,327,241*side],
        [447,56,55,348,234*side],[480,36,34,356,224*side]]);
      m.limb([215*side,424,305],[191*side,446,349],28,skin,{end:21,sides:6}).name('thumb');
    }

    function goggles(y:number,z:number,r:number,glass:number){
      const bridge=id==='xiu'?z+32:z;
      m.limb([-32,y,bridge],[32,y,bridge],12,leather).name('bridge');
      for(const side of sides){
        const x=(r+10)*side;
        const centre:Vec3=[x,y,z];
        m.prism(r,43,gold,10).turn(74,side*17,0).at(...centre).material('metal').name('goggle-rim');
        m.prism(r*.80,18,glass,10).turn(74,side*17,0).at(x+side*6,y+7,z+19).name('lens');
        m.limb([x-21,y-9,z+36],[x+4,y+21,z+30],5,paper,{sides:4}).name('lens-reflection');
      }
    }

    // Layered jackets and work clothes. Carry the identifying colour around the shoulders
    // and onto the back where it remains visible in the chase camera.
    if(id==='sui'){
      form('indigo-undershirt',inner,8,[[180,72,34,118],[423,92,60,127],[536,76,39,111]]);
      for(const s of sides){
        sweep('gold-lapel',paper,across,[[72*s,187,143,17,9],[98*s,402,156,20,12],
          [102*s,505,146,21,14],[90*s,552,84,21,14]],4);
        for(const y of [267,365,462])m.limb([60*s,y,169],[108*s,y,152],9,gold,{sides:4}).name('frog');
      }
      form('neck-goggle-strap',leather,10,[[504,152,131,36],[546,132,118,39]]);
      goggles(515,181,56,0xa04723);
    }else if(id==='yan'||id==='ge'){
      const bib=id==='ge'?0x295575:0x183553;
      form('apron',bib,10,[[170,177*w,105,45],[371,198*w,130,51],[418,174*w,111,71]]);
      for(const s of sides){
        sweep('cross-collar',id==='ge'?0xc03934:0xd34a2e,across,
          [[92*s,551,77,36,25],[65*s,493,154,34,16],[0,404,175,28,14]],4);
        sweep('apron-strap',bib,across,[[101*s*w,184,-113,26,11],[137*s*w,414,-124,24,14],[143*s*w,507,-65,25,17],
          [126*s*w,551,40,24,16],[118*s*w,503,148,25,17],[123*s*w,394,160,24,14]],4);
      }
      for(let i=0;i<3;i++){
        const x=94*(i-1);
        m.prism(26,18,id==='ge'?paper:0x6294a1,4).turn(90,x*.22,45).at(x,326,181-Math.abs(x)*.23).name('apron-print');
      }
    }else if(elder||id==='cen'){
      const cape=elder?0xe25223:0x328e8d;
      form('shoulder-mantle',cape,12,[[377,365,214,6,0,60,elder?0:53],
        [461,elder?330:356,219,11,0,42,elder?0:24],[545,elder?213:270,169,33,0,-9,elder?0:13],[590,103,111,57]]);
      form('mantle-hem',elder?gold:0x84cdc0,12,[[361,372,220,8,0,60,elder?0:53],
        [387,365,223,8,0,61,elder?0:53]]);
      const x=elder?0:127;
      for(const s of sides)sweep('mantle-tie',elder?0xff8a30:gold,across,[[x,494,212,23],
        [x+s*49,430,228,29,15],[x+s*77,360,186,0]],4);
      m.prism(39,51,elder?0xf77823:gold,6).turn(90,0,15).at(x,492,207).name('mantle-knot');
    }else{
      for(const s of sides){
        const endX=id==='xiu'?-123:joiner?113:24;
        sweep('work-harness',joiner?leather:paper,across,[[107*s,184,-116,25,15],[138*s,425,-124,26,14],[130*s,495,-75,28,15],
          [122*s,551,19,31,17],[129*s,516,137,31,19],[122*s,448,172,28,14],[endX*s,joiner?382:198,159,24,11]],4);
      }
      if(joiner){
        m.prism(90,36,gold,10).turn(90,0,0).at(0,317,157).name('wheel-medallion');
        m.prism(70,24,leather,10).turn(90,0,0).at(0,317,171).name('medallion-inlay');
        for(let i=0;i<4;i++)m.box(155,14,11,gold).turn(0,0,i*45).at(0,317,187).name('spoke');
      }else if(id==='xiu'){
        m.prism(41,26,gold,4).turn(90,0,0).at(0,341,174).material('metal').name('harness-buckle');
      }
    }

    // Head-local coordinates start between the eyes. The chin projects ahead of the neck.
    // Interpolate the actual polygonal facial profile to set each inlay flush with the cheek.
    const start=m.partsOf().length;
    // The still ends of a scarf stand for the moving ones in Wing's model view. They turn about the knot, in metres.
    const scarfEnds=new Set<string>();
    let scarfKnot:Vec3|undefined;
    const jaw=broad ? 1.18 : id==='ge' ? 1.05 : id==='yan' ? .88 : id==='sui'||id==='xiu' ? .92 : 1;
    const face:Row[]=[[-194,37*jaw,40,120],[-171,94*jaw,97,106],
      [-100,176*jaw,159,86],[-43,209,192,69],[46,217,190,68],[116,203,175,66],[172,145,133,63],[195,0,0,60]];
    form('face',skin,16,face);
    function surface(x:number,y:number){
      const index=face.findIndex(row=>row[0]>=y);
      const low=face[Math.max(0,index-1)],high=face[Math.max(0,index)];
      const t=(y-low[0])/(high[0]-low[0]||1);
      const u=Math.min(1,Math.abs(x)/(low[1]+t*(high[1]-low[1])));
      const step=Math.PI/8,a=step*Math.floor(Math.asin(u)/step);
      const v=Math.cos(a)-(u-Math.sin(a))*Math.tan(a+step/2);
      return low[3]+(high[3]-low[3])*t+(low[2]+(high[2]-low[2])*t)*v;
    }
    type Line=[number,number][];
    function inlay(name:string,colour:number,d:number,outline:Line,side=1){
      const xs=outline.map(p=>p[0]),ys=outline.map(p=>p[1]);
      const piece=m.extrude(outline,6,colour).move((Math.max(...xs)+Math.min(...xs))/2,
        (Math.max(...ys)+Math.min(...ys))/2,0).name(name);
      const p=piece.partsOf()[0].points;
      for(let k=0;k<p.length;k+=3)p[k+2]+=surface(p[k],p[k+1])+d-3;
      if(side<0)piece.scale(-1,1,1).move(-2*piece.middle[0],0,0);
    }
    // Iris, enamel highlights and blush are convex, painted right on the curved wood.
    // One shallow fan per colour keeps the side view clean and leaves room for the headdress.
    function disc(name:string,colour:number,d:number,x:number,y:number,rx:number,ry:number,side:number,n=8){
      carve(name,colour,n,2,(i,u,v)=>{
        const px=side*x+u*rx,py=y-v*ry;
        return [px,py,surface(px,py)+d+i*1.4];
      },true,false);
    }
    const dark=0x241523,russet=0x8d3829,bright=0xfff9e9;
    const laughing=elder||id==='ge'||id==='lin'||id==='sui';
    const open=id==='ge' ? 1.2 : joiner ? .72 : id==='yan'||id==='xiu'||id==='cen' ? .9 : 1.1;
    const shortLash=joiner||id==='lin'||id==='cen';
    for(const s of sides){
      form('ear',skin,6,[[-86,12,17,54,s*209],[-51,40,31,53,s*211],[0,44,38,48,s*214],[19,24,19,44,s*219]]);
      if(id!=='lin')m.limb([220*s,-56,79],[236*s,-7,75],15,0xc86b4f,{end:20,sides:5}).name('ear-fold');
      const rise=joiner?22:id==='lin'?17:id==='ge'?2:11;
      const lift=elder?0:s*(id==='xiu'?9:4);
      inlay('brow',elder?0xffe7bf:hair,7,[[38,45+lift],[53,43+lift],[102,48+rise],
        [157,42+rise],[122,56+rise],[82,57+rise],[41,joiner||elder?67:58]],s);
      if(elder){
        inlay('smiling-eye',dark,7,[[37,-13],[61,8],[91,12],[122,6],[155,-9],[96,-3],[64,-7]],s);
      }else{
        const eye=(pts:Line):Line=>pts.map(([x,y])=>[x,open*y+(x-91)*.082]);
        inlay('almond',bright,8,eye([[34,-4],[49,14],[79,27],[114,26],[145,7],[121,-17],[91,-25],[61,-21]]),s);
        disc('iris',dark,12,86,2,31,28*open,s,10);
        disc('amber',0xbf692a,15,86,-6*open,22,17*open,s);
        disc('pupil',0x161322,17,86,5*open,19,21*open,s);
        disc('catchlight',0xffffff,20,86-12*s,10*open,10,10,s,6);
        inlay('swept-lash',dark,14,eye([[30,-8],[45,15],[74,33],[113,35],[144,23],shortLash?[147,21]:[162,30],
          [145,2],[110,16],[78,18],[53,10]]),s);
      }
      if(id==='ge'||id==='sui'||elder){
        disc('rouge',elder?0xd87655:0xf38c6f,5,137,-51,28,11,s);
      }
    }
    form('nose',skin,8,[[-69,11,9,253],[-51,broad?35:22,broad?34:25,257],
      [-37,19,22,257],[27,12,12,250]]);
    if(laughing){
      const drop=elder?47:id==='ge'?42:31;
      for(const s of sides){
        const end=74+s*3;
        inlay('smile',0x5d2123,7,[[0,-90],[39,-87],[end,-80+3*s],[45,-106],[16,-91-drop],[0,-93-drop]],s);
        inlay('teeth',bright,10,[[0,-95],[39,-93],[61,-88+2*s],[38,-101],[0,-106]],s);
      }
      if(drop>31)disc('tongue',0xe56757,11,0,-116,27,10,1);
    }else{
      const smile=id==='xiu'?12:joiner?5:0;
      inlay('mouth',russet,7,[[-59,-91],[-14,-89],[7,-91],[59,-88+smile],[31,-101],
        [-9,-107],[-44,-99]]);
    }
    if(elder||joiner||id==='cen'){
      const beard=elder?0xffedcf:hair;
      for(const s of sides){
        sweep('moustache',beard,vertical,[[0,-75,257,10],[39*s,-72,254,elder?19:joiner?14:8,10],
          [78*s,-80,238,joiner||elder?13:6,10],[(id==='cen'?92:111)*s,id==='cen'?-86:-66,223,0]],6);
        if(id!=='cen')sweep('whisker',elder?0xe7ddc2:hair,vertical,[[188*s,-58,116,21],
          [154*s,-104,165,35],[101*s,-149,190,34],[30*s,-179,193,34]],6);
      }
      sweep('chin-beard',beard,across,id==='cen'?[[0,-153,209,31,13],[0,-187,182,36,17],[0,-212,163,0]]
        :[[0,-142,199,70,29],[0,-181,186,98,42],[0,-226,146,52,31],[0,-237,120,0]],8);
    }

    // The sloping lower edge of the cap runs from the parting down to the nape.
    // Temple locks peel away from the brow and turn in front of the ears.
    form('hairline',hair,12,[[-34,193,195,42,0,148],[9,231,227,35,0,108],
      [98,239,231,39,0,56],[177,196,191,35,0,18],[230,114,128,23],[247,0,0,16]]);
    for(const s of sides){
      const long=id==='yan'||id==='xiu'||id==='ge';
      sweep('temple-lock',hair,across,[[s*174,89,143,49,41],[s*194,27,132,36,35],
        [s*189,-50,130,22,20],[s*(long?215:170),long?-164:-92,159,0]]);
      if(!elder&&!joiner&&id!=='lin'){
        const part=id==='ge'?31:id==='sui'?-46:49;
        sweep('parted-fringe',s<0?sheen:hair,vertical,[[part,141,226,24,21],
          [part+s*64,117,239,37,24],[s*162,78,201,34,26],[s*209,49,156,26,21],
          [s*238,-10,106,0]]);
      }
      sweep('nape-curl',sheen,across,[[s*170,104,-51,46,36],[s*186,13,-89,54,35],
        [s*137,-70,-125,47,35],[s*89,-124,-136,29,22],[s*41,-164,-92,0]]);
      if(elder||id==='lin'||id==='yan'||id==='ge'||joiner){
        sweep('combed-lock',sheen,across,[[s*103,elder?85:2,-131,49,32],
          [s*96,-31,-173,52,21],[s*59,-94,-175,27,21],[s*12,-156,-156,0]],4);
      }
    }

    function knot(name:string,x:number,y:number,z:number,r:number,tilt:number){
      const bun=form(name,hair,10,[[-r*.87,r*.52,r*.55,0],[-r*.24,r,r,0],
        [r*.42,r*.92,r*.96,0],[r*.86,r*.58,r*.61,0],[r,0,0,0]]);
      const wrap=form('silk-binding',id==='ge'?0xff6662:gold,10,
        [[-r*.79,r*.81,r*.82,0],[-r*.55,r*.92,r*.93,0]]);
      const ridge=sweep('coiled-strand',sheen,across,[[-r*.62,-r*.48,-r*.49,9],
        [-r*.33,r*.11,-r*.96,r*.23,r*.13],[0,r*.84,-r*.6,r*.19,r*.13],
        [r*.31,r*.92,r*.16,r*.16,r*.12],[r*.58,r*.23,r*.78,0]],4);
      m.group(bun,wrap,ridge).turn(-18,0,tilt).at(x,y,z);
    }
    function tails(x:number,y:number,z:number,colour:number,shadow:number){
      const at=(dx:number,dy:number,dz:number,r:number,h:number):Knot=>[x+dx,y+dy,z+dz,r,h];
      sweep('upper-streamer',colour,vertical,[at(0,0,0,20,22),at(76,23,-44,39,16),
        at(141,6,-81,33,12),at(197,27,-123,31,10),at(249,6,-159,0,0)],4);
      sweep('lower-streamer',shadow,vertical,[at(0,0,0,27,16),at(54,-51,-56,29,11),
        at(118,-61,-113,38,13),at(173,-139,-149,0,0)],4);
      scarfEnds.add('upper-streamer').add('lower-streamer');
      scarfKnot=[x,y,z];
    }

    if(id==='yan'){
      knot('printers-bun',0,262,-86,115,0);
      for(const s of sides){
        sweep('swept-back',sheen,vertical,[[197*s,30,66,22,17],[223*s,60,-9,52,23],
          [175*s,96,-114,51,24],[84*s,153,-164,40,23],[12*s,221,-146,0]]);
      }
      m.limb([-188,231,-82],[186,231,-82],11,gold,{sides:6}).material('metal').name('hairpin');
      for(const s of sides){
        m.box(93,88,65,gold,{bevel:10}).at(s*133,230,-81).name('square-seal');
        m.box(53,52,72,0x8a3b23).at(s*133,230,-81).name('seal-cut');
        m.box(24,24,82,gold).at(s*133,230,-81).name('seal-centre');
      }
    }else if(id==='lin'){
      form('gold-headband',0xfca22e,12,[[54,246,241,38,0,29],[136,244,246,38,0,30,-13]]);
      form('headband-edging',0xffde85,12,[[65,250,246,38,0,29],[81,249,247,38,0,29]]);
      tails(156,54,-126,gold,0xef7822);
      for(const s of sides){
        m.prism(105,51,0x7e4425,12).turn(0,0,90).at(s*230,-11,29).name('ear-guard-rim');
        m.prism(94,28,0xf8b64e,12).turn(0,0,90).at(s*255,-11,29).name('bamboo-disc');
        for(let i=0;i<4;i++)m.box(12,176,11,0x8e542b).turn(45*i,0,0).at(s*270,-11,29).name('fan-rib');
        m.prism(27,17,gold,6).turn(0,0,90).at(s*277,-11,29).name('fan-centre');
        sweep('windblown-side',hair,vertical,[[107*s,177,101,63],[191*s,167,52,65],
          [235*s,135,18,39],[296*s,134,-15,0]]);
      }
      for(let i=-2;i<=2;i++){
        const x=i*78,y=252-21*Math.abs(i);
        sweep('windswept-crown',i%2?hair:sheen,across,[[x*.74,158,139,75,39],
          [x,y,41,68,62],[x-26,y+15,-78,54,45],[x-87,y+48,-148,0]],6);
      }
      sweep('forelock',hair,across,[[85,198,149,58],[17,175,241,44,32],[-18,119,273,32,20],[-34,53,271,0]]);
    }else if(elder){
      for(let i=-2;i<=2;i++){
        const x=78*i,y=258-Math.abs(i)*27;
        sweep('silver-wave',i%2?hair:sheen,across,[[x*.79,94,209-Math.abs(i)*25,37,29],
          [x*.94,y-22,151-Math.abs(i)*26,61,44],[x+12,y,15,76,45],
          [x+22,y-66,-116,60,48],[x,y-177,-166,46,30],[x-51,y-205,-222,0]]);
      }
      for(const s of sides){
        for(let i=0;i<3;i++){
          const y=145-i*91,x=231-i*9;
          sweep('river-curl',i%2?hair:sheen,vertical,[[x*.76*s,y,80,39,37],[x*s,y-15,6,62,51],
            [x*s,y-58,-77,58,49],[(x-31)*s,y-44,-164,39,30],[(x+14)*s,y-30,-214,0]]);
        }
      }
    }else if(id==='xiu'){
      form('goggle-strap',leather,12,[[86,249,253,30,0,48],[138,242,243,31,0,54]]);
      goggles(165,242,78,0x3a8688);
      disc('beauty-spot',dark,6,148,-37,5,5,1,6);
      // Alternating plaits cross over the shoulder. The first crosses the nape from the other side.
      sweep('gathered-braid',sheen,vertical,[[-134,0,-149,56,59],[-25,-67,-147,69,69],
        [123,-77,-129,75,64],[194,-109,-24,68,53],[212,-132,105,62,44]]);
      for(let i=0;i<4;i++){
        const x=218-i*24,y=-107-i*59,z=75+i*(54-i*4),r=58-5*i,s=i%2?1:-1;
        sweep('plait',i%2?hair:sheen,across,[[x-s*19,y,z,r*.74,r*.68],[x+s*25,y-26,z+32,r,r*.89],
          [x-s*27,y-69,z+68,r*.73,r*.75],[x-s*33,y-103,z+77,0]]);
      }
      sweep('braid-tip',hair,across,[[135,-331,238,34],[118,-391,228,49,29],[95,-461,195,0]]);
      m.prism(48,29,paper,8).at(134,-337,236).name('braid-ribbon');
      for(const s of sides)sweep('bow',paper,vertical,[[133,-337,258,15],[133+s*51,-324,263,27,15],
        [133+s*88,-342,235,0]],4);
    }else if(id==='ge'){
      for(const s of sides){
        knot('double-bun',s*192,175,-71,120,s*-42);
        sweep('pink-ribbon',0xff7771,across,[[s*227,126,-97,29],[s*267,62,-155,36,17],
          [s*300,14,-194,21,14],[s*347,2,-224,24,15],[s*369,-67,-244,0]],4);
        sweep('ribbon-loop',0xf65b61,vertical,[[s*212,108,-89,16],[s*293,108,-122,39,14],
          [s*336,137,-161,0]],4);
        m.limb([s*221,-62,75],[s*224,-117,68],9,gold,{sides:5}).name('drop-earring');
        m.taper(26,13,66,0xd33331,6).at(s*224,-140,68).name('silk-tassel');
      }
    }else if(joiner){
      form('leather-headband',0x9d562c,12,[[37,253,239,40,0,35],[123,248,235,38,0,32,-24]]);
      form('tooled-edge',0xe69245,12,[[61,256,243,40,0,35],[78,255,242,40,0,35]]);
      tails(150,66,-112,0xb46a32,0x874228);
      form('comb-crown',0xc67b33,8,[[206,108,89,9],[274,132,82,5]]);
      m.limb([-209,235,0],[198,235,0],12,gold,{sides:6}).name('comb-pin');
      for(let i=-2;i<=2;i++){
        const height=90-Math.abs(i)*12;
        m.taper(22,16,height,gold,6).turn(0,0,-7*i).at(i*47,261+height/2,4).name('comb-tooth');
      }
    }else if(id==='cen'){
      for(const s of sides){
        sweep('chin-cord',leather,across,[[246*s,172,131,9],[202*s,-78,157,9],
          [135*s,-172,158,9],[76*s,-224,118,9]],4);
      }
      form('straw-hat',0xd99342,16,[[89,409,362,9,0,80],[112,408,361,9,0,80],
        [224,204,193,-14,0,44],[274,102,87,-32]]);
      form('douli-edge',0x824020,16,[[84,414,366,9,0,81],[105,416,367,9,0,81]]);
      for(let i=0;i<8;i++){
        const a=i*Math.PI/4,u=Math.sin(a),v=Math.cos(a);
        m.limb([u*95,277+v*20,v*87-33],[u*409,114+v*80,v*362+9],8,0xfcc36d,{sides:4}).name('reed-rib');
      }
      knot('reed-knot',0,307,-67,82,0);
      tails(54,286,-92,gold,0xd5792c);
    }else{
      // Suilan's folded amber kerchief is the brightest shape seen from behind.
      form('amber-kerchief',0xfc9a17,12,[[70,242,232,44,0,52,9],[124,264,254,17,0,60,9],
        [216,255,214,-32,21,39,21],[267,179,123,-36,34,15,16],[280,0,0,-58,58]]);
      form('turban-fold',0xe97b17,12,[[59,245,239,41,0,55,11],[105,264,247,36,0,54,-11]]);
      form('golden-selvedge',0xffdb69,12,[[88,263,249,36,0,56,-10],[103,268,249,36,0,57,-10]]);
      sweep('folded-corner',0xffac28,vertical,[[102,160,-91,90,72],[215,149,-151,112,73],
        [262,117,-189,74,49],[312,139,-222,0]],4);
      sweep('silk-crease',0xffda63,vertical,[[-127,164,-184,4,11],[-37,139,-237,36,17],
        [81,89,-239,32,15],[213,48,-150,0]],4);
      form('kerchief-knot',0xf7891b,6,[[-19,36,32,-148,193],[21,58,61,-147,207],[87,41,36,-129,180]]);
      // The tie faces the chase camera. It echoes the fork in Suilan's
      // racing pennant and stays attached to the knot above the left ear.
      scarfEnds.add('silk-shadow').add('festival-knot').add('gold-rib').add('short-fork');
      scarfKnot=[193,23,-146];
      sweep('silk-shadow',0xb43721,vertical,[[193,23,-146,21,18],[237,15,-205,43,15],
        [267,-24,-311,49,10],[247,-65,-402,37,8],[266,-121,-518,0,0]],5);
      sweep('festival-knot',0xffb629,vertical,[[195,28,-145,18,12],[244,19,-205,39,15],
        [272,-20,-308,46,11],[251,-62,-401,34,9],[272,-115,-520,0,0]],5);
      sweep('gold-rib',0xffef9a,vertical,[[206,45,-158,5,4],[250,43,-203,10,7],
        [279,9,-310,11,5],[256,-41,-402,8,4],[268,-90,-491,0,0]],4);
      sweep('short-fork',0xff741c,vertical,[[190,22,-138,20,16],[234,69,-190,44,13],
        [312,72,-268,30,12],[373,111,-338,0,0]],5);
    }

    const head=new ModelPiece(m.partsOf().slice(start));
    const neck = id==='ge'?784:805;
    head.move(0,neck,0);
    for(const part of m.partsOf().slice(start)){
      part.swivel=scarfKnot&&scarfEnds.has(part.name)
        ? {name:'kerchief',at:[scarfKnot[0]*.001,(scarfKnot[1]+neck)*.001,scarfKnot[2]*.001]}
        : {name:'look',at:[0,(neck-147)*.001,.038]};
    }
    const all=m.all(),[x,y,z]=all.middle;
    all.scale(.001).move(-x*.999,-y*.999,-z*.999);
  });
}
