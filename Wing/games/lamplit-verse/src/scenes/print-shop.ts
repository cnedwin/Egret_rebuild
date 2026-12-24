import { sealArt, editArt, bookArt } from './art-slots.ts';
import type { PlayGame, Sprite, TextRun } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { quoteSeal, quoteMaterial, quoteBook, type ShopSlot } from '../market.ts';
import { moveSeal, prospectiveScore } from '../rules.ts';
import { checkpoint, depart, purchaseSeal, purchaseMaterial, purchaseBook, recover, returnToRun } from '../session.ts';
import { music, sfx } from '../sound.ts';
import { state } from '../state.ts';
import { followStand, standNow } from './arrange.ts';
import { backdrop } from './backdrop.ts';
import { behindWindows } from './depth.ts';
import { cardName, fitted, gold, ink, localized, pale, paragraph, plate, words } from './desk-art.ts';
import { openBench } from './mounting-bench.ts';
import { text } from '../words.ts';
import { openFolio } from './folio.ts';
import { dusk, fitLine } from './chapter-paper.ts';
import { paperSceneScope } from './desk-paper.ts';
import { inkNumbers, lamplit, onPaper, tint } from './ink-words.ts';
import { lacquer } from './lacquer.ts';
import { sayPoints } from './lamp-light.ts';
import { Names } from './names.ts';
import { inkedLine, paperUi } from './paper-ui.ts';
import { choiceSheet, ledgerSheet, trialHeight, trialSheet } from './shop-sheets.ts';
import type { Stand } from './stand.ts';
import { Windows } from './windows.ts';

const pine = 0x192c29, brass = 0xc09b62, rust = 0x873c30;
const numberedX = (i: number) => 57 + i * 84;
const seals = ['seal1', 'seal2'] as const;
const stocks = ['seal1','seal2','material','book'] as const;
type Offer = typeof state.shopOffers[number];
const byId = (id: string) => data.seals.find(seal => seal.id === id);

/**
 * The rows of the shop, counted from the top of the page. A taller phone makes the goods and their words larger; what is
 * for sale in words, and the buttons, stand on the lower edge.
 */
function shelves({spare}:Stand) {
  const open=Math.min(1,spare/174), seal=140+42*open, stock=116+36*open, kit=124+22*open, book=62+8*open;
  const shelf=121+8*open, first=shelf+41+seal/2, second=first+(seal+stock)/2+10+4*open, end=second+stock/2+13+2*open;
  const account=end+6+5*open+book/2, pouch=account+book/2+5+6*open+kit/2;
  return {open,seal,stock,kit,book,shelf,first,second,end,account,pouch,foot:spare};
}

class Shop {
  readonly game: PlayGame;
  readonly wing: WingContext;
  readonly page: Sprite;
  private readonly view: ReturnType<typeof backdrop>;
  private readonly windows: Windows;
  private readonly names: Names;
  sheet?: Sprite;
  controls: WingUiButton[] = [];
  selected: ShopSlot = 'seal1';
  marked = -1;
  targetCard = '';
  folio?: ReturnType<typeof openFolio>;
  private at = shelves(standNow());
  private bench?: ReturnType<typeof openBench>;
  /** What the keys do on the sheet that is open, before its buttons are asked. */
  private own?: () => boolean;
  confirming = false;
  dragging = false;
  leaving = false;
  lastDrag = 0;

  constructor(game: PlayGame, wing: WingContext) {
    this.game = game;
    this.wing = wing;
    recover(wing);
    this.page = game.sprite(undefined,game.ui);
    this.view = backdrop(game,wing,this.page,'shop-stall');
    this.names = new Names(game);
    this.windows = new Windows(game,wing,paperUi(game,wing));
    behindWindows({layers:[this.page],close:()=>this.windows.back()});
    this.windows.onCover = covered => {
      this.names.hush(covered);
      for (const control of this.controls) control.sprite.visible=!covered;
      if (!covered) this.own=undefined;
    };
    if (this.paid) {
      music(game,'shop');
      this.selected = seals.find(slot=>{const q=quoteSeal(slot);return q.ok||q.reason==='chooseOld';}) ?? 'seal1';
    }
    followStand(stand => {
      this.at=shelves(stand);
      this.view.place(stand);
      this.draw();
    });
  }

