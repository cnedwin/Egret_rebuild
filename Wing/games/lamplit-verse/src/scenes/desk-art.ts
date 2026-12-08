import { cardArt, sealArt } from './art-slots.ts';
import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { cacheFace, paperBacking } from './desk-paper.ts';

export const ink = 0x202b27, paper = 0xe9d9b7, gold = 0xf7c879, pale = 0xf5ebd7;
export const muted = 0xc2c9bb, teal = 0x192e2d, hair = 0x897d5d;
export const captionSize = 16;
export const serif = 'KaiTi';

export function words(game: PlayGame, layer: Sprite, text: string, x: number, y: number,
    size: number, color = pale, align: 'left'|'right'|'center' = 'left', calligraphy = false) {
  return game.text(text, { x, y, size, color, layer, align, baseline: 'middle',
    fontFamily: calligraphy ? serif : undefined, bold: calligraphy });
}

/** Chinese can wrap between glyphs; English keeps whole words together. */
export function paragraph(game:PlayGame, layer:Sprite, text:string, x:number, y:number,
  width:number, size:number, color:number, language:'zh'|'en', leading=size+5) {
  leading=Math.max(size+2,leading);
  const units=language==='zh'?Array.from(text):text.split(/\s+/);
  const joiner=language==='zh'?'':' ';
  let line='', lineY=y;
  const measurement=document.createElement('canvas').getContext('2d');
  if(measurement)measurement.font=size+'px sans-serif';
  for(const unit of units) {
    const candidate=line ? line+joiner+unit : unit;
    if(line && (measurement?.measureText(candidate).width??candidate.length*size)>width) {
      words(game,layer,line,x,lineY,size,color);
      lineY+=leading;line=unit;
    } else line=candidate;
  }
  if(line)words(game,layer,line,x,lineY,size,color);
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

export const handPoint = (i: number) => ({ x: 65 + (i % 4) * 107, y: 522 + Math.floor(i / 4) * 95 });
export const draftPoint = (i: number) => data.playSlots[i];
// Two heirloom seals have room for their effects. Three to five stones share the
// same shelf, with full descriptions available on tap or keyboard focus.
export const sealWidth = (count:number) => count<=2 ? 132 : Math.floor(316/count)-5;
export const sealPoint = (i:number,count:number) => ({ x:count<=2?98+i*141:17+(i+.5)*316/count, y:303 });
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
  const plain=wing.text('desk_detail', { s:seasonName(wing,c.season), n:c.rank });
  return craft?plain+' · '+localized(craft,wing)+' · '+(wing.language==='zh'?craft.descriptionZh:craft.descriptionEn):plain;
}


/** The botanical drawing, lettering and season tab all travel on the same hand slip. */
export function slip(game: PlayGame, wing: WingContext, layer: Sprite, id: string, small: boolean, editId?:string) {
  const card = cardOf(id);
  const craft=data.edits.find(row=>row.id===editId);
  const badge=craft?localized(craft,wing):'';
  const band=craft?.bandColor ?? ink;
  const w = small ? 73 : 94, h = small ? 66 : wing.scenes.current==='table' ? 86 : 96;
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
        bitmap.scaleX=86/bitmap.width;
        bitmap.scaleY=88/bitmap.height;
        bitmap.x=-43; bitmap.y=-44;
        art.addChild(bitmap);
      }).catch(()=>{ /* The native word and season remain readable during scene teardown. */ });
    }
    const labels=[
      words(game,source,season,-39,-34,22,color),
      words(game,source,String(card.rank),38,-34,22,ink,'right',true),
      words(game,source,card.zh,-1,badge?-3:2,wing.language==='en'&&badge?24:badge?32:40,ink,'center',true)
    ];
    if(wing.language==='en')labels.push(words(game,source,card.en,0,badge?16:32,
      22,ink,'center'));
    if(wing.language==='en') {
      for (const label of [labels[0],labels[3]]) {
        const available=label===labels[0]?54:88;
        label.scaleX=Math.min(1,available/Math.max(1,label.width));
      }
    }
    if(badge){
      game.sprite(g=>g.beginFill(band).drawRect(-44,25,88,22).endFill(),source);
      labels.push(words(game,source,badge,0,36,22,pale,'center'));
      labels.at(-1)!.scaleX=Math.min(1,86/Math.max(1,labels.at(-1)!.width));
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
  const x=compact?0:-39,y=compact?-10:0,size=compact?32:42;
  // The carved name identifies the worn stamp even during its first image decode.
  const stone=sealArt(wing, item.slot, {x,y,width:size,height:size,layer:node,role:'seal',
    label:localized(item,wing),fallbackDraw:g=>g.lineStyle(1,0xefbd83).beginFill(0x95422f)
      .drawRoundRect(-size*.39,-size*.39,size*.78,size*.78,4,4).endFill()});
  const carved=words(game,stone.getChildAt(0) as Sprite,item.zh.slice(-1),0,0,compact?17:22,0xffdfa7,'center',true);
  carved.touchEnabled=false;
  if(compact) {
    const name=localized(item,wing);
    const lines=wing.language==='en' && count>=4?name.split(' '):[name];
    lines.forEach((line,i)=>{
      const label=words(game,node,line,0,lines.length===1?15:4+17*i,wing.language==='zh'?16:12,pale,'center');
      label.scaleX=Math.min(1,(w-6)/Math.max(1,label.width));
    });
  } else {
    if(wing.language==='en')paragraph(game,node,item.en,-16,-17,83,16,pale,'en',18);
    else words(game,node,item.zh,-13,-8,17,pale,'left',true);
    const effect=words(game,node,wing.language==='zh'?item.shortZh:item.shortEn,-15,17,16,gold);
    effect.scaleX=Math.min(1,77/Math.max(1,effect.width));
  }
  return node;
}
