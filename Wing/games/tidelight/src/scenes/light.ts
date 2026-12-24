import type { createSharedMaterial2D, createTexturedGeometry2D, Mesh2D, PlayGame, Sprite } from '@egret/2d';

interface Point {x:number;y:number}
interface Tools {
  createSharedMaterial2D:typeof createSharedMaterial2D;
  createTexturedGeometry2D:typeof createTexturedGeometry2D;
  Mesh2D:typeof Mesh2D;
}

// Every light of the game is a part of one picture, painted here in code: white, so that each takes its colour from
// where it is used. A light is then one small rectangle, in a browser as in an installed game, however soft it is.
const across=512,down=256;
type Ring='ring'|'marks'|'wave';
type Kind='glow'|'star'|'band'|'thread'|'melt'|'tail'|Ring;
const places:Record<Kind,readonly [x:number,y:number,width:number,height:number]>={
  glow:[0,0,128,128],star:[128,0,128,128],
  band:[0,128,64,128],thread:[64,128,64,128],melt:[128,128,64,128],tail:[192,128,64,128],
  ring:[256,0,128,128],marks:[384,0,128,128],wave:[256,128,128,128],
};
/** Across a wide light: strongest in its middle, nothing at its sides. */
const wide=(v:number)=>Math.exp(-6.4*v*v)*(1-v*v);
/** Across a beam: full in its middle, with soft sides. */
const firm=(v:number)=>{const t=Math.min(1,(1-Math.abs(v))/.68);return t*t*(3-2*t);};
/** How a light goes out on its way, from 1 at its start to 0 at its end. */
const out=(u:number)=>1-((u+1)/2)**1.7;
/** A thin line around the middle at .9, `half` as wide to each side. Each quarter of it is `long` radians, or it is whole. */
const line=(u:number,v:number,half:number,long=0)=>{
  // Its sides and its ends are one pixel soft.
  const r=Math.hypot(u,v),side=Math.min(1,(half-Math.abs(r-.9))*64+.5);
  if(side<=0 || !long) return Math.max(0,side);
  const turn=Math.PI/2,at=((Math.atan2(v,u)%turn)+turn)%turn-.2;
  return side*Math.max(0,Math.min(1,Math.min(at,long-at)*r*64+.5));
};
const rays=Array.from({length:8},(_,i)=>({c:Math.cos(i*Math.PI/4),s:Math.sin(i*Math.PI/4),reach:i%2 ? .5 : 1,half:i%2 ? .06 : .085}));
/** How strong each light is, `u` along it and `v` across it, both from -1 to 1. */
const strength:Record<Kind,(u:number,v:number)=>number>={
  glow(u,v) {const r=Math.hypot(u,v);return r<1 ? Math.exp(-2.9*r)*(1-r**3) : 0;},
  star(u,v) {
    let most=0;
    for(const {c,s,reach,half} of rays) {
      const along=(u*c+v*s)/reach;
      if(along<=0 || along>=1) continue;
      const across=Math.abs(v*c-u*s)/(half*(1-along));
      if(across<1) most=Math.max(most,(1-along)**1.3*(1-across*across));
    }
    return most;
  },
  band:(_,v)=>wide(v),
  thread:(_,v)=>firm(v),
  melt:(u,v)=>wide(v)*out(u),
  tail:(u,v)=>firm(v)*out(u),
  ring:(u,v)=>line(u,v,.033,1.34),
  marks:(u,v)=>line(u,v,.022,.62),
  wave:(u,v)=>line(u,v,.036),
};

type Print=Awaited<ReturnType<PlayGame['browser']['textureFromPixels']>>;
let tools:Tools|undefined,print:Print|undefined,owner:unknown;
/**
 * Paints the picture of the lights, once for a game. The page hands the engine's tools in, so that the optics can be
 * tested without the engine.
 */
export async function paintLights(game:PlayGame,made:Tools) {
  // Each screen sets the game up again. Its scope stays the same, and the picture lasts as long.
  if(owner===game.scope) return;
  const pixels=new Uint8ClampedArray(across*down*4).fill(255);
  for(const kind of Object.keys(places) as Kind[]) {
    const [left,top,width,height]=places[kind];
    for(let y=0;y<height;y++) for(let x=0;x<width;x++)
      pixels[((top+y)*across+left+x)*4+3]=255*strength[kind]((x+.5)/width*2-1,(y+.5)/height*2-1);
  }
  print=await game.browser.textureFromPixels(across,down,pixels);
  tools=made;owner=game.scope;
}

const linear=new Map<number,readonly [number,number,number]>();
/** The engine takes the colours of a corner as light, not as the codes of a screen. */
function lightOf(color:number) {
  let made=linear.get(color);
  if(!made) {
    const channel=(shift:number)=>{const c=(color>>shift&255)/255;return c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4;};
    linear.set(color,made=[channel(16),channel(8),channel(0)]);
  }
  return made;
}

/** Colours a white picture, such as the ribbon at the mouth of a lamp. It is the material of the picture, not a filter. */
export function dye(sprite:Sprite,color:number) {
  if(tools) sprite.sharedMaterial=tools.createSharedMaterial2D({filter:'linear',light:[...lightOf(color),1]});
}