  t(id:string, values?: Record<string,string|number>) { return text(this.wing,id,values); }
  get browsing() {return !this.windows.open;}
  get paid() {
    return state.phase === 'shop' && state.outcome === 'playing' &&
      state.receipts.some(entry=>entry.encounterId === data.encounters[state.encounterIndex]?.id);
  }
  get ready() {
    return this.wing.scenes.current==='shop' && !this.wing.pause.paused && !this.leaving && !this.confirming;
  }
  get offer() { return state.shopOffers.find(o=>o.slot===this.selected); }
  get purchases() { return state.purchases.filter(p=>p.encounterIndex===state.encounterIndex); }
  get receipt() { return state.receipts.find(r=>r.encounterId===data.encounters[state.encounterIndex]?.id); }
  reason(reason:string,price:number) {
    if (reason==='shortFunds') return this.t('mkt_short',{n:Math.max(0,price-state.feeBalance)});
    if (reason==='sold') return this.t('mkt_taken');
    if (reason==='chooseOld') return this.t('mkt_pick_old');
    if (reason==='owned') return this.t('mkt_bought',{s:localized(byId(this.offer!.itemId)!,this.wing)});
    if (reason==='maxLevel') return this.t('shop_max');
    if (reason==='sameEdit') return this.t('shop_same');
    if (reason==='chooseCard') return this.t('shop_target_prompt');
    return this.t('shop_unavailable');
  }

  draw() {
    for (const button of this.controls) button.remove();
    this.controls=[];
    if (this.sheet) this.game.remove(this.sheet);
    const layer = this.sheet = this.game.sprite(undefined,this.page);
    layer.y=standNow().top;
    const g=this.game, w=this.wing, {at}=this, {open}=at;
    if (!this.paid) {
      // Entered directly (as Wing's preview can) without an open shop: say where the run stands.
      const middle=at.foot/2;
      plate(g,layer,225,400+middle,408,170,pine,.97,brass);
      const settled=state.phase==='end'||state.phase==='result';
      words(g,layer,this.t(state.phase==='end'?(state.outcome==='won'?'endWin':'endLoss'):
        state.phase==='result'?'accepted':'pendingReceipt'),225,363+middle,32,pale,'center',true);
      if(settled)fitLine(g,layer,this.t('seatProgress',{n:state.clearedEncounters,max:data.encounters.length}),
        225,425+middle,350,19,gold,'center');
      else paragraph(g,layer,this.t('pendingMessage',{t:data.encounters[state.encounterIndex]?.target??0}),
        50,419+middle,350,17,pale,w.language);
      this.button(225,716+at.foot,310,59,this.t(state.hostSample?'resumeSeat':'start'),'primary',()=>this.leave());
      return;
    }
    dusk(g,layer,134,.9);
    // The place and seat keep to the left of the purse box.
    fitLine(g,layer,localized(data.stages.find(stage=>stage.id===data.encounters[state.encounterIndex].stageId)!,w)+' · '+this.t('desk_seat_'+data.encounters[state.encounterIndex].seat),24,46,236,17,gold);
    words(g,layer,this.t('shop'),22,88,w.language==='zh'?44:31,pale,'left',true);
    plate(g,layer,326,73,110,80,pine,.95,brass,8);
    words(g,layer,this.t('desk_purse'),326,52,15,pale,'center');
    inkedLine(this.windows.ui,layer,this.cost(state.feeBalance,33),274,85,{size:16,width:104,align:'center',color:gold});

    plate(g,layer,225,(at.shelf+at.end)/2,432,at.end-at.shelf,0x1a2a26,.93,brass,8);
    words(g,layer,this.t('shop_stock'),26,at.shelf+23,19,gold,'left',true);
    for (const [i,slot] of seals.entries()) {
      const offer=state.shopOffers.find(o=>o.slot===slot);
      if (offer) this.ticket(offer,i);
    }
    this.stockTicket('material',121);
    this.stockTicket('book',329);
    const account=plate(g,layer,225,at.account,424,at.book,pine,.98,brass,8);
    words(g,account,this.t('mkt_account'),-193,-12-2*open,17+Math.round(open),pale,'left',true);
    const purchases=this.purchases, spent=purchases.reduce((sum,p)=>sum+p.price,0);
    const small=Math.round(16+open), value=(n:number,color:number):TextRun=>({text:String(n),color,bold:true,size:small+4});
    inkedLine(this.windows.ui,account,inkNumbers(values=>this.t('mkt_earned',values),{n:value(this.receipt?.reward??0,lamplit.base)}),
      -193,13+2*open,{size:small,width:130,color:0xb9d8cb});
    inkedLine(this.windows.ui,account,inkNumbers(values=>this.t('shop_spend',values),{n:value(spent,lamplit.multiplier)}),
      -56,13+2*open,{size:small,width:110,color:pale});
    const last=purchases.at(-1);
    fitLine(g,account,(last&&this.itemName(last.slot,last.itemId))||this.t('shop_empty'),192,-11-2*open,186,small,pale,'right');
    words(g,account,'›',193,12+2*open,25,gold,'right');
    this.names.give(account,{x:-212,y:-at.book/2,width:424,height:at.book},this.t('mkt_account'),()=>this.openLedger());
    this.case();
    this.footer();
  }
  /** A price with its number set large. */
  private cost(n:number, size:number):(string|TextRun)[] {
    return inkNumbers(values=>this.t('mkt_cost',values),{n:{text:String(n),size,bold:true}});
  }

