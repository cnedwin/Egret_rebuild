import { createSkinUi, type PlayGame, type Skin, type SkinBox, type SkinRowParts, type SkinUi, type TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { elementRules, type Card } from '../data.ts';
import { cue } from '../sound.ts';
import { elementName } from './card-readout.ts';
import { sceneEffect } from './depth.ts';
import { lanternTheme, lettering } from './interface.ts';
import { lightOf } from './lights.ts';
import { amountColor, tint } from './tinted-words.ts';

const {surface,onSurface:paper,secondary,muted:brass}=lanternTheme.palette;
const well=0x0b2c38;
const mix=(from:number, to:number, share:number)=>
  [16,8,0].reduce((sum,at)=>sum|Math.round((from>>at&255)*(1-share)+(to>>at&255)*share)<<at,0);
/** A colour nearly gone dark: what a chosen card of that element stands on. */
const ember=(color:number)=>mix(0,color,.34);

/** The interface that wears the game's own pictures. Its names are the slots of the art, so new art is worn at once. */
export function lanternUi(game:PlayGame, wing:WingContext):SkinUi {
  return createSkinUi(game,{
    locale:wing.language==='en' ? 'en' : 'zh-CN',
    picture:id=>wing.asset(id) || new URL('../../assets/'+id+'.png',import.meta.url).href,
    // The gilt rim of the board tray keeps its width around a window of any size.
    slices:{'board-tray':[16,16,16,16]},
    sound:()=>cue(game,'select')
  });
}

export const nameOf=(row:{zh:string; en:string}, wing:WingContext)=>wing.language==='en' ? row.en : row.zh;

/**
 * A round box with a border, as one filled shape in another: the inner one hides all but the rim of the outer. The line
 * that `stroke` draws around a round shape takes five times the triangles.
 */
function bordered(ui:SkinUi, box:SkinBox, radius:number) {
  const rim=ui.shape({in:box,width:'100%',height:'100%',radius}), face=ui.shape({in:box});
  return {rim, set(color:number, border:number, line:number, alpha=1) {
    rim.set({color:border,opacity:alpha});
    face.set({color,left:line,right:line,top:line,bottom:line,radius:radius-line});
  }};
}

/** A card's illustration in a gilt edge. The box cuts the square print to the height its row has. */
function plate(ui:SkinUi, inside:SkinBox, width:number, margin:number) {
  const frame=ui.box({in:inside,left:margin,top:margin,bottom:margin,width,clip:true});
  const print=ui.picture({in:frame,centerX:0,centerY:0,width,height:width});
  const edge=ui.shape({in:frame,width:'100%',height:'100%',opacity:0,stroke:1.5});
  return (card:Card)=>{
    print.set({picture:card.slot});
    edge.set({strokeColor:elementRules[card.elem].color});
  };
}

/** What a card costs: the bead of its element, the amount, and the element's name for whoever cannot tell the colours. */
function price(ui:SkinUi, wing:WingContext, inside:SkinBox, size:number) {
  const row=ui.box({in:inside,layout:'row',gap:5,align:'center'});
  const bead=ui.picture({in:row,width:size+3,height:size+3});
  const amount=ui.label({in:row,size});
  return (card:Card)=>{
    const element=elementRules[card.elem];
    bead.set({picture:element.slot});
    amount.set({text:[{text:String(card.cost),color:amountColor,bold:true},
      {text:' '+elementName(wing,card.elem),color:element.color,size:16,bold:true}]});
  };
}

/** One of the three legacies. The lamp at its end is lit on the one that will be taken. */
export function legacyRow(game:PlayGame, wing:WingContext, held:(card:Card)=>number):Skin<SkinRowParts<Card>> {
  return (ui,root)=>{
    // The card gives way under a finger; its row keeps the room it takes in the list.
    const card=ui.box({in:root,centerX:0,centerY:0,width:'100%',height:'100%'});
    const face=bordered(ui,card,14);
    const showPrint=plate(ui,card,106,8);
    const words=ui.box({in:card,left:124,right:52,top:0,bottom:0,layout:'column',justify:'center',align:'stretch',gap:5});
    const head=ui.box({in:words,layout:'row',justify:'between',align:'center'});
    const name=ui.label({in:head,size:22,bold:true,color:paper});
    const showPrice=price(ui,wing,head,20);
    const effect=ui.label({in:words,size:17,lineSpacing:3,wordWrap:true,maxLines:2,color:paper});
    const owned=ui.label({in:words,size:16,color:brass});
    const lamp=ui.box({in:card,right:26,centerY:0,width:0,height:0});
    const light=lightOf(game,lamp,0xffb13d,44);
    const wick=ui.picture({in:lamp,centerX:0,centerY:0,width:32,height:46,picture:'icon-lamp'});
    let color=brass;
    return {
      update(row) {
        color=elementRules[row.elem].color;
        const title=nameOf(row,wing);
        name.set({text:title,...lettering(title,wing.language)});
        effect.set({text:tint(wing.language==='en' ? row.descEn : row.descZh)});
        owned.set({text:[wing.text('deck')+' · ',{text:elementName(wing,row.elem),color},' ×',
          {text:String(held(row)),color:amountColor,bold:true}]});
        showPrint(row);
        showPrice(row);
      },
      show(state,selected=false) {
        card.place({scale:state==='down' ? .975 : 1});
        face.set(selected ? ember(color) : mix(state==='down' ? 0x174a57 : well,color,.05),selected ? color : brass,
          selected ? 3 : 1.4,selected ? 1 : .42);
        sceneEffect(face.rim,selected ? {glow:{color,alpha:.85,blur:10,strength:1.7}} : undefined);
        light.visible=selected;
        wick.set({alpha:selected ? 1 : .36});
      }
    };
  };
}

export interface Stack { card:Card; count:number }
/** One card of the run deck, with how many of it there are. */
export function deckRow(wing:WingContext):Skin<SkinRowParts<Stack>> {
  return (ui,root)=>{
    root.natural({height:82});
    const face=ui.shape({in:root,width:'100%',height:'100%',radius:11});
    const showPrint=plate(ui,root,66,8);
    const words=ui.box({in:root,left:86,right:12,top:0,bottom:0,layout:'column',justify:'center',align:'stretch',gap:4});
    const head=ui.box({in:words,layout:'row',justify:'between',align:'center'});
    const name=ui.label({in:head,size:20,color:paper});
    const showPrice=price(ui,wing,head,18);
    const effect=ui.label({in:words,size:16,lineSpacing:2,wordWrap:true,maxLines:2,color:0xd9e6d8});
    return {
      update({card,count}) {
        const title=nameOf(card,wing);
        const runs:(string|TextRun)[]=[{text:title,bold:true,...lettering(title,wing.language)}];
        if(count>1) runs.push({text:'  ×'+count,color:amountColor,bold:true});
        name.set({text:runs});
        effect.set({text:tint(wing.language==='en' ? card.descEn : card.descZh)});
        showPrint(card);
        showPrice(card);
      },
      show(state,selected=false) {
        face.set({color:state==='down' ? 0x174a57 : well,opacity:selected ? 1 : .8,
          stroke:selected ? 2 : 1,strokeColor:brass,strokeAlpha:selected ? .95 : .22});
      }
    };
  };
}

/** A plain button of the lantern look: teal lacquer in a gilt line, pressed in while a finger is on it. */
export const lacquerButton:Skin=(ui,root)=>{
  root.natural({width:200,height:54});
  const body=ui.box({in:root,centerX:0,centerY:0,width:'100%',height:'100%'});
  const face=bordered(ui,body,14);
  const label=ui.label({in:body,centerX:0,centerY:0,size:19,bold:true,color:paper});
  return {label,show(state) {
    body.place({scale:state==='down' ? .96 : 1});
    face.set(state==='down' ? 0x0c323c : secondary,brass,1.6);
    root.alpha=state==='disabled' ? .45 : 1;
  }};
};

/** The run deck as a thing to tap: two card backs, what it is, and how many cards are in it. */
export const deckButton:Skin=(ui,root)=>{
  root.natural({width:140,height:66});
  const body=ui.box({in:root,centerX:0,centerY:0,width:'100%',height:'100%'});
  const face=bordered(ui,body,14);
  for(const [x,y] of [[8,7],[14,11]]) {
    const back=ui.box({in:body,x,y,width:34,height:48,clip:true});
    ui.picture({in:back,centerX:0,centerY:0,width:48,height:48,picture:'card-back'});
    ui.shape({in:back,width:'100%',height:'100%',opacity:0,stroke:1.4,strokeColor:brass});
  }
  const label=ui.label({in:body,x:57,y:11,size:16,color:brass});
  return {label,show(state) {
    body.place({scale:state==='down' ? .95 : 1});
    face.set(state==='down' ? 0x174a57 : surface,brass,1.4,state==='disabled' ? .2 : .6);
  }};
};
