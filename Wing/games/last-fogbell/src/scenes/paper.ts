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
import { coverWindow, windowPaint } from '../edges.ts';
import { H, W } from '../stage.ts';
const { palette, font, height: buttonHeight } = ticketTheme;
export const edge = 0x04101c, ink = 0x071525, gold = palette.primary, paper = palette.onSurface, muted = palette.muted, brass = 0xce743a, mint = 0x77eaf2;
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
export function label(g: Game, value: string, x: number,y: number,size=18,color=paper,parent=g.ui,serif=false,align:'left'|'center'|'right'='left',stroke=0) {
  return g.text(value,{x,y,size:Math.max(font.caption,size),color,layer:parent,align,fontFamily:serif?serifFace:bodyFace,retainLastText:true,stroke,strokeColor:edge});
}
/** Words that lie on the street or on a picture, with no panel under them. The ink edge is part of the letters: it takes
 * no filter, and it reads over a lit plank as well as over fog. 4 suits a line, 7 to 8 a title. */
export function outlined(g: Game, value: string, x: number, y: number, size=21, color=paper, parent=g.ui, align:'left'|'center'|'right'='left', stroke=size<30?4:7) {
  return g.text(value,{x,y,size,color,layer:parent,align,bold:true,fontFamily:bodyFace,retainLastText:true,stroke,strokeColor:edge});
}

export interface Piece { readonly text:string; readonly color?:number; readonly strong?:boolean }
/** The room that the spaces at one end of a piece ask for: a wide space, or several, sets two readings apart. */
const gap=(spaces:string,size:number)=>!spaces?0:spaces.length>1||spaces==='\u3000'?size:size*.3;
/** One line in several looks, as in "Ammo 8 / 24" with the 8 larger and lit. `game.text` draws a string in a single
 * look, so each piece is a text of its own, set one after the other by its width. `y` is the middle of the line. */
export function figures(g:Game,x:number,y:number,size=21,parent=g.ui,align:'left'|'center'|'right'='left') {
  const row=group(g,parent);row.x=x;row.y=y;
  const texts:ReturnType<Game['text']>[]=[];
  let shown='',line:readonly Piece[]=[];
  const lay=()=>{
    if(row.isDisposed||texts.some(text=>text.isDisposed))return;
    let at=0;
    line.forEach((piece,i)=>{
      const text=texts[i];
      at+=gap(/^\s*/.exec(piece.text)![0],size);
      text.x=at;
      // The width of an outlined text counts its outline on both sides, which is no room between two words.
      at+=text.width-text.stroke*2+gap(/\s*$/.exec(piece.text)![0],size);
    });
    const from=align==='center'?at/2:align==='right'?at:0;
    for(const text of texts)text.x-=from;
  };
  return {row,set(pieces:readonly Piece[]){
    const key=JSON.stringify(pieces);
    if(key===shown)return;
    shown=key;line=pieces;
    pieces.forEach((piece,i)=>{
      const text=texts[i]??=g.text('',{x:0,y:0,size,bold:true,layer:row,fontFamily:bodyFace,strokeColor:edge,baseline:'middle',retainLastText:true});
      text.size=piece.strong?Math.round(size*1.36):size;
      text.stroke=piece.strong?4:0;
      text.color=piece.color??paper;
      text.text=piece.text.trim();
    });
    texts.forEach((text,i)=>{text.visible=i<pieces.length;});
    lay();
    // Words that keep their last picture keep its width as well until the new one is ready: the line is set again then.
    for(const text of texts.slice(0,pieces.length))text.ready.then(lay,lay);
  }};
}
/** The words of a table row in pieces, with the value of `{n}` larger and lit: "HP 100", "2.45 kg". */
export function lit(w:Wing,key:string,n:string|number,color=gold,values:Record<string,string|number>={},quiet=muted):Piece[] {
  const [before='',after='']=w.text(key,{...values,n:'\u0001'}).split('\u0001');
  return [...(before.trim()?[{text:before,color:quiet}]:[]),{text:String(n),color,strong:true},...(after.trim()?[{text:after,color:quiet}]:[])];
}
/** Every number of a line of words, larger and lit: "Damage 22 · Clip 8 · Reload 1.4 s". */
export function numbers(text:string,color=gold,quiet=muted):Piece[] {
  return text.split(/(\d[\d.:]*)/).filter(Boolean).map(part=>/^\d/.test(part)?{text:part,color,strong:true}:{text:part,color:quiet});
}
export function button(g: Game,w: Wing,key:string,x:number,y:number,width:number,fn:()=>void,role:NonNullable<WingUiButtonOptions['role']>='secondary',parent=g.ui,height=role==='primary'?buttonHeight.primary:buttonHeight.secondary,why='') {
  const made=w.ui.button(w.text(key),{x,y,width,height:Math.max(buttonHeight.secondary,height),size:role==='primary'?font.body:font.caption,disabled:!!why,why,role,layer:uiLayer(parent)},()=>{g.sfx.play('paperClick',{volume:.55});fn()});
  // A text button has no plate: an edge keeps its words clear of the planks the lamp lights up.
  if(role==='text'&&'label' in made.sprite){
    const words=made.sprite.label as ReturnType<Game['text']>;
    words.stroke=4;words.strokeColor=edge;
  }
  return made;
}
export function clock(n:number) {
  n=Math.max(0,Math.ceil(n));
  return Math.floor(n/60).toString().padStart(2,'0')+':'+(n%60).toString().padStart(2,'0');
}
export function kilos(n:number) {return (n/1000).toFixed(2);}
/** "Bench tier 1 → 2": what two readings share is said once, and the new value is larger and lit. */
export function change(before:string,after:string,color=gold):Piece[] {
  if(before===after)return [{text:after,color:mint}];
  let from=0,to=0;
  const room=Math.min(before.length,after.length);
  while(from<room&&before[from]===after[from])from++;
  while(to<room-from&&before[before.length-1-to]===after[after.length-1-to])to++;
  // A number is never cut in two.
  while(from>0&&/[\d.]/.test(before[from-1]))from--;
  while(to>0&&/[\d.]/.test(before[before.length-to]))to--;
  const was=before.slice(from,before.length-to),now=after.slice(from,after.length-to);
  if(/[·×]/.test(was+now))return [{text:before+' ',color:muted},{text:'→ ',color:muted},{text:after,color,strong:true}];
  const tail=before.slice(before.length-to);
  return [{text:before.slice(0,from)+was+' ',color:muted},{text:'→ ',color:muted},{text:now,color,strong:true},...(to?[{text:tail,color:muted}]:[])];
}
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
/** A painting behind a whole screen. It covers a wide phone or a square tablet without stretching, and `layer` moves and
 * grows with it: what stands on the painting is placed there, in the coordinates of the design. */