  /**
   * Escape and a pad's Start close a sheet of the shop first (`wing.pause.back`), even while one of its buttons has the
   * keyboard focus: Wing's pause menu takes them only on the shop's own page. A sheet held by a question keeps the key.
   */
  back():boolean {
    if(active!==this||!this.paid||this.browsing)return false;
    if(this.ready&&!this.dragging)this.windows.back();
    return true;
  }

  /** A button of Wing's, so that it is announced and focused, in the lacquer of the desk. */
  button(x:number,y:number,width:number,height:number,text:string,
    role:'primary'|'secondary',tap:()=>void,why='') {
    const tall=Math.max(this.wing.ui.tokens.height[role],height);
    const control=this.wing.ui.button(text,{x,y,width,height:tall,role,size:role==='primary'?22:18,
      disabled:!!why,why,layer:this.sheet},tap);
    lacquer(control.sprite,width,role==='primary',tall);
    control.sprite.visible=!this.windows.open;
    this.controls.push(control);
  }

  /** The paper of one ticket on the shelf. The chosen one is lighter and framed twice. */
  private paper(x:number,y:number,height:number,active:boolean) {
    const node=plate(this.game,this.sheet!,x,y,198,height,active?0xf4e4bd:0xd5c39f,1,active?gold:brass,8);
    if(active) this.game.sprite(p=>{p.lineStyle(2.5,0xa3461f).drawRoundRect(-95,-height/2+4,190,height-8,7,7);},node);
    return node;
  }
  /** The price of a ticket, or why it cannot be had. */
  private priceTag(node:Sprite,y:number,offer:Offer,affordable:boolean,active:boolean,note='') {
    const {open}=this.at, height=26+5*open;
    plate(this.game,node,0,y,173,height,offer.sold||!affordable?0x616052:active?rust:0x305846,1,affordable?brass:undefined,6);
    const runs=offer.sold?[this.t('mkt_taken')]:this.cost(offer.price,20+2*open);
    if(!offer.sold&&note)runs.push(' · '+note);
    inkedLine(this.windows.ui,node,runs,-83,y,{size:15+open,width:166,align:'center',color:pale});
    return offer.sold?this.t('mkt_taken'):this.t('mkt_cost',{n:offer.price})+(note?' · '+note:'');
  }

  ticket(offer:Offer,index:number) {
    const g=this.game,w=this.wing, s=byId(offer.itemId);
    if (!s) return;
    const {open,seal:height,first}=this.at, x=index===0?121:329, top=-height/2, active=offer.slot===this.selected;
    const node=this.paper(x,first,height,active), quote=quoteSeal(offer.slot);
    const art=65+17*open, middle=top+42+8*open;
    sealArt(w, s.slot, {x:-60+5*open,y:middle,width:art,height:art,role:'seal',layer:node,
      label:localized(s,w),fallbackDraw:()=>{}});
    if (!quote.ok && quote.reason!=='chooseOld') node.alpha=.72;
    const name=localized(s,w), left=-21+11*open;
    if(w.language==='zh')fitLine(g,node,name,left,middle-1,94-left,24+2*open,ink,'left',true);
    else paragraph(g,node,name,left,middle-12,92-left,17,ink,'en',18);
    this.windows.ui.label({in:node,x:-85,y:top+72+16*open,width:172,size:15+2*open,color:ink,lineSpacing:1,wordWrap:true,maxLines:2,
      text:tint(w.language==='zh'?s.shortZh:s.shortEn,onPaper)});
    const affordable=quote.ok||quote.reason==='chooseOld';
    const tag=this.priceTag(node,height/2-21-2*open,offer,affordable,active,quote.reason==='shortFunds'?this.reason(quote.reason,offer.price):'');
    this.names.give(node,{x:-99,y:top,width:198,height},name+' · '+(w.language==='zh'?s.shortZh:s.shortEn)+' · '+tag,()=>this.select(offer.slot));
  }

