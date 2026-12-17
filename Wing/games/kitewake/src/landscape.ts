import { createGeometry3D, createUnlitMaterial3D, createStandardMaterial3D, Mesh3D, createWater3D, HeightField3D, createTerrain3D, type Play3DGame } from '@egret/3d';
import {sampleCourse,type Course} from './course.ts';
import {featuresFor,sampleBank,sampleBranch,sampleLake,stripHalfWidth} from './course-features.ts';
import {session} from './session.ts';
import {lakeLevelY,paintShore,shoreHeightSampler} from './shoreline.ts';
export {lakeLevelY} from './shoreline.ts';

type V=[number,number,number];
const TAU=Math.PI*2;
// Convert each possible sRGB channel once. The road and riverbank share
// thousands of vertices painted from the same small palette.
const linearChannel=Float64Array.from({length:256},(_,i)=>{
  const c=i/255;
  return c<=.04045?c/12.92:((c+.055)/1.055)**2.4;
});
function rgb(n:number):V {
  return [linearChannel[n>>16&255]!,linearChannel[n>>8&255]!,linearChannel[n&255]!];
}

class PaintMesh {
  vertices:number[]=[];normals:number[]=[];colors:number[]=[];
  private pushTri(a:V,b:V,c:V,ca:number,cb:number,cc:number){
    let ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2];
    let vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
    let nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
    if(ny<-1e-5 && Math.abs(ny)>=Math.hypot(nx,nz)*.35){
      const tb=b;b=c;c=tb;const tcb=cb;cb=cc;cc=tcb;
      nx=-nx;ny=-ny;nz=-nz;
    }
    const l=Math.hypot(nx,ny,nz)||1;
    nx/=l;ny/=l;nz/=l;
    for(const [v,col] of [[a,ca],[b,cb],[c,cc]] as const){
      this.vertices.push(...v);this.normals.push(nx,ny,nz);this.colors.push(...rgb(col));
    }
  }
  triangle(a:V,b:V,c:V,color:number){this.pushTri(a,b,c,color,color,color);}
  quad(a:V,b:V,c:V,d:V,color:number,end=color){
    this.pushTri(a,b,c,color,color,end);this.pushTri(a,c,d,color,end,end);
  }
  object(lit=false){
    const geo=createGeometry3D(lit?{positions:this.vertices,normals:this.normals,colors:this.colors}:{positions:this.vertices,colors:this.colors});
    const material=lit?createStandardMaterial3D({vertexColors:true,roughness:.86,metallic:.02,side:'double'}):
      createUnlitMaterial3D({vertexColors:true,side:'double',fog:false,toneMapped:false});
    const mesh=new Mesh3D(geo,material);mesh.receiveShadow=lit;mesh.castShadow=false;
    return {mesh,dispose(){geo.dispose();material.dispose();}};
  }
}
/** The same cedar boards lead from the open workshop to the ferry steps.
 * Grain, plugs, trim and the inspection ring share one static vertex-colour batch. */
export function quayFloor(workshop=false) {
  const deck=new PaintMesh();
  const shades=workshop?[0x654036,0x563536,0x71483e,0x593839,0x603836]:
    [0x986046,0x9c6443,0xa16645,0xad704e,0x945941];
  const plank=(left:number,right:number,z:number,end:number,y:number,color:number,to=color)=>{
    deck.quad([left,y,z],[left,y,end],[right,y,end],[right,y,z],color,to);
  };
  const edge=workshop?8:4.2;
  plank(-32,32,-32,edge,-.019,0x392532);
  for(let row=0;row<(workshop?41:18);row++) {
    const z=edge-.61*(row+1);
    for(let k=0;k<5;k++){
      const x=-11+k*4.6+(row%2)*2.3;
      const tone=shades[(row*7+k*3)%shades.length]!;
      plank(x,x+4.582,z,z+.592,0,tone,shades[(row+k+2)%shades.length]);
      plank(x,x+4.582,z+.592,z+.61,-.012,0x553432);
      // The caulking catches a thin rim of gold where the planks meet.
      plank(x,x+4.582,z+.572,z+.592,.001,workshop?0x845144:0xca8352);
      if(workshop && row>21)continue;
      for(const dx of [.084,4.5])for(const dz of [.1,.45])
        plank(x+dx,x+dx+.034,z+dz,z+dz+.039,.002,0x382932);
    }
  }
  if(workshop){
    const arc=(a:number,r:number):V=>[.15+Math.cos(a)*r,.004,.35+Math.sin(a)*r];
    for(let i=0;i<96;i++){
      const a=TAU*i/96,b=TAU*(i+1)/96;
      const band=(r:number,s:number,color:number)=>deck.quad(arc(a,r),arc(b,r),arc(b,s),arc(a,s),color);
      band(2.09,2.1,0x162b33);
      band(2.1,2.118,0xfec376);
      band(2.118,2.17,0x162b33);
      band(2.17,2.23,i%3===1?0xb15336:0x162b33);
      band(2.23,2.28,0x162b33);
      band(2.28,2.302,0xce8849);
      band(2.302,2.32,0x162b33);
    }
  }else{
    for(let i=0;i<3;i++){
      const z=edge+i*.75,y=-.29*i;
      deck.quad([-12,y,z],[11,y,z],[11,y-.3,z],[-12,y-.3,z],0x735047,0x3b373c);
      if(i<2)plank(-12,11,z,z+.75,y-.29,0x93694e);
    }
    plank(-12,11,edge-.225,edge-.07,.005,0x442e30);
    plank(-12,11,edge-.07,edge,.005,0xe3a25a);
  }
  return deck.object(true);
}

