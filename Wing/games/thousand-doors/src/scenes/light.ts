import { Bitmap, NineSliceBitmap, createSharedMaterial2D, type PlayGame, type SharedMaterial2D, type Sprite } from '@egret/2d';

type Lease=Awaited<ReturnType<PlayGame['browser']['textureFromPixels']>>;

/** Every light of the street is one picture: a white dot that fades towards its rim as a bell curve does. It is coloured,
 * stretched to its size and added to what lies under it, so the paving itself grows brighter, as beside a lamp. It is
 * smooth at any size, takes none of the few filters of a frame, and is two triangles, where a gradient is a hundred or
 * more. A web page draws both; a native app has room for about 350 KB of corners in a frame, and dozens of lights fit. */
const SIDE=128, HALF=SIDE/2, RIM=HALF-1;
const dots=new WeakMap<PlayGame,{ready:Promise<Lease>;lease?:Lease}>();
function softDot(game:PlayGame) {
  const kept=dots.get(game);
  if(kept) return kept;
  const pixels=new Uint8Array(4*SIDE*SIDE).fill(255),last=Math.exp(-4.5);
  for(let i=0;i<SIDE*SIDE;i++) {
    const r=Math.hypot(i%SIDE+.5-HALF,Math.floor(i/SIDE)+.5-HALF)/RIM;
    pixels[4*i+3]=Math.round(255*Math.max(0,(Math.exp(-4.5*r*r)-last)/(1-last)));
  }
  const entry:{ready:Promise<Lease>;lease?:Lease}={
    ready:game.browser.textureFromPixels(SIDE,SIDE,pixels).then(lease=>entry.lease=lease)
  };
  dots.set(game,entry);
  entry.ready.catch(()=>dots.delete(game));
  return entry;
}
/** Hands over the dot, at once where it is ready, as it is after the first frame of the game. */
function withDot(game:PlayGame,node:Sprite,show:(lease:Lease)=>void) {
  const {lease,ready}=softDot(game);
  if(lease) show(lease);
  else void ready.then(made=>{if(!node.isDisposed) show(made);}).catch(()=>{ /* The street is drawn without its lights. */ });
}

const hues=new Map<number,SharedMaterial2D>();
/** One colour, added. A material multiplies light, and a colour is written as the screen shows it. */
function hue(color:number) {
  let made=hues.get(color);
  if(!made) {
    const light=[16,8,0].map(shift=>(color>>shift&255)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    hues.set(color,made=createSharedMaterial2D({blend:'add-accumulate',light:[...light,1]}));
  }
  return made;
}

/** A light on a mount of its own, which moves, fades and grows as any sprite does. `set` gives it a colour, a strength
 * from 0 to 1, and how far it reaches from its middle, across and down. */
export function makeLight(game:PlayGame,layer:Sprite) {
  const node=game.sprite(undefined,layer);
  let dot:Bitmap|undefined,paint=(_:Bitmap)=>{};
  withDot(game,node,lease=>{
    dot=new Bitmap(lease);
    dot.anchorOffsetX=dot.anchorOffsetY=HALF;
    node.addChildAt(dot,0);
    paint(dot);
  });
  return {node,set(color:number,strength:number,across:number,down=across) {
    paint=picture=>{
      picture.sharedMaterial=hue(color);picture.alpha=strength;
      picture.scaleX=across/RIM;picture.scaleY=down/RIM;
    };
    if(dot) paint(dot);
  }};
}

/** A lamp in the street: a light that keeps its look. */
export function lampLight(game:PlayGame,layer:Sprite,x:number,y:number,across:number,down:number,strength:number,color=0xff9a3c) {
  const {node,set}=makeLight(game,layer);
  set(color,strength,across,down);
  node.x=x;node.y=y;
  return node;
}

/** A spark that drifts: a warm light with a small white-hot one in it. */
export function ember(game:PlayGame,layer:Sprite,reach:number,color:number) {
  const spark=lampLight(game,layer,0,0,reach,reach,.85,color);
  lampLight(game,spark,0,0,reach*.36,reach*.36,1,0xffeec4);
  return spark;
}

/** Light that stands around a plate, `reach` wide: the same dot, parted in its middle and drawn out to the size of the
 * plate, so it is even along the sides and round at the corners. */
export function aura(game:PlayGame,node:Sprite,color:number,strength:number,x:number,y:number,width:number,height:number,reach:number) {
  withDot(game,node,lease=>{
    const scale=(reach+10)/RIM;
    const rim=new NineSliceBitmap(lease,{width:(width+2*reach)/scale,height:(height+2*reach)/scale,
      insets:{left:RIM,top:RIM,right:RIM,bottom:RIM}});
    rim.scaleX=rim.scaleY=scale;
    rim.x=x-reach;rim.y=y-reach;
    rim.sharedMaterial=hue(color);rim.alpha=strength;
    node.addChildAt(rim,0);
  });
}

/** A band of light with soft sides, as a burning fuse: the middle line of the same dot, drawn out along one of the axes.
 * `set` lays it from (x, y) `length` far, `reach` to each side. */
export function makeBand(game:PlayGame,layer:Sprite,color:number,across:boolean) {
  const node=game.sprite(undefined,layer);
  withDot(game,node,lease=>{
    const strip=new Bitmap(lease);
    strip.sourceRect=across?{x:HALF-1,y:0,width:2,height:SIDE}:{x:0,y:HALF-1,width:SIDE,height:2};
    if(across) strip.anchorOffsetY=HALF; else strip.anchorOffsetX=HALF;
    strip.sharedMaterial=hue(color);
    node.addChild(strip);
  });
  return {node,set(x:number,y:number,length:number,reach:number,strength:number) {
    node.x=x;node.y=y;node.alpha=strength;
    node.scaleX=across?length/2:reach/RIM;
    node.scaleY=across?reach/RIM:length/2;
  }};
}