  itemName(slot:ShopSlot,id:string) {
    const row=slot==='material'?data.edits.find(i=>i.id===id):slot==='book'?data.books.find(i=>i.id===id):byId(id);
    return row?localized(row,this.wing):this.t('shop_max');
  }
  stockTicket(slot:'material'|'book',x:number) {
    const g=this.game,w=this.wing, {open,stock:height,second}=this.at, top=-height/2;
    const offer=state.shopOffers.find(o=>o.slot===slot)!;
    const edit=data.edits.find(e=>e.id===offer.itemId), book=quoteBook();
    const active=slot===this.selected, node=this.paper(x,second,height,active);
    const title=this.itemName(slot,offer.itemId), art=64+14*open, left=-23+11*open;
    const frame={x:-62+4*open,y:top+43+8*open,width:art,height:art,layer:node,role:'stock',label:title,fallbackDraw:()=>{}};
    const bookCover=(data.books.find(row=>row.id===offer.itemId) ?? data.books[0]).slot;
    slot==='material' ? editArt(w,edit!.slot,frame) : bookArt(w,bookCover,frame);

    fitted(g,node,this.t(slot==='material'?'shop_bench':'shop_book_caption'),left,top+16+3*open,94-left,14+Math.round(2*open),rust,'left',false,13);
    const pattern=slot==='book'&&data.patterns.find(p=>p.id===data.books.find(b=>b.id===offer.itemId)?.patternId);
    if(w.language==='en')paragraph(g,node,pattern?localized(pattern,w):title,left,top+35+5*open,94-left,15,ink,w.language,16);
    else fitLine(g,node,title,left,top+47+9*open,95-left,21+3*open,ink,'left',true);
    const detail=offer.sold?'':slot==='book'?
      (offer.itemId?this.t('shop_book_level',{a:book.level,b:book.nextLevel}):''):
      this.t(w.language==='zh'?'shop_browse_free':'shop_to_bench');
    fitted(g,node,detail,left,top+75+13*open,95-left,14+Math.round(open),0x4d4636,'left',false,13);
    const quote=slot==='material'?quoteMaterial():book;
    const affordable=quote.ok||quote.reason==='chooseCard';
    if(!affordable)node.alpha=.72;
    const full=quote.reason==='maxLevel'&&!offer.sold;
    const tag=full?this.t('shop_max'):this.priceTag(node,height/2-18-3*open,offer,affordable,active,
      quote.reason==='shortFunds'?this.reason('shortFunds',offer.price):'');
    if(full){
      plate(g,node,0,height/2-18-3*open,173,26+5*open,0x666154,1,undefined,6);
      words(g,node,tag,0,height/2-18-3*open,16,pale,'center',true);
    }
    this.names.give(node,{x:-99,y:top,width:198,height},title+' · '+tag,()=>this.select(slot));
  }

