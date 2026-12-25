import type { createSharedMaterial2D, createTexturedGeometry2D, Mesh2D, PlayGame, Sprite } from '@egret/2d';
import type { BoardLayout } from '../data.ts';
import { density } from './room.ts';

/** What `main.ts` hands in of the engine, so that the counter can be tested without it. */
interface Tools {
  createSharedMaterial2D:typeof createSharedMaterial2D;
  createTexturedGeometry2D:typeof createTexturedGeometry2D;
  Mesh2D:typeof Mesh2D;
}
/** What stands on the counter many times over: wells, their flower, what lies under and on a dish, and the ticks of a ticket. */
export type Stamp='pale'|'warm'|'flower'|'shadow'|'jade'|'crimson'|'saucer'|'seal'|'tick';
export interface Place {readonly stamp:Stamp;readonly x:number;readonly y:number}

/** How far a point is outside of a shape, in units. Inside it is below zero. */
type Shape=(x:number,y:number)=>number;
/** One layer of paint. `soft` is how wide it fades at its edge; without it that is one pixel. */
interface Coat {readonly shape:Shape;readonly color:number;readonly alpha?:number;readonly soft?:number}
interface Design {readonly left:number;readonly top:number;readonly width:number;readonly height:number;readonly coats:readonly Coat[]}

const oval=(x:number,y:number,rx:number,ry=rx):Shape=>(px,py)=>{
  const u=(px-x)/rx,v=(py-y)/ry,k=Math.hypot(u,v);
  return k<.0001 ? -Math.min(rx,ry) : k*(k-1)/Math.hypot(u/rx,v/ry);
};
const slab=(left:number,top:number,width:number,height:number,corner:number):Shape=>(px,py)=>{
  const x=Math.abs(px-left-width/2)-width/2+corner,y=Math.abs(py-top-height/2)-height/2+corner;
  return Math.hypot(Math.max(x,0),Math.max(y,0))+Math.min(Math.max(x,y),0)-corner;
};
const stroke=(width:number,...points:readonly (readonly [number,number])[]):Shape=>(px,py)=>{
  let least=Infinity;
  for(let i=1;i<points.length;i++) {
    const [ax,ay]=points[i-1],dx=points[i][0]-ax,dy=points[i][1]-ay;
    const t=Math.max(0,Math.min(1,((px-ax)*dx+(py-ay)*dy)/(dx*dx+dy*dy)));
    least=Math.min(least,Math.hypot(px-ax-t*dx,py-ay-t*dy));
  }
  return least-width/2;
};

/** Every stamp around the point it is put at, in the units of the design. */
function designs(b:BoardLayout):Record<Stamp,Design> {
  const w=b.cellWidth-2,h=b.cellHeight-2;
  const well=(glaze:number):Design=>({left:-w/2-2,top:-h/2-1,width:w+4,height:h+3,coats:[
    {shape:slab(-w/2-1,-h/2,w+2,h+1,4),color:0x623626,alpha:.27},
    {shape:slab(-w/2,-h/2,w,h,4),color:0xc48b53,alpha:.69},
    {shape:slab(-w/2,-h/2,w,h-1,4),color:glaze,alpha:.89},
    {shape:slab(-w/2+7,-h/2+1.5,w-14,1,0),color:0xfff3c8,alpha:.81},
  ]});
  // Enamel: a pale rim, and a little of the lantern light on its upper half.
  const badge=(face:number):Design=>({left:-13,top:-13,width:26,height:27,coats:[
    {shape:oval(0,1,11.2),color:0x2a0f06,alpha:.4,soft:3},
    {shape:oval(0,0,10.95),color:0xffddb0},
    {shape:oval(0,0,10.05),color:face},
    {shape:oval(0,-4.6,6.6,3.2),color:0xffffff,alpha:.17,soft:3},
  ]});
  return {
    pale:well(0xfff1cf),
    warm:well(0xffe9c3),
    flower:{left:-8,top:-8,width:16,height:16,
      coats:[[4,0],[-4,0],[0,4],[0,-4]].map(([x,y])=>({shape:oval(x,y,2.5),color:0xa45521,alpha:.08}))},
    shadow:{left:-25,top:3,width:50,height:20,coats:[{shape:oval(0,13,20,5.5),color:0x43190c,alpha:.43,soft:7}]},
    jade:badge(0x075554),
    crimson:badge(0xaa341e),
    // The celadon saucer under a dish that the order will take.
    saucer:{left:-29,top:-24,width:58,height:51,coats:[
      {shape:oval(0,3,25,20.5),color:0x77351e,alpha:.42,soft:5},
      {shape:oval(0,-.5,26,21.5),color:0x145956},
      {shape:oval(0,-.5,24.8,20.3),color:0xffd18c},
      {shape:oval(0,-.5,23.2,18.7),color:0x145956},
      {shape:oval(0,0,21,17),color:0xfff5ce},
    ]},
    seal:{left:-28,top:-24,width:19,height:19,coats:[
      {shape:slab(-26,-22,15,15,2.5),color:0xb93819},
      {shape:stroke(2.1,[-23,-15],[-20,-12],[-15,-18]),color:0xfff8d8},
    ]},
    tick:{left:-8,top:-8,width:16,height:16,coats:[
      {shape:oval(0,0,6.6),color:0xfff3d3},
      {shape:oval(0,0,5.6),color:0x147a58},
      {shape:stroke(1.7,[-2.6,.2],[-.7,2.1],[2.8,-2]),color:0xffffff},
    ]},
  };
}

