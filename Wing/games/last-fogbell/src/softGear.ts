import {Attribute3D,Bone3D,Mesh3D,Object3D,Skeleton3D,createGeometry3D,createSdfGeometry3D,createSdfRig3D,createSurfaceMaterial3D,sdfCapsule,sdfEllipsoid,sdfLathe,sdfPattern,sdfSubtract,sdfSweep,sdfTorus,sdfUnion} from '@egret/3d';
import type {Geometry3D,Material3D,SdfBone3D} from '@egret/3d';
import {cut,markOf} from './softGearCut.ts';
import type {Piece} from './softGearCut.ts';
import {kept} from './softGearMesh.ts';
import type {KeptMesh} from './softGearMesh.ts';

// The soft gear of the salvager: the oilskin hood, the woollen scarf, the straps of the pack. Each is one body carried
// along a curve, so that cloth bends without a seam, where blocks set end to end show a knot at every joint.
/** How each piece is shaped from its cut. */
const sew:Record<Piece,()=>Geometry3D>={
  hood(){
    const {crown,nape,seams,skirt,peak,face,mesh}=cut.hood;
    const round=sdfUnion([crown,nape].map(part=>sdfEllipsoid(part.size,part)),{smooth:.12});
    const taped=seams.at.map(([x,radius])=>
      sdfTorus(radius,seams.thick,{at:[x,crown.at[1],crown.at[2]],rotation:[0,0,Math.PI/2],color:seams.color}));
    // The face is cut out of the crown and its seams, and lined, so that the lenses sit in shade.
    const opened=sdfSubtract(sdfUnion([round,...taped],{smooth:.012}),sdfEllipsoid(face.size,face),{smooth:.03});
    const apron=sdfSubtract(sdfLathe(skirt.outline,{at:[0,0,-.03],color:skirt.color}),sdfEllipsoid([.7,.5,.45],{at:[0,.1,.5]}));
    return createSdfGeometry3D(sdfUnion([opened,sdfEllipsoid(peak.size,{at:peak.at,rotation:[peak.tilt,0,0],color:peak.color}),apron],{smooth:.03}),mesh);
  },
  strap(){
    const {path,thick,flat,colors,mesh}=cut.strap;
    return createSdfGeometry3D(sdfSweep(path,thick,{aspect:flat,facing:[0,0,1],colors}),mesh);
  },
  coils(){
    const {rings,knot,mesh}=cut.coils;
    return createSdfGeometry3D(sdfUnion([
      ...rings.map(ring=>sdfTorus(ring.radius,ring.thick,{at:ring.at,rotation:ring.turn,color:ring.color})),
      sdfEllipsoid(knot.size,knot)
    ],{smooth:.016}),mesh);
  },
  long:()=>looseEnd('long'),
  short:()=>looseEnd('short')
};
/** The points of a loose end that its bones start at, and the one the last of them ends at. */
function joints(piece:'long'|'short'){
  const {path,bones}=cut[piece];
  return Array.from({length:bones+1},(_,k)=>Math.round(k/bones*(path.length-1)));
}
function looseEnd(piece:'long'|'short'){
  const {path,width,flat,stripes,colors,mesh}=cut[piece],at=joints(piece);
  const cloth=sdfPattern(sdfSweep(path,width,{aspect:flat,facing:[0,0,1],color:colors[0]}),{kind:'stripes',axis:'y',...stripes,color:colors[1]});
  const chain:SdfBone3D[]=at.slice(1).map((next,k)=>({name:'j'+k,...(k?{parent:'j'+(k-1)}:{}),at:path[at[k]],parts:sdfCapsule(path[at[k]],path[next],width[at[k]]*.8)}));
  // The rig finds out which bones every point of the cloth follows.
  return createSdfRig3D(cloth,chain,{...mesh,blend:.1}).mesh.geometry;
}
/** Shapes a piece from its cut. `tests/soft-gear-mesh.mjs` does this for all of them and writes the meshes down. */
export function shape(piece:Piece){return sew[piece]();}