const pt=(theta:number,r:number,y:number):V=>[Math.sin(theta)*r,y,Math.cos(theta)*r];
function sunsetBearing(course:Course){
  const f=featuresFor(course),lip=sampleLake(course,f.ramp),nose=sampleLake(course,f.landingStart);
  return Math.atan2(lip.x-nose.x,nose.z-lip.z)+.73;
}
export function paintSky(course:Course){
  const paint=new PaintMesh(), n=104;
  const gradient:[number,number][]=[[-45,0xffd395],[0,0xffdc8c],[28,0xffbd6d],[64,0xf67849],[115,0xda4e39],[185,0x984055],[355,0x363f57]];
  for(let i=0;i<n;i++){
    const a=i*TAU/n,b=(i+1)*TAU/n;
    for(let k=1;k<gradient.length;k++){
      const [low,lo]=gradient[k-1]!,[high,hi]=gradient[k]!;
      paint.quad(pt(a,366,low),pt(b,366,low),pt(b,366,high),pt(a,366,high),lo,hi);
    }
    // Steep reflected rays look straight up through the lake. Close the painted sky
    // above the rim so the renderer's apricot clear colour cannot appear as a disc.
    const [zenith,ink]=gradient[gradient.length-1]!;
    paint.triangle(pt(a,366,zenith),pt(b,366,zenith),[0,zenith,0],ink);
  }
  const disc=(x:number,y:number,z:number,r:number,color:number)=>{
    for(let i=0;i<64;i++){
      const a=i*TAU/64,b=(i+1)*TAU/64;
      paint.triangle([x,y,z],[x+r*Math.cos(a),y+r*Math.sin(a),z],[x+r*Math.cos(b),y+r*Math.sin(b),z],color);
    }
  };
  // Rotate the sunset diorama into the actual jump heading for this track.
  disc(-82,60,300,33,0xffab4e);disc(-82,60,299.8,31.6,0xffe196);
  // Thin silk-like cloud banks crossing the apricot part of the sky.
  for(let i=0;i<28;i++){
    const angle=i*2.39996,rad=287,yy=24+(i%6)*14+5*Math.sin(i*11),len=9+(i*7%27);
    const mid=pt(angle,rad,yy),out:V=[Math.cos(angle),0,-Math.sin(angle)];
    const at=(s:number,h:number):V=>[mid[0]+out[0]*s,yy+h,mid[2]+out[2]*s];
    const width=len*1.85,thick=3.4+i%5;
    paint.quad(at(-width,0),at(-width*.48,thick*.85),at(width*.34,thick),at(width,.6),
      i%3===0?0xffe1a7:0xef7848,i%3===0?0xffd58c:0xffb369);
    paint.triangle(at(-width*.8,.2),at(width*.53,.7),at(width*.23,-1.3),0xffc876);
  }
  for(let layer=0;layer<3;layer++){
    const r=270-layer*52,count=224;
    const palette=[[0xb77973,0xffcd95],[0x65687b,0xde9d7c],[0x284856,0x69908a]][layer]!;
    function crest(i:number){
      const a=i*TAU/count;
      const waves=Math.abs(Math.sin(a*4+layer))*.51+Math.abs(Math.sin(a*9+layer*1.7))*.26+
        Math.abs(Math.cos(a*16+layer*.77))*.15+Math.abs(Math.sin(a*29))*.08;
      // A gap in all three ridges gives the disk a readable outline as the kites unfold.
      const gap=Math.max(0,Math.cos(a-Math.atan2(-82,300)));
      const broken=1+.052*Math.sin(a*59)+.031*Math.cos(a*93+layer);
      const ridge=(1.08-waves)*(78-layer*24)*broken;
      return (5+ridge*(.78+.37*Math.pow(Math.cos(a*2.5+.7*layer),4)))*(1-.78*gap**19);
    }
    for(let i=0;i<count;i++){
      const a=i*TAU/count,b=(i+1)*TAU/count,ca=crest(i),cb=crest(i+1);
      paint.quad(pt(a,r,-10),pt(b,r,-10),pt(b,r,cb),pt(a,r,ca),palette[1]!,palette[0]!);
      const fold=a-.018-.016*Math.sin(i*2.31+layer);
      const foot=Math.min(ca,cb)*(.63+.21*Math.sin(i*.81));
      const sunward=cb>ca && Math.cos(a-.8)>-.35;
      const lightFace=[0xfab37b,0xd98d63,0x91685a][layer]!;
      paint.triangle(pt(a,r-.4,ca),pt(b,r-.4,cb),pt(fold,r-5,foot),sunward?lightFace:palette[0]!);
      // Broken strata turn across each slope, picking up ochre on the west face.
      if(layer>0 && i%4!==0){
        const cut=a+(b-a)*(.26+.12*Math.sin(i*2.1));
        const crestY=ca+(cb-ca)*(cut-a)/(b-a);
        paint.triangle(pt(cut,r-1,crestY-.4),pt(fold+.009,r-5.2,foot+1.4),
          pt(fold-.006,r-7,foot*.54),sunward?(layer===1?0xf7bd7d:0xc78e5e):(layer===1?0x795f69:0x345664));
      }
      if(i%3===1){
        const spur=pt(fold,r-5,foot);
        paint.triangle(pt(b,r-.4,cb),spur,pt(b+.012,r-8,1.2),sunward?palette[0]!:palette[1]!);
      }
    }
  }
  const sky=paint.object();
  sky.mesh.setRotation(0,sunsetBearing(course),0);
  return sky;
}
/** Two split silk pennants fly from the outboard rail, leaving the whole lane clear.
 * The masts share a single batch. Each tail pivots at its own bamboo knot. */