const light=(code:number)=>{const c=code/255;return c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4;};
/** Lays the coats over each other as the engine would: it mixes light, not the codes of a screen. */
function paint({left,top,coats}:Design,fine:number,wide:number,tall:number,put:(x:number,y:number,r:number,g:number,b:number,a:number)=>void) {
  const layers=coats.map(({shape,color,alpha=1,soft=0})=>({shape,alpha,edge:Math.max(soft,1/fine),
    r:light(color>>16&255),g:light(color>>8&255),b:light(color&255)}));
  const code=(c:number)=>255*(c<=.0031308 ? c*12.92 : 1.055*c**(1/2.4)-.055);
  for(let y=0;y<tall;y++)for(let x=0;x<wide;x++) {
    let r=0,g=0,b=0,a=0;
    for(const one of layers) {
      const t=Math.max(0,Math.min(1,.5-one.shape(left+(x+.5)/fine,top+(y+.5)/fine)/one.edge));
      if(!t)continue;
      const k=one.alpha*(one.edge>1/fine ? t*t*(3-2*t) : t);
      r+=(one.r-r)*k;g+=(one.g-g)*k;b+=(one.b-b)*k;a+=(1-a)*k;
    }
    if(a>0)put(x,y,code(r/a),code(g/a),code(b/a),255*a);
  }
}

type Page=Awaited<ReturnType<PlayGame['browser']['textureFromPixels']>>;
type Geometry=ReturnType<typeof createTexturedGeometry2D>;
interface Cut extends Design {readonly u:number;readonly v:number;readonly across:number;readonly down:number}
interface Sheet {readonly page:Page;readonly cuts:Record<Stamp,Cut>;readonly tools:Tools;
  readonly material:ReturnType<typeof createSharedMaterial2D>;readonly single:Map<Stamp,Geometry>}
let sheet:Sheet|undefined,owner:unknown;

/** Paints every stamp into one picture, once for a game. A stamp is then four corners, where drawing it took hundreds. */
export async function cutStamps(game:PlayGame,b:BoardLayout,tools:Tools) {
  // Each page of the market sets the game up again. Its scope stays the same, and the picture lasts as long.
  if(owner===game.scope)return;
  // Two pixels to a unit at least, and as many as the window has.
  const fine=Math.max(2,density(game));
  const all=Object.entries(designs(b)) as [Stamp,Design][];
  const places=all.map(([stamp,one])=>({stamp,one,wide:Math.ceil(one.width*fine),tall:Math.ceil(one.height*fine),x:0,y:0}))
    .sort((a,c)=>c.tall-a.tall);
  const across=Math.max(512,...places.map(p=>p.wide));
  let x=0,y=0,row=0;
  for(const p of places) {
    if(x+p.wide>across) {x=0;y+=row;row=0;}
    p.x=x;p.y=y;x+=p.wide;row=Math.max(row,p.tall);
  }
  const down=y+row,pixels=new Uint8ClampedArray(across*down*4);
  const cuts={} as Record<Stamp,Cut>;
  for(const {stamp,one,wide,tall,x:left,y:top} of places) {
    paint(one,fine,wide,tall,(px,py,r,g,b_,a)=>pixels.set([r,g,b_,a],((top+py)*across+left+px)*4));
    cuts[stamp]={...one,u:left/across,v:top/down,across:one.width*fine/across,down:one.height*fine/down};
  }
  const page=await game.browser.textureFromPixels(across,down,pixels);
  sheet={page,cuts,tools,material:tools.createSharedMaterial2D({filter:'linear'}),single:new Map()};
  owner=game.scope;
}

function shape({cuts,tools}:Sheet,places:readonly Place[]) {
  // A mesh has at least one part. An empty one has no size.
  const n=Math.max(1,places.length);
  const positions=new Float32Array(n*8),uvs=new Float32Array(n*8),indices=new Uint16Array(n*6);
  for(let i=0;i<n;i++)indices.set([4*i,4*i+1,4*i+2,4*i,4*i+2,4*i+3],6*i);
  for(const [i,place] of places.entries()) {
    const cut=cuts[place.stamp],x=place.x+cut.left,y=place.y+cut.top,r=x+cut.width,f=y+cut.height;
    positions.set([x,y,r,y,r,f,x,f],i*8);
    uvs.set([cut.u,cut.v,cut.u+cut.across,cut.v,cut.u+cut.across,cut.v+cut.down,cut.u,cut.v+cut.down],i*8);
  }
  return tools.createTexturedGeometry2D({positions,uvs,lightColors:new Float32Array(n*16).fill(1),indices});
}
function mesh(on:Sheet,layer:Sprite,geometry:Geometry) {
  const node=layer.addChild(new on.tools.Mesh2D(on.page,geometry));
  node.sharedMaterial=on.material;
  return node;
}

/** One stamp on `layer`, at (x, y). */
export function stamp(game:PlayGame,layer:Sprite,kind:Stamp,x=0,y=0) {
  if(!sheet)return game.sprite(undefined,layer);
  let geometry=sheet.single.get(kind);
  if(!geometry)sheet.single.set(kind,geometry=shape(sheet,[{stamp:kind,x:0,y:0}]));
  const node=mesh(sheet,layer,geometry);
  node.x=x;node.y=y;
  return node;
}
/** Any number of stamps that are drawn as one: `put` says which, and where. */
export function stampLayer(game:PlayGame,layer:Sprite) {
  const on=sheet;
  if(!on)return {node:game.sprite(undefined,layer),put(_places:readonly Place[]) {}};
  const node=mesh(on,layer,shape(on,[]));
  return {node,put(places:readonly Place[]) {node.visible=places.length>0;node.setContent(on.page,shape(on,places));}};
}
