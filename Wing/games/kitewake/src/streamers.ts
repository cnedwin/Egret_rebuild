import { Attribute3D, Bone3D, Mesh3D, Skeleton3D, createGeometry3D, createSdfGeometry3D, createSurfaceMaterial3D, createUnlitMaterial3D, sdfCapsule, sdfEllipsoid, sdfSweep, sdfUnion, setColor3D, type Geometry3D, type Object3D, type Play3DGame } from '@egret/3d';
import type { PlayThing3D } from '@egret/3d';

type Vec=[x:number,y:number,z:number];
/** A band of silk that streams from a kite, a kart or a scarf. */
export interface Streamer {
  /** In metres, from the knot to the tip. */
  length:number;
  /** Half its width in metres. */
  width:number;
  /** Its colours from the knot to the tip, and the colour of a hem along both edges. */
  colors:readonly number[];
  hem?:number;
  /** Paper bows tied along it, as on the tail of a kite, and their colour. */
  bows?:number;
  bowColor?:number;
  /** How much it weighs against the wind: 1 for a band of silk, more for a tail that should hang. */
  weight?:number;
}

/** How many joints bend a band. A skeleton holds up to 1024 joints, so one group can have 146 bands. */
const LINKS=7;
// Read once, since these run for every vertex and every link.
const {abs,cos,exp,floor,max,min,sin,sqrt}=Math;
const long=(x:number,y:number,z:number)=>sqrt(x*x+y*y+z*z);
const smooth=(a:number,b:number,x:number)=>{const t=max(0,min(1,(x-a)/(b-a)));return t*t*(3-2*t);};

const HALF=.13;
let band:Geometry3D|undefined,bow:Geometry3D|undefined;
/** One straight band and one bow, each shaped once by the engine and then drawn out to every length, width and colour. */
function shapes(){
  band??=createSdfGeometry3D(sdfSweep([[0,0,0],[0,.5,0],[0,1,0]],HALF,{aspect:.5,facing:[0,0,1]}),{resolution:24,occlusion:0});
  // Two leaves of paper drawn together by a knot, one unit from tip to tip.
  bow??=createSdfGeometry3D(sdfUnion([
    ...[-1,1].map(side=>sdfSweep([[0,0,0],[side*.24,.05,0],[side*.5,.02,0]],[.05,.17,.06],{aspect:.34,facing:[0,0,1]})),
    sdfEllipsoid([.085,.12,.09]),sdfCapsule([0,-.1,0],[0,.1,0],.05)
  ],{smooth:.03}),{resolution:14,occlusion:0});
  return {band,bow};
}