function bankSignals(course:Course){
  const f=featuresFor(course),bamboo=new PaintMesh(),edge=course.widthM*.5+1.96;
  const tails=[f.ramp-f.bankRun,f.ramp-1.6].map((station,i)=>{
    const p=sampleCourse(course,station,edge),height=3.56+i*f.bankHeight;
    const v=(x:number,y:number,d=0):V=>[-p.x+x*p.rx-d*p.tx,p.y+y,p.z-x*p.rz+d*p.tz];
    function shaft(low:number,high:number,w:number,light:number,dark:number){
      bamboo.quad(v(-w,low),v(-w,high),v(.018,high,-w),v(.018,low,-w),dark,light);
      bamboo.quad(v(.018,low,-w),v(.018,high,-w),v(w,high),v(w,low),light,dark);
    }
    shaft(0,height+.68,.083,0xffd889,0x75472c);
    for(let j=.25;j<height+.6;j+=.69)shaft(j,j+.07,.105,0x557b65,0x1b4548);
    shaft(height-.48,height+.5,.113,0xfb7139,0x983833);
    bamboo.quad(v(0,height+.49),v(-.19,height+.75),v(0,height+1.06),v(.19,height+.75),0xffbf44,0xffefad);
    const silk=new PaintMesh();
    // A deep teal hem around two unequal vermilion forks, with a sun and folded wing.
    silk.quad([0,.48,0],[1.22,.54,-.14],[1.31,-.46,-.14],[0,-.5,0],0x123e48,0x217369);
    silk.triangle([1.22,.54,-.14],[3.44,.64,.18],[1.26,.02,-.14],0xffcb57);
    silk.triangle([1.26,.02,-.14],[2.94,-.62,.21],[1.31,-.46,-.14],0xf25b32);
    silk.triangle([1.22,.52,-.16],[2.79,.49,.03],[1.24,.20,-.16],0xff7136);
    silk.quad([.19,0,-.08],[.46,.29,-.10],[.74,0,-.14],[.46,-.29,-.10],0xffcd5a);
    silk.triangle([.42,.04,-.15],[.95,-.22,-.20],[1.99,.34,-.17],0xfff6d9);
    const tail=silk.object();
    tail.mesh.setPosition(-p.x,p.y+height,p.z);
    return {...tail,yaw:-p.yaw,station};
  });
  return {posts:bamboo.object(),tails};
}

/** A cut-paper egret seen from above. The long bill, folded neck and trailing legs
 * read against the darker lake, even where the mirror breaks into ripples. */
function egretPrint(){
  const art=new PaintMesh(),white=0xfffee9,shade=0xa0dfda;
  for(const side of [-1,1]){
    const v=(x:number,z:number,y=0):V=>[side*x,y,z];
    art.quad(v(0,.5),v(1.28,.81),v(1.66,-.08),v(0,-.58),white,shade);
    art.triangle(v(1.28,.81),v(3.12,-.33),v(1.66,-.08),white);
    art.triangle(v(1.66,-.08),v(2.84,-.61),v(1.04,-.26),0xffefbe);
    art.triangle(v(1.04,-.26),v(2.27,-.79),v(.55,-.43),white);
    art.triangle(v(0,.63,.022),v(.42,-1,.022),v(0,-.88,.022),white);
    art.triangle(v(.04,-.84),v(.18,-.84),v(.3,-1.8),0xffb547);
  }
  art.quad([-.26,.32,.026],[.12,.32,.026],[.32,1.02,.026],[.05,1.12,.026],white);
  art.quad([.32,1.02,.026],[.05,1.12,.026],[-.18,1.39,.026],[.17,1.48,.026],white);
  art.triangle([-.16,1.39,.026],[.17,1.48,.026],[-.16,2.14,.026],0xffb936);
  return art.object();
}

/** Store contact shade on the height grid. Both terrain detail levels read
 * the same samples without a decal pass or edits to the camera's heights. */
function bankShade(field:HeightField3D){
  const {columns,rows,cellWidth,cellDepth}=field;
  const shade=new Uint8Array(columns*rows);
  const column=(x:number)=>Math.round((x+field.width*.5)/cellWidth);
  const row=(z:number)=>Math.round((z+field.depth*.5)/cellDepth);
  function mark(x:number,z:number,radius:number){
    const reach=radius+1.8;
    const left=Math.max(0,column(x-reach)),right=Math.min(columns-1,column(x+reach));
    const top=Math.max(0,row(z-reach)),bottom=Math.min(rows-1,row(z+reach));
    for(let j=top;j<=bottom;j++)for(let i=left;i<=right;i++){
      const d2=(x-field.columnX(i))**2+(z-field.rowZ(j))**2;
      const index=j*columns+i;
      shade[index]=Math.max(shade[index],Math.round(172*(1-d2/(reach*reach))));
    }
  }
  return {mark,at(x:number,z:number){return 1-shade[row(z)*columns+column(x)]/255;}};
}

