import { mountArt } from './art-slots.ts';
import { chapterPlates, paneSlot, type Plate, type ChapterGrid } from '../assembly.ts';
import { rowsOf } from '../content.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { sound } from '../audio.ts';
import { state } from '../state.ts';

export const theme = {
  palette: {
    primary: 0xd3a767, onPrimary: 0x132930, secondary: 0x203d46, onSecondary: 0xffecca,
    danger: 0x924937, onDanger: 0xfff1df, surface: 0x102b34, onSurface: 0xffecca, muted: 0xbad2d1
  },
  font: { display: 36, title: 26, body: 20, caption: 17 },
  radius: 6,
  height: { primary: 76, secondary: 62, text: 62 }
};
export const ink = theme.palette.surface;
export const cream = 0xffecca;
export const brass = 0xe4b675;
export const mist = 0xbad2d1;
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
    g.lineStyle(1, 0xa58859, .62).beginFill(fill, alpha)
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
  game.sprite(g=>g.lineStyle(1,0xc09b60,.72)
    .drawRoundRect(-width/2+2,-height/2+2,width-4,height-4,theme.radius),b);
  return b;
}

export function backdrop(game: PlayGame, wing: WingContext, chapterId = 'harbor') {
  const backdropId=rowsOf<{id:string;backdrop:string}>(wing,'chapters').find(ch=>ch.id===chapterId)?.backdrop;
  const layer=game.sprite();
  const available=backdropId && state.levels.some(level=>level.chapter===chapterId);
  tablePrint(game,wing,available ? backdropId : 'harbor-night',225,400,450,800,layer);
  game.sprite(g => {
    g.beginFill(0x081a23, .32).drawRect(0, 0, 450, 800).endFill();
    g.beginFill(0x061924, .69).drawRect(0, 0, 450, 110).endFill();
    g.lineStyle(1, 0xd3b783, .65).moveTo(23, 108).lineTo(427, 108);
  },layer);
  return layer;
}

export function rule(game: PlayGame, y: number, x1 = 29, x2 = 421) {
  return game.sprite(g => { g.lineStyle(1, brass, .45).moveTo(x1, y).lineTo(x2, y); }, game.ui);
}
