import { Bitmap, type Play3DGame, type Sprite } from '@egret/3d';
import type { WingContext, WingUiButtonOptions } from '@egret/wing/runtime';

// Wing’s 2D/3D declaration bundles describe the same shared UI display tree.
export const uiLayer=(layer:Sprite):WingUiButtonOptions['layer']=>layer as unknown as WingUiButtonOptions['layer'];
export type Game = Play3DGame;
export type Wing = WingContext<Game>;
// Wing 的替换美术优先；独立预览也能使用随工程分发的同一张图（slots.json 记的文件）。
export function art(wing:Wing,id:string){
  const selected=id.startsWith('item-')?wing.asset('item-'+id.slice(5)):wing.asset(id);
  return selected??new URL('../../'+packagedArt(id),import.meta.url).href;
}
import { packagedArt, lootKind } from '../data.ts';
import { ticketTheme } from './theme.ts';
const { palette, font, height: buttonHeight } = ticketTheme;
export const ink = 0x071525, gold = palette.primary, paper = palette.onSurface, muted = palette.muted, brass = 0xce743a, mint = 0x77eaf2;
// Titles take a serif face. SimSun's Latin letters are monospaced, so English titles take Times New Roman. Each is
// followed by the faces of other systems and the browser's serif; other words take Microsoft YaHei and the sans faces
// of other systems. The face follows the language, and every setup, which a change of language runs, sets it.
const songFace='"SimSun", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif';
const romanFace='"Times New Roman", "Noto Serif", serif';
const bodyFace='"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", sans-serif';
let serifFace=songFace;
export function useLanguage(language:string){serifFace=language==='zh'?songFace:romanFace;}
export function group(g: Game, parent = g.ui) { return g.sprite(undefined, parent); }
export function plate(g: Game, x: number, y: number, w: number, h: number, color = ink, opacity = .92, parent = g.ui) {
  return g.sprite(p => p.beginFill(color, opacity).drawRect(x,y,w,h).endFill(),parent);
}
export function line(g: Game,x: number,y: number,w: number,parent = g.ui,color = brass) {
  return plate(g,x,y,w,1,color,.84,parent);
}
export function label(g: Game, value: string, x: number,y: number,size=18,color=paper,parent=g.ui,serif=false,align:'left'|'center'|'right'='left') {
  return g.text(value,{x,y,size:Math.max(font.caption,size),color,layer:parent,align,fontFamily:serif?serifFace:bodyFace,retainLastText:true});
}
export function button(g: Game,w: Wing,key:string,x:number,y:number,width:number,fn:()=>void,role:NonNullable<WingUiButtonOptions['role']>='secondary',parent=g.ui,height=role==='primary'?buttonHeight.primary:buttonHeight.secondary,why='') {
  return w.ui.button(w.text(key),{x,y,width,height:Math.max(buttonHeight.secondary,height),size:role==='primary'?font.body:font.caption,disabled:!!why,why,role,layer:uiLayer(parent)},()=>{g.sfx.play('paperClick',{volume:.55});fn()});
}
export function clock(n:number) {
  n=Math.max(0,Math.ceil(n));
  return Math.floor(n/60).toString().padStart(2,'0')+':'+(n%60).toString().padStart(2,'0');
}
export function kilos(n:number) {return (n/1000).toFixed(2);}
// Only a scene-lifetime original is loaded through game.image. Grid redraws and short-lived cargo
// effects borrow its bitmap lease, so deleting an open notebook can never cancel an image decode.
const libraries=new WeakMap<Sprite, Map<string,Promise<Bitmap|null>>>();
const loadingArt=new WeakMap<Sprite,number>();
export function artReady(g:Game){return !loadingArt.get(g.ui);}
function original(g:Game,url:string) {
  let bank=libraries.get(g.ui);
  if(!bank){bank=new Map();libraries.set(g.ui,bank);}
  let pending=bank.get(url);
  if(!pending){
    const root=g.ui;
    loadingArt.set(root,(loadingArt.get(root)??0)+1);
    pending=g.image(url,{x:-32768,y:-32768,layer:g.ui}).then(sprite=>{
      if(sprite.isDisposed || !sprite.numChildren)return null;
      sprite.visible=false;
      return sprite.getChildAt(0) as Bitmap;
    }).finally(()=>{loadingArt.set(root,loadingArt.get(root)!-1);});
    bank.set(url,pending);
  }
  return pending;
}
export function resetArt(g:Game){libraries.delete(g.ui);}
export async function prepareArt(g:Game,urls:(string|null)[]) {
  resetArt(g);
  const unique=[...new Set(urls.filter((url):url is string=>!!url))];
  for(let i=0;i<unique.length;i+=3)await Promise.all(unique.slice(i,i+3).map(url=>original(g,url)));
}
// `cover` fills the box without stretching: the picture is cut to the box's shape about its centre,
// so a map or painting of another shape, a replaced one included, keeps its proportions.
export async function pic(g:Game,url:string|null,x:number,y:number,width:number,height:number,layer=g.ui,fit:'fill'|'cover'='fill') {
  if(!url)return null;
  const holder=group(g,layer);holder.x=x;holder.y=y;
  const source=await original(g,url);
  if(!source||holder.isDisposed||!holder.parent||source.isDisposed||!source.textureLease)return null;
  const bitmap=g.scope.use(new Bitmap(source.textureLease));
  let shownWidth=source.naturalWidth,shownHeight=source.naturalHeight;
  if(fit==='cover'){
    const scale=Math.max(width/shownWidth,height/shownHeight);
    const cutWidth=Math.min(shownWidth,Math.round(width/scale)),cutHeight=Math.min(shownHeight,Math.round(height/scale));
    bitmap.sourceRect={x:Math.floor((shownWidth-cutWidth)/2),y:Math.floor((shownHeight-cutHeight)/2),width:cutWidth,height:cutHeight};
    shownWidth=cutWidth;shownHeight=cutHeight;
  }
  bitmap.scaleX=width/shownWidth;bitmap.scaleY=height/shownHeight;
  bitmap.x=-width/2;bitmap.y=-height/2;bitmap.sharedMaterial=source.sharedMaterial;
  holder.addChild(bitmap);
  return holder;
}
// Cargo pictures are square: a piece keeps its picture's shape in a long cell, and one lying across
// the shape its table gives turns a quarter, as on the manifest.
export async function cargoPic(g:Game,w:Wing,item:{kind:string;w:number;h:number},x:number,y:number,size:number,layer=g.ui) {
  const kind=lootKind(item.kind);
  const icon=await pic(g,art(w,kind.cardArt),x,y,size,size,layer);
  if(icon && !icon.isDisposed && item.w!==item.h && kind.w!==item.w)icon.rotation=90;
  return icon;
}
export function shade(g:Game,endX:number,parent=g.ui) {
  return g.sprite(p=>p.beginLinearGradientFill(0,0,endX,0,[{offset:0,color:ink,alpha:.98},{offset:.6,color:ink,alpha:.83},{offset:1,color:ink,alpha:0}]).drawRect(0,0,endX,540).endFill(),parent);
}
export function seal(g:Game,x:number,y:number,parent=g.ui){
  const node=g.sprite(p=>{
    p.lineStyle(1,brass,.86).drawCircle(0,0,17).drawCircle(0,0,13);
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6;
      p.moveTo(Math.sin(a)*14,Math.cos(a)*14).lineTo(Math.sin(a)*17,Math.cos(a)*17);
    }
    p.lineStyle(2,gold).moveTo(-6,4).lineTo(0,0).lineTo(0,-9);
  },parent);node.x=x;node.y=y;return node;
}
export function grid(g:Game,x:number,y:number,cell:number,parent=g.ui,cols=4,rows=3) {
  for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
    const xx=x+col*cell,yy=y+row*cell;
    plate(g,xx,yy,cell-3,cell-3,0x203337,.97,parent);
    line(g,xx,yy,cell-3,parent,0x5b716b);
  }
}
export function removeGroup(g:Game,layer:Sprite|null) { if(layer)g.remove(layer); }
