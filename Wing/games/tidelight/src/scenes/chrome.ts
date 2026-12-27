import { mountArt } from './art-slots.ts';
import { chapterPlates, paneSlot, type Plate, type ChapterGrid } from '../assembly.ts';
import { rowsOf } from '../content.ts';
import type { Graphics, PlayButton, PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton, WingUiButtonOptions } from '@egret/wing/runtime';
import { sound } from '../audio.ts';
import { state } from '../state.ts';
import { broad, edge } from './pen.ts';
import { fit, room } from './room.ts';
import { H, W } from '../stage.ts';

export const theme = {
  palette: {
    primary: 0xffb376, onPrimary: 0x231e48, secondary: 0x204775, onSecondary: 0xfff7df,
    danger: 0x924937, onDanger: 0xfff1df, surface: 0x132754, onSurface: 0xfff7df, muted: 0xbfeaff
  },
  font: { display: 36, title: 26, body: 20, caption: 17 },
  radius: 12,
  height: { primary: 68, secondary: 57, text: 62 }
};
export const ink = theme.palette.surface;
export const cream = 0xfff7df;
export const brass = 0xffcf93;
export const mist = 0xbfeaff;
/** The outline of words that stand on a picture. */
export const night = 0x0a1840;
const mountedPrints = new Set<Sprite>();

// Wing gives slot actors an idle pose. The etched background and registered
// painting must hold their geometry while their containing frames move.
export function alignPrints() {
  for (const frame of mountedPrints) {
    if (frame.isDisposed) {mountedPrints.delete(frame);continue;}
    for (let i=0;i<frame.numChildren;i++) {
      const image=frame.getChildAt(i);
      if(image.visible) {image.scaleX=1;image.scaleY=1;image.rotation=0;}
    }
  }
}

export function art(game:PlayGame, wing: WingContext, id: string, x: number, y: number, width: number, height: number, layer?: Sprite) {
  const options = { x, y, width, height, layer, role: 'art', fallbackDraw() {} };
  const frame = mountArt(game,wing,id,options);
  if (id === 'album-frame') mountedPrints.add(frame);
  return frame;
}

/** Content rows reference the same replaceable sprite registry as fixed UI art.
 * The id is already the full registry key, including any creator-chosen prefix. */
export function tablePrint(game:PlayGame, wing: WingContext, slot: string, x: number, y: number,
  width: number, height: number, layer: Sprite, role = 'art') {
  const frame = mountArt(game,wing,slot,{x,y,width,height,layer,role});
  mountedPrints.add(frame);
  return frame;
}

/** A new level can reveal its region of the full painting without a new image slot. */
export function paintPlate(game:PlayGame,wing:WingContext,plate:Plate,ch:ChapterGrid,
    x:number,y:number,size:number,layer:Sprite,role='art') {
  const slot=paneSlot(plate);
  if(wing.slots[slot]) return tablePrint(game,wing,slot,x,y,size,size,layer,role);
  const frame=game.sprite(undefined,layer);
  frame.x=x; frame.y=y;
  frame.clipRect={x:-size/2,y:-size/2,width:size,height:size};
  tablePrint(game,wing,ch.art,(ch.cols/2-plate.col-.5)*size,(ch.rows/2-plate.row-.5)*size,
    size*ch.cols,size*ch.rows,frame,role);
  return frame;
}

export function boardPlate(game:PlayGame,wing:WingContext,level:typeof state.levels[number],
    x:number,y:number,size:number,layer:Sprite) {
  const chapter=rowsOf<ChapterGrid>(wing,'chapters').find(ch=>ch.id===level.chapter)!;
  const plates=chapterPlates(chapter,state.levels,rowsOf<Plate>(wing,'panels'));
  const grid={...chapter,rows:Math.max(chapter.rows,...plates.map(p=>p.row+1))};
  return paintPlate(game,wing,plates.find(p=>p.level===level.id)!,grid,x,y,size,layer,'developed-plate');
}

