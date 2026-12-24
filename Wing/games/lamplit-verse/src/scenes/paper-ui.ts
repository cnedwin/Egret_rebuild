import { createSkinUi, type PlayGame, type Skin, type SkinBox, type SkinRowParts, type SkinUi, type Sprite, type TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data, type Pattern, type Seal } from '../data.ts';
import { sfx } from '../sound.ts';
import { state } from '../state.ts';
import { patternStats } from '../verse.ts';
import { ink, lettering, localized, measure, measurePlain } from './desk-art.ts';
import { onPaper, tint } from './ink-words.ts';
import { lacquer } from './lacquer.ts';

const olive=0x6f573a, rust=0xa3381f, gilt=0xae8b4e;

/** The interface that wears the game's own pictures. Its names are the slots of the art, so new art is worn at once. */
export function paperUi(game:PlayGame, wing:WingContext):SkinUi {
  return createSkinUi(game,{
    locale:wing.language==='en' ? 'en' : 'zh-CN',
    picture:id=>wing.asset(id) || new URL('../../assets/'+id+'.png',import.meta.url).href,
    // Fourteen pixels keep the drawn corners of the paper at their size on a sheet of any size.
    slices:{'panel-border':[14,14,14,14],'slip-border':[14,14,14,14]},
    sound:()=>sfx(game,'read')
  });
}

const mix=(over:number, under:number, share:number)=>[16,8,0].reduce((sum,at)=>
  sum+(Math.round((over>>at & 255)*share+(under>>at & 255)*(1-share))<<at),0);
/**
 * A round card with a line around it, as two shapes, one in the other. Round corners fade over a pixel, and an outline
 * fades on both of its sides: two filled shapes take half the triangles, which counts in a list or a row of tabs.
 */
export function rimmed(ui:SkinUi, box:SkinBox) {
  const rim=ui.shape({in:box,width:'100%',height:'100%',radius:7}), face=ui.shape({in:box});
  return (color:number, line=1, edge=gilt, share=.7)=>{
    rim.set({color:mix(edge,color,share)});
    face.set({color,left:line,right:line,top:line,bottom:line,radius:7-line});
  };
}

type Runs=(string|TextRun)[];
/** The size at which a line of several stretches fits a width: `size`, or smaller. A stretch with a size of its own shrinks too. */
export function fitRuns(runs:Runs, size:number, width:number, brush=false):{size:number; text:Runs} {
  const wide=runs.reduce((sum,run)=>{
    const {text,bold=false,size:own=size}=typeof run==='string' ? {text:run} as TextRun : run;
    return sum+(brush ? measure(text,own,true) : measurePlain(text,own,bold));
  },0);
  const share=Math.min(1,width/Math.max(1,wide));
  const cut=(value:number)=>Math.floor(value*share*4)/4;
  return share===1 ? {size,text:runs}
    : {size:cut(size),text:runs.map(run=>typeof run==='string' || !run.size ? run : {...run,size:cut(run.size)})};
}

export interface InkedLine { size:number; width:number; color?:number; align?:'left'|'center'|'right'; brush?:boolean; stroke?:number; strokeColor?:number }
/** One line whose stretches have colours of their own. `x` is the left edge of its room and `y` the middle of the line. */
export function inkedLine(ui:SkinUi, layer:Sprite, runs:Runs, x:number, y:number, line:InkedLine) {
  const {width,align='left',brush=false,color=ink,stroke,strokeColor}=line;
  const label=ui.label({in:layer,x,y:y-line.size,width,height:2*line.size,align,verticalAlign:'middle',wordWrap:false,maxLines:1,
    color,stroke,strokeColor});
  const write=(next:Runs, size=line.size)=>{
    const {text,size:fit}=fitRuns(next,size,width,brush);
    const plain=next.map(run=>typeof run==='string' ? run : run.text).join('');
    label.set({text,size:fit,...brush ? {bold:true,fontFamily:lettering(plain)} : {}});
  };
  write(runs);
  return {label,write};
}

/** A button in lacquer. It gives way under a finger, and fades when it cannot be used. */
export const lacquerButton=(game:PlayGame, width:number, height:number, main=false):Skin=>(ui,root)=>{
  root.natural({width,height});
  const body=ui.box({in:root,centerX:0,centerY:0,width,height});
  const face=game.sprite(undefined,body);
  face.x=width/2; face.y=height/2;
  lacquer(face,width,main,height);
  const label=ui.label({in:body,left:8,right:8,centerY:0,align:'center',size:main ? 22 : 18,bold:main,color:main ? 0xfff7d7 : 0xf4eee0,maxLines:1});
  return {label,show(press) {
    body.place({scale:press==='down' ? .955 : 1});
    root.alpha=press==='disabled' ? .42 : 1;
  }};
};

