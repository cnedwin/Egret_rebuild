import { mountArt } from './art-slots.ts';
import { chapterPlates, paneSlot, type Plate, type ChapterGrid } from '../assembly.ts';
import { rowsOf } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sound } from '../audio.ts';
import { state } from '../state.ts';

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

export function panel(game: PlayGame, x: number, y: number, width: number, height: number, fill = ink, alpha = .92) {
  const p = game.sprite(g => {
    if (width === 420 && height === 54) {
      // A folded strip behind the play hint leaves its full three lines available.
      const a = width / 2, b = height / 2;
      g.beginLinearGradientFill(-a, 0, a, 0, [
        { offset: 0, color: 0x214e79, alpha: .94 },
        { offset: .5, color: 0x0c2853, alpha: .99 },
        { offset: 1, color: 0x214e79, alpha: .94 }
      ]).moveTo(-a, -b).lineTo(a, -b).lineTo(a - 7, 0).lineTo(a, b)
        .lineTo(-a, b).lineTo(-a + 7, 0).lineTo(-a, -b).endFill();
      g.lineStyle(1, 0xffdb99, .8);
      for (const v of [-b, b]) g.moveTo(-a, v).lineTo(a, v);
      return;
    }
    g.lineStyle(1, 0x91d5ff, .6).beginFill(fill, alpha)
      .drawRoundRect(-width / 2, -height / 2, width, height, theme.radius).endFill();
  }, game.ui);
  p.x = x;
  p.y = y;
  return p;
}

export function label(game: PlayGame, text: string, x: number, y: number, size: number, color = cream,
  align: 'left' | 'right' | 'center' = 'left', bold = false) {
  return game.text(text, { x, y, size:Math.max(theme.font.caption,size), color, align, bold, fontFamily: size >= 26 ? 'Georgia' : 'Microsoft YaHei' });
}

export function button(game:PlayGame, text:string, x:number, y:number, width:number, fn:()=>void) {
  const height=theme.height.secondary;
  const b=game.button(text,{x,y,width,height,size:theme.font.caption,
    color:theme.palette.secondary,textColor:theme.palette.onSecondary},()=>{
    sound(game,'tap'); fn();
  });
  game.sprite(g=>{
    g.lineStyle(1,0xb9eced,.7).drawRoundRect(-width/2+2,-height/2+2,width-4,height-4,theme.radius);
    // Let the paper corners frame the label without shrinking the hit rectangle.
    if (y===706) {
      g.lineStyle(1.5,0x97cfdb,.6);
      for (const side of [-1,1]) {
        const x=side*(width/2-6);
        g.moveTo(x,-height/2+14).lineTo(x,-height/2+9).lineTo(x-side*4,-height/2+6).lineTo(x-side*11,-height/2+6);
      }
    }
  },b);
  return b;
}

export function backdrop(game: PlayGame, wing: WingContext, chapterId = 'harbor') {
  const backdropId=rowsOf<{id:string;backdrop:string}>(wing,'chapters').find(ch=>ch.id===chapterId)?.backdrop;
  const layer=game.sprite();
  const available=backdropId && state.levels.some(level=>level.chapter===chapterId);
  tablePrint(game,wing,available ? backdropId : 'harbor-night',225,400,450,800,layer);
  game.sprite(g => {
    // The header and lower dock shade the paper illustration independently.
    g.beginLinearGradientFill(0,0,0,800,[
      {offset:0,color:0x0b1946,alpha:.48},{offset:.113,color:0x132c61,alpha:.52},
      {offset:.22,color:0x19366c,alpha:.03},{offset:.62,color:0x0a1d50,alpha:.02},
      {offset:.86,color:0x0b2152,alpha:.59},{offset:1,color:0x071945,alpha:.86}
    ]).drawRect(0,0,450,800).endFill();
  },layer);
  return layer;
}

export function rule(game: PlayGame, y: number, x1 = 29, x2 = 421) {
  return game.sprite(g => { g.lineStyle(1, brass, .45).moveTo(x1, y).lineTo(x2, y); }, game.ui);
}