export interface Words {
  readonly color?:number;
  readonly align?:'left'|'right'|'center';
  readonly bold?:boolean;
  /**
   * How wide the outline of words on a picture is, in quarters of a unit: a browser's canvas cannot hold a width such as
   * 2.6 exactly, and the engine then leaves the words out. Installed packages draw it without the shadow, so it has to do alone.
   */
  readonly rim?:number;
  readonly shadow?:boolean;
}
export function label(game:PlayGame,layer:Sprite,text:string,x:number,y:number,size:number,words:Words={}) {
  const {color=cream,align='left',bold=false,rim=0,shadow=false}=words;
  return game.text(text,{x,y,size:Math.max(theme.font.caption,size),color,align,bold,layer,
    fontFamily:size>=26?'Georgia':'"Microsoft YaHei",sans-serif',
    ...rim && {stroke:rim,strokeColor:night},
    ...shadow && {shadow:{color:0x040a26,alpha:.62,offsetX:0,offsetY:3,blur:6}}});
}

/** A sheet of deep glass: lighter at its top, with a thin bright rim. */
export function glass(g:Graphics,x:number,y:number,width:number,height:number,corner=26) {
  const left=x-width/2,top=y-height/2,soft=g.smoothing;
  broad(g).lineStyle(0).beginFill(0x040b28,.42).drawRoundRect(left-1,top+5,width+2,height,corner+2).endFill();
  // The rim is what shows of a brighter plate below the glass. A line would take three times the corners.
  g.smoothing=soft;
  g.beginFill(0x8fc4e0).drawRoundRect(left+.6,top+.6,width-1.2,height-1.2,corner-1.2).endFill();
  g.beginLinearGradientFill(0,top,0,top+height,[
    {offset:0,color:0x2f659a},{offset:.42,color:0x1a3f77},{offset:1,color:0x0e2656}
  ]).drawRoundRect(left+2,top+2,width-4,height-4,corner-4).endFill();
  broad(g).lineStyle(1.2,0xffffff,.3).moveTo(left+corner/2+4,top+4).lineTo(left+width-corner/2-4,top+4).endFill();
  g.smoothing=soft;
  return g;
}

/** A gilt moulding around a picture: lit from above, with a dark line where it meets the picture. */
export function gilt(g:Graphics,left:number,top:number,width:number,height:number,band=10) {
  const right=left+width,foot=top+height,a=left-band,b=top-band,c=right+band,d=foot+band;
  const side=(x0:number,y0:number,x1:number,y1:number,from:number,to:number,...corners:number[])=>{
    g.lineStyle(0).beginLinearGradientFill(x0,y0,x1,y1,[{offset:0,color:from},{offset:1,color:to}]).moveTo(corners[0],corners[1]);
    for(let i=2;i<corners.length;i+=2)g.lineTo(corners[i],corners[i+1]);
    g.lineTo(corners[0],corners[1]).endFill();
  };
  side(a,0,left,0,0xffe2a4,0xc4823f, a,b, left,top, left,foot, a,d);
  side(c,0,right,0,0xf0b56c,0xa9663a, c,b, c,d, right,foot, right,top);
  side(0,b,0,top,0xfff6cf,0xdc9c51, a,b, c,b, right,top, left,top);
  side(0,d,0,foot,0xe2a55d,0x935235, a,d, left,foot, right,foot, c,d);
  g.lineStyle(1.5,0x34182c,.8).drawRect(left,top,width,height).endFill();
  g.lineStyle(1.1,0xfffbe2,.75).drawRect(a+band*.3,b+band*.3,c-a-band*.6,d-b-band*.6).endFill();
}
/** The same moulding with its shadow on the wall behind it. */
export function mounted(g:Graphics,left:number,top:number,width:number,height:number,band=10) {
  const soft=g.smoothing;
  broad(g).lineStyle(0).beginFill(0x030a20,.3).drawRoundRect(left-band-3,top-band+2,width+2*band+6,height+2*band+7,14).endFill();
  g.beginFill(0x030a20,.42).drawRoundRect(left-band-1,top-band+3,width+2*band+2,height+2*band+2,8).endFill();
  g.smoothing=soft;
  gilt(g,left,top,width,height,band);
}