/** How far a verse volume has been read: one lozenge for each of its levels. */
function pips(game:PlayGame, layer:Sprite) {
  const node=game.sprite(undefined,layer);
  return (level:number, most:number)=>{
    const g=node.graphics.clear();
    for(let i=0;i<most;i++) {
      const x=i*13+5;
      g.lineStyle(1,gilt).beginFill(i<level ? rust : 0xeadcb9).moveTo(x,0).lineTo(x+5,5).lineTo(x,10).lineTo(x-5,5).lineTo(x,0).endFill();
    }
  };
}

const rowFace=(dress:ReturnType<typeof rimmed>, state:'up'|'down'|'disabled', selected:boolean)=>
  selected ? dress(0xfff6d9,2.5,rust,1) : dress(state==='down' ? 0xe0cb9c : 0xf4e6c4,1,gilt,.55);

/** One verse form: what it asks for, how far its volume has been read, and what a line of it starts at in this run. */
export function formRow(game:PlayGame, wing:WingContext):Skin<SkinRowParts<Pattern>> {
  return (ui,root)=>{
    root.natural({height:78});
    const card=ui.box({in:root,centerX:0,centerY:0,width:'100%',height:'100%'});
    const dress=rimmed(ui,card);
    const name=ui.label({in:card,left:14,top:9,size:21,bold:true,color:ink,maxLines:1});
    const start=ui.label({in:card,right:14,top:9,size:21,bold:true,color:ink,maxLines:1});
    const asks=ui.label({in:card,left:14,right:70,top:40,size:16,color:0x4b4433,lineSpacing:1,wordWrap:true,maxLines:2});
    const marks=ui.box({in:card,right:12,bottom:13,width:39,height:10});
    const showLevel=pips(game,marks);
    return {
      update(form) {
        const title=localized(form,wing), level=state.bookLevels[form.id] ?? 0, from=patternStats(form,level);
        name.set({text:title,fontFamily:lettering(title)});
        start.set({text:[{text:String(from.base),color:onPaper.base},{text:' × ',color:onPaper.sign},
          {text:String(from.multiplier),color:onPaper.multiplier}],fontFamily:lettering('0')});
        asks.set({text:tint(wing.language==='zh' ? form.descriptionZh : form.descriptionEn,onPaper)});
        showLevel(level,data.books.find(book=>book.patternId===form.id)?.maxLevel ?? 0);
      },
      show(press,selected=false) {
        card.place({scale:press==='down' ? .98 : 1});
        rowFace(dress,press,selected);
      }
    };
  };
}

/**
 * One seal of the folio: the stone, what it does to the count, and its price. A red tick marks the run's own seals, or,
 * where a player picks among those, the picked one.
 */
export function sealRow(game:PlayGame, wing:WingContext, ticks:'owned'|'picked'='owned'):Skin<SkinRowParts<Seal>> {
  return (ui,root)=>{
    root.natural({height:78});
    const card=ui.box({in:root,centerX:0,centerY:0,width:'100%',height:'100%'});
    const dress=rimmed(ui,card);
    const stone=ui.picture({in:card,left:9,centerY:0,width:60,height:60});
    const name=ui.label({in:card,left:80,top:11,size:21,bold:true,color:ink,maxLines:1});
    const price=ui.label({in:card,right:14,top:14,size:16,color:olive,maxLines:1});
    const does=ui.label({in:card,left:80,right:14,top:43,size:17,color:0x4b4433,maxLines:1});
    const tick=ui.box({in:card,right:-3,bottom:-3,width:24,height:24});
    game.sprite(g=>g.beginFill(rust).drawRoundRect(0,0,24,24,5).endFill().lineStyle(2.4,0xffefca).moveTo(6,12.5).lineTo(10.5,17).lineTo(18,8),tick);
    return {
      update(seal) {
        const title=localized(seal,wing);
        stone.set({picture:seal.slot});
        name.set({text:title,fontFamily:lettering(title)});
        price.set({text:wing.text('mkt_cost',{n:data.prices.find(row=>row.id===seal.priceId)!.amount})});
        does.set({text:tint(wing.language==='zh' ? seal.shortZh : seal.shortEn,onPaper)});
        if(ticks==='owned') tick.visible=state.sealOrder.includes(seal.id);
      },
      show(press,selected=false) {
        if(ticks==='picked') tick.visible=selected;
        card.place({scale:press==='down' ? .98 : 1});
        rowFace(dress,press,selected);
      }
    };
  };
}