  case() {
    const g=this.game,w=this.wing,layer=this.sheet!, {open,kit,pouch}=this.at, top=pouch-kit/2;
    plate(g,layer,225,pouch,424,kit,0x1d302b,.98,brass,8);
    words(g,layer,this.t('mkt_case'),28,top+18+open,19,pale,'left',true);
    const choosing=quoteSeal(this.selected).reason==='chooseOld';
    words(g,layer,this.t(choosing?'mkt_pick_old':'desk_seal_help'),422,top+18+open,w.language==='zh'?15+Math.round(open):13,gold,'right');
    const count=data.runRules[0].maxSeals, height=77+19*open, row=top+35.5+2*open+height/2;
    for (let i=0;i<count;i++) {
      const id=state.sealOrder[i], s=id&&byId(id), selected=i===this.marked, x=numberedX(i);
      const node=plate(g,layer,x,row,78,height,selected?0xf0dca9:0x374239,1,selected?gold:brass,7);
      node.touchChildren=false;
      if (!s) {words(g,node,String(i+1),-30,-height/2+10,13,gold);words(g,node,'—',0,5,14,0xc7c5ae,'center');continue;}
      const name=localized(s,w);
      // The whole name: a long English name takes two lines, split at its last space, and lifts the stone.
      const split=name.lastIndexOf(' ');
      const lines=w.language==='en'&&name.length>10&&split>0?[name.slice(0,split),name.slice(split+1)]:[name];
      const stone=44+13*open;
      sealArt(w, s.slot, {x:0,y:(lines.length>1?-8:-5)-3*open,width:stone,height:stone,role:'seal',label:name,layer:node,fallbackDraw:()=>{}});
      words(g,node,String(i+1),-30,-height/2+10,13,selected?rust:gold);
      lines.forEach((line,j)=>fitted(g,node,line,0,height/2-(lines.length>1?18-11*j:13),70,w.language==='zh'?15+Math.round(open):lines.length>1?11:13,
        selected?ink:pale,'center',false,11));
      const mark=()=>{if(!this.dragging&&Date.now()-this.lastDrag>=170)this.mark(i);};
      this.names.give(node,{x:-39,y:-height/2,width:78,height},String(i+1)+' · '+name,mark);
      g.gestures(node,{drag:d=>{
        if(!this.ready||!this.browsing)return;
        if(d.phase==='start'){this.dragging=true;g.toFront(node);sfx(g,'lift');}
        if(!this.dragging)return;
        if(d.phase==='start'||d.phase==='move'){node.x=x+d.totalX;node.y=row+d.totalY;return;}
        this.dragging=false;this.lastDrag=Date.now();
        const to=Math.round((x+d.totalX-numberedX(0))/84);
        if(d.phase==='end'&&Math.abs(d.totalY)<54&&this.move(i,to))return;
        g.tween(node).to({x,y:row},.15,'quadOut');
      }});
    }
  }
  footer() {
    const g=this.game,w=this.wing,layer=this.sheet!,offer=this.offer, {foot,open}=this.at;
    const quote=quoteSeal(this.selected,this.replacement);
    const needsOld=quoteSeal(this.selected).reason==='chooseOld';
    const ids=state.lastBill?.cardIds;
    const before=ids&&prospectiveScore(ids,state.sealOrder)?.total;
    const after=quote.ok&&ids?prospectiveScore(ids,quote.sealOrder)?.total:before;
    const material=this.selected==='material',book=this.selected==='book', study=quoteBook();
    const edit=material&&data.edits.find(e=>e.id===offer?.itemId);
    const big=22+4*open, value=(n:number,color:number,size=big):TextRun=>({text:String(n),color,bold:true,size});
    const factors=(base:number,multiplier:number,size=big):TextRun[]=>[value(base,lamplit.base,size),{text:' × ',color:lamplit.sign},value(multiplier,lamplit.multiplier,size)];
    const next:TextRun={text:'  →  ',color:lamplit.sign};
    // What the goods would have done to the last hand, in the colours of the count.
    let line:(string|TextRun)[]=before===undefined||after===undefined?[this.reason(quote.reason,offer?.price??0)]:
      inkNumbers(values=>this.t('mkt_preview',values),{scores:'\u0002'}).flatMap(run=>run==='\u0002'?
        quote.ok?[value(before,lamplit.sign,big-3),next,value(after,lamplit.points,big+3)]:[value(before,lamplit.points)]:[run]);
    if(before!==undefined&&after!==undefined&&after!==before)
      line.push({text:'  '+(after>before?'+':'−')+Math.abs(after-before),color:after>before?0x98edc2:0xff9979,bold:true,size:big-3});
    if(book)line=offer?.itemId?[...factors(study.base,study.multiplier,big-3),...offer.sold?[]:[next,...factors(study.nextBase,study.nextMultiplier,big+2)]]:[this.t('shop_max')];
    const height=56+6*open, y=661+foot-3*open, tag=plate(g,layer,225,y,422,height,pine,.97,brass,8);
    if(edit)this.windows.ui.label({in:tag,x:-194,y:-height/2,width:388,height,verticalAlign:'middle',size:16+open,color:pale,lineSpacing:1,wordWrap:true,maxLines:2,
      text:tint(w.language==='zh'?edit.descriptionZh:edit.descriptionEn,lamplit)});
    else {
      inkedLine(this.windows.ui,tag,line,-194,0,{size:17+Math.round(open),width:book?270:284,color:pale});
      const label=this.t(book?'desk_guide':'mkt_trial');
      words(g,tag,label+'  ›',195,0,15+Math.round(open),gold,'right');
      if(ids)this.names.give(tag,{x:-211,y:-height/2,width:422,height},line.map(run=>typeof run==='string'?run:run.text).join('')+' · '+label,
        ()=>book?this.openFolio():this.openTrial());
    }
    const following=data.encounters[state.encounterIndex+1];
    const departText=this.t(following?'mkt_exit':'bind');
    if(material||book) {
      const stock=book?study:quoteMaterial();
      const canOpen=material&&!offer?.sold;
      const why=stock.ok||canOpen?'':this.reason(stock.reason,stock.price);
      this.buyFooter(why||this.t(material?'shop_to_bench':'shop_book_buy',{n:stock.price}),why,departText,
        ()=>material?this.openWorkshop():this.buyBook());
    } else if(quote.reason==='chooseOld') {
      this.buyFooter(this.t('mkt_pick_old'),'',departText,()=>this.openChoices());
    } else {
      const price=offer?.price??0;
      const reason=quote.ok?'':this.reason(quote.reason,price);
      const button=quote.ok?this.t(needsOld?'mkt_swap':'mkt_buy_short',{n:price}):reason;
      this.buyFooter(button,reason,departText,()=>{void this.buy();});
    }
    const district=following&&data.stages.find(stage=>stage.id===following.stageId);
    const nextSeat=following&&district?localized(district,w)+' · '+this.t('desk_seat_'+following.seat)+' · '+(this.t('target')+' '+following.target):this.t('seatProgress',{n:state.clearedEncounters,max:data.encounters.length});
    plate(g,layer,225,782+foot,408,26,pine,.88,undefined,6);
    words(g,layer,nextSeat,225,782+foot,15,pale,'center');
  }
  buyFooter(label:string,why:string,departText:string,action:()=>void) {
    this.button(288,731+this.at.foot,276,66,label,'primary',action,why);
    this.button(79,731+this.at.foot,124,58,departText,'secondary',()=>this.leave());
  }

