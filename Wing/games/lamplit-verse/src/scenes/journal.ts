import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { inscribedPages } from '../inscriptions.ts';
import { isChangingScene, navigate, recover } from '../session.ts';
import { sfx } from '../sound.ts';
import { state } from '../state.ts';
import { text } from '../words.ts';
import { dusk, fitLine, page, poem, type Leaf } from './chapter-paper.ts';
import { gold, hair, localized, pale, paper, plate } from './desk-art.ts';
import { inkNumbers, lamplit } from './ink-words.ts';
import { lacquered } from './lacquer.ts';
import { inkedLine, paperUi } from './paper-ui.ts';

type Origin = 'result'|'end';
let openedFrom: Origin | undefined;
let openingLeaf: number | undefined;
let returningTo: Origin | undefined;
let current: BookReader | undefined;

class BookReader {
  readonly pages = inscribedPages(state);
  index = Math.max(0,this.pages.length-1);
  readonly book: Sprite;
  leaf?: Leaf;
  private readonly ui: ReturnType<typeof paperUi>;
  controls: WingUiButton[] = [];
  constructor(readonly game: PlayGame, readonly wing: WingContext, readonly origin: Origin, requested?: number) {
    // Turning a page replaces only this book's contents, below Wing's pause control.
    this.book=game.sprite(undefined,game.ui);
    this.ui=paperUi(game,wing);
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
    if (this.leaf) game.remove(this.leaf.layer);
    const sheet=this.pages[this.index];
    const leaf=this.leaf=page(game,wing,sheet?.stage.view ?? data.stages[0].view,this.book);
    const foot=leaf.row(1);
    const closeKey=this.origin==='end'?'journal_back_end':'journal_back_receipt';
    const control=(key:string,x:number,y:number,width:number,action:()=>void,primary=false)=>{
      this.controls.push(lacquered(wing,text(wing,key),{layer:foot,x,y,width,
        height:primary?66:56,role:primary?'primary':'secondary',size:wing.language==='en'?17:20},action));
    };
    if (!sheet) {
      const middle=leaf.row(.5);
      plate(game,middle,225,399,390,124,0x1c302d,.97,hair);
      this.fit(middle,text(wing,'journal_empty'),225,399,350,19,pale,'center');
      control('journal_return',225,718,278,()=>this.close(),true);
      return;
    }
    const zh=wing.language==='zh', head=leaf.row(0), ledger=leaf.row(.62);
    dusk(game,head,190);
    this.fit(head,text(wing,'journal_page',{n:this.index+1,total:this.pages.length}),31,53,340,17,gold);
    this.fit(head,localized(sheet.stage,wing),30,103,387,zh?43:37,pale,'left',true);
    const host=data.hosts.find(row=>row.id===sheet.stage.hostId);
    if(host)this.fit(head,text(wing,'journal_host',{name:localized(host,wing)}),32,145,375,17,pale);
    poem(game,wing,leaf.row(.31),277,sheet.verse.id);

    plate(game,ledger,225,501,400,261,0x172c29,.97,hair);
    this.fit(ledger,text(wing,'journal_ledger'),43,398,215,22,gold,'left',true);
    const total=sheet.seats.reduce((sum,seat)=>sum+seat.receipt.reward,0);
    // A number stands out of its line, so that the seats can be compared at a glance.
    const numbers=(key:string,values:Record<string,number>,x:number,y:number,width:number,size:number,align:'left'|'right',color:number)=>
      inkedLine(this.ui,ledger,inkNumbers(said=>text(wing,key,said),Object.fromEntries(Object.entries(values).map(([id,n],i)=>
        [id,{text:String(n),size:size+(i?1:6),bold:true,color:i?pale:lamplit.points}]))),x,y,{size,width,align,color});
    numbers('journal_earned',{n:total},256,398,150,17,'right',gold);
    sheet.seats.forEach(({encounter,receipt,form},i)=>{
      const y=443+i*70;
      plate(game,ledger,67,y+2,59,49,0x873e33,1,0xa37055);
      const seat=text(wing,'journal_seat_'+encounter.seat);
      const lines=zh ? [seat] : seat.split(' ');
      lines.forEach((line,index)=>this.fit(ledger,line,67,y+2+(index-(lines.length-1)/2)*18,
        53,zh?19:15,pale,'center',true));
      this.fit(ledger,localized(form,wing),109,y-11,200,zh?22:17,paper,'left',true);
      numbers('journal_score',{n:receipt.score,t:receipt.target},109,y+16,292,16,'left',0xc5d0c0);
      numbers('journal_fee',{n:receipt.reward},318,y-9,90,17,'right',gold);
      if(i+1<sheet.seats.length)game.sprite(g=>{
        g.lineStyle(1,hair,.45).moveTo(40,y+36).lineTo(409,y+36);
      },ledger);
    });
    if(this.index>0)control('journal_previous',102,674,154,()=>this.turn(-1));
    if(this.index+1<this.pages.length)control('journal_next',348,674,154,()=>this.turn(1));
    plate(game,foot,225,674,66,34,0x172c29,.92,hair,8);
    this.fit(foot,(this.index+1)+' / '+this.pages.length,225,674,75,17,pale,'center');
    control(closeKey,225,746,299,()=>this.close(),true);
    if(direction && !game.reducedMotion) {
      leaf.layer.x=direction*16;leaf.layer.alpha=.74;
      game.tween(leaf.layer).to({x:0,alpha:1},.19,'quadOut');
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
      if(keys.pressed('Backspace','j','pad:b')){journalActions.close();return;}
      if(keys.pressed('left','pad:left','pad:l1'))journalActions.previous();
      if(keys.pressed('right','pad:right','pad:r1'))journalActions.next();
      if(keys.pressed('enter') && !document.activeElement?.closest('button,[role="button"]'))journalActions.close();
    }});
}
