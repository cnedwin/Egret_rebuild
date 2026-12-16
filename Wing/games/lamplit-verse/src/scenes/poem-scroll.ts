import type { PlayGame, Sprite } from '@egret/2d';
import { cardArt } from './art-slots.ts';
import type { WingContext } from '@egret/wing/runtime';
import { fitLine, folioStrip } from './chapter-paper.ts';
import { cardOf, words } from './desk-art.ts';
import { riverLandscape } from './river-landscape.ts';

const ink = 0x203739, bronze = 0x975627;

/** Take the painted corner of each actual slip, in bill order. A missing or replaced picture
 * always leaves the authored character on paper. No screenshot, render target or new atlas. */
export function paintScroll(game: PlayGame, wing: WingContext, paper: Sprite, verse: string, ids: readonly string[], verseId: string) {
  folioStrip(game,wing,paper,225,331,404,244);
  const fly = riverLandscape(game,paper,verseId,ids.map(cardOf));
  const lettering = game.sprite(undefined,paper);
  lettering.renderEffect = { outline: { color: 0xffbd51, width: 1, alpha: 1 } };
  const zh=wing.language==='zh';
  const breaks = Array.from(verse.matchAll(/ /g),m=>m.index!);
  const middle = verse.length/2;
  const split = breaks.reduce((a,b)=>Math.abs(b-middle)<Math.abs(a-middle)?b:a,0);
  const lines = !zh && split && verse.length>34 ? [verse.slice(0,split),verse.slice(split+1)] : [verse];
  lines.forEach((line,i)=>fitLine(game,lettering,line,225,lines.length===1?250:239+23*i,
    356,zh?35:20,0x412518,'center',true));

  const spacing = Math.min(116,366/ids.length);
  const width = Math.floor(spacing)-8, height = 66;
  ids.forEach((id,i)=>{
    const card = cardOf(id);
    const leaf = game.sprite(g=>{
      g.lineStyle(1,bronze,.78).beginFill(0xf1dbb8)
        .drawRect(-width/2-1,-height/2-1,width+2,height+2).endFill();
    },paper);
    leaf.x=225+(i-(ids.length-1)/2)*spacing;
    leaf.y=400;
    // The same live slot as the hand, seen through a paper window. The
    // right and bottom edges sample 96% of the print at any source size.
    const window=game.sprite(undefined,leaf);
    window.touchEnabled=window.touchChildren=false;
    window.clipRect={x:-width/2,y:-height/2,width,height};
    const side=height/.51;
    if(wing.asset(card.slotId))cardArt(wing,card.slotId,{
      x:width/2-.46*side,y:height/2-.46*side,width:side,height:side,
      layer:window,role:'slip',fallbackDraw:()=>{}
    });
    words(game,leaf,card.zh,-width/2+17,-15,26,ink,'center',true);
  });
  return { fly };
}