  openChoices() {
    if(!this.ready||!this.browsing||quoteSeal(this.selected).reason!=='chooseOld')return;
    const {keys}=this.game;
    sfx(this.game,'read');
    const sheet=choiceSheet(this.windows,this.offer!.itemId,this.offer!.price,index=>this.choose(index));
    this.own=()=>{
      const step=Number(keys.pressed('down','pad:down'))-Number(keys.pressed('up','pad:up'));
      const number=state.sealOrder.findIndex((_,i)=>keys.pressed(String(i+1)));
      if(step)sheet.move(step);
      else if(number>=0)sheet.pick(number);
      else if(keys.pressed('enter','space','pad:a'))sheet.use();
      else return false;
      return true;
    };
  }
  choose(index:number) {
    if(!this.ready||!state.sealOrder[index])return;
    this.windows.close();
    this.marked=index;sfx(this.game,'pick');this.draw();
  }
  openTrial() {
    if(!this.ready||!this.browsing||!state.lastBill||!seals.some(slot=>slot===this.selected))return;
    const quote=quoteSeal(this.selected,this.replacement), {keys}=this.game;
    const edict=this.receipt?.context?.edict, capped=edict?.operation==='preSealBaseCap';
    let offered=quote.ok;
    sfx(this.game,'read');
    this.windows.show(424,trialHeight(quote.ok?Math.max(quote.sealOrder.length,state.sealOrder.length):state.sealOrder.length,capped));
    const turn=quote.ok?()=>{offered=!offered;sfx(this.game,'read');show();}:undefined;
    const show=()=>{
      const bill=prospectiveScore(state.lastBill!.cardIds,offered&&quote.ok?quote.sealOrder:state.sealOrder)!, cap=bill.preSealBaseCap;
      const note=!capped?undefined:cap?this.t('desk_cap',{a:cap.beforeBase,b:cap.base}):this.t('desk_edict_preSealBaseCap',{v:edict.value});
      trialSheet(this.windows,{bill,note,offered,turn});
    };
    show();
    this.own=()=>{
      if(keys.pressed('t')){this.windows.close();return true;}
      if(turn&&keys.pressed('left','right','pad:left','pad:right')){turn();return true;}
      return false;
    };
  }
  openLedger() {
    if(!this.ready||!this.browsing)return;
    sfx(this.game,'read');
    ledgerSheet(this.windows,this.receipt,p=>{
      const name=this.itemName(p.slot,p.itemId);
      if(p.slot==='material'&&p.cardId)return this.t('shop_record_edit',{s:cardName(this.wing,p.cardId),e:name});
      return p.slot==='book'?this.t('shop_record_book',{s:name,n:state.bookLevels[p.itemId]??0}):name;
    });
    this.own=()=>{
      if(!this.game.keys.pressed('l'))return false;
      this.windows.close();return true;
    };
  }

