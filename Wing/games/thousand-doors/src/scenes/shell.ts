import type { PlayButton, PlayGame, ViewDescription, ViewPart } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { gameRows } from '../data.ts';
import { mountPrint } from './prints.ts';
import { head, page } from './screen-fit.ts';
import { board, cream, theme, uiFont } from './street.ts';

const { palette, font, height } = theme;
const styled = new WeakSet<PlayGame>();

// Wing supplies the words, actions, focus and persistence. Fit its three modal
// cards to this portrait stage, including the volume buttons inside each row,
// and set their words in the face of the game's own labels.
function fitDialog(view:ViewDescription,en:boolean,title:{zh:string;en:string}):ViewDescription {
  const veil=view.root;
  if(!view.modal || veil.type!=='panel' || veil.name!=='veil') return view;
  const card=veil.children?.[0];
  if(card?.type!=='panel' || card.name!=='card') return view;
  const parts=card.children??[];
  const forward=parts.find(part=>part.name==='resume' || part.name==='close');
  if(forward?.type!=='button') return view;
  // Words beside the volume and language controls of a row take the caption size and a
  // little more room, so the longest of them ("Sound effects") keeps clear of the buttons.
  function fit(part:ViewPart,inRow=false):ViewPart {
    if(part.type==='panel' && part.layout==='row')
      return {...part,height:height.secondary,children:part.children?.map(child=>fit(child,true))};
    if(part.type==='button') return {...part,height:height.secondary,size:font.body,fontFamily:uiFont,
      width:part.width===44?height.secondary:part.width,color:palette.secondary,textColor:palette.onSecondary};
    if(part.type==='toggle') return {...part,height:height.secondary,size:inRow?font.caption:font.body,fontFamily:uiFont};
    if(part.type==='text') {
      // Wing heads its credits card with the game's name in the language shown. A heading that is either name of the
      // title row takes the row's word for the language in play, as the plaque does.
      const heading=part.text===title.zh||part.text===title.en?{text:en?title.en:title.zh}:{};
      if(part.name==='heading') return {...part,...heading,size:font.title,height:48,color:palette.primary,fontFamily:uiFont};
      const room=inRow&&typeof part.width==='number'?{width:Math.max(part.width,122)}:{};
      return {...part,...room,size:inRow?font.caption:font.body,fontFamily:uiFont};
    }
    return part;
  }
  const content:ViewPart[]=[];
  // Wing breaks the lines of its credits to fit the card and spaces them, so they keep their sizes and their gaps.
  const credits=parts.some(part=>part.name==='line0');
  for(const part of parts) {
    if(part===forward || (part.type==='space' && !(credits && typeof part.height==='number'))) continue;
    if(part.type==='text' && part.name?.startsWith('line')) content.push({...part,fontFamily:uiFont});
    else content.push(part.type==='space'?part:fit(part));
  }
  // A pause has only a few keys and is a short card. The sheets with rows or lines fill the middle of the stage.
  const tall=content.every(part=>part.type==='button' || part.name==='heading')?120+74*content.length:614;
  const primary:ViewPart={...forward,height:height.primary,size:font.body+3,color:palette.primary,textColor:palette.onPrimary,fontFamily:uiFont};
  // Little of the dimming is left to the veil, so that the street behind stays a street. The frame of the focus is cream,
  // or the golden button would seem to have a second edge. That frame has square corners, so the keys are nearly square.
  return {...view,area:'safe',skin:{...view.skin,panel:palette.surface,text:palette.onSurface,button:palette.secondary,
    buttonText:palette.onSecondary,accent:cream,track:palette.secondary,radius:3,size:font.body,dim:.3},
    root:{...veil,color:0x050b17,alpha:.34,children:[{...card,alpha:0,width:416,height:tall,gap:10,padding:18,
      children:[...content,{type:'space',height:'fill'},primary]}]}};
}

/** The names of the keys of a sheet, down to those in its rows. */
const keysOf = (part: ViewPart): string[] =>
  part.type === 'button' && part.name ? [part.name] : 'children' in part ? (part.children ?? []).flatMap(keysOf) : [];

/** What lies behind an open sheet goes out of focus and comes back when it closes: the street, and the sheet of words
 * and controls over it. A sheet that takes the place of another, as Settings do of the pause, keeps it so. */
let open = 0;
export function soften(game: PlayGame) {
  const layers = [game.world, page(game)];
  open++;
  for (const layer of layers) layer.renderEffect = { blurRadius: 5 };
  let shut = false;
  return () => {
    if (shut) return;
    shut = true;
    if (--open === 0) for (const layer of layers) if (!layer.isDisposed) layer.renderEffect = undefined;
  };
}

/** Lays out Wing's sheets as they open, on a lacquered board before a street out of focus. */
export function fitWingDialogs(game:PlayGame,w:WingContext) {
  // The world outlives a change of scene, and a sheet may have been open.
  open=0;
  game.world.renderEffect=undefined;
  if(styled.has(game)) return;
  styled.add(game);
  const show=game.show.bind(game) as PlayGame['show'];
  const title=gameRows<{id:string;zh:string;en:string}>(w,'strings').find(row=>row.id==='title')!;
  game.show=(description,options)=>{
    const sheet=fitDialog(description,w.language==='en',title);
    if(sheet===description) return show(sheet,options);
    const view=show(sheet,options),card=view.get('card'),{width,height}=view.rect('card')!;
    // The board is a drawing under the parts of the sheet, so it takes the gradient and the rim of the other boards.
    card.addChildAt(game.sprite(g=>{board(g,0,0,width,height,26,.98);}),0);
    for(const name of keysOf(sheet.root)) {
      const {width,height}=view.rect(name)!;
      view.get(name).addChildAt(game.sprite(g=>g.lineStyle(1.4,0xf2c36d,.8).beginLinearGradientFill(0,0,0,height,[
        {offset:0,color:0xfff2d8,alpha:.32},{offset:.48,color:0xfff2d8,alpha:.05},{offset:1,color:0x05080f,alpha:.32}
      ]).drawRoundRect(1,1,width-2,height-2,6).endFill()),0);
    }
    const sharpen=soften(game);
    for(const end of ['close','dispose'] as const) {
      const run=view[end].bind(view);
      view[end]=()=>{run();sharpen();};
    }
    return view;
  };
}

/** Wing mounts its pause button after the scene's setup, in the layer of the controls. It moves to the upper sheet, so
 * that it goes out of focus with it and keeps clear of a notch, and wears the seal of the street. */
export function mountPauseSeal(game:PlayGame,w:WingContext) {
  if(w.autoplay) return;
  game.after(0,()=>{
    for(let i=0;i<game.ui.numChildren;i++) {
      const button=game.ui.getChildAt(i) as PlayButton;
      if(button.x!==416 || button.y!==47 || button.label?.text!=='II') continue;
      const row=gameRows<{id:string;pauseEn:string;pauseZh:string}>(w,'strings').find(row=>row.id==='resume')!;
      button.label.text=w.language==='en'?row.pauseEn:row.pauseZh;
      button.label.visible=false;
      head(game).addChild(button);
      game.sprite(g=>board(g,-24,-24,48,48,16),button);
      mountPrint(game,w,'ui-pause',{x:0,y:0,width:42,height:42,layer:button,role:'pause-seal'});
      button.scaleX=button.scaleY=64/48;
      break;
    }
  });
}