/** A pill of dark glass in the middle of the page for a line of numbers, with a thin line between them. */
export function pill(game:PlayGame,layer:Sprite,y:number,lines:readonly number[]) {
  return game.sprite(g=>{
    // The rim is what shows of a brighter plate below the glass. A line would take three times the corners.
    g.beginFill(0x7c9fc6,.92).drawRoundRect(16,y-16,418,31,31).endFill();
    g.beginLinearGradientFill(0,y-15,0,y+14,[
      {offset:0,color:0x1f4a7f},{offset:1,color:0x102554}
    ]).drawRoundRect(17.2,y-14.8,415.6,28.6,28.6).endFill();
    for(const x of lines)broad(g).lineStyle(1,0xb7e7ff,.42).moveTo(x,y-9).lineTo(x,y+8).endFill();
  },layer);
}

/** The folded ribbon behind the words of a play hint: its full three lines find room on it. */
export function ribbon(game:PlayGame,layer:Sprite,x:number,y:number,width:number,height:number) {
  const fold=game.sprite(g=>{
    const a=width/2,b=height/2;
    g.beginFill(0x040b28,.34).moveTo(-a,-b+4).lineTo(a,-b+4).lineTo(a-7,4).lineTo(a,b+4).lineTo(-a,b+4).lineTo(-a+7,4).lineTo(-a,-b+4).endFill();
    g.beginLinearGradientFill(-a,0,a,0,[
      {offset:0,color:0x27608f},{offset:.24,color:0x143768},{offset:.5,color:0x0c2852},
      {offset:.76,color:0x143768},{offset:1,color:0x27608f}
    ]).moveTo(-a,-b).lineTo(a,-b).lineTo(a-7,0).lineTo(a,b).lineTo(-a,b).lineTo(-a+7,0).lineTo(-a,-b).endFill();
    for(const v of [-b,b])g.lineStyle(1.2,0xffdb99,.86).moveTo(-a,v).lineTo(a,v).endFill();
  },layer);
  fold.x=x;fold.y=y;
  return fold;
}

/** The look of a key of sea glass. One that waits turns grey: a faded one would let the picture show through its words. */
function seaGlass(g:Graphics,width:number,height:number,waits:boolean) {
  const x=-width/2,y=-height/2,round=theme.radius*2-2;
  g.clear();
  broad(g).lineStyle(0).beginFill(0x040b28,.55).drawRoundRect(x-.5,y+3,width+1,height,round).endFill();
  // The rim is what shows of a brighter plate below the face. A line would take three times the corners.
  g.smoothing=edge();
  g.beginFill(waits?0x7487ab:0xaee2ef).drawRoundRect(x,y,width,height,round).endFill();
  g.beginLinearGradientFill(0,y,0,-y,waits
    ? [{offset:0,color:0x4a5f85},{offset:1,color:0x2a3c62}]
    : [{offset:0,color:0x4b95c4},{offset:.48,color:0x25609a},{offset:1,color:0x17407a}]
  ).drawRoundRect(x+1.4,y+1.4,width-2.8,height-2.8,round-2.8).endFill();
  if(!waits)broad(g).lineStyle(1.3,0xffffff,.42).moveTo(x+round/2+2,y+3.6).lineTo(-x-round/2-2,y+3.6).endFill();
}

/** The face of a key with a bright line just inside its edge: the line is a plate between two faces of the same light. */
function key(g:Graphics,x:number,y:number,width:number,height:number,round:number,
  light:readonly {readonly offset:number;readonly color:number}[],line:number) {
  for(const [inset,rim] of [[0,false],[1.8,true],[3.4,false]] as const) {
    (rim ? g.beginFill(line) : g.beginLinearGradientFill(0,y,0,-y,light))
      .drawRoundRect(x+inset,y+inset,width-2*inset,height-2*inset,round-2*inset).endFill();
  }
}

