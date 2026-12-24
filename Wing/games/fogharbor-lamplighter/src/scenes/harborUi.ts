import { createSkinUi, textRuns, type PlayGame, type SkinBox, type SkinRowParts, type SkinUi, type Sprite, type TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { artSlot } from '../artSlot.ts';
import { cream, gold, ink, mist } from './paper.ts';

const lit='#ffd27a';
/** Marks the figures of a line. Of an upgrade such as `18 → 26` only the new one is marked: it is what the player looks
 * for. A comma or a stop behind a figure stays with it, so that no line begins with one. The tables may hold marks of
 * their own, such as `<b>` or `<font color="#a7d5cf">`, and they are read as well. */
export function figures(words:string,size=22,color=lit):TextRun[] {
  const mark=(figure:string)=>`<font color="${color}" size="${size}"><b>${figure}</b></font>`;
  return textRuns(words.includes('→')
    ? words.replace(/→\s*([+-]?\d+(?:\.\d+)?%?)/,(_,figure:string)=>'→ '+mark(figure))
    : words.replace(/[×+]?\d+(?:\.\d+)?%?[，。、；！]?/g,mark));
}

const made=new WeakMap<object,SkinUi>();
/** The parts that the lists and the marked lines of this harbor are made of: one kit for as long as a screen stands. */
export function harborUi(g:PlayGame,w:WingContext):SkinUi {
  let ui=made.get(g.scope);
  if(!ui){
    ui=createSkinUi(g,{
      locale:w.language==='en'?'en':'zh-CN',
      // A line begins with none of these. The percent sign stays with its figure.
      neverFirst:/[\d%!),.:?\]}…”、。，！）》】]/,
      // The pictures are the slots of the art, so a picture that a creator puts there is worn at once.
      picture:id=>artSlot(w,id) ?? undefined,
      skins:{scroll:(kit,root)=>({barY:kit.scrollBar({in:root,right:-15,top:2,bottom:2,vertical:true,stays:true})}),
        scrollBar:cord,toast:slip}
    });
    made.set(g.scope,ui);
  }
  return ui;
}

/** Words with marked figures in any sprite, about their middle. They break into lines at `width`. */
export function marked(g:PlayGame,w:WingContext,layer:Sprite,words:string|TextRun[],x:number,y:number,width:number,
  {size=17,height=size*1.6,color=mist,align='center',figure=22}:{size?:number;height?:number;color?:number;
    align?:'left'|'center'|'right';figure?:number}={}) {
  return harborUi(g,w).label({in:layer,x:align==='left'?x:align==='right'?x-width:x-width/2,y:y-height/2,width,height,
    size,color,align,verticalAlign:'middle',wordWrap:true,lineSpacing:3,
    text:typeof words==='string'?figures(words,figure):words});
}

/** The brass cord beside a list: where the bead hangs, the list stands. */
function cord(ui:SkinUi,root:SkinBox) {
  root.natural({minWidth:8,minHeight:80});
  ui.shape({in:root,centerX:0,top:0,bottom:0,width:2,color:gold,opacity:.28});
  return {thumb:ui.shape({in:root,centerX:0,width:7,height:64,radius:3.5,color:0xe0ab5c,stroke:1,strokeColor:0x3a2814})};
}
/** What was bought, on a slip of night-blue paper with a brass edge. */
function slip(ui:SkinUi,root:SkinBox) {
  root.arrange({layout:'row',padding:[11,30,11,30]});
  ui.shape({in:root,loose:true,width:'100%',height:'100%',color:ink,opacity:.96,radius:9,stroke:1.6,strokeColor:gold});
  return {label:ui.label({in:root,size:21,bold:true,color:cream})};
}

export interface BenchLine {
  readonly id:string; readonly slot:string; readonly name:string; readonly stat:string;
  readonly now:string; readonly next:string; readonly rank:number; readonly maxRank:number;
  readonly cost:number; readonly affordable:boolean; readonly full:string;
}
/** One bench of the shed: what stands there, what the next rank gives, how far it is and what it costs. */
export function benchRow(ui:SkinUi,root:SkinBox):SkinRowParts<BenchLine> {
  root.natural({width:240,height:98});
  // The plate gives way under a finger. Its row keeps the room that it has in the list.
  const plate=ui.box({in:root,centerX:0,centerY:0,width:'100%',height:'100%'});
  const face=ui.shape({in:plate,width:'100%',height:'100%',radius:10});
  ui.shape({in:plate,left:10,top:8,width:66,height:66,radius:14,color:0x071c25});
  const picture=ui.picture({in:plate,left:15,top:13,width:56,height:56});
  // The ranks stand under the picture, so the longest English line beside it keeps its room.
  const steps=ui.label({in:ui.box({in:plate,left:10,top:76,width:66,height:18}),centerX:0,centerY:0,size:14});
  const name=ui.label({in:plate,left:86,top:9,size:21,bold:true});
  const stat=ui.label({in:plate,left:86,top:37,size:16,color:mist});
  const gain=ui.label({in:plate,left:86,bottom:8,size:17});
  const price=ui.box({in:plate,right:13,bottom:9,layout:'row',gap:4,align:'center'});
  const coin=ui.picture({in:price,width:22,height:22,picture:'coin-port',collapse:true});
  const cost=ui.label({in:price,size:20,bold:true});
  return {
    update(line){
      picture.set({picture:line.slot,alpha:line.rank?1:.82});
      name.set({text:line.name});
      stat.set({text:line.stat});
      const now={text:line.now,color:0xffd27a,bold:true,size:22};
      gain.set({text:line.next?[line.now+' → ',{...now,text:line.next}]:[now]});
      steps.set({text:[{text:'◆'.repeat(line.rank),color:gold},{text:'◆'.repeat(line.maxRank-line.rank),color:0x48625f}]
        .filter(part=>part.text)});
      const full=line.rank>=line.maxRank;
      coin.set({visible:!full,alpha:line.affordable?1:.55});
      cost.set({text:full?line.full:String(line.cost),size:full?17:20,color:full?0x9fdcc9:line.affordable?cream:0xe08d72});
    },
    show(state,selected=false){
      plate.place({scale:state==='down'?.97:1});
      face.set({color:selected?0x2b4440:state==='down'?0x17353f:ink,opacity:.96,
        stroke:selected?2.6:1.2,strokeColor:selected?gold:0x7f9a92,strokeAlpha:selected?1:.62});
      name.set({color:selected?0xffe6ae:cream});
    }
  };
}
