import { cardArt, sealArt } from './art-slots.ts';
import { Bitmap, type PlayGame, type PlayText, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { craftContribution } from '../verse.ts';
import { cacheFace, paperBacking } from './desk-paper.ts';
import { rim } from './lamp-light.ts';
import { soft } from './pen.ts';

export const ink = 0x202b27, paper = 0xe9d9b7, gold = 0xf7c879, pale = 0xf5ebd7;
export const muted = 0xc2c9bb, teal = 0x192e2d, hair = 0x897d5d;
export const captionSize = 16;
/** The outline of words that stand on a picture. */
export const nightInk = 0x0b1716;

// A line of calligraphy is set in a CSS family list, which the engine draws and `measure` measures alike: each
// character takes the first face of the list the device has. Chinese and numbers take a Kai (or Song) face, and Latin
// letters a book serif, as KaiTi's Latin forms are half-width typewriter glyphs. A phone without KaiTi takes the next
// face of the list, and one with none of them the browser's serif.
const family = (faces: string[]) => faces.map(face => '"' + face + '"').join(', ') + ', serif';
const faces = {
  han: family(['KaiTi', 'STKaiti', 'Kaiti SC', 'KaiTi_GB2312', 'Noto Serif CJK SC', 'Source Han Serif SC', 'Songti SC', 'SimSun']),
  latin: family(['Georgia', 'Palatino Linotype', 'Book Antiqua', 'Palatino', 'Times New Roman', 'Noto Serif'])
};
let language: 'zh'|'en' = 'zh';
// The face of a line without calligraphy: the game's own font (`game.fontFamily`, Wing's sans list unless the game
// sets one), which `main.ts` gives here so that a plain line is measured in the face it is drawn with.
let plainFace = 'sans-serif';

/** The language the calligraphy of a text still empty is set for. */
export function setLetteringLanguage(next: 'zh'|'en'): void { language = next; }

/** The font the game draws a line without calligraphy in, a CSS family list. */
export function setPlainFace(family: string): void { plainFace = family; }

/** The calligraphy face for a line: Latin letters take the serif, Chinese and numbers the Kai face. */
export function lettering(text: string): string {
  return /[A-Za-z]/.test(text) || (!text && language === 'en') ? faces.latin : faces.han;
}

/** The width a line will take, measured in the face it is drawn with before it is made, so that its size can be
 * chosen first. Latin letters count at least .5 em and CJK 1 em. */
export function measure(label: string, size: number, strong = false): number {
  const ruler = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (ruler) ruler.font = (strong ? 'bold ' : '') + size + 'px ' + (strong ? lettering(label) : plainFace);
  const approx = Array.from(label).reduce((sum, c) => sum + (c.charCodeAt(0) > 255 ? 1 : .5) * size, 0);
  return Math.max(ruler?.measureText(label).width ?? 0, approx);
}

/** The width of a line in the game's own font, which a coloured line of the interface is set in unless it names another. */
export function measurePlain(label: string, size: number, bold = false): number {
  const ruler = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  if (!ruler) return Array.from(label).reduce((sum, c) => sum + (c.charCodeAt(0) > 255 ? 1 : .55) * size, 0);
  ruler.font = (bold ? 'bold ' : '') + size + 'px ' + plainFace;
  return ruler.measureText(label).width;
}

/** Narrows a text to `width` when its words are wider. */
export function squeeze(node: PlayText, label: string, width: number, size: number, strong = false): void {
  node.scaleX = Math.min(1, width / Math.max(1, measure(label, size, strong)));
}

export function words(game: PlayGame, layer: Sprite, text: string, x: number, y: number,
    size: number, color = pale, align: 'left'|'right'|'center' = 'left', calligraphy = false) {
  return game.text(text, { x, y, size, color, layer, align, baseline: 'middle',
    fontFamily: calligraphy ? lettering(text) : undefined, bold: calligraphy });
}

/** Calligraphy with an ink outline, for words that stand on a picture and change behind them. */
export function outlined(game: PlayGame, layer: Sprite, text: string, x: number, y: number,
    size: number, color = pale, align: 'left'|'right'|'center' = 'left', stroke = rim(size)) {
  return game.text(text, { x, y, size, color, layer, align, baseline: 'middle', fontFamily: lettering(text), bold: true,
    stroke, strokeColor: nightInk });
}

/** A line set at `size`, or smaller down to `least`, and then narrowed to fit `width`. */
export function fitted(game: PlayGame, layer: Sprite, text: string, x: number, y: number, width: number,
    size: number, color: number, align: 'left'|'right'|'center' = 'left', calligraphy = false, least = captionSize) {
  const measured = measure(text, size, calligraphy);
  const fit = Math.min(size, Math.max(Math.min(least, size), Math.floor(size * width / Math.max(1, measured))));
  const line = words(game, layer, text, x, y, fit, color, align, calligraphy);
  line.scaleX = Math.min(1, width / Math.max(1, measured * fit / size));
  return line;
}

/** Chinese can wrap between glyphs; English keeps whole words together. */
export function paragraph(game:PlayGame, layer:Sprite, text:string, x:number, y:number,
  width:number, size:number, color:number, language:'zh'|'en', leading=size+5, align:'left'|'center'='left') {
  leading=Math.max(size+2,leading);
  const at=align==='center' ? x+width/2 : x;
  const units=language==='zh'?Array.from(text):text.split(/\s+/);
  const joiner=language==='zh'?'':' ';
  let line='', lineY=y;
  const measurement=document.createElement('canvas').getContext('2d');
  if(measurement)measurement.font=size+'px '+plainFace;
  for(const unit of units) {
    const candidate=line ? line+joiner+unit : unit;
    if(line && (measurement?.measureText(candidate).width??candidate.length*size)>width) {
      words(game,layer,line,at,lineY,size,color,align);
      lineY+=leading;line=unit;
    } else line=candidate;
  }
  if(line)words(game,layer,line,at,lineY,size,color,align);
  return lineY+leading;
}

export function plate(game: PlayGame, layer: Sprite, x: number, y: number, width: number,
    height: number, fill: number, alpha = 1, stroke?: number, radius = 5) {
  const node = game.sprite(g => {
    if (stroke !== undefined) g.lineStyle(1, stroke, .72);
    g.beginFill(fill, alpha).drawRoundRect(-width / 2, -height / 2, width, height, radius, radius).endFill();
  }, layer);
  node.x = x;
  node.y = y;
  return node;
}

// Two heirloom seals have room for their effects. Three to five stones share the
// same shelf, with full descriptions available on tap or keyboard focus.
export const sealWidth = (count:number) => count<=2 ? 132 : Math.floor(316/count)-5;
export type Point = {x:number, y:number};

export function localized(row: {zh:string,en:string}, wing: WingContext) { return row[wing.language]; }
export function cardOf(id:string) { return data.cards.find(c => c.id === id)!; }
function seasonName(wing: WingContext, season: string) {
  return localized(data.seasons.find(row => row.id === season)!, wing);
}
export function cardName(wing: WingContext, id:string, editId?:string) {
  const c = cardOf(id);
  const name=wing.text('desk_slip', { s: seasonName(wing,c.season), n:c.rank, word:localized(c,wing) });
  const craft=data.edits.find(row=>row.id===editId);
  return craft?name+' · '+localized(craft,wing):name;
}
export function cardDetail(wing:WingContext,id:string,editId?:string) {
  const c = cardOf(id);
  const craft=data.edits.find(row=>row.id===editId);
  const plain=wing.text('desk_detail', { s:seasonName(wing,c.season), n:c.rank, p:craftContribution(c,craft).points });
  return craft?plain+' · '+localized(craft,wing)+' · '+(wing.language==='zh'?craft.descriptionZh:craft.descriptionEn):plain;
}


/** The botanical drawing, lettering and season tab all travel on the same hand slip. */
export function slip(game: PlayGame, wing: WingContext, layer: Sprite, id: string, small: boolean, editId?:string, height=96) {
  const card = cardOf(id);
  const craft=data.edits.find(row=>row.id===editId);
  const badge=craft?localized(craft,wing):'';
  const band=craft?.bandColor ?? ink;
  const w = small ? 73 : 94, h = small ? 66 : height;
  const node = game.sprite(undefined,layer);
  node.hitArea = {x:-w/2, y:-h/2, width:w, height:h};
  node.touchChildren = false;
  plate(game,node,1,3,w,h,0x101714,.82);
  const backing=plate(game,node,0,0,w,h,paper,1,0x9a8968);
  paperBacking(game,wing,backing,w,h,'slip-border');
  const color=data.seasons.find(row=>row.id===card.season)!.color, season=seasonName(wing,card.season);
  const url=wing.asset(card.slotId);
  const key=JSON.stringify([id,wing.language,card.zh,card.en,card.rank,season,color,url,badge,band]);
  // The rack and draft project one edited master. Even its English gloss and craft
  // badge survive the smaller placement without a second layout or drawing path.
  cacheFace(game,node,key,94,96,w,h,()=>!!wing.asset(card.slotId),(parent,transient)=>{
    const source=game.sprite(undefined,parent);
    // Workshop redraws and duplicate draft views can disappear during decode.
    // Borrow the scene texture and mount it only while its destination exists.
    const temporary = transient || wing.scenes.current === 'shop';
    const art=temporary ? game.sprite(undefined,source) : cardArt(wing, card.slotId, {x:0,y:0,width:86,height:88,layer:source,
      label:cardName(wing,id,editId),role:'slip',fallbackDraw:()=>{}});
    if (temporary && url) {
      game.sprite(undefined,art);
      void game.browser.loadTexture(url).then(texture=>{
        if (art.isDisposed || game.scope.signal.aborted) return;
        const bitmap = new Bitmap(texture);
        bitmap.sharedMaterial = soft;
        bitmap.scaleX=86/bitmap.width;
        bitmap.scaleY=88/bitmap.height;
        bitmap.x=-43; bitmap.y=-44;
        art.addChild(bitmap);
      }).catch(()=>{ /* The native word and season remain readable during scene teardown. */ });
    }
    // The season takes the left of the top row and the rank its right; in English the season is narrowed to
    // leave the rank clear, and the word and the finish are fitted to the slip's width.
    const rankWidth=measure(String(card.rank),22,true);
    const en=wing.language==='en';
    const labels=[
      fitted(game,source,season,-39,-34,Math.min(54,72-rankWidth),22,color,'left',false,14),
      words(game,source,String(card.rank),38,-34,22,ink,'right',true),
      // The character makes room for the word below it in English, and for the finish.
      words(game,source,card.zh,-1,en?(badge?-8:-4):badge?-3:2,en?(badge?24:35):badge?32:40,ink,'center',true)
    ];
    if(en)labels.push(fitted(game,source,card.en,0,badge?12:32,84,badge?18:22,ink,'center',false,14));
    if(badge){
      game.sprite(g=>g.beginFill(band).drawRect(-44,25,88,22).endFill(),source);
      labels.push(fitted(game,source,badge,0,36,82,22,pale,'center',false,15));
    }
    return {source,art,labels,ready:()=>Promise.all(labels.map(label=>label.ready)).then(()=>{})};
  });
  return node;
}

export function seal(game:PlayGame,wing:WingContext,layer:Sprite,id:string,count:number) {
  const item=data.seals.find(s=>s.id===id)!;
  const compact=count>2, w=sealWidth(count);
  const node=plate(game,layer,0,0,w,56,teal,.97,hair);
  node.hitArea={x:-w/2,y:-28,width:w,height:56};
  node.touchChildren=false;
  const name=localized(item,wing), split=name.lastIndexOf(' ');
  const lines=compact && wing.language==='en' && count>=4 && split>0 ? [name.slice(0,split),name.slice(split+1)] : [name];
  // Two lines of name lift the stone a little, so the first line clears it.
  const x=compact?0:-39,y=compact?(lines.length>1?-13:-10):0,size=compact?(lines.length>1?28:32):42;
  // The carved name identifies the worn stamp even during its first image decode.
  const stone=sealArt(wing, item.slot, {x,y,width:size,height:size,layer:node,role:'seal',
    label:localized(item,wing),fallbackDraw:g=>g.lineStyle(1,0xefbd83).beginFill(0x95422f)
      .drawRoundRect(-size*.39,-size*.39,size*.78,size*.78,4,4).endFill()});
  const carved=words(game,stone.getChildAt(0) as Sprite,item.zh.slice(-1),0,0,compact?17:22,0xffdfa7,'center',true);
  carved.touchEnabled=false;
  if(compact) {
    lines.forEach((line,i)=>fitted(game,node,line,0,lines.length===1?15:10+12*i,w-6,
      wing.language==='zh'?16:lines.length>1?11:12,pale,'center',false,11));
  } else {
    if(wing.language==='en')paragraph(game,node,item.en,-16,-17,83,16,pale,'en',18);
    else words(game,node,item.zh,-13,-8,17,pale,'left',true);
    const short=wing.language==='zh'?item.shortZh:item.shortEn;
    squeeze(words(game,node,short,-15,17,16,gold),short,77,16);
  }
  return node;
}
