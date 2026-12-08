import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';

export type Game = Play3DGame;
export type Wing = WingContext<Game>;
import { theme,phoneTheme } from './interfaceLayout.ts';
export { theme,phoneTheme };

export function stageScale(g:Game) {
  const box=g.canvas.getBoundingClientRect?.();
  return box?.width && box.height ? Math.min(box.width/960,box.height/540) : 1;
}

export function words(g:Game, text:string, x:number, y:number, size=23,
  color=theme.palette.onSurface, bold=false, align:'left'|'center'|'right'='left') {
  const {font}=phoneTheme(stageScale(g));
  const typeSize=size>=40?font.display:size>=28?font.title:size>=23?font.body:font.caption;
  const node=g.text(text,{x,y,size:typeSize,color,bold,align,layer:g.ui,fontFamily:'"Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif'});
  node.touchEnabled=false;
  return node;
}

export function shade(g:Game,x:number,y:number,w:number,h:number,alpha=.92,color=0x10232e) {
  const panel=g.rect(x+w/2,y+h/2,w,h,color,g.ui);
  panel.alpha=alpha;
  panel.touchEnabled=false;
  return panel;
}

export function command(g:Game,w:Wing,key:string,x:number,y:number,width:number,
    tap:()=>void,role:'primary'|'secondary'|'text'|'danger'='secondary') {
  return w.ui.button(w.text(key),{x,y,width,role,size:role==='primary'?w.ui.tokens.font.body:w.ui.tokens.font.caption},()=>{
    g.sfx.play('tap');
    tap();
  });
}