const letters='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** A mesh as it is written in `softGearMesh.ts`. Mini games and packaged games have no `atob`, so the text is read here. */
export function unfold({vertices,faces,low,span,jointed,data}:KeptMesh){
  const value=new Uint8Array(128);
  for(let i=0;i<64;i++)value[letters.charCodeAt(i)]=i;
  const raw=new Uint8Array(Math.floor(data.length*3/4)+3);
  for(let i=0,at=0;i<data.length;i+=4,at+=3){
    const word=value[data.charCodeAt(i)]<<18|value[data.charCodeAt(i+1)]<<12|value[data.charCodeAt(i+2)]<<6|value[data.charCodeAt(i+3)];
    raw[at]=word>>16;raw[at+1]=word>>8;raw[at+2]=word;
  }
  const n=vertices*3,positions=new Float32Array(n),normals=new Float32Array(n),colors=new Float32Array(n),indices=new Uint16Array(faces*3);
  let at=0;
  for(let i=0;i<n;i++,at+=2)positions[i]=low[i%3]+span[i%3]*(raw[at]|raw[at+1]<<8)/65535;
  for(let i=0;i<n;i++)normals[i]=raw[at++]/127.5-1;
  for(let i=0;i<n;i++){const level=raw[at++]/255;colors[i]=level*level;}
  for(let i=0;i<indices.length;i++,at+=2)indices[i]=raw[at]|raw[at+1]<<8;
  const geometry=createGeometry3D({positions,normals,colors,indices});
  if(jointed){
    geometry.setAttribute('joints',new Attribute3D(Uint16Array.from(raw.subarray(at,at+=vertices*4)),4));
    geometry.setAttribute('weights',new Attribute3D(Float32Array.from(raw.subarray(at,at+vertices*4),share=>share/255),4));
  }
  return geometry;
}
const meshes=new Map<Piece,Geometry3D>();
/**
 * The mesh of a piece, made once whatever the number of shifts. Shaping the cloth takes a fraction of a second in a
 * browser and seconds in a packaged game, so the mesh that was written down is used for as long as its cut stands.
 */
function sewn(piece:Piece){
  let mesh=meshes.get(piece);
  if(!mesh)meshes.set(piece,mesh=kept[piece]?.mark===markOf(piece)?unfold(kept[piece]):shape(piece));
  return mesh;
}
// The weave belongs to the part and moves with it, whichever way the salvager turns, rolls or climbs.
let wet:Material3D|undefined,knit:Material3D|undefined;
/** Waxed cloth that rain runs off: a fine weave under a wet film that catches the lamps. */
export function oilskin(){
  if(!wet){
    wet=createSurfaceMaterial3D({surface:'cloth',space:'object',scale:9,strength:.2,bump:.3,roughness:.5});
    wet.clearcoat=.6;wet.clearcoatRoughness=.3;
  }
  return wet;
}
/** Dry wool: a coarse weave without any shine. */
export function woollen(){
  return knit??=createSurfaceMaterial3D({surface:'cloth',space:'object',scale:24,strength:.34,bump:.6,roughness:.95});
}
function wear(parent:Object3D,geometry:Geometry3D,material:Material3D){
  const mesh=new Mesh3D(geometry,material);
  mesh.castShadow=mesh.receiveShadow=true;
  return parent.addChild(mesh);
}

export function putOnHood(head:Object3D){return wear(head,sewn('hood'),oilskin());}
export function buckleStraps(trunk:Object3D){
  const right=sewn('strap');
  // The left one is the same band seen in a mirror; the engine turns the faces of a mirrored mesh about.
  for(const side of [-1,1])wear(trunk,right,oilskin()).setScale(side,1,1);
}
export function windScarf(trunk:Object3D){return wear(trunk,sewn('coils'),woollen());}