/** The look of the one key that a page is about: the light of the dawn on it, and slate while it waits. */
function dawn(g:Graphics,width:number,height:number,waits:boolean) {
  const x=-width/2,y=-height/2,round=34;
  g.clear();g.smoothing=edge();
  g.lineStyle(0).beginFill(waits?0x16264d:0x8a3b4c).drawRoundRect(x,y+4,width,height,round).endFill();
  key(g,x,y,width,height,round,waits
    ? [{offset:0,color:0x6d82a8},{offset:1,color:0x43587f}]
    : [{offset:0,color:0xffe8b0},{offset:.42,color:0xffc381},{offset:1,color:0xf68c5f}],waits?0x8b9ebd:0xfff5d8);
  if(!waits)broad(g).lineStyle(1.6,0xffffff,.7).moveTo(x+22,y+6.4).lineTo(-x-22,y+6.4).endFill();
}

function rust(g:Graphics,width:number,height:number) {
  const x=-width/2,y=-height/2,round=30;
  g.clear();g.smoothing=edge();
  g.lineStyle(0).beginFill(0x4d1c2a).drawRoundRect(x,y+4,width,height,round).endFill();
  key(g,x,y,width,height,round,[{offset:0,color:0xd97a5c},{offset:1,color:0x963a3a}],0xf0c6ab);
}

export interface ToolButton {readonly node:PlayButton; waits(on:boolean):void}
/** A tool of the workbench. `waits` says that it has nothing to do now; a tap on it still says why. */
export function button(game:PlayGame,layer:Sprite,text:string,x:number,y:number,width:number,fn:()=>void):ToolButton {
  const height=theme.height.secondary;
  const node=game.button(text,{x,y,width,height,size:theme.font.caption,layer,
    color:theme.palette.secondary,textColor:cream},()=>{sound(game,'tap');fn();});
  node.touchChildren=false;
  node.hitArea={x:-width/2,y:-height/2,width,height};
  Object.assign(node.label,{bold:true,stroke:2.25,strokeColor:night});
  let shown:boolean|undefined;
  function waits(on:boolean) {
    if(on===shown)return;
    shown=on;
    seaGlass(node.graphics,width,height,on);
    node.label.color=on?0xc3d0e4:cream;
  }
  waits(false);
  return {node,waits};
}

/** A button of Wing's, with its sounds, its reasons and its place in the reading order, in the colours of this bay. */
export function pageButton(wing:WingContext,words:string,options:WingUiButtonOptions & {readonly width:number},run:()=>void):WingUiButton {
  const role=options.role??'secondary',face=wing.ui.button(words,options,run);
  const node=face.sprite as PlayButton,width=options.width;
  const height=options.height??theme.height[role==='primary'||role==='danger'?'primary':role==='text'?'text':'secondary'];
  // A quick turn and a held preview must agree on the same bounds.
  node.hitArea={x:-width/2,y:-height/2,width,height};
  node.touchChildren=false;
  const {disable,enable}=face;
  const paint=(waits:boolean)=>{
    if(role==='text') {Object.assign(node.label,{bold:true,stroke:2.5,strokeColor:night});return;}
    if(role==='primary')dawn(node.graphics,width,height,waits);
    else if(role==='danger')rust(node.graphics,width,height);
    else seaGlass(node.graphics,width,height,waits);
    const light=role==='primary' && !waits;
    Object.assign(node.label,{bold:true,color:light?theme.palette.onPrimary:waits?0xe0e8f5:cream,
      stroke:light?0:2.25,strokeColor:night});
    // Wing fades a button that waits. Over a picture that takes its words along: here the key turns to slate instead.
    node.alpha=1;
    if(role==='primary')node.getChildAt(0).visible=!waits;
  };
  face.disable=why=>{disable(why);paint(true);};
  face.enable=()=>{enable();paint(false);};
  paint(face.disabled);
  return face;
}