  select(slot:ShopSlot) {
    if(!this.ready||!this.paid||!this.browsing||!stocks.includes(slot)) return false;
    this.selected=slot;this.marked=-1;sfx(this.game,'pick');this.draw();
    const quote=slot==='book'?quoteBook():slot==='material'?quoteMaterial():quoteSeal(slot);
    if(!quote.ok && quote.reason!=='chooseCard' && quote.reason!=='chooseOld')
      this.wing.ui.toast(this.reason(quote.reason,quote.price));
    return true;
  }
  get replacement() {
    return this.marked>=0 && state.sealOrder.length===data.runRules[0].maxSeals ? this.marked:undefined;
  }
  mark(index:number) {
    if(!this.ready||!this.paid||!this.browsing||!state.sealOrder[index])return false;
    this.marked=index;sfx(this.game,'pick');this.draw();return true;
  }
  move(from:number,to:number) {
    if(!this.ready||!this.paid||!this.browsing||to<0||to>=state.sealOrder.length||
      from<0||from>=state.sealOrder.length||from===to) return false;
    if(!moveSeal(state.sealOrder[from],to))return false;
    this.marked=to;checkpoint(this.wing);sfx(this.game,'place');this.draw();return true;
  }
  async buy() {
    if(!this.ready||!this.paid||!this.browsing||!this.offer) return false;
    if(this.selected==='material')return this.openWorkshop();
    if(this.selected==='book')return this.buyBook();
    const replacement=this.replacement;
    const quote=quoteSeal(this.selected,replacement);
    if(!quote.ok){sfx(this.game,'no');this.wing.ui.toast(this.reason(quote.reason,quote.price));return false;}
    const incoming=byId(this.offer.itemId)!;
    if (quoteSeal(this.selected).reason==='chooseOld' && replacement!==undefined) {
      const old=byId(state.sealOrder[replacement])!;
      this.confirming=true;
      try{
        if(!await this.game.confirm(this.t('mkt_confirm',{i:replacement+1,n:quote.price,a:localized(old,this.wing),b:localized(incoming,this.wing)}),
          {yes:this.t('mkt_swap',{n:quote.price}),no:this.t('cancel'),noColor:0x42564e,
            skin:{panel:pine,panelAlpha:1,text:pale,button:rust,buttonText:pale,accent:gold,size:21}})) return false;
      }finally{this.confirming=false;}
      if(active!==this||!this.ready||!this.paid)return false;
    }
    if(!purchaseSeal(this.wing,this.selected,replacement))return false;
    sfx(this.game,'buy');this.marked=state.sealOrder.indexOf(incoming.id);
    this.draw();
    const x=numberedX(this.marked), {top}=standNow(), {first,pouch}=this.at;
    // The visual receipt follows the paid stone. The transaction is already saved,
    // so leaving the shop during the flight can never charge or award a second time.
    if(!this.game.reducedMotion) {
      const stamp=sealArt(this.wing, incoming.slot, {x:this.selected==='seal1'?121:329,y:first+6,
        width:66,height:66,layer:this.sheet!,role:'seal',fallbackDraw:()=>{}});
      this.game.tween(stamp).to({x,y:pouch+1,scaleX:.65,scaleY:.65,rotation:6},.26,'quadOut')
        .to({alpha:0,rotation:0},.10,'quadOut');
      this.game.burst(x,top+pouch,{color:brass,count:6,size:2,speed:58,life:.28,gravity:75});
    }
    this.paidOut(quote.price);
    this.wing.ui.toast(this.t('mkt_bought',{s:localized(incoming,this.wing)}));
    return true;
  }
  /** What a purchase has cost rises from the purse. */
  private paidOut(price:number) {
    sayPoints(this.game,this.sheet!,'−'+price,326,128,{color:0xffab7c,size:25,rise:-14,seconds:1.1});
  }
  openFolio() {
    if(!this.ready||!this.paid||!this.browsing)return false;
    sfx(this.game,'read');
    this.folio=openFolio(this.windows,()=>{this.folio=undefined;},state.lastBill?.cardIds??[],
      this.selected==='book'?data.books.find(item=>item.id===this.offer?.itemId)?.patternId:undefined);
    return true;
  }
  openWorkshop() {
    if(!this.ready||!this.paid||!this.browsing)return false;
    const offer=state.shopOffers.find(row=>row.slot==='material');
    if(!offer||offer.sold)return false;
    const first=data.cards.find(card=>card.season===data.seasons[0].id&&card.rank===1);
    if(!first)return false;
    this.selected='material';this.marked=-1;
    sfx(this.game,'open');this.draw();
    this.bench=openBench(this.windows,{select:id=>this.chooseCard(id),apply:()=>{void this.applyEdit();},reason:this.reason.bind(this)},
      ()=>{this.targetCard='';});
    this.targetCard=first.id;
    this.bench(first.id);
    this.own=()=>this.benchKeys();
    return true;
  }
  chooseCard(id:string) {
    if(!this.ready||!this.targetCard||!data.cards.some(c=>c.id===id))return false;
    this.targetCard=id;sfx(this.game,'pick');this.bench!(id);return true;
  }
  closeBench() {
    if(!this.ready||!this.targetCard)return false;
    this.targetCard='';sfx(this.game,'open');this.windows.close();return true;
  }
  /** Arrows walk among the slips of a season, Q and E (or L and R) change it, and Enter mounts the slip. */
  private benchKeys():boolean {
    const {keys}=this.game, card=data.cards.find(c=>c.id===this.targetCard);
    if(!card)return true;
    if(keys.pressed('Backspace','n','pad:b')){this.closeBench();return true;}
    if(keys.pressed('enter','space','pad:a')){void this.applyEdit();return true;}
    const {seasons}=data, turn=Number(keys.pressed('e','PageDown','pad:r1'))-Number(keys.pressed('q','PageUp','pad:l1'));
    const step=Number(keys.pressed('right','pad:right'))-Number(keys.pressed('left','pad:left'))+
      4*(Number(keys.pressed('down','pad:down'))-Number(keys.pressed('up','pad:up')));
    const season=turn?seasons[(seasons.findIndex(s=>s.id===card.season)+turn+seasons.length)%seasons.length].id:card.season;
    const target=(turn||step)&&data.cards.find(c=>c.season===season&&c.rank===card.rank+(turn?0:step));
    if(target)this.chooseCard(target.id);
    return true;
  }
  async applyEdit() {
    if(!this.ready||!this.targetCard||!this.paid||this.selected!=='material'||!this.offer)return false;
    const id=this.targetCard,q=quoteMaterial(id);
    if(!q.ok){this.wing.ui.toast(this.reason(q.reason,q.price));return false;}
    const edit=this.itemName('material',this.offer.itemId),name=cardName(this.wing,id);
    if(q.previousEditId){
      this.confirming=true;
      try {
        const message=this.t('shop_confirm_edit',{s:name,a:this.itemName('material',q.previousEditId),b:edit,n:q.price});
        if(!await this.game.confirm(message,{yes:this.t('shop_replace_edit',{n:q.price}),no:this.t('cancel'),
          noColor:0x42564e,skin:{panel:pine,panelAlpha:1,text:pale,button:rust,buttonText:pale,accent:gold,size:20}}))return false;
      } finally {this.confirming=false;}
      if(active!==this||!this.ready||this.targetCard!==id||!this.paid)return false;
    }
    if(!purchaseMaterial(this.wing,id))return false;
    this.targetCard='';sfx(this.game,'edit');this.windows.close();this.draw();
    this.paidOut(q.price);
    this.wing.ui.toast(this.t('shop_finished',{s:name,e:edit}));return true;
  }
  buyBook() {
    if(!this.ready||!this.paid||!this.browsing||this.selected!=='book'||!this.offer)return false;
    const q=quoteBook(),name=this.itemName('book',this.offer.itemId);
    if(!q.ok){this.wing.ui.toast(this.reason(q.reason,q.price));return false;}
    if(!purchaseBook(this.wing))return false;
    sfx(this.game,'read');this.draw();
    this.paidOut(q.price);
    this.wing.ui.toast(this.t('shop_book_done',{s:name,n:q.nextLevel}));return true;
  }
  leave() {
    if(!this.ready||!this.browsing)return false;
    this.leaving=true;sfx(this.game,'open');
    if(this.paid)depart(this.wing);else returnToRun(this.game,this.wing);
    return true;
  }
  update() {
    if(this.folio){this.folio.update();return;}
    if(!this.ready||this.dragging)return;
    if(this.windows.keys(this.own))return;
    const keys=this.game.keys;
    if(document.activeElement?.closest('button,[role="button"]'))return;
    if(!this.paid){if(keys.pressed('enter'))this.leave();return;}
    if(keys.pressed('l')){this.openLedger();return;}
    if(keys.pressed('g')){this.openFolio();return;}
    if(keys.pressed('t')){this.openTrial();return;}
    if(keys.pressed('r')){this.openChoices();return;}
    if(keys.pressed('n','pad:b')){this.leave();return;}
    for(let i=0;i<stocks.length;i++){if(keys.pressed(String(i+1))){this.select(stocks[i]);return;}}
    if(keys.pressed('up','pad:up')){this.marked=-1;this.draw();return;}
    if(keys.pressed('down','pad:down')){if(state.sealOrder.length){this.marked=0;this.draw();}return;}
    const left=keys.pressed('left','pad:left'), right=keys.pressed('right','pad:right');
    if(left||right){
      const d=left?-1:1;
      if(this.marked<0)this.select(stocks[(stocks.indexOf(this.selected)+d+4)%4]);
      else if(keys.down('shift'))this.move(this.marked,this.marked+d);
      else{this.marked=Math.max(0,Math.min(state.sealOrder.length-1,this.marked+d));this.draw();}
      return;
    }
    if(keys.pressed('enter','space','pad:a')){
      if(quoteSeal(this.selected,this.replacement).reason==='chooseOld')this.openChoices();
      else void this.buy();
    }
  }
}

