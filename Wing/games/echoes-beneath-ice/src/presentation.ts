import type { Play3DGame,PlayText } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { installArt } from './hudArt.ts';
import { theme,phoneTheme } from './interfaceLayout.ts';
import { H,W } from './stage.ts';

export type Game = Play3DGame;
export type Wing = WingContext<Game>;
export { theme,phoneTheme };

/** The dark edge around every word, so that it reads over ice, snow and a flash without a plate behind it. */
export const outline = 0x07131f;
const FONTS='"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';

let placements:(()=>void)[]=[];
/** Forgets what the last screen placed. `enter` calls it before a scene lays out its own. */
export function clearPlacements(){placements=[];}
/** Places what depends on the shape of the screen: now, and again whenever main.ts tells of a change. */
export function onScreen(place:()=>void){placements.push(place);place();}
export function arrangeScreen(){for(const place of placements)place();}

/**
 * Where the clear part of the screen ends, in the units of the 960 × 540 design. The stage reaches to every edge of
 * the window (`fit: 'expand'`), so on a long phone the left edge lies below 0 and on a tablet the bottom below 540.
 */
export function screenEdges(g:Game) {
  const {x,y,width,height}=g.safe;
  return {left:x,right:x+width,top:y,bottom:y+height,middle:x+width/2};
}
/** Keeps parts laid out for the design against an edge of the screen. */
export function hold(g:Game,parts:{x:number;y:number}[],toward:{x?:'left'|'right';y?:'top'|'bottom'}) {
  const home=parts.map(({x,y})=>({x,y}));
  onScreen(()=>{
    const at=screenEdges(g);
    const dx=toward.x==='left'?at.left:toward.x==='right'?at.right-W:0,dy=toward.y==='top'?at.top:toward.y==='bottom'?at.bottom-H:0;
    parts.forEach((part,i)=>{part.x=home[i].x+dx;part.y=home[i].y+dy;});
  });
}
/** The ground of a page: a plain colour at once and its picture over it, both as large as covers the whole screen. */
export function backdrop(g:Game,url:string|null,slot:string,color=0x10232e) {
  const plain=shade(g,0,0,W,H,1,color),art=installArt(g,g.ui,url,slot,0,0,W,H);
  onScreen(()=>{
    const {x,y,width,height}=g.screen;
    plain.x=art.x=x+width/2;plain.y=art.y=y+height/2;
    plain.scaleX=width/W;plain.scaleY=height/H;
    art.scaleX=art.scaleY=Math.max(width/W,height/H);
  });
}

export function stageScale(g:Game) {
  const box=g.canvas.getBoundingClientRect?.();
  return box?.width && box.height ? Math.min(box.width/960,box.height/540) : 1;
}

export function words(g:Game, text:string, x:number, y:number, size=23,
  color=theme.palette.onSurface, bold=false, align:'left'|'center'|'right'='left') {
  const node=g.text(text,{x,y,size:typeSize(g,size),color,bold,align,layer:g.ui,stroke:strokeOf(size),strokeColor:outline,fontFamily:FONTS});
  node.touchEnabled=false;
  return node;
}
/** The theme's size for a size of the design: large enough to read on a small phone. */
function typeSize(g:Game,size:number) {
  const {font}=phoneTheme(stageScale(g));
  return size>=40?font.display:size>=28?font.title:size>=23?font.body:font.caption;
}
/** How wide the dark edge of a word is, in quarters of a unit: finer on small words, so that their strokes stay open. */
export const strokeOf=(size:number)=>Math.max(2.5,Math.round(size*.48)/4);

/**
 * Words whose numbers stand out in a colour of their own: what an effect is worth is read at a glance. Each stretch is
 * a text of its own, set side by side by its measured width.
 */
export function counted(g:Game,text:string,x:number,y:number,size=23,color=theme.palette.onSurface,
  accent=0xffbe55,align:'left'|'center'|'right'='left') {
  const node=g.sprite(undefined,g.ui),fontSize=typeSize(g,size),plain:PlayText[]=[];
  node.touchEnabled=node.touchChildren=false;
  node.x=x;node.y=y;
  text.split('\n').forEach((line,row)=>{
    const parts=line.split(/([+−-]?\d+(?:\.\d+)?[%°]?)/).filter(Boolean).map(part=>{
      const number=/\d/.test(part);
      const label=g.text(part.trim(),{size:fontSize,color:number?accent:color,bold:number,layer:node,stroke:strokeOf(size),strokeColor:outline,fontFamily:FONTS});
      label.y=row*fontSize*1.34;
      if(!number)plain.push(label);
      return {label,before:/^\s/.test(part)?fontSize*.26:0,after:/\s$/.test(part)?fontSize*.26:0};
    });
    // A text's width counts the outline on both of its sides. The stretches meet letter to letter.
    const lap=strokeOf(size)*2,wide=parts.reduce((sum,p)=>sum+p.before+p.label.width-lap+p.after,0);
    let at=align==='center'?-wide/2:align==='right'?-wide:0;
    for(const {label,before,after} of parts){label.x=at+before;at+=before+label.width-lap+after;}
  });
  return {node,set color(value:number){for(const label of plain)label.color=value;}};
}

export function shade(g:Game,x:number,y:number,w:number,h:number,alpha=.92,color=0x10232e) {
  const panel=g.rect(x+w/2,y+h/2,w,h,color,g.ui);
  panel.alpha=alpha;
  panel.touchEnabled=false;
  return panel;
}

export function command(g:Game,w:Wing,key:string,x:number,y:number,width:number,
    tap:()=>void,role:'primary'|'secondary'|'text'|'danger'='secondary') {
  const height=w.ui.tokens.height[role==='danger'?'secondary':role];
  const control=w.ui.button(w.text(key),{x,y,width,height,role,size:role==='primary'?w.ui.tokens.font.body:w.ui.tokens.font.caption},()=>{
    g.sfx.play('tap');
    tap();
  });
  // Keep the lake available for gestures just beyond the key, even with a long caption.
  control.sprite.hitArea={x:-width/2,y:-height/2,width,height};
  control.sprite.touchChildren=false;
  return control;
}
