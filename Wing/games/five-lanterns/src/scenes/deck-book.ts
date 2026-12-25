import type { PlayGame, SkinPopupMove, SkinUi } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { cardOf, elementRules } from '../data.ts';
import { cue } from '../sound.ts';
import { softenBehind } from './depth.ts';
import { lanternTheme } from './interface.ts';
import { deckRow, lacquerButton, type Stack } from './lantern-ui.ts';
import { amountColor } from './tinted-words.ts';

const {surface,onSurface:paper,muted:brass}=lanternTheme.palette;

/** The same card is one row with a count; the rows go by element, and within one from cheap to dear. */
export function stacksOf(deck:readonly string[]):Stack[] {
  const counts=new Map<string,number>();
  for(const id of deck) counts.set(id,(counts.get(id) ?? 0)+1);
  return [...counts].flatMap(([id,count])=>{const card=cardOf(id); return card ? [{card,count}] : [];})
    .sort((a,b)=>a.card.elem-b.card.elem || a.card.cost-b.card.cost);
}

/**
 * The run deck in a window over the scene. `keys` is called every frame: the window has the arrow keys and the pad to
 * itself while it is open, and says so.
 */
export function deckBook(game:PlayGame, wing:WingContext, ui:SkinUi) {
  const calm=()=>game.reducedMotion;
  const away=(y:number, seconds:number, ease:SkinPopupMove['ease']):SkinPopupMove=>
    calm() ? {alpha:0,seconds:.1} : {scale:.93,alpha:0,y,seconds,ease};
  const popups=ui.popups({shade:0x010a10,dim:.5});
  let list: ReturnType<typeof ui.list<Stack>> | undefined;

  function open(deck:readonly string[]) {
    if(popups.stack.length) return;
    const rows=stacksOf(deck), height=Math.min(game.safe.height-96,196+rows.length*90);
    // Made with the scene, shown over whatever came after it, such as the pause button.
    popups.view.parent?.addChild(popups.view);
    softenBehind('deck',true);
    cue(game,'card');
    const popup=popups.open({width:418,height,enter:away(34,.26,'backOut'),leave:away(20,.15,'quadIn'),
      onClosed:()=>{list=undefined; softenBehind('deck',false);}});
    const {body}=popup;
    // The edge of the board tray at half its size, and lacquer over the squares inside it.
    ui.picture({in:body,width:'200%',height:'200%',scale:.5,picture:'board-tray'});
    ui.shape({in:body,left:4,right:4,top:4,bottom:4,color:surface,opacity:.93,radius:3});
    ui.label({in:body,left:22,top:19,size:26,bold:true,color:paper,text:wing.text('deck')});
    ui.label({in:body,right:22,top:17,size:28,bold:true,color:amountColor,text:deck.length});
    const tally=ui.box({in:body,left:22,right:22,top:60,layout:'row',justify:'between',align:'center'});
    for(const element of elementRules) {
      const count=deck.filter(id=>cardOf(id)?.elem===element.index).length;
      const share=ui.box({in:tally,layout:'row',gap:4,align:'center'});
      ui.picture({in:share,picture:element.slot,width:25,height:25});
      ui.label({in:share,size:17,bold:true,color:count ? paper : 0x7d929a,text:'×'+count});
    }
    ui.shape({in:body,left:18,right:18,top:96,height:1,color:brass,opacity:.4});
    list=ui.list<Stack>({in:ui.scroll({in:body,left:14,right:14,top:105,bottom:80,horizontal:false}),
      item:deckRow(wing),items:rows,gap:8});
    ui.button({in:body,centerX:0,bottom:14,width:210,height:54,skin:lacquerButton,text:wing.text('closeDeck'),
      onTap:()=>popup.close()});
  }
  const close=()=>popups.back();
  return {
    open, close,
    /** The keys of the window while it is open: arrows go through the cards, Enter, Backspace and B put it away. */
    keys() {
      if(!list) return false;
      const k=game.keys, count=list.items.length;
      const step=Number(k.pressed('down','right','Tab','pad:down','pad:right'))-Number(k.pressed('up','left','pad:up','pad:left'));
      if(step) {
        list.selected=list.selected<0 ? (step>0 ? 0 : count-1) : (list.selected+step+count)%count;
        list.scrollToItem(list.selected,calm() ? 0 : .16,'center');
        cue(game,'select');
      }
      if(k.pressed('enter','Backspace','pad:a','pad:b')) close();
      return true;
    }
  };
}