let active:Shop|undefined;
export async function setupShop(game:PlayGame,wing:WingContext) {
  active=undefined;
  recover(wing);
  const scope=paperSceneScope(game).signal;
  const arrival=game.sprite(undefined,game.ui);
  arrival.y=standNow().top+standNow().spare/2;
  plate(game,arrival,225,396,406,128,pine,.98,brass,8);
  words(game,arrival,wing.text('shop'),225,374,30,pale,'center',true);
  words(game,arrival,wing.text('desk_purse')+'  '+state.feeBalance,225,423,19,gold,'center');
  // Mount the shelf after its pictures are decoded, including on direct shop entry.
  const artwork=new Set(['shop-stall',...state.sealOrder.map(id=>byId(id)!.slot)]);
  for (const offer of state.shopOffers) {
    if (offer.slot==='book') artwork.add((data.books.find(row=>row.id===offer.itemId) ?? data.books[0]).slot);
    if (offer.slot==='material') artwork.add(data.edits.find(row=>row.id===offer.itemId)!.slot);
    if (offer.slot==='seal1'||offer.slot==='seal2') artwork.add(byId(offer.itemId)!.slot);
  }
  const urls=Array.from(artwork,id=>wing.asset(id)).filter(Boolean);
  await Promise.allSettled(urls.map(url=>game.browser.loadTexture(url)));
  if(scope.aborted)return;
  const shop=active=new Shop(game,wing);
  wing.pause.back(()=>shop.back());
  game.remove(arrival);
  scope.addEventListener('abort',()=>{if(active===shop)active=undefined;},{once:true});
}
export function updateShop(_seconds:number,_game:PlayGame,_wing:WingContext) {active?.update();}
export const shopActions={
  get ready(){return !!active;},
  select:(slot:ShopSlot)=>active?.select(slot)??false,
  mark:(index:number)=>active?.mark(index)??false,
  buy:()=>active?.buy()??Promise.resolve(false),
  move:(from:number,to:number)=>active?.move(from,to)??false,
  openWorkshop:()=>active?.openWorkshop()??false,
  get workshopOpen(){return active?.wing.scenes.current==='shop'&&!!active.targetCard;},
  chooseCard:(id:string)=>active?.chooseCard(id)??false,
  applyEdit:()=>active?.applyEdit()??Promise.resolve(false),
  buyBook:()=>active?.buyBook()??false,
  cancelWorkshop:()=>active?.closeBench()??false,
  leave:()=>active?.leave()??false
};
