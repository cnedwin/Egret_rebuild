import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { inscribedPages } from '../inscriptions.ts';
import { isChangingScene, navigate, recover } from '../session.ts';
import { sfx } from '../sound.ts';
import { state } from '../state.ts';
import { text } from '../words.ts';
import { fitLine, page, poem } from './chapter-paper.ts';
import { gold, hair, localized, pale, paper, plate } from './desk-art.ts';

type Origin = 'result'|'end';
let openedFrom: Origin | undefined;
let openingLeaf: number | undefined;
let returningTo: Origin | undefined;
let current: BookReader | undefined;

class BookReader {
  readonly pages = inscribedPages(state);
  index = Math.max(0,this.pages.length-1);
  readonly book: Sprite;
  layer?: Sprite;
  controls: WingUiButton[] = [];
  constructor(readonly game: PlayGame, readonly wing: WingContext, readonly origin: Origin, requested?: number) {
    // Turning a page replaces only this book's contents, below Wing's pause control.
    this.book=game.sprite(undefined,game.ui);
    if (requested !== undefined && this.pages[requested]) this.index=requested;
  }

  fit(layer: Sprite, label: string, x: number, y: number, width: number, size: number,
    color: number, align: 'left'|'right'|'center' = 'left', strong = false) {
    fitLine(this.game,layer,label,x,y,width,size,color,align,strong);
  }
  draw(direction = 0) {
    const {game,wing}=this;
    this.controls.forEach(control=>control.remove());
    this.controls=[];
    if (this.layer) game.remove(this.layer);
    const sheet=this.pages[this.index];
    const leaf=this.layer=page(game,wing,sheet?.stage.view ?? data.stages[0].view,this.book);
    const closeKey=this.origin==='end'?'journal_back_end':'journal_back_receipt';
    const control=(key:string,x:number,y:number,width:number,action:()=>void,primary=false)=>{
      this.controls.push(wing.ui.button(text(wing,key),{layer:leaf,x,y,width,
        height:primary?68:56,role:primary?'primary':'secondary',size:wing.language==='en'?17:20},action));
    };
    if (!sheet) {
      plate(game,leaf,225,399,390,124,0x1c302d,.97,hair);
      this.fit(leaf,text(wing,'journal_empty'),225,399,350,19,pale,'center');
      control('journal_return',225,718,278,()=>this.close(),true);
      return;
    }
    const zh=wing.language==='zh';
    plate(game,leaf,225,80,450,160,0x112323,.76,undefined,0);
    this.fit(leaf,text(wing,'journal_page',{n:this.index+1,total:this.pages.length}),31,53,340,17,gold);
    this.fit(leaf,localized(sheet.stage,wing),30,103,387,zh?43:37,pale,'left',true);
    const host=data.hosts.find(row=>row.id===sheet.stage.hostId);
    if(host)this.fit(leaf,text(wing,'journal_host',{name:localized(host,wing)}),32,145,375,17,pale);
    poem(game,wing,leaf,277,sheet.verse.id);

    plate(game,leaf,225,501,400,261,0x172c29,.97,hair);
    this.fit(leaf,text(wing,'journal_ledger'),43,398,215,22,gold,'left',true);
    const total=sheet.seats.reduce((sum,seat)=>sum+seat.receipt.reward,0);
    this.fit(leaf,text(wing,'journal_earned',{n:total}),406,398,150,17,gold,'right');
    sheet.seats.forEach(({encounter,receipt,form},i)=>{
      const y=443+i*70;
      plate(game,leaf,67,y+2,59,49,0x873e33,1,0xa37055);
      const seat=text(wing,'journal_seat_'+encounter.seat);
      const lines=zh ? [seat] : seat.split(' ');
      lines.forEach((line,index)=>this.fit(leaf,line,67,y+2+(index-(lines.length-1)/2)*18,
        53,zh?19:15,pale,'center',true));
      this.fit(leaf,localized(form,wing),109,y-10,218,zh?21:17,paper,'left',true);
      this.fit(leaf,text(wing,'journal_score',{n:receipt.score,t:receipt.target}),109,y+16,244,16,0xc5d0c0);
      this.fit(leaf,text(wing,'journal_fee',{n:receipt.reward}),408,y-6,76,18,gold,'right');
      if(i+1<sheet.seats.length)game.sprite(g=>{
        g.lineStyle(1,hair,.45).moveTo(40,y+36).lineTo(409,y+36);
      },leaf);
    });
    if(this.index>0)control('journal_previous',102,674,154,()=>this.turn(-1));
    if(this.index+1<this.pages.length)control('journal_next',348,674,154,()=>this.turn(1));
    this.fit(leaf,(this.index+1)+' / '+this.pages.length,225,674,75,16,pale,'center');
    control(closeKey,225,746,299,()=>this.close(),true);
    if(direction && !game.reducedMotion) {
      leaf.x=direction*16;leaf.alpha=.74;
      game.tween(leaf).to({x:0,alpha:1},.19,'quadOut');
    }
  }
  turn(direction:number) {
    const index=this.index+direction;
    if(index<0 || index>=this.pages.length || this.wing.scenes.current!=='journal')return false;
    this.index=index;sfx(this.game,'read');this.draw(direction);return true;
  }
  close() {
    if(isChangingScene() || this.wing.scenes.current!=='journal' || current!==this)return false;
    current=undefined;
    returningTo=this.origin;
    sfx(this.game,'read');
    navigate(this.wing,this.origin);
    return true;
  }
}

export const journalActions = {
  open(wing:WingContext, index?:number) {
    const scene=wing.scenes.current;
    if(isChangingScene() || (scene!=='result' && scene!=='end') || !state.receipts.length)return false;
    openedFrom=scene;
    openingLeaf=index;
    navigate(wing,'journal');
    return true;
  },
  previous:()=>current?.turn(-1) ?? false,
  next:()=>current?.turn(1) ?? false,
  close:()=>current?.close() ?? false,
  returned() {
    const value=returningTo;
    returningTo=undefined;
    return !!value;
  }
};

export function registerJournal(wing:WingContext):void {
  wing.scenes.register('journal',{label:text(wing,'journal_open'),
    setup(game,w) {
      recover(w);
      current=new BookReader(game,w,openedFrom ?? (state.phase==='end'?'end':'result'),openingLeaf);
      openedFrom=undefined;
      openingLeaf=undefined;
      sfx(game,'read');
      current.draw();
    },
    update(_dt,game) {
      const keys=game.keys;
      if(keys.pressed('backspace','j','pad:b')){journalActions.close();return;}
      if(keys.pressed('left','arrowleft','pad:left'))journalActions.previous();
      if(keys.pressed('right','arrowright','pad:right'))journalActions.next();
      if(keys.pressed('enter') && !document.activeElement?.closest('button,[role="button"]'))journalActions.close();
    }});
}