const woven=new Map<string,Geometry3D>();
/** Every band of a group in one skinned geometry, so that a whole sky of them costs one draw. */
function weave(list:readonly Streamer[],glow:boolean):Geometry3D {
  const key=glow+JSON.stringify(list),known=woven.get(key);
  if(known)return known;
  const cloth=shapes(),place=cloth.band.getAttribute('position')!.data,leaf=cloth.bow.getAttribute('position')!.data;
  const positions:number[]=[],colors:number[]=[],uvs:number[]=[],indices:number[]=[],joints:number[]=[],weights:number[]=[];
  const paint=new Float32Array(3),read=(c:number):Vec=>{setColor3D(paint,c);return [paint[0]!,paint[1]!,paint[2]!];};
  list.forEach((s,n)=>{
    const tint=s.colors.map(read),knot=read(s.bowColor??s.colors[0]!),hem=s.hem===undefined?undefined:read(s.hem);
    const hue=(t:number):Vec=>{
      const at=t*(tint.length-1),j=min(max(0,tint.length-2),floor(at)),a=tint[j]!,b=tint[j+1]??a,k=at-j;
      return [a[0]+(b[0]-a[0])*k,a[1]+(b[1]-a[1])*k,a[2]+(b[2]-a[2])*k];
    };
    const color=(c:Vec,shade:number)=>colors.push(c[0]*shade,c[1]*shade,c[2]*shade);
    // Each stretch follows its own link and shares its ends with the links beside it.
    const bind=(t:number)=>{
      const q=max(0,min(LINKS-1e-6,t*LINKS)),link=floor(q),share=q-link,before=max(0,.5-share),after=max(0,share-.5);
      joints.push(n*LINKS+link,n*LINKS+max(0,link-1),n*LINKS+min(LINKS-1,link+1),0);
      weights.push(1-before-after,before,after,0);
    };
    let first=positions.length/3;
    for(let v=0;v<place.length;v+=3){
      const y=place[v+1]!,over=max(0,-y,y-1),rim=max(.4*HALF,sqrt(max(0,HALF*HALF-over*over)));
      const u=max(-1,min(1,place[v]!/rim)),deep=place[v+2]!/(HALF*.5);
      // Gathered at the knot, widest near a third of the way, and cut to a swallow tail. The cut starts well before the
      // tip, so that the cloth is drawn back into it without folding over itself.
      const t=max(0,min(1,(y+HALF)/(1+2*HALF)))*(1-.2*(1-abs(u))*smooth(.55,1+HALF,y));
      const wide=s.width*(.3+.7*smooth(0,.16,t))*(1-.3*t),curl=.3*sin(t*9+n*1.7)*smooth(.05,.3,t);
      const flat=deep*.05*s.width+.22*s.width*(1-u*u);
      positions.push(wide*u*cos(curl)-flat*sin(curl),t*s.length,wide*u*sin(curl)+flat*cos(curl));
      // Creases on both sides of the middle. Silk that glows against the sky has the light of its folds painted in.
      const crease=exp(-(((abs(u)-.42)/.12)**2)),fold=glow?.17*sin(t*17+n*2.1+u*.8)+.05:0;
      color(hem&&abs(u)>.74?hem:hue(t),(1-(hem?0:.28)*smooth(.8,1,abs(u))-.18*crease-fold)*(deep<-.2?.8:1));
      uvs.push(u*.5+.5,t*s.length);
      bind(t);
    }
    for(const i of cloth.band.index!.data)indices.push(first+i);
    for(let b=0,count=s.bows??0;b<count;b++){
      const t=.2+.7*b/max(1,count-1),size=s.width*(5.8-2*t),turn=(b%2?1:-1)*.35;
      first=positions.length/3;
      for(let v=0;v<leaf.length;v+=3){
        const x=leaf[v]!*size,y=leaf[v+1]!*size;
        positions.push(x*cos(turn)-y*sin(turn),t*s.length+x*sin(turn)+y*cos(turn),leaf[v+2]!*size);
        color(b%2?hue(1):knot,.6+.4*smooth(0,.2,abs(leaf[v]!)));
        uvs.push(leaf[v]!+.5,t*s.length+y);
        bind(t);
      }
      for(const i of cloth.bow.index!.data)indices.push(first+i);
    }
  });
  const geometry=createGeometry3D({positions,uvs,colors,indices}).computeNormals();
  geometry.setAttribute('joints',new Attribute3D(new Uint16Array(joints),4));
  geometry.setAttribute('weights',new Attribute3D(new Float32Array(weights),4));
  woven.set(key,geometry);
  return geometry;
}

export interface Hold {
  /** False hides the band, as while its kart gives way to the camera. */
  shown?:boolean;
  /** The height it may not pass, and how much longer and larger than woven it is. */
  floor?:number;
  stretch?:number;
  size?:number;
  /** What it is tied to. A band that is tied to something else has not flown there. */
  to?:unknown;
}
export type Streamers=ReturnType<typeof createStreamers>;
/**
 * A group of bands. Every frame `hold` says where each knot is and what wind it feels, and `update` bends the bands link
 * by link, each a little later than the one before, so that a turn of the kart runs down its silk as a wave.
 */
