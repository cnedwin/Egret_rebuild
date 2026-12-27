import type { PlayButton, PlayGame, SkinUi, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton, WingUiButtonOptions } from '@egret/wing/runtime';
import type { MarketData } from '../data.ts';
import type { GameState } from '../state.ts';
import { cellCenter, paintBoard } from './board.ts';
import { plainPen } from './pen.ts';
import { above, below, canBlur, fit, pageLayer, room, shores } from './room.ts';
import { shine } from './shader-shelf.ts';
import { buildStreet } from './street.ts';
import { marketTheme } from './theme.ts';
import { art, brass, broad, plate } from './widgets.ts';

const soft=.7;

/** A button of Wing's, with its sounds, its reasons and its place in the reading order, in the lacquer and brass of this market. */
export function pageButton(wing:WingContext,words:string,
  options:WingUiButtonOptions & {readonly width:number},run:()=>void) {
  const role=options.role??'secondary',face=wing.ui.button(words,options,run);
  const w=options.width,h=options.height??marketTheme.height[role==='primary'?'primary':'secondary'];
  // The glow and the changing bill amount stay inside the same action.
  face.sprite.hitArea={x:-w/2,y:-h/2,width:w,height:h};
  face.sprite.touchChildren=false;
  const g=face.sprite.graphics;
  g.clear();
  g.smoothing=room.pixel*soft;
  if(role==='primary') {
    // Wing fades a button that waits. On a dark quay that turns muddy: here its brass goes dull instead.
    const {label}=face.sprite as PlayButton,{disable,enable}=face,gold=label.color;
    const paint=(waits:boolean)=>{
      g.clear();
      if(waits)plate(plate(g,0,1,w,h-1,28,0x2b2114,0x2b2114,0x2b2114),0,-1,w-2,h-5,27,0x9a8a68,0x6b5b40,0xc2ae83);
      else brass(g,0,0,w,h);
      label.color=waits?0x2f2416:gold;
      face.sprite.alpha=1;
      face.sprite.getChildAt(0).visible=!waits;
      shine(face.sprite,!waits&&!wing.settings.values.calm,[-w/2,-h/2,w,h],{strength:.45,period:4.2});
    };
    face.disable=why=>{disable(why);paint(true);};
    face.enable=()=>{enable();paint(false);};
    paint(face.disabled);
    // Wing lets this light breathe over the face of the main button.
    const light=(face.sprite.getChildAt(0) as Sprite).graphics;
    broad(light.clear()).beginRadialGradientFill(0,-h*.16,w*.46,[
      {offset:0,color:0xfffbe0,alpha:.8},{offset:1,color:0xfffbe0,alpha:0}
    ],h*.34).drawEllipse(-w*.46,-h*.5,w*.92,h*.68).endFill();
  } else {
    const danger=role==='danger';
    plate(g,0,3,w,h-2,26,0x04191d,0x04191d,0x04191d);
    plate(g,0,-1,w,h-4,26,danger?0xc4553a:0x23706a,danger?0x86240f:0x0c3b3f,danger?0xffc79a:0xd9a75c);
  }
  fitWords(face,w);
  return face;
}

/** Long words stay inside the rim of their button, whichever language they are in. */
function fitWords(face:WingUiButton,width:number) {
  const {label}=face.sprite as PlayButton;
  label.scaleX=1;
  label.scaleX=Math.min(1,(width-22)/Math.max(1,label.width));
}

/** Gives a button other words, in the same rim. */
export function relabel(face:WingUiButton,words:string,width:number) {
  if(face.text===words)return;
  face.text=words;
  fitWords(face,width);
}

/** A sheet of the market's paper on a lacquer tray, its middle at (x, y). */
export function paperSheet(game:PlayGame,wing:WingContext,layer:Sprite,x:number,y:number,w:number,h:number) {
  game.sprite(g=>{
    // A shadow that fades out by itself: the edge of the shape is as wide as the shadow is deep.
    g.smoothing=8;
    g.beginFill(0x01090c,.62).drawRoundRect(x-w/2-7,y-h/2+4,w+16,h+12,22).endFill();
  },layer);
  game.sprite(g=>{
    plate(g,x,y,w+12,h+12,18,0x7a4420,0x47210e,0xd0a05c);
    g.lineStyle(1,0x2c1208,.8).drawRoundRect(x-w/2-2,y-h/2-2,w+4,h+4,8);
  },layer);
  return art(wing,layer,'receipt-paper',x,y,w,h);
}