export function scenery(g:Game,url:string|null,parent=g.ui) {
  const frame=group(g,parent),layer=group(g,frame);
  layer.x=-W/2;layer.y=-H/2;
  coverWindow(g,frame);
  return {layer,shown:pic(g,url,W/2,H/2,W,H,layer)};
}
export function shade(g:Game,endX:number,parent=g.ui) {
  return windowPaint(g,parent,(p,view)=>{
    p.beginLinearGradientFill(0,0,endX,0,[{offset:0,color:ink,alpha:.98},{offset:.6,color:ink,alpha:.83},{offset:1,color:ink,alpha:0}])
      .drawRect(view.x,view.y,endX-view.x,view.height).endFill();
  });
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
/** A cargo tray, drawn once: a riveted frame round wells that are lighter at the foot, so an empty cell shows as a place
 * to fill and not as a hole in the panel. */
export function grid(g:Game,x:number,y:number,cell:number,parent=g.ui,cols=4,rows=3) {
  return g.sprite(p=>{
    const well=cell-3,right=x+cols*cell+2,bottom=y+rows*cell+2;
    p.beginFill(0x0b2029).drawRect(x-5,y-5,right-x+5,bottom-y+5).endFill();
    p.lineStyle(1.5,0x8fb0ab,.95).drawRect(x-5,y-5,right-x+5,bottom-y+5).lineStyle();
    for(let row=0;row<rows;row++)for(let col=0;col<cols;col++){
      const xx=x+col*cell,yy=y+row*cell;
      p.beginLinearGradientFill(xx,yy,xx,yy+well,[{offset:0,color:0x1b3a43},{offset:1,color:0x37616a}]).drawRect(xx,yy,well,well).endFill();
      p.beginFill(0x061820,.75).drawRect(xx,yy,well,3).drawRect(xx,yy,3,well).endFill();
      p.beginFill(0x9cc4bf,.5).drawRect(xx,yy+well-1.5,well,1.5).drawRect(xx+well-1.5,yy,1.5,well).endFill();
    }
    for(const xx of [x-5,right])for(const yy of [y-5,bottom])p.beginFill(brass).drawCircle(xx,yy,3.4).endFill();
  },parent);
}
/** A riveted board for a page: lit from above, with a brass edge that separates it from the painting behind. */
export function board(g:Game,x:number,y:number,width:number,height:number,parent=g.ui) {
  return g.sprite(p=>{
    p.beginLinearGradientFill(0,y,0,y+height,[{offset:0,color:0x1c3f4b},{offset:.16,color:0x132e39},{offset:1,color:0x0b1e28}]).drawRect(x,y,width,height).endFill();
    p.lineStyle(1.5,brass,.95).drawRect(x+.75,y+.75,width-1.5,height-1.5);
    p.lineStyle(1,0xa9cfca,.28).drawRect(x+5,y+5,width-10,height-10).lineStyle();
    for(const xx of [x+5,x+width-5])for(const yy of [y+5,y+height-5])p.beginFill(gold).drawCircle(xx,yy,2.6).endFill();
  },parent);
}
/** The insured pocket: a stitched pouch with a clasp, so it does not pass for one more cell of the tray. */
export function pouch(g:Game,x:number,y:number,width:number,height:number,parent=g.ui) {
  return g.sprite(p=>{
    const left=x-6,top=y-6,right=x+width+6,bottom=y+height+6;
    p.beginLinearGradientFill(0,top,0,bottom,[{offset:0,color:0x9a7134},{offset:1,color:0x57401f}]).drawRoundRect(left,top,right-left,bottom-top,8).endFill();
    p.beginLinearGradientFill(0,y,0,y+height,[{offset:0,color:0x241a0f},{offset:1,color:0x4b3920}]).drawRect(x,y,width,height).endFill();
    p.lineStyle(1.4,0xffe2ab,.85);
    for(let n=left+7;n<right-8;n+=9)p.moveTo(n,top+3).lineTo(n+5,top+3).moveTo(n,bottom-3).lineTo(n+5,bottom-3);
    for(let n=top+9;n<bottom-9;n+=9)p.moveTo(left+3,n).lineTo(left+3,n+5);
    p.lineStyle().beginFill(gold).drawRoundRect(right-4,y+height/2-9,11,18,3).endFill();
    p.beginFill(0x3a2a13).drawCircle(right+2,y+height/2,2.6).endFill();
  },parent);
}
/** What a piece of cargo looks like in its cells. A lost one keeps its outline, its picture and its name. */
export type CargoLook='packed'|'secured'|'lost'|'chosen';
const cargoLooks:Record<CargoLook,{top:number;foot:number;rim:number;name:number;picture:number}>={
  packed:{top:0x2c5558,foot:0x4c8079,rim:0x9fe0d2,name:paper,picture:1},
  secured:{top:0x5d4a22,foot:0x957531,rim:gold,name:0xffe3b0,picture:1},
  chosen:{top:0x4b6350,foot:0x7f9a66,rim:gold,name:paper,picture:1},
  lost:{top:0x2b2424,foot:0x54332e,rim:0xc9745f,name:0xffc3b0,picture:.5}
};
/** A cargo card centred on (0, 0) of its own layer: the picture, its name on a band across the foot and, where there is
 * room, its weight at the head. Both are outlined, because the picture runs behind them. */
export function cargoCard(g:Game,w:Wing,item:{kind:string;w:number;h:number;grams:number},width:number,height:number,look:CargoLook,parent=g.ui) {
  const card=group(g,parent),{top,foot,rim,name,picture}=cargoLooks[look],x=-width/2,y=-height/2;
  g.sprite(p=>{
    p.beginLinearGradientFill(0,y,0,-y,[{offset:0,color:top},{offset:1,color:foot}]).drawRect(x,y,width,height).endFill();
    if(look==='lost'){
      // Struck through like a line of the ledger, behind the picture.
      p.lineStyle(2,rim,.34);
      for(let n=14;n<width+height;n+=14)p.moveTo(x+Math.max(0,n-height),y+Math.min(height,n)).lineTo(x+Math.min(width,n),y+Math.max(0,n-width));
      p.lineStyle();
    }
  },card);
  const holder=group(g,card);holder.alpha=picture;
  const long=item.w!==item.h,room=Math.min(width,height);
  void cargoPic(g,w,item,0,long?0:-room*.07,long?Math.min(room-4,86)*(item.w>item.h?1.12:1):room-6,holder);
  // An English name takes two lines only where one is too narrow for it, so that the picture stays in sight.
  const words=lootKind(item.kind)[w.language],small=w.language!=='zh'&&width<words.length*8+8;
  const size=small?14:room<56?15:18;
  const band=g.sprite(undefined,card);
  const title=g.text(small?words.replace(' ','\n'):words,{x:0,y:0,size,bold:true,color:name,align:'center',layer:card,fontFamily:bodyFace,stroke:3,strokeColor:edge});
  const fitted=Math.min(1,(width-6)/title.width),from=-y-title.height*fitted-1;
  title.scaleX=title.scaleY=fitted;title.y=from;
  band.graphics.beginLinearGradientFill(0,from-8,0,-y,[{offset:0,color:edge,alpha:0},{offset:.4,color:edge,alpha:.72},{offset:1,color:edge,alpha:.86}]).drawRect(x,from-8,width,-y-from+8).endFill()
    .lineStyle(2,rim).drawRect(x+1,y+1,width-2,height-2).lineStyle();
  if(room>=56)
    g.text(kilos(item.grams),{x:x+5,y:y+3,size:room<66?14:15,bold:true,color:look==='lost'?name:mint,layer:card,fontFamily:bodyFace,stroke:3,strokeColor:edge});
  return card;
}
export function removeGroup(g:Game,layer:Sprite|null) { if(layer)g.remove(layer); }