/**
 * The painted bay behind a page. A long phone sees all of it: the sky and the foreground keep their shape, and the open
 * water between them is longer. In a wide window the same bay lies large and dark on both sides of the workbench.
 */
export function backdrop(game:PlayGame,wing:WingContext,chapterId='harbor') {
  const backdropId=rowsOf<{id:string;backdrop:string}>(wing,'chapters').find(ch=>ch.id===chapterId)?.backdrop;
  const slot=backdropId && state.levels.some(level=>level.chapter===chapterId) ? backdropId : 'harbor-night';
  const layer=game.sprite();
  const far=game.sprite(undefined,layer),dusk=game.sprite(undefined,layer);
  const print=(cut:Sprite)=>{
    const held=game.sprite(undefined,cut);
    tablePrint(game,wing,slot,W/2,H/2,W,H,held);
    return held;
  };
  const strips=[0,1,2].map(()=>game.sprite(undefined,layer)),prints:Sprite[]=[print(strips[0])];
  // What is painted on the picture, such as the beam of the lighthouse, hangs in its own coordinates.
  const sheet=game.sprite(undefined,layer),shade=game.sprite(undefined,layer);
  let scale=1,left=0;
  fit(game,layer,()=>{
    const {x,y,width,height}=room.screen;
    layer.y=-room.drop;
    scale=Math.max(1,Math.min(1.12,height/H));left=(W-W*scale)/2;
    const long=height>H+1;
    // Open water, in the picture: above it the lighthouse and the moon, below it the foreground.
    const [from,to]=long?[H*.47,H*.62]:[H,H];
    while(long && prints.length<3)prints.push(print(strips[prints.length]));
    const upper=y+from*scale,lower=y+height-(H-to)*scale,stretch=long?(lower-upper)/(to-from):1;
    strips.forEach((strip,i)=>{
      const held=prints[i];
      strip.visible=!!held && (long || i===0);
      if(!strip.visible)return;
      held.x=left;held.scaleX=scale;
      held.scaleY=i===2?stretch:scale;
      held.y=i===0?y:i===1?y+height-H*scale:upper-from*stretch;
      strip.clipRect=!long?undefined:i===0?{x:0,y,width:W,height:upper-y}
        :i===1?{x:0,y:lower,width:W,height:y+height-lower}:{x:0,y:upper-1,width:W,height:lower-upper+2};
    });
    if(long)layer.setChildIndex(strips[2],2);
    sheet.x=left;sheet.y=y;sheet.scaleX=sheet.scaleY=scale;
    const wide=width>W+2;
    far.visible=dusk.visible=wide;
    if(wide) {
      if(!far.numChildren)print(far);
      const big=Math.max(width/W,height/H);
      far.scaleX=far.scaleY=big;far.x=x;far.y=y-H*big*.1;
      const g=broad(dusk.graphics.clear());
      for(const [edgeX,side] of [[x,0],[x+width,W]]) {
        const start=Math.min(edgeX,side),long=Math.abs(side-edgeX);
        g.beginLinearGradientFill(edgeX,0,side,0,[
          {offset:0,color:0x081634,alpha:.62},{offset:.7,color:0x081634,alpha:.66},{offset:1,color:0x030a1f,alpha:.94}
        ]).drawRect(start,y,long,height).endFill();
      }
    }
    // The heading and the tools at the foot shade the paper illustration, each on its own.
    broad(shade.graphics.clear()).beginLinearGradientFill(0,y,0,y+height,[
      {offset:0,color:0x0b1946,alpha:.5},{offset:.113,color:0x132c61,alpha:.42},
      {offset:.22,color:0x19366c,alpha:.03},{offset:.62,color:0x0a1d50,alpha:.02},
      {offset:.86,color:0x0b2152,alpha:.59},{offset:1,color:0x071945,alpha:.86}
    ]).drawRect(0,y,W,height).endFill();
  });
  return {layer,sheet,
    /** Where a point of the board is on the picture. */
    at:({x,y}:{x:number;y:number})=>({x:(x-left)/scale,y:(y+room.drop-room.screen.y)/scale})};
}