export interface PagePlan {
  /** Where the bay ends and the dark of the quay begins. */
  readonly shore:number;
  /** The sheet of paper: its middle and its size. None where the page draws its own. */
  readonly paper?:{readonly x:number;readonly y:number;readonly width:number;readonly height:number};
}

/** What a page of the market lies on: the bay up to the top of the window, the dark below it, and a sheet on a lacquer tray. */
export function openPage(game:PlayGame,wing:WingContext,plan:PagePlan) {
  const ui=pageLayer(game);
  shores(game,wing,ui);
  const night=game.sprite(undefined,ui);
  const sky=game.sprite(undefined,ui);
  const bay=art(wing,sky,'bay-skyline',225,87,556,176);
  const dusk=game.sprite(undefined,sky);
  fit(game,sky,()=>{
    const top=above(),foot=plan.shore;
    night.graphics.clear().beginFill(0x062c31).drawRect(0,top,450,below()-top).endFill();
    sky.clipRect={x:0,y:top,width:450,height:foot-top};
    bay.scaleX=bay.scaleY=Math.max(1,(foot-top)/176);
    bay.y=foot-88*bay.scaleY;
    broad(dusk.graphics.clear()).beginLinearGradientFill(0,top,0,foot,[
      {offset:0,color:0x03141a,alpha:.7},{offset:.3,color:0x072129,alpha:.12},{offset:.7,color:0x072129,alpha:0},{offset:1,color:0x062c31,alpha:.95}
    ]).drawRect(0,top,450,foot-top).endFill();
  });
  const {paper}=plan;
  if(paper)paperSheet(game,wing,ui,paper.x,paper.y,paper.width,paper.height);
  return ui;
}

/**
 * The counter as it was left, behind a page that opens over it: the street, the board and the dishes on it. What it gives
 * back pulls the focus: 1 takes it off the counter, 0 gives it back.
 */
export function counterBehind(game:PlayGame,wing:WingContext,layer:Sprite,state:GameState,data:MarketData,
  ui:SkinUi,calm:boolean,openStall:(index:number)=>void) {
  const back=game.sprite(undefined,layer);
  shores(game,wing,back);
  const night=game.sprite(undefined,back);
  fit(game,night,()=>{night.graphics.clear().beginFill(0x06262d).drawRect(-20,above()-20,490,below()-above()+40).endFill();});
  // It is out of focus, so its shapes need no soft edges.
  const plain=plainPen(game);
  buildStreet(plain,wing,back,state,data,(_id,index)=>openStall(index))(0);
  paintBoard(plain,wing,back,data.board,state.deliveredOrders);
  state.board.forEach((id,i)=>{
    if(!id)return;
    const at=cellCenter(i,data.board);
    art(wing,back,data.items[id].slot,at.x,at.y,50,46);
  });
  let share=0,radius=0,moving:{stop():void}|undefined;
  const show=()=>{
    const soft=share*(2-share);
    // The engine blurs by whole pixels, 8 at most.
    const next=canBlur()?Math.round((calm?3:6)*soft):0;
    if(next!==radius)back.renderEffect=next?{blurRadius:next}:undefined;
    radius=next;
  };
  // A window that grows may have too many pixels for it.
  fit(game,back,show);
  return (to:0|1)=>{
    moving?.stop();
    if(calm){share=to;show();return;}
    const seconds=to?.3:.16;
    moving=ui.time.follow(dt=>{
      if(back.isDisposed){moving?.stop();return;}
      share=Math.max(0,Math.min(1,share+(to?dt:-dt)/seconds));
      show();
      if(share===to)moving?.stop();
    });
  };
}