interface Tail {root:Object3D;bones:Bone3D[];share:number[];phase:number;reach:number}
function tail(piece:'long'|'short',phase:number,reach:number):Tail{
  const {path}=cut[piece],at=joints(piece).slice(0,-1),root=new Object3D();
  const bones=at.map(()=>new Bone3D());
  bones.forEach((bone,k)=>{
    const from=k?path[at[k-1]]:[0,0,0],to=path[at[k]];
    bone.setPosition(to[0]-from[0],to[1]-from[1],to[2]-from[2]);
    (bones[k-1]??root).addChild(bone);
  });
  const mesh=wear(root,sewn(piece),woollen());
  mesh.frustumCulled=false;
  root.updateWorldMatrices(true);
  mesh.bind(new Skeleton3D(bones));
  const weight=bones.map((_,k)=>1-k*.14),sum=weight.reduce((a,b)=>a+b,0);
  return {root,bones,share:weight.map(w=>w/sum),phase,reach};
}

let ends:Tail[]|undefined;
/** The loose ends of the scarf. `flow` bends them: `lift` in radians away from the back, `lag` to the side of a turn. */
export function scarfTails(knot:Object3D){
  // One salvager is on stage at a time, so the ends are made once and move from one street to the next.
  const tails=ends??=[tail('long',0,1),tail('short',1.9,.8)];
  for(const {root} of tails)knot.addChild(root);
  return function flow(time:number,lift:number,lag:number,flutter:number){
    for(const {bones,share,phase,reach} of tails)bones.forEach((bone,k)=>{
      // The wave runs down the cloth and grows toward its free end.
      const wave=flutter*(.35+.65*(k+1)/bones.length);
      bone.setRotation(lift*reach*share[k]+wave*Math.sin(time*(5.2+lift*2.6)-k*1.15+phase),
        wave*.4*Math.sin(time*3.1-k*.9+phase),lag*.55*share[k]*bones.length*.5+wave*.55*Math.sin(time*2.3-k*.8+phase*1.7));
    });
  };
}

const done=new WeakSet<Geometry3D>();
/** Cloth and rubber round off where faces meet at less than `degrees`; boxes and buckles keep their edges. */
export function soften<T extends Object3D>(node:T,degrees=52){
  const least=Math.cos(degrees*Math.PI/180);
  node.traverse(part=>{
    if(!(part instanceof Mesh3D)||done.has(part.geometry)||part.geometry.index)return;
    done.add(part.geometry);
    const spots=part.geometry.getAttribute('position'),facing=part.geometry.getAttribute('normal');
    if(!spots||!facing)return;
    const p=spots.data,flat=Float32Array.from(facing.data),meeting=new Map<string,number[]>();
    const key=(i:number)=>`${Math.round(p[i]*4096)},${Math.round(p[i+1]*4096)},${Math.round(p[i+2]*4096)}`;
    for(let i=0;i<p.length;i+=3){const k=key(i),list=meeting.get(k);if(list)list.push(i);else meeting.set(k,[i]);}
    for(const list of meeting.values())for(const i of list){
      let x=0,y=0,z=0;
      for(const j of list)if(flat[i]*flat[j]+flat[i+1]*flat[j+1]+flat[i+2]*flat[j+2]>=least){x+=flat[j];y+=flat[j+1];z+=flat[j+2];}
      const length=Math.hypot(x,y,z)||1;
      facing.data[i]=x/length;facing.data[i+1]=y/length;facing.data[i+2]=z/length;
    }
    facing.touch();
  });
  return node;
}
/** The oilskin in place of the plain paint of a part made of blocks; what glows or is metal keeps its own. */
export function waxed<T extends Object3D>(node:T){
  node.traverse(part=>{
    if(part instanceof Mesh3D&&!Array.isArray(part.material)&&part.material.shading!=='unlit'&&part.material.roughness>.8)part.material=oilskin();
  });
  return node;
}
