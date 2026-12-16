import { gateMark } from './gate-mark.ts';
import { mountPrint } from './prints.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { mountStreetPrint } from './street-cache.ts';
import { content } from '../data.ts';

export const ink = 0x172235;
export const cream = 0xfff0cf;
export const gold = 0xffca63;
/** The one family of every game label; the plaque's title alone is set in a display face. */
// Microsoft YaHei first, as the game was drawn with it, then the Chinese sans faces of other systems, so that a phone
// without it still shows a sans face rather than the browser's default.
export const uiFont = '"Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC", system-ui, sans-serif';
export const theme = {
  palette: { primary: 0xffc441, onPrimary: 0x491407, secondary: 0x284055, onSecondary: cream,
    danger: 0xa92c38, onDanger: 0xfff5de, surface: ink, onSurface: cream, muted: 0xc8b99f },
  font: {display:40, title:30, body:21, caption:18}, radius:9,
  height:{primary:76,secondary:64,text:64}
};

export function label(game:PlayGame, words:string, x:number, y:number, size:number, color=cream, bold=false) {
  return game.text(words,{x,y,size:Math.max(size,theme.font.caption),color,bold,align:'center',baseline:'middle',fontFamily:uiFont});
}

/** An inset woodblock frame. The notched corners remain crisp over either backdrop. */
export function cartouche(game:PlayGame,x:number,y:number,w:number,h:number,fill=ink) {
  const shape=game.sprite(g=>{
    const a=w/2,b=h/2;
    g.beginFill(fill,0.97).lineStyle(1.5,0xca9650).moveTo(-a+8,-b).lineTo(a-8,-b)
      .lineTo(a,-b+8).lineTo(a,b-8).lineTo(a-8,b).lineTo(-a+8,b).lineTo(-a,b-8)
      .lineTo(-a,-b+8).lineTo(-a+8,-b).endFill();
    for(const sx of [-1,1]) for(const sy of [-1,1]) {
      g.lineStyle(2,0xb9713f).moveTo(sx*(a-22),sy*(b-5)).lineTo(sx*(a-10),sy*(b-5))
        .lineTo(sx*(a-5),sy*(b-10)).lineTo(sx*(a-5),sy*(b-20));
    }
  },game.ui);
  shape.x=x;shape.y=y;
  return shape;
}

export function drawStreet(game:PlayGame,wing:WingContext) {
  const backing=game.sprite(undefined,game.world);
  const live=game.sprite(undefined,backing);
  const id=content.arena.slot;
  mountPrint(game,wing,id,{x:225,y:400,width:450,height:800,layer:live,role:'backdrop'});
  // Night ink pushes the lantern market into the distance. Live paper actors are mounted above it.
  const night=game.sprite(g=>g.beginFill(0x071424,.32).drawRect(0,0,450,800).endFill(),live);
  wing.tag(night,{role:'scenery',id:'night-ink'});
  const printUrl=id==='bg-quay'?wing.asset('bg-quay'):
    id==='bg-alley'?wing.asset('bg-alley'):wing.slots[id]??null;
  mountStreetPrint(game,printUrl,backing,live);
  if(wing.scenes.current==='title')gateMark(game,wing);
  // Screen-space type remains sharp over the carved picture and changes with the language.
  wing.slot2d('title-plaque',{x:225,y:47,width:255,height:84,layer:game.ui,role:'plaque'});
  game.text(wing.text('title'),{x:225,y:47,size:wing.language==='zh'?39:24,fontFamily:wing.language==='zh'?'"KaiTi", "STKaiti", "Kaiti SC", serif':'Georgia, "Times New Roman", serif',
    bold:true,align:'center',baseline:'middle',color:cream});
}
