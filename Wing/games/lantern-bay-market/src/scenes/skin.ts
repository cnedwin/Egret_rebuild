import { createSkinUi, type Graphics, type PlayGame, type SkinBarParts, type SkinBox, type SkinLabel, type SkinScrollBarParts, type SkinUi, type TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { plate } from './widgets.ts';

/** The inks of the market's papers. */
export const ink=0x392d26,sepia=0x725740,jade=0x2f5f4f,ember=0x9a3f22,cream=0xffebca;

const made=new WeakMap<PlayGame,SkinUi>();

/** The interface kit of the engine in the pictures of this market: one for the whole game, whichever screen is open. */
export function marketUi(game:PlayGame,wing:WingContext):SkinUi {
  const locale=wing.language==='zh'?'zh-CN':'en';
  let ui=made.get(game);
  if(!ui || ui.locale!==locale) {
    ui=createSkinUi(game,{
      locale,
      // A picture that a creator put in a slot of the workbench is the one that is shown here, too.
      picture:name=>wing.asset(name)??undefined,
      // The knot, the tassel and the laces of the album keep their shape. The bare paper between two ties gives way.
      slices:{'calendar-paper':[84,315,48,300]},
      skins:{bar:tealBar,scrollBar:thread},
    });
    made.set(game,ui);
  }
  return ui;
}

/** A face drawn under the other parts of a box, and drawn again when the box takes another size or `again` is called. */
export function face(ui:SkinUi,root:SkinBox,draw:(g:Graphics,width:number,height:number)=>void) {
  const node=ui.game.sprite(undefined,root);
  const again=()=>{
    const {width,height}=root.area,g=node.graphics.clear();
    if(width<=0 || height<=0)return;
    g.smoothing=.8/ui.density;
    draw(g,width,height);
  };
  root.onSize(again);
  return {node,again};
}

/** A lacquered plate over a whole box. `plate` itself stands around a point. */
export function slab(g:Graphics,w:number,h:number,corner:number,top:number,bottom:number,rim:number) {
  return plate(g,w/2,h/2,w,h,corner,top,bottom,rim);
}

/** Sets words that stay in one line: they grow smaller where `room` ends, whichever language they are in. */
export function fitLine(label:SkinLabel,text:string|TextRun[],size:number,room:number) {
  label.set({text,size});
  const wide=label.wish().width;
  if(wide<=room)return;
  const share=room/wide;
  label.set({size:Math.floor(size*share),...typeof text!=='string'&&{text:text.map(run=>run.size?{...run,size:Math.floor(run.size*share)}:run)}});
}

/** A slim groove that fills with teal lacquer. */
function tealBar(ui:SkinUi,root:SkinBox):SkinBarParts {
  root.natural({minHeight:9});
  ui.shape({in:root,width:'100%',height:'100%',color:0xc6b08a,radius:4.5,stroke:1,strokeColor:0x9f8559,strokeAlpha:.7});
  const fill=ui.box({in:root,x:1,y:1,width:'100%',height:7});
  face(ui,fill,(g,w)=>g.beginLinearGradientFill(0,0,0,7,[
    {offset:0,color:0x6fc0a4},{offset:.45,color:0x2f8a72},{offset:1,color:0x1d5e52}
  ]).drawRoundRect(0,0,w,7,7).endFill());
  return {fill};
}

/** A thread down the edge of the paper: it shows how far a list goes on, and only while it moves. */
function thread(ui:SkinUi,root:SkinBox):SkinScrollBarParts {
  root.natural({minWidth:5,minHeight:40});
  return {thumb:ui.shape({in:root,width:4,height:46,color:0x8a5a34,opacity:.7,radius:2})};
}

/** Gives an area that scrolls the thread at its right edge. */
export const threaded=(ui:SkinUi,root:SkinBox)=>({barY:ui.scrollBar({in:root,right:-7,top:4,bottom:4,vertical:true})});

/** How a page opens over the counter: it rises into its place, and sinks again. Calm players only see it fade. */
export function opening(calm:boolean) {
  return {
    shade:0x02100f,dim:.5,shadeIn:.26,shadeOut:.16,
    enter:calm?{alpha:0,seconds:.16}:{alpha:0,scale:.94,y:46,seconds:.34,ease:'backOut'} as const,
    leave:calm?{alpha:0,seconds:.12}:{alpha:0,scale:.96,y:30,seconds:.16,ease:'quadIn'} as const,
  };
}