let corners=new Uint16Array(0);
function cornersFor(count:number) {
  if(corners.length<count*6) {
    corners=new Uint16Array(Math.max(count,corners.length/3)*6);
    for(let i=0;i<corners.length/6;i++) corners.set([4*i,4*i+1,4*i+2,4*i,4*i+2,4*i+3],6*i);
  }
  return corners.subarray(0,count*6);
}

/** The lights of one layer. They are drawn together, so that a hundred of them cost hardly more than one. */
export interface Lamp {
  /** What holds them: move it, fade it, or hide it. */
  readonly node:Mesh2D|Sprite;
  /** Shows what `paint` asks for in place of what was there. */
  draw(paint:(brush:Brush)=>void):void;
}
export interface Brush {
  /** Light around a point, bright in its middle and gone at `radius`. */
  glow(x:number,y:number,radius:number,color:number,power:number):void;
  /** Four long rays and four short ones, pale at their heart. `turn` is how far they are turned, in radians. */
  star(x:number,y:number,reach:number,color:number,power:number,turn?:number):void;
  /** A thin line around a point: `ring` in four long parts, `marks` in four short ones, `wave` whole. */
  ring(x:number,y:number,radius:number,color:number,power:number,kind:Ring):void;
  /** Light along a line, `half` as wide to each side. `ends` lets it go out on its way from `a` to `b`. */
  band(a:Point,b:Point,half:number,color:number,power:number,ends?:boolean):void;
  /** As `band`, but full in its middle: the beam itself. */
  thread(a:Point,b:Point,half:number,color:number,power:number,ends?:boolean):void;
}

/** A layer of lights that add to what is under them, or, without `adds`, that cover it. */
export function createLamp(game:PlayGame,layer:Sprite,adds=true):Lamp {
  if(!tools || !print) return {node:game.sprite(undefined,layer),draw() {}};
  const {createTexturedGeometry2D,createSharedMaterial2D,Mesh2D}=tools, page=print;
  let count=0,room=8;
  let xy=new Float32Array(room*8),uv=new Float32Array(room*8),rgba=new Float32Array(room*16);
  const larger=(from:Float32Array<ArrayBuffer>)=>{const to=new Float32Array(from.length*2);to.set(from);return to;};
  function part(kind:Kind,ax:number,ay:number,bx:number,by:number,half:number,color:number,power:number) {
    const long=Math.hypot(bx-ax,by-ay), opacity=Math.min(1,power);
    if(long<.01 || opacity<=.002) return;
    if(count===room) {room*=2;xy=larger(xy);uv=larger(uv);rgba=larger(rgba);}
    const nx=(ay-by)/long*half, ny=(bx-ax)/long*half, i=count*8;
    xy.set([ax-nx,ay-ny,bx-nx,by-ny,bx+nx,by+ny,ax+nx,ay+ny],i);
    // Half a texel inside its place, so that no light takes from the one beside it.
    const [left,top,width,height]=places[kind];
    const u=(left+.5)/across,v=(top+.5)/down,r=(left+width-.5)/across,b=(top+height-.5)/down;
    uv.set([u,v,r,v,r,b,u,b],i);
    const light=lightOf(color);
    for(let corner=0;corner<4;corner++) {
      const at=i*2+corner*4;
      rgba[at]=light[0];rgba[at+1]=light[1];rgba[at+2]=light[2];rgba[at+3]=opacity;
    }
    count++;
  }
  const brush:Brush={
    glow(x,y,radius,color,power) {part('glow',x-radius,y,x+radius,y,radius,color,power);},
    star(x,y,reach,color,power,turn=0) {
      const c=Math.cos(turn)*reach,s=Math.sin(turn)*reach;
      part('star',x-c,y-s,x+c,y+s,reach,color,power*.62);
      part('star',x-c*.6,y-s*.6,x+c*.6,y+s*.6,reach*.6,0xfffdf0,power*.85);
    },
    ring(x,y,radius,color,power,kind) {part(kind,x-radius/.9,y,x+radius/.9,y,radius/.9,color,power);},
    band(a,b,half,color,power,ends) {part(ends ? 'melt' : 'band',a.x,a.y,b.x,b.y,half,color,power);},
    thread(a,b,half,color,power,ends) {part(ends ? 'tail' : 'thread',a.x,a.y,b.x,b.y,half,color,power);},
  };
  function shape() {
    // A mesh has at least one part. An empty layer has one without a size.
    const n=Math.max(1,count);
    if(!count) xy.fill(0,0,8);
    return createTexturedGeometry2D({positions:xy.subarray(0,n*8),uvs:uv.subarray(0,n*8),
      lightColors:rgba.subarray(0,n*16),indices:cornersFor(n)});
  }
  const node=layer.addChild(new Mesh2D(page,shape()));
  node.sharedMaterial=createSharedMaterial2D({filter:'linear',blend:adds ? 'add-accumulate' : 'normal'});
  let empty=true;
  return {node,draw(paint) {
    count=0;paint(brush);
    if(!count && empty) return;
    empty=!count;
    node.setContent(page,shape());
  }};
}