export function createStreamers(game:Play3DGame,list:readonly Streamer[],{name='silk',glow=false}={}){
  const bones:Bone3D[]=[];
  const lines=list.map((s,n)=>({
    s,phase:n*2.3,
    links:Array.from({length:LINKS},(_,i)=>{
      const bone=new Bone3D();
      bone.name=name+n+'.'+i;bone.setPosition(0,i*s.length/LINKS,0);bone.updateWorldMatrix();
      bones.push(bone);
      return {bone,along:[0,-1,0] as Vec};
    }),
    at:[0,0,0] as Vec,last:[0,0,0] as Vec,pace:[0,0,0] as Vec,wind:[0,0,0] as Vec,
    /** Whether `last` is where the knot was a moment ago, and whether the band starts straight in the wind. */
    known:false,fresh:true,
    shown:false,floor:-Infinity,stretch:1,size:1,to:undefined as unknown
  }));
  // The weave is drawn in the coordinates of the band, so the threads stay on it as it flies.
  const material=glow?createUnlitMaterial3D({vertexColors:true,side:'double'}):
    createSurfaceMaterial3D({surface:'cloth',space:'object',scale:44,strength:.24,bump:.25,vertexColors:true,side:'double',roughness:.6,environmentIntensity:1.25});
  const mesh=new Mesh3D(weave(list,glow),material);
  mesh.name=name;mesh.castShadow=!glow;mesh.receiveShadow=!glow;mesh.pickable=false;
  mesh.bind(new Skeleton3D(bones));
  game.scene.addChild(mesh);
  const fold=(line:(typeof lines)[number])=>{
    line.known=false;line.fresh=true;
    for(const {bone} of line.links){bone.setScale(0,0,0);bone.updateWorldMatrix();}
  };
  lines.forEach(fold);
  let clock=0;
  return {
    mesh,
    hold(n:number,at:ArrayLike<number>,wind:Readonly<Vec>,{shown=true,floor=-Infinity,stretch=1,size=1,to}:Hold={}){
      const line=lines[n]!;
      for(let k=0;k<3;k++){line.at[k]=at[k]!;line.wind[k]=wind[k]!;}
      if(line.to!==to)line.known=false;
      line.shown=shown;line.floor=floor;line.stretch=stretch;line.size=size;line.to=to;
    },
    hide(n:number){const line=lines[n]!;line.shown=false;fold(line);},
    update(dt:number,calm:boolean){
      const span=max(0,min(dt,.25));
      clock+=span;
      for(const line of lines){
        const {links,at,last,wind,phase,pace}=line,step=line.s.length/LINKS*line.stretch*line.size;
        if(!line.shown){if(!line.fresh)fold(line);continue;}
        const moved=line.known&&span>0&&long(at[0]-last[0],at[1]-last[1],at[2]-last[2])<8,catching=1-exp(-span*14);
        for(let k=0;k<3;k++){
          if(moved)pace[k]!+=((at[k]!-last[k]!)/span-pace[k]!)*catching;
          last[k]=at[k]!;
        }
        line.known=true;
        // What the band feels: the wind, less its own way through the air.
        const ax=wind[0]-pace[0],ay=wind[1]-pace[1],az=wind[2]-pace[2],speed=long(ax,ay,az),level=long(ax,0,az)||1;
        const drop=2.6*(line.s.weight??1)+.012*speed*speed,sweep=max(3,speed);
        const flap=(calm?.22:1)*(.3+.2*min(1,speed/16)),beat=clock*(3.6+.44*min(24,speed));
        let x=at[0],y=at[1],z=at[2],sx=az/level,sy=0,sz=-ax/level;
        const gx=sx,gz=sz;
        for(let i=0;i<LINKS;i++){
          const {bone,along:d}=links[i]!;
          const wave=flap*(.35+.2*i)*sin(beat-i*1.2+phase)*sweep,lift=.8*flap*(.3+.17*i)*sin(beat*.73-i*1.05+phase*1.7)*sweep;
          const tx=ax+gx*wave,ty=ay-drop+lift,tz=az+gz*wave,size=long(tx,ty,tz)||1;
          // Later links answer later. In still air the silk swings slowly, at speed it snaps straight.
          const follow=line.fresh?1:1-exp(-span*(15-1.2*i)*(.45+min(1,speed/14)));
          d[0]+=(tx/size-d[0])*follow;d[1]+=(ty/size-d[1])*follow;d[2]+=(tz/size-d[2])*follow;
          // It lies along the ground instead of going through it.
          const under=line.floor+.03-(y+d[1]*step);
          if(under>0)d[1]+=under/step;
          const l=1/(long(d[0],d[1],d[2])||1);
          d[0]*=l;d[1]*=l;d[2]*=l;
          // Carry the flat side along the band, then roll it a little, so that both faces catch the light in turn.
          const slant=sx*d[0]+sy*d[1]+sz*d[2];
          sx-=d[0]*slant;sy-=d[1]*slant;sz-=d[2]*slant;
          const sl=1/(long(sx,sy,sz)||1);
          sx*=sl;sy*=sl;sz*=sl;
          const roll=(calm?.3:1)*(.35+.1*i)*sin(beat*.5-i*.8+phase),c=cos(roll),r=sin(roll);
          const ox=sy*d[2]-sz*d[1],oy=sz*d[0]-sx*d[2],oz=sx*d[1]-sy*d[0];
          bone.setPosition(x,y,z);
          point(bone,sx*c+ox*r,sy*c+oy*r,sz*c+oz*r,d[0],d[1],d[2],ox*c-sx*r,oy*c-sy*r,oz*c-sz*r);
          bone.setScale(line.size,line.size*line.stretch,line.size);
          bone.updateWorldMatrix();
          x+=d[0]*step;y+=d[1]*step;z+=d[2]*step;
        }
        line.fresh=false;
      }
    },
    /** The bands start again behind their knots, as after a cut of the camera. */
    settle(){for(const line of lines){line.fresh=true;line.known=false;line.pace.fill(0);}},
    dispose(){mesh.removeFromParent();material.dispose();}
  };
}

