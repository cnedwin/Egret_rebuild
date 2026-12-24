import type { Play3DGame, PlayTextOptions, Sprite } from '@egret/3d';
import type { WingContext, WingUiButtonOptions } from '@egret/wing/runtime';
import { H, W } from './stage.ts';

type Game=Play3DGame;
type Wing=WingContext<Game>;

/** The dark edge around every word that stands over the scene, so that it reads on sand, water and a bright sky. */
export const outline=0x0b222b;
/** How wide that edge is for a size of type, in quarters of a unit: finer on small words, whose strokes stay open. */
export const strokeOf=(size:number)=>Math.max(2.5,Math.round(size*.48)/4);

/** How far a plain ground runs on above and below the design, so that a phone held upright shows no edge of it. */
export const beyond=1100;

const placements=new Set<()=>void>();
/**
 * Places what depends on the shape of the screen: now, and again whenever main.ts tells of a change, until the scene
 * that asked for it ends.
 */
export function onScreen(w:Wing,place:()=>void) {
  placements.add(place);
  w.scenes.scope.use({dispose(){placements.delete(place);}});
  place();
}
export function arrangeScreen(){for(const place of placements)place();}

/**
 * Where the clear part of the screen ends, in the units of the 960 × 540 design. The race fills the window to every
 * edge (`fit: 'expand'`), so on a long phone the left edge lies below 0 and on a tablet the bottom below 540.
 */
export function screenEdges(g:Game) {
  const {x,y,width,height}=g.safe;
  return {left:x,right:x+width,top:y,bottom:y+height};
}
export type Toward={x?:'left'|'right';y?:'top'|'bottom'};
/**
 * How far an edge of the screen lies from the edge of the design. The design already leaves room at its foot for the
 * line a phone draws there, so the lower edge comes up by 12 units at most.
 */
export function shiftOf(g:Game,toward:Toward) {
  const at=screenEdges(g);
  return {x:toward.x==='left'?at.left:toward.x==='right'?at.right-W:0,
    y:toward.y==='top'?at.top:toward.y==='bottom'?Math.max(-12,at.bottom-H):0};
}
/** A layer that keeps to an edge or a corner of the screen. What is put in it is placed as on the 960 × 540 design. */
export function corner(g:Game,w:Wing,toward:Toward) {
  const layer=g.sprite(undefined,g.ui);
  layer.touchEnabled=false;
  onScreen(w,()=>{const {x,y}=shiftOf(g,toward);layer.x=x;layer.y=y;});
  return layer;
}
/** A layer as the options of `wing.ui.button` name it: Wing's types speak of the 2D engine's Sprite in a 3D game too. */
export const forButtons=(layer:Sprite)=>layer as unknown as NonNullable<WingUiButtonOptions['layer']>;
/** Words with the dark edge around them. The edge is part of a text's box, so they are set back by its width. */
export function edged(g:Game,value:string,x:number,y:number,size:number,options:PlayTextOptions={}) {
  const stroke=strokeOf(size),{align='left'}=options;
  return g.text(value,{x:x-(align==='left'?stroke:align==='right'?-stroke:0),y:y-stroke,size,
    stroke,strokeColor:outline,retainLastText:true,...options});
}
/** Keeps a picture or a plain ground of the design's size large enough to cover the whole screen. */
export function cover(g:Game,w:Wing,part:{x:number;y:number;scaleX:number;scaleY:number},stretch=false) {
  const {scaleX,scaleY}=part;
  onScreen(w,()=>{
    const {x,y,width,height}=g.screen,wide=width/W,tall=height/H,fill=Math.max(wide,tall);
    part.x=x+width/2;part.y=y+height/2;
    part.scaleX=scaleX*(stretch?wide:fill);part.scaleY=scaleY*(stretch?tall:fill);
  });
}
/** Where the pause button stands on the design. */
export const pauseAt={x:917,y:34};
/** Wing adds the pause button after the race is set up: it is found by its place and kept to the corner from then on. */
export function pinPause(g:Game) {
  const {x,y}=pauseAt;
  for(let i=g.ui.numChildren-1;i>=0;i--){
    const item=g.ui.getChildAt(i);
    if(!('label' in item)||item.x!==x||item.y!==y)continue;
    g.pin(item,{right:W-x-24,top:y-24});
    return item as ReturnType<Game['button']>;
  }
  return undefined;
}