function roadMesh(course:Course){
  const road=new PaintMesh(), lift=new PaintMesh(), half=course.widthM*.5, n=Math.ceil(course.lengthM/2);
  const surface=(path:typeof sampleCourse)=>path===sampleLake?lift:road;
  const point=(st:number,off:number,dy:number):V=>{const p=sampleCourse(course,st,off);return [-p.x,p.y+dy,p.z];};
  const roadPalette={brick:[0x825c52,0xaf7b60],gravel:[0x665847,0x998263],sand:[0xa77a51,0xd7ad6f]};
  const finish=course.track.branchSurface;
  const stones=roadPalette[finish]??(course.track.theme==='town'?[0x956847,0xb88151]:course.track.theme==='hill'?[0x72634d,0x927558]:[0xb2764e,0xd49b68]);
  function strip(start:number,end:number,left:number,right:number,color:number,y=.012){
    road.quad(point(start,left,y),point(end,left,y),point(end,right,y),point(start,right,y),color);
  }
  for(let i=0;i<n;i++){
    const a=i*course.lengthM/n,b=(i+1)*course.lengthM/n,mid=(a+b)/2;
    const wet=course.track.wetZones.some(([from,to])=>mid>=from*course.lengthM&&mid<to*course.lengthM);
    const surface=wet?0x435c61:stones[0];
    strip(a,b,-half,half,surface,0);
    // Broad, offset cuts catch the grazing sunset; the wet stone keeps its cool reflection.
    if(!wet){
      const seam=(i%2===0?-.21:.17)*half;
      road.quad(point(a+.035,-half,.009),point(b-.04,-half,.009),
        point(b-.04,seam+.48,.009),point(a+.035,seam,.009),stones[1],surface);
      if(i%7===1||i%7===2){
        const side=Math.cos(sampleCourse(course,mid).yaw)>.1?1:-1;
        road.triangle(point(a,side*(half-.62),.016),point(b-.1,side*(half-.62),.016),
          point(a+.35,side*half*.40,.016),0xe9b67b);
      }
    }
    for(const s of [-1,1]){
      const shoulder=half+2.3;
      strip(a,b,s*half,s*shoulder,wet?0x807672:0xb99769,-.016);
      strip(a,b,s*(half-.34),s*half,i%4<2?0xe9c491:0xab6657,.019);
      strip(a,b,s*(half-.58),s*(half-.48),0xf4d8a8,.025);
      // Cutaway embankment and its warm top edge keep the track continuous over water.
      const l=point(a,s*shoulder,-.03),r=point(b,s*shoulder,-.03);
      road.quad(l,r,[r[0],-2.35,r[2]],[l[0],-2.35,l[2]],0x987964,0x4e5964);
      if(i%5===1) strip(a+.1,b-.28,s*1.8,s*1.82,0x707882,.014);
      // Parallel lacquer rails have gaps at the dye yards and the ferry landing.
      // Roadside posts and their two bands are batched, independent of the number of bays.
      if((i+2)%35<27){
        const off=s*(shoulder+.01),h=.48;
        const x1=point(a,off,h),x2=point(b,off,h);
        road.quad(x1,x2,point(b,off,h+.085),point(a,off,h+.085),0xa36b51);
        road.quad(point(a,off,h+.085),point(b,off,h+.085),point(b,off+s*.10,h+.085),point(a,off+s*.10,h+.085),0xe1b27b);
        if(i%3===0){
          for(const side of [-1,1]){
            const at=off+side*.10;
            road.quad(point(a,at,-.03),point(a+.21,at,-.03),point(a+.21,at,.83),point(a,at,.83),0x735b51);
            road.quad(point(a,at,.62),point(a+.21,at,.62),point(a+.21,at,.71),point(a,at,.71),0xe8c48e);
          }
          road.quad(point(a,off-.1,.83),point(a+.21,off-.1,.83),point(a+.21,off+.1,.83),point(a,off+.1,.83),0xe0ad78);
          road.quad(point(a,off-.1,-.03),point(a,off+.1,-.03),point(a,off+.1,.83),point(a,off-.1,.83),0x94715c);
        }
      }
    }
    if(i%5===0) strip(a+.22,b-.3,-.067,.067,0xd6bc96,.019);
  }
  const tile=course.widthM/16;
  for(let j=0;j<2;j++)for(let k=0;k<16;k++)
    strip(j*tile,(j+1)*tile,-half+k*tile,-half+(k+1)*tile,(j+k)%2?0x413f4b:0xffddac,.049);
  // Eight numbered stations are also visible as chevrons facing the direction of travel.
  for(const f of course.track.gates.filter(v=>v<1)){
    const s=f*course.lengthM;
    for(const lane of [-2.2,2.2]){
      for(const sign of [-1,1]){
        const a=point(s-.7,lane+sign*.77,.032),b=point(s,lane,.032),
              c=point(s+.24,lane,.032),d=point(s-.46,lane+sign*.77,.032);
        road.quad(a,b,c,d,0xd6b37e);
      }
    }
  }
  // Brass-inlaid timing tiles on the right mast are readable from the approaching straight.
  const segments=[
    [-.15,.25,.15,.25],[.16,.23,.16,.02],[.16,-.02,.16,-.23],[-.15,-.25,.15,-.25],
    [-.16,-.23,-.16,-.02],[-.16,.02,-.16,.23],[-.15,0,.15,0]
  ];
  const numerals=['12','01643','01623','5612','05623','056432','012','0123456'];
  function numberTile(mesh:PaintMesh,index:number,sign:(u:number,v:number,depth?:number)=>V){
    mesh.quad(sign(-.36,-.40),sign(.36,-.40),sign(.36,.40),sign(-.36,.40),0xd59b51);
    mesh.quad(sign(-.32,-.37,.009),sign(.32,-.37,.009),sign(.32,.37,.009),sign(-.32,.37,.009),0x203c44);
    for(const d of numerals[index%8]!){
      const [x1,y1,x2,y2]=segments[Number(d)]!,hw=.026;
      const ox=y1===y2?0:hw,oy=y1===y2?hw:0;
      mesh.quad(sign(x1-ox,y1-oy,.018),sign(x2-ox,y2-oy,.018),sign(x2+ox,y2+oy,.018),sign(x1+ox,y1+oy,.018),0xffdf91);
    }
  }
  const f=featuresFor(course);
  // Each pair spans the same oriented timing plane used by crossGate. The lake gap uses
  // floating side masts so its number stays above the water without a beam across the wings.
  course.track.gates.forEach((fraction,index)=>{
    const s=fraction*course.lengthM;
    numberTile(road,index,(u,v,depth=0)=>point(s-.10-depth,half+.65+u,3.25+v));
    const branch=s>=f.branchStart&&s<f.branchEnd;
    const lake=s>=f.ramp-28&&s<f.ramp+f.gap+25;
    for(const path of [sampleBranch,sampleLake]){
      const isLake=path===sampleLake;
      if(isLake?!lake:!branch)continue;
      const p=path(course,s),mesh=surface(path),overWater=isLake&&s>=f.ramp&&s<f.landingStart;
      const base=overWater?lakeLevelY:p.y,width=isLake?4.5:1.8;
      for(const side of [-1,1]){
        const height=overWater?(side>0?1.55:Math.max(4.5,sampleLake(course,f.ramp-.02).y-base+1.25)):2.5;
        const offset=side*(width+.23);
        const v=(u:number,y:number,back=0):V=>[-p.x-p.rx*(offset+u)+p.tx*back,base+y,p.z+p.rz*(offset+u)-p.tz*back];
        mesh.quad(v(-.085,0),v(.085,0),v(.085,height+.15),v(-.085,height+.15),0x663b2d);
        mesh.quad(v(.085,0),v(.085,0,-.14),v(.085,height+.15,-.14),v(.085,height+.15),0xd2964f);
        mesh.triangle(v(0,height),v(-side*.83,height-.08),v(0,height-.55),isLake?0xe76536:0x368982);
        if(overWater)mesh.quad(v(-.36,.02,-.3),v(.36,.02,-.3),v(.36,.02,.3),v(-.36,.02,.3),0xa86439);
        // Keep a single outboard numeral at the water crossing. The shore-side
        // pole stays low so its sign never competes with the landing pennants.
        if(!isLake||side<0)numberTile(mesh,index,(u,h,d=0)=>v(u*(isLake?.92:1.6),height+.30+h*(isLake?.92:1.6),.10+d));
      }
      if(!overWater){
        const a=path(course,s-.5,-width),b=path(course,s-.5,width);
        const tip=path(course,s,0);
        for(const edge of [a,b])mesh.triangle([-edge.x,edge.y+.18,edge.z],
          [-tip.x,tip.y+.18,tip.z],[-edge.x+p.tx*.43,edge.y+.18,edge.z-p.tz*.43],0xf4ce8f);
      }
    }
  });
  type Path=typeof sampleCourse;
  function plank(path:Path,a:number,b:number,left:number,right:number,color:number,dy=.07){
    const v=(s:number,d:number):V=>{const p=path(course,s,d);return [-p.x,p.y+dy,p.z];};
    surface(path).quad(v(a,left),v(b,left),v(b,right),v(a,right),color);
  }
  function deck(path:Path,start:number,end:number,width:number,base:number){
    for(let a=start;a<end;a+=1.3){
      const b=Math.min(end,a+1.3);
      plank(path,a,b,-width,width,base);
      plank(path,a,Math.min(b,a+.075),-width,width,0x6a5042,.081);
      for(const side of [-1,1])plank(path,a,b,side*(width-.16),side*width,0xf2b350,.09);
    }
  }
  if(course.track.gateModel==='gate-fir'){
    for(let s=f.branchStart;s<f.branchEnd;s+=1.3){
      const end=Math.min(s+1.3,f.branchEnd);
      plank(sampleBranch,s,end,-1.85,1.85,0x886b4e);
      for(const wheel of [-.74,.74])plank(sampleBranch,s,end,wheel-.18,wheel+.18,0xb99365,.081);
    }
  }else if(finish){
    const brick=finish==='brick',sand=finish==='sand';
    const stride=brick?1.35:2.2,color=brick?0x526570:sand?0xae916e:0x846e59;
    for(let a=f.branchStart,i=0;a<f.branchEnd;a+=stride,i++){
      const b=Math.min(a+stride,f.branchEnd);
      plank(sampleBranch,a,b,-1.85,1.85,color);
      if(brick){
        const joint=i%2===0?-.64:.64;
        plank(sampleBranch,a,Math.min(a+.06,b),-1.85,1.85,0x354b53,.081);
        plank(sampleBranch,a,b,joint,joint+.045,0x334749,.081);
      }else{
        for(const lane of [-.74,.74])plank(sampleBranch,a,b,lane-.15,lane+.15,sand?0x897661:0xb49870,.082);
      }
    }
  }else deck(sampleBranch,f.branchStart,f.branchEnd,1.85,course.track.gateModel==='gate-lantern'?0xa96f58:0xb08453);
  // Paired lacquer strokes converge on the narrow mouth well before the two flags.
  const wetBranch=course.track.wetBranch;
  if(wetBranch){
    const [from,to,left,right]=wetBranch,end=to*course.lengthM;
    for(let at=from*course.lengthM;at<end;at+=1.3){
      const next=Math.min(at+1.3,end);
      plank(sampleBranch,at,next,left,right,0x48646b,.095);
      plank(sampleBranch,at,at+(next-at)*.65,right-.50,right-.43,0xa5c4bd,.102);
    }
  }
  const entry=f.branchSide*course.widthM*.30;
  for(let i=0;i<5;i++){
    const t=i/4,s=f.branchStart-21+i*4.4,lane=entry*(.35+.65*t);
    for(const side of [-1,1]){
      road.quad(point(s,lane+side*.82,.056),point(s+1.15,lane,.056),
        point(s+1.52,lane,.056),point(s+.36,lane+side*.82,.056),i===4?0xffce67:0xe7ad60);
    }
  }
  for(const [start,end] of [[f.ramp-f.bankRun,f.ramp-.001],[f.ramp+.001,f.ramp+f.bankRun]]){
    for(let a=start;a<end;a+=.8){
      const b=Math.min(end,a+.8),left=f.bankLane-f.bankHalfWidth,right=f.bankLane+f.bankHalfWidth;
      plank(sampleBank,a,b,left,right,0xb98a50,.018);
      plank(sampleBank,a,Math.min(b,a+.065),left,right,0x805c45,.025);
      for(const edge of [left,right-.1])plank(sampleBank,a,b,edge,edge+.1,0xffce72,.033);
    }
  }
  // Broken gold feathers on the approach meet the paired white cuts on the lip.
  // They share the road batch and follow the actual raised contact surface.
  for(let i=0;i<6;i++){
    const distance=f.bankRun+10-i*3.9,lane=f.bankLane*Math.min(1,.52+i*.16);
    const path=distance>f.bankRun?sampleCourse:sampleBank;
    const v=(ds:number,dx:number,h:number):V=>{
      const p=path(course,f.ramp-distance+ds,lane+dx);
      return [-p.x,p.y+h,p.z];
    };
    for(const side of [-1,1]){
      road.quad(v(0,side*1.12,.070),v(1.19,0,.070),v(1.78,0,.070),v(.58,side*1.12,.070),0x174a4d);
      road.quad(v(.18,side*1.04,.092),v(1.32,0,.092),v(1.63,0,.092),v(.49,side*1.04,.092),
        i<3?0xffc955:0xfff1cd);
    }
  }
  for(const side of [-1,1]){
    const lane=f.bankLane+side*f.bankHalfWidth;
    for(let s=f.ramp-f.bankRun;s<f.ramp-.001;s+=1){
      const end=Math.min(f.ramp-.001,s+1);
      const top=(at:number):V=>{const p=sampleBank(course,at,lane);return [-p.x,p.y+.02,p.z];};
      road.quad(point(s,lane,0),point(end,lane,0),top(end),top(s),0x593c2f,0xa15733);
    }
  }
  deck(sampleLake,f.ramp-28,f.ramp-.015,4.5,0xc78346);
  // Deep lacquered side beams make the lifting deck visible in silhouette and in the mirror.
  const beam=(s:number,side:number,h:number):V=>{
    const p=sampleLake(course,s,side*4.5);return [-p.x,p.y+h,p.z];
  };
  for(let s=f.ramp-28;s<f.ramp-.015;s+=1){
    const end=Math.min(f.ramp-.015,s+1);
    for(const side of [-1,1])lift.quad(beam(s,side,.065),beam(end,side,.065),
      beam(end,side,-.36),beam(s,side,-.36),0xab5d35,0x583d32);
  }
  lift.quad(beam(f.ramp-.015,-1,.065),beam(f.ramp-.015,1,.065),
    beam(f.ramp-.015,1,-.36),beam(f.ramp-.015,-1,-.36),0xebae5d,0x885233);
  const pierStart=f.landingStart,pierEnd=f.ramp+f.gap+25;
  // The first few metres are an open timber landing grate. Narrow gaps expose
  // the water reflection between boards and remain smaller than a tyre.
  const grateEnd=pierStart+Math.min(12,f.gap*.34);
  for(let a=pierStart;a<grateEnd;a+=.78){
    plank(sampleLake,a,Math.min(a+.54,grateEnd),-3.5,3.5,0xaf8354);
  }
  for(const side of [-1,1])plank(sampleLake,pierStart,grateEnd,side*2.82,side*3.10,0x795135,.058);
  deck(sampleLake,grateEnd,pierEnd,3.5,0xb5875b);
  // 两条浅色舷边包住真正能着陆的木板，连续短节随弯道转向。
  for(let a=pierStart;a<pierEnd;a+=1){
    const b=Math.min(a+1,pierEnd);
    if(Math.floor(a-pierStart)%4===0)plank(sampleLake,a,b,-.12,.12,0xffecc3,.115);
    for(const side of [-1,1])plank(sampleLake,a,b,side*3.13,side*3.46,0xffd594,.11);
  }
  // Deep indigo end grain and two vermilion corners separate the nose from gold water.
  const prow=(off:number,dy:number,front=0):V=>{const p=sampleLake(course,pierStart,off);return [-p.x+p.tx*front,p.y+dy,p.z-p.tz*front];};
  lift.quad(prow(-3.5,-.58),prow(3.5,-.58),prow(3.5,.10),prow(-3.5,.10),0x142e38);
  // Two split cloth beacons lean in from outside the wheel path, framing the actual deck edge.
  for(const side of [-1,1]){
    const tip=(offset:number,y:number,front=0)=>prow(side*(offset+1.15),y*1.38,front);
    lift.quad(prow(side*3.25,-.32),tip(3.72,-.32),tip(3.72,.02),prow(side*3.25,.02),0x976c44);
    lift.quad(tip(3.46,-.58),tip(3.72,-.58),tip(3.72,1.94),tip(3.46,1.94),0x193843);
    lift.quad(tip(3.44,1.90),tip(3.72,1.90),tip(3.72,2.18),tip(3.44,2.18),0xffe7ae);
    // The split pennant bends downwind around its bright stripe, presenting cloth
    // both to the approaching pilot and to the broadside view just before touchdown.
    lift.quad(tip(3.52,1.98,.04),tip(2.91,1.83,.32),tip(2.91,1.24,.32),tip(3.52,1.04,.04),0xe94c31);
    lift.quad(tip(3.52,1.70,.056),tip(2.91,1.64,.336),tip(2.91,1.44,.336),tip(3.52,1.38,.056),0xffe8a5);
    lift.triangle(tip(2.91,1.83,.32),tip(2.35,1.72,1.13),tip(2.91,1.48,.32),0xfb743d);
    lift.triangle(tip(2.91,1.55,.32),tip(2.46,1.35,1.00),tip(2.91,1.24,.32),0xc73931);
  }
  plank(sampleLake,pierStart,pierStart+1.35,-3.5,3.5,0x213b43,.12);
  for(const side of [-1,1])plank(sampleLake,pierStart,pierStart+1.35,side*2.35,side*3.5,0xe55b32,.135);
  plank(sampleLake,pierStart+.46,pierStart+.72,-2.30,2.30,0xffdf90,.14);
  for(let i=0;i<4;i++)plank(sampleLake,f.ramp-8+i*1.8,f.ramp-7.55+i*1.8,-4.4,4.4,0xffcd69,.10);
  function weave(station:number,path:Path){
    const width=stripHalfWidth(course);
    const p=(s:number,x:number):V=>{const v=path(course,s,x);return [-v.x,v.y+.15,v.z];};
    plank(path,station,station+3,-width,width,0x275953,.12);
    for(let n=0;n<4;n++){
      const a=station+n*.70;
      for(const sign of [-1,1]){
        surface(path).quad(p(a,sign*width),p(a+.65,0),p(a+.9,0),p(a+.25,sign*width),n%2?0x8ae2c7:0xffcd65);
      }
    }
  }
  for(const station of f.stripStations)weave(station,sampleCourse);
  weave(f.stripStations[1],sampleLake);
  // Full submersion before the first racer enters the final lap, including on high courses.
  let highest=lakeLevelY;
  for(let i=1;i<lift.vertices.length;i+=3)highest=Math.max(highest,lift.vertices[i]);
  return {roadBatch:road,lift:lift.object(true),travel:highest-lakeLevelY+2.3};
}
/** 道面、坡岸和物理接触面共用同一条重采样中心线，铺石转折与实际过弯位置一致。 */
export function createLandscape(game:Play3DGame,course:Course){
  // A low irregular island follows the outside edge of the main route. The infield remains open lake.
  const field=new HeightField3D({columns:129,rows:129,width:330,depth:330,sample:shoreHeightSampler(course)});
  const sky=paintSky(course), {roadBatch,lift,travel}=roadMesh(course);
  const shade=bankShade(field);
  paintShore(roadBatch,course,(x,z)=>field.heightAt(x,z),shade.mark,session?.data);
  const road=roadBatch.object(true);
  game.scene.addChild(sky.mesh);game.scene.addChild(road.mesh);game.scene.addChild(lift.mesh);
  const bank=bankSignals(course),print=egretPrint();
  const signals=[bank.posts,...bank.tails,print];
  for(const signal of signals){signal.mesh.visible=false;game.scene.addChild(signal.mesh);}
  const water=createWater3D({width:460,depth:460,segments:36,roughness:.58,
    amplitude:.014,rippleStrength:.018,wavelength:8,speed:.54,clarity:0,reflectionSize:768});
  const mirrorMaterial=Array.isArray(water.material)?water.material[0]!:water.material;
  // Wing composites the planar image AFTER lighting the surface. Give the direct sun
  // its own bounded ink wash so its specular lobe cannot bleach the reflected racers.
  // Preserve Water3D's shared clock, wave displacement and ripple normals on both backends.
  // Restrict the broken gold reflection to a corridor in the direction of the painted sun.
  const lip=sampleLake(course,featuresFor(course).ramp-.2);
  const sunYaw=sunsetBearing(course)+Math.atan2(-82,300);
  const alongX=Math.sin(sunYaw).toFixed(6),alongZ=Math.cos(sunYaw).toFixed(6);
  const originX=(-lip.x).toFixed(4),originZ=lip.z.toFixed(4);
  const pier=sampleLake(course,featuresFor(course).landingStart);
  const pierX=(-pier.x).toFixed(4),pierZ=pier.z.toFixed(4);
  mirrorMaterial.shader={...mirrorMaterial.shader!,key:'silk-lake-ink-'+course.track.id,
    glsl:`vec4 customFragment(vec4 color, vec3 worldPosition, vec3 normal, vec2 uv) {
      float light = max(color.r, max(color.g, color.b));
      vec2 p=worldPosition.xz-vec2(${originX},${originZ});
      vec2 sun=vec2(${alongX},${alongZ});
      float s=dot(p,sun), x=dot(p,vec2(sun.y,-sun.x));
      float band=(1.0-smoothstep(2.5,16.5,abs(x-4.0)))*smoothstep(-9.0,6.0,s);
      float quiet=smoothstep(10.0,25.0,distance(worldPosition.xz,vec2(${pierX},${pierZ})));
      float fleck=smoothstep(0.68,0.95,sin(s*2.7+1.7*sin(x*0.71)+normal.x*11.0))*smoothstep(0.15,0.85,cos(x*1.1-s*0.39));
      return vec4(vec3(0.012,0.048,0.062)+vec3(0.05,0.035,0.014)*(light/(1.0+light))+vec3(0.58,0.31,0.065)*band*fleck*quiet,1.0);
    }`,
    wgsl:`fn customFragment(color: vec4f, worldPosition: vec3f, normal: vec3f, uv: vec2f) -> vec4f {
      let light = max(color.r, max(color.g, color.b));
      let p=worldPosition.xz-vec2f(${originX},${originZ});
      let sun=vec2f(${alongX},${alongZ});
      let s=dot(p,sun); let x=dot(p,vec2f(sun.y,-sun.x));
      let band=(1.0-smoothstep(2.5,16.5,abs(x-4.0)))*smoothstep(-9.0,6.0,s);
      let quiet=smoothstep(10.0,25.0,distance(worldPosition.xz,vec2f(${pierX},${pierZ})));
      let fleck=smoothstep(0.68,0.95,sin(s*2.7+1.7*sin(x*0.71)+normal.x*11.0))*smoothstep(0.15,0.85,cos(x*1.1-s*0.39));
      return vec4f(vec3f(0.012,0.048,0.062)+vec3f(0.05,0.035,0.014)*(light/(1.0+light))+vec3f(0.58,0.31,0.065)*band*fleck*quiet,1.0);
    }`};
  mirrorMaterial.color.set([.82,.86,.89]);
  mirrorMaterial.metallic=1;
  mirrorMaterial.reflectionDistortion=.004;
  mirrorMaterial.reflectionStrength=.76;
  water.setPosition(0,lakeLevelY,0);game.scene.addChild(water);
  // Sandy shingle around the waterline grades into the deep reed colours of the terraces.
  const terrainMaterial=createStandardMaterial3D({vertexColors:true,roughness:.94});
  const shingle=rgb(0xc08c5e),reed=rgb(0x4e785b),heath=rgb(0x214651),sunlitRock=rgb(0xb38b5e);
  const land=createTerrain3D(field,terrainMaterial,{levels:2,chunkCells:32,lodDistance:175,skirtDepth:1.8,
    colorAt(h,slope,x,z,out){
      // Broken strata continue around the bends. The pale strip at the
      // water's edge stays narrow so that the road is the brightest band.
      const contact=shade.at(x,z);
      const fold=Math.sin(x*.18+z*.13)+.52*Math.cos(x*.33-z*.24);
      const shore=Math.max(0,Math.min(1,(h-lakeLevelY+.32+fold*.17)/1.72));
      const band=.48+.26*Math.sin(x*.075+z*.092)+.23*Math.cos(h*1.93+fold);
      const ledge=shore*Math.min(.56,Math.max(0,slope-.095)*1.8)*Math.max(0,Math.sin(h*2.7+fold));
      for(let i=0;i<3;i++){
        const bank=shingle[i]!*(1-shore)+(reed[i]!*band+heath[i]!*(1-band))*shore;
        out[i]=contact*(bank*(1-ledge)+sunlitRock[i]!*ledge);
      }
    }});

  land.receiveShadow=true;
  game.scene.addChild(land);
  let reflectionFrame=0;
  return {
    bank,egret:print.mesh,
    height(x:number,z:number){return field.heightAt(x,z);},
    raiseRamp(amount:number){
      const y=-travel*(1-amount);
      lift.mesh.visible=amount>0;lift.mesh.setPosition(0,y,0);
      return y;
    },
    update(dt:number,lakeFraming=0){
      mirrorMaterial.reflectionStrength=.76+.15*lakeFraming;
      mirrorMaterial.reflectionDistortion=.004-.003*lakeFraming;
      water.update(dt);reflectionFrame++;
      if(!game.app.view?.paused&&(lakeFraming>.1||reflectionFrame%5===1))water.renderReflection(game.app.renderer,game.scene,game.camera.node);
    },
    dispose(){
      for(const signal of signals){signal.mesh.removeFromParent();signal.dispose();}
      for(const object of [sky.mesh,road.mesh,lift.mesh,land,water])object.removeFromParent();
      sky.dispose();road.dispose();lift.dispose();land.dispose();terrainMaterial.dispose();water.dispose();}
  };
}