/** Turns a bone so that its X, Y and Z point along three given directions at right angles: a, b and c. */
function point(bone:Bone3D,ax:number,ay:number,az:number,bx:number,by:number,bz:number,cx:number,cy:number,cz:number){
  const trace=ax+by+cz;
  if(trace>0){const s=.5/sqrt(trace+1);bone.setQuaternion((bz-cy)*s,(cx-az)*s,(ay-bx)*s,.25/s);}
  else if(ax>by&&ax>cz){const s=2*sqrt(1+ax-by-cz);bone.setQuaternion(.25*s,(bx+ay)/s,(cx+az)/s,(bz-cy)/s);}
  else if(by>cz){const s=2*sqrt(1+by-ax-cz);bone.setQuaternion((bx+ay)/s,.25*s,(cy+bz)/s,(cx-az)/s);}
  else{const s=2*sqrt(1+cz-ax-by);bone.setQuaternion((cx+az)/s,(cy+bz)/s,.25*s,(ay-bx)/s);}
}

/**
 * The knot of that name in a model, for a band to hang from. The still piece of the model that stands for the band there
 * is hidden. A model that a creator put in its place has no such knot and keeps its own look.
 */
export function knotOf(thing:PlayThing3D,name:string):Object3D|undefined {
  const knot=thing.node.getObjectByName(name);
  if(knot)knot.visible=false;
  return knot;
}
/** Where a knot is in the world. */
export function placeOf(knot:Object3D):Vec {
  knot.updateWorldMatrix();
  const m=knot.matrixWorld;
  return [m[12]!,m[13]!,m[14]!];
}
