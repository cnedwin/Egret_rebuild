import { Bitmap, createSharedMaterial2D, type Graphics, type PlayGame, type PlayText, type Sprite } from '@egret/2d';
import type { Shelf } from './shelf.ts';

const ivory=0xfff6d8;
/** How large a painted light is. It is scaled from there. */
export const lightRadius=64;

/**
 * How wide an outline around letters of this size is. In quarters of a unit, because a canvas keeps those exactly and
 * the engine refuses words whose outline came back rounded.
 */
export const rim=(size:number, share=.155)=>Math.max(2.5,Math.round(size*share*4)/4);

/**
 * One round light: the colour, fading to nothing at the rim, and a hot heart. Any size, no steps between its rings.
 * Each of the two fades in one colour, because a gradient from one colour to another is cut into many more rings. For
 * lights that hang in one place. One that flies, or one of a dozen, is a `paintedLight`.
 */
export function glowDisc(p:Graphics, x:number, y:number, radius:number, color:number, strength=1) {
  const heart=radius*.34;
  p.beginRadialGradientFill(x,y,radius,[
    {offset:0,color,alpha:.86*strength},{offset:.42,color,alpha:.4*strength},{offset:1,color,alpha:0}
  ]).drawCircle(x,y,radius).endFill()
    .beginRadialGradientFill(x,y,heart,[
      {offset:0,color:ivory,alpha:.88*strength},{offset:1,color:ivory,alpha:0}
    ]).drawCircle(x,y,heart).endFill();
}

/** A light without a heart: one fade, and a third of the triangles. */
export function glint(p:Graphics, x:number, y:number, radius:number, color:number, strength=1) {
  p.beginRadialGradientFill(x,y,radius,[{offset:0,color,alpha:.86*strength},{offset:1,color,alpha:0}])
    .drawCircle(x,y,radius).endFill();
}

/** `glowDisc` as a node that adds to what is under it. */
export function lightOf(game:PlayGame, layer:Sprite, color:number, radius:number) {
  const node=game.sprite(p=>glowDisc(p,0,0,radius,color),layer);
  node.blendMode='add';
  node.touchEnabled=false;
  return node;
}

/** Dots across a painted light. It has no edge, so it may be shown many times larger than it was painted. */
const dots=64;
/** Adds to what is under it, and runs from dot to dot. */
const glow=createSharedMaterial2D({blend:'add-accumulate',filter:'linear-srgb'});
type Painted=ReturnType<PlayGame['browser']['textureFromPixels']>;
const painted=new WeakMap<PlayGame,Map<string,Painted>>();

/**
 * A light as a small picture, painted here dot by dot, so there is no file to load. It takes two triangles where
 * `glowDisc` takes 176, and a chain has a dozen of them in the air. Each colour is painted once in a game. The node is
 * `lightRadius` wide on every side of its middle; a `hot` one has an ivory heart.
 */
export function paintedLight(game:PlayGame, layer:Sprite, color:number, hot:boolean) {
  const node=game.sprite(undefined,layer), key=(hot ? 'hot' : 'light')+color;
  node.touchEnabled=node.touchChildren=false;
  let kept=painted.get(game);
  if(!kept) painted.set(game,kept=new Map());
  let picture=kept.get(key);
  if(!picture) {
    const pixels=new Uint8Array(4*dots*dots), half=dots/2;
    const channel=(from:number, shift:number)=>from>>shift & 255, soft=(t:number)=>t<=0 ? 0 : t*t*(3-2*t);
    for(let i=0;i<dots*dots;i++) {
      const near=1-Math.hypot(i%dots+.5-half,Math.floor(i/dots)+.5-half)/half;
      if(near<=0) continue;
      const fade=hot ? .9*near**1.5 : .95*soft(near), heart=hot ? .88*soft((near-.62)/.38) : 0, all=Math.min(1,fade+heart);
      [16,8,0].forEach((shift,j)=>{
        pixels[4*i+j]=Math.min(255,Math.round((channel(color,shift)*fade+channel(ivory,shift)*heart)/all));
      });
      pixels[4*i+3]=Math.round(255*all);
    }
    kept.set(key,picture=game.browser.textureFromPixels(dots,dots,pixels));
  }
  void picture.then(lease=>{
    if(node.isDisposed) return;
    const light=new Bitmap(lease);
    light.sharedMaterial=glow;
    light.x=light.y=-lightRadius;
    light.width=light.height=2*lightRadius;
    node.addChild(light);
  },()=>{});
  return node;
}

export interface Saying {
  color:number; size:number; rise?:number; seconds?:number; light?:number;
  /** From where to where across the page the words may reach. */
  room?:readonly [number,number];
}
/**
 * Amounts that jump out of the duel. Their outline carries them over a bright portrait, in a browser and in a package.
 * The node it gives back stays where it was put, whatever the words do in it, so a later amount can lift it.
 */
export function sayAmount(game:PlayGame, shelf:Shelf, layer:Sprite, words:string, x:number, y:number,
    {color,size,rise=22,seconds=.78,light,room=[0,450]}:Saying):Sprite {
  const calm=game.reducedMotion;
  const seat=game.sprite(undefined,layer), root=game.sprite(undefined,seat);
  seat.y=y;
  seat.touchEnabled=seat.touchChildren=false;
  if(light!==undefined && !calm) {
    const burst=shelf.light(root,light), wide=size*1.9/lightRadius;
    burst.scaleX=burst.scaleY=.4*wide;
    game.tween(burst).to({scaleX:1.15*wide,scaleY:1.15*wide},.12,'quadOut').to({alpha:0},.3,'quadOut');
  }
  const label:PlayText=shelf.text(words,{x:0,y:0,layer:root,size,color,bold:true,align:'center',baseline:'middle',
    stroke:rim(size),strokeColor:0x2a0d08});
  // Wide words stay inside their room, also at the largest size they jump to.
  const [from,to]=room, jump=Math.min(1.22,(to-from-2)/label.width), half=label.width*jump/2+1;
  seat.x=Math.max(from+half,Math.min(to-half,x));
  if(calm) game.tween(root).wait(seconds*.7).to({alpha:0},seconds*.3,'linear');
  else {
    label.scaleX=label.scaleY=.45;
    game.tween(label).to({scaleX:jump,scaleY:jump},.09,'quadOut').to({scaleX:1,scaleY:1},.12,'quadOut');
    game.tween(root).wait(.12).to({y:-rise},seconds-.12,'quadOut');
    game.after(seconds*.66,()=>{if(!root.isDisposed) game.tween(root).to({alpha:0},seconds*.34,'linear');});
  }
  game.after(seconds+.05,()=>{if(!seat.isDisposed) shelf.remove(seat);});
  return seat;
}
