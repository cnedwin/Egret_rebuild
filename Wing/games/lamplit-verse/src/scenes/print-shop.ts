import { sealArt, editArt, bookArt } from './art-slots.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { quoteSeal, quoteMaterial, quoteBook, type ShopSlot } from '../market.ts';
import { moveSeal, prospectiveScore } from '../rules.ts';
import { checkpoint, depart, purchaseSeal, purchaseMaterial, purchaseBook, recover, returnToRun } from '../session.ts';
import { music, sfx } from '../sound.ts';
import { state } from '../state.ts';
import { cardName, fitted, gold, ink, localized, pale, paragraph, plate, squeeze, words } from './desk-art.ts';
import { drawBench } from './mounting-bench.ts';
import { text } from '../words.ts';
import { openPatternFolio } from './pattern-folio.ts';
import { fitLine } from './chapter-paper.ts';
import { paperSceneScope } from './desk-paper.ts';

const pine = 0x192c29, vellum = 0xeadaaf, brass = 0xc09b62, rust = 0x873c30;
const numberedX = (i: number) => 57 + i * 84;
const seals = ['seal1', 'seal2'] as const;
const stocks = ['seal1','seal2','material','book'] as const;
type Offer = typeof state.shopOffers[number];
const byId = (id: string) => data.seals.find(seal => seal.id === id);

class Shop {
  readonly game: PlayGame;
  readonly wing: WingContext;
  readonly page: Sprite;
  sheet?: Sprite;
  controls: WingUiButton[] = [];
  selected: ShopSlot = 'seal1';
  marked = -1;
  ledger = false;
  targetCard = '';
  folio?: ReturnType<typeof openPatternFolio>;
  trial = false;
  trialOffer = false;
  choosing = false;
  cursor = 0;
  confirming = false;
  dragging = false;
  leaving = false;
  lastDrag = 0;

  constructor(game: PlayGame, wing: WingContext) {
    this.game = game;
    this.wing = wing;
    recover(wing);
    wing.slot2d('shop-stall', {x:225,y:400,width:450,height:800,role:'backdrop',
      fallbackDraw:g=>{g.beginFill(pine).drawRect(-225,-400,450,800).endFill();}});
    this.page = game.sprite(undefined,game.ui);
    if (this.paid) {
      music(game,'shop');
      this.selected = seals.find(slot=>{const q=quoteSeal(slot);return q.ok||q.reason==='chooseOld';}) ?? 'seal1';
    }
    this.draw();
  }

  t(id:string, values?: Record<string,string|number>) { return text(this.wing,id,values); }
  get browsing() {return !this.targetCard&&!this.folio&&!this.ledger&&!this.trial&&!this.choosing;}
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
    const g=this.game, w=this.wing;
    if (!this.paid) {
      // Entered directly (as Wing's preview can) without an open shop: say where the run stands.
      plate(g,layer,225,400,408,170,pine,.97,brass);
      const settled=state.phase==='end'||state.phase==='result';
      words(g,layer,this.t(state.phase==='end'?(state.outcome==='won'?'endWin':'endLoss'):
        state.phase==='result'?'accepted':'pendingReceipt'),225,363,32,pale,'center',true);
      if(settled)fitLine(g,layer,this.t('seatProgress',{n:state.clearedEncounters,max:data.encounters.length}),
        225,425,350,19,gold,'center');
      else paragraph(g,layer,this.t('pendingMessage',{t:data.encounters[state.encounterIndex]?.target??0}),
        50,419,350,17,pale,w.language);
      this.button(225,716,310,59,this.t(state.hostSample?'resumeSeat':'start'),'primary',()=>this.leave());
      return;
    }
    if (this.ledger) {this.drawLedger();return;}
    if (this.trial) {this.drawTrial();return;}
    if (this.choosing) {this.drawChoices();return;}
    if (this.targetCard) {
      drawBench(g,w,layer,this.targetCard,{
        select:id=>this.chooseCard(id),button:this.button.bind(this),
        apply:()=>{void this.applyEdit();},cancel:()=>this.closeBench(),reason:this.reason.bind(this)
      });return;
    }
    // The upper band leaves the stall painting visible between the lettering and the paired stock tickets.
    plate(g,layer,136,72,242,97,0x142322,.84,undefined,3);
    // The place and seat keep to the left of the purse box.
    fitLine(g,layer,localized(data.stages.find(stage=>stage.id===data.encounters[state.encounterIndex].stageId)!,w)+' · '+this.t('desk_seat_'+data.encounters[state.encounterIndex].seat),29,48,236,16,gold);
    words(g,layer,this.t('shop'),27,90,w.language==='zh'?41:29,pale,'left',true);
    plate(g,layer,326,73,105,77,pine,.95,brass,4);
    words(g,layer,this.t('desk_purse'),326,53,14,pale,'center');
    words(g,layer,this.t('mkt_cost',{n:state.feeBalance}),326,85,25,gold,'center',true);

    plate(g,layer,225,281,432,320,0x1a2a26,.93,brass,4);
    words(g,layer,this.t('shop_stock'),26,145,19,gold,'left',true);
    for (const [i,slot] of seals.entries()) {
      const offer=state.shopOffers.find(o=>o.slot===slot);
      if (offer) this.ticket(offer,i);
    }
    this.stockTicket('material',121);
    this.stockTicket('book',329);
    const account=plate(g,layer,225,478,424,62,pine,.98,brass,4);
    account.touchChildren=false;
    words(g,account,this.t('mkt_account'),-193,-12,17,pale,'left',true);
    words(g,account,this.t('mkt_earned',{n:this.receipt?.reward??0}),-193,12,16,gold);
    const purchases=this.purchases;
    const spent=purchases.reduce((sum,p)=>sum+p.price,0);
    words(g,account,this.t('shop_spend',{n:spent}),-58,12,16,pale);
    const last=purchases.at(-1);
    const title=last&&this.itemName(last.slot,last.itemId);
    const entryText=title||this.t('shop_empty');
    squeeze(words(g,account,entryText,192,-10,16,pale,'right'),entryText,186,16);
    words(g,account,'›',193,12,23,gold,'right');
    g.onTap(account,()=>{if(this.ready){this.ledger=true;sfx(g,'read');this.draw();}},
      {name:this.t('mkt_account')});
    this.case();
    this.footer();
  }

  /**
   * Escape and a pad's Start close a sheet of the shop first (`wing.pause.back`), even while one of its buttons has the
   * keyboard focus: Wing's pause menu takes them only on the shop's own page. A sheet held by a drag or a question
   * keeps the key.
   */
  back():boolean {
    if(active!==this||!this.paid||this.browsing)return false;
    if(!this.ready||this.dragging)return true;
    if(this.folio)this.folio.close();
    else if(this.targetCard)this.closeBench();
    else{this.choosing=this.trial=this.ledger=false;this.draw();}
    return true;
  }

  button(x:number,y:number,width:number,height:number,text:string,
    role:'primary'|'secondary'|'text',tap:()=>void,why='') {
    this.controls.push(this.wing.ui.button(text,{x,y,width,height:Math.max(this.wing.ui.tokens.height[role],height),role,size:role==='primary'?21:17,
      disabled:!!why,why,layer:this.sheet},tap));
  }

  ticket(offer:Offer,index:number) {
    const g=this.game,w=this.wing, s=byId(offer.itemId);
    if (!s) return;
    const active=offer.slot===this.selected;
    const node=plate(g,this.sheet!,index===0?121:329,232,198,140,
      active?0xf0dfb6:0xd5c39f,1,active?gold:brass,3);
    node.touchChildren=false;
    if (active) {
      g.sprite(p=>{p.lineStyle(2,0x966539).drawRoundRect(-95,-66,190,132,3,3);},node);
    }
    const quote=quoteSeal(offer.slot);
    sealArt(w, s.slot, {x:-60,y:-28,width:65,height:63,role:'seal',layer:node,
      label:localized(s,w),fallbackDraw:()=>{}});
    if (!quote.ok && quote.reason!=='chooseOld') node.alpha=.72;
    const name=localized(s,w);
    if(w.language==='zh')words(g,node,name,-21,-29,24,ink,'left',true);
    else paragraph(g,node,name,-21,-40,111,17,ink,'en',18);
    paragraph(g,node,w.language==='zh'?s.shortZh:s.shortEn,-84,11,171,15,ink,w.language,15);
    const affordable=quote.ok||quote.reason==='chooseOld';
    plate(g,node,0,49,173,27,offer.sold||!affordable?0x616052:active?rust:0x305846,1,affordable?brass:undefined,3);
    const cost=this.t('mkt_cost',{n:offer.price});
    const tag=offer.sold?this.t('mkt_taken'):quote.reason==='shortFunds'
      ?cost+' · '+this.reason(quote.reason,offer.price):cost;
    words(g,node,tag,0,49,w.language==='en'&&tag.length>17?13:16,pale,'center',true);
    g.onTap(node,()=>this.select(offer.slot),{name:name+' · '+(w.language==='zh'?s.shortZh:s.shortEn)+' · '+tag});
  }

  itemName(slot:ShopSlot,id:string) {
    const row=slot==='material'?data.edits.find(i=>i.id===id):slot==='book'?data.books.find(i=>i.id===id):byId(id);
    return row?localized(row,this.wing):this.t('shop_max');
  }
  stockTicket(slot:'material'|'book',x:number) {
    const g=this.game,w=this.wing;
    const offer=state.shopOffers.find(o=>o.slot===slot)!;
    const edit=data.edits.find(e=>e.id===offer.itemId), book=quoteBook();
    const active=slot===this.selected;
    const node=plate(g,this.sheet!,x,370,198,116,active?0xefdeb8:0xd8c9aa,1,active?gold:brass,3);
    node.touchChildren=false;
    if(active) g.sprite(p=>{p.lineStyle(2,0x966539).drawRoundRect(-95,-54,190,108,3,3);},node);
    const title=this.itemName(slot,offer.itemId);
    const frame={x:-62,y:-15,width:64,height:65,layer:node,role:'stock',label:title,fallbackDraw:()=>{}};
    const bookCover=(data.books.find(row=>row.id===offer.itemId) ?? data.books[0]).slot;
    slot==='material' ? editArt(w,edit!.slot,frame) : bookArt(w,bookCover,frame);

    words(g,node,this.t(slot==='material'?'shop_bench':'shop_book_caption'),-23,-42,14,rust);
    const pattern=slot==='book'&&data.patterns.find(p=>p.id===data.books.find(b=>b.id===offer.itemId)?.patternId);
    if(w.language==='en')paragraph(g,node,pattern?localized(pattern,w):title,-24,-23,116,15,ink,w.language,16);
    else words(g,node,title,-24,-10,Math.min(21,Math.floor(114/Math.max(1,title.length))),ink,'left',true);
    const detail=offer.sold?'':slot==='book'?
      (offer.itemId?this.t('shop_book_level',{a:book.level,b:book.nextLevel}):''):
      this.t(w.language==='zh'?'shop_browse_free':'shop_to_bench');
    words(g,node,detail,-23,17,14,ink);
    const quote=slot==='material'?quoteMaterial():book;
    const tag=offer.sold?this.t('mkt_taken'):quote.reason==='maxLevel'?this.t('shop_max'):
      this.t('mkt_cost',{n:offer.price})+(quote.reason==='shortFunds'?' · '+this.reason('shortFunds',offer.price):'');
    const affordable=quote.ok||quote.reason==='chooseCard';
    if(!affordable)node.alpha=.72;
    plate(g,node,0,40,173,25,offer.sold||!affordable?0x666154:active?rust:0x305846,1,affordable?brass:undefined,3);
    words(g,node,tag,0,40,15,pale,'center',true);
    g.onTap(node,()=>this.select(slot),{name:title+' · '+tag});
  }

  case() {
    const g=this.game,w=this.wing,layer=this.sheet!;
    plate(g,layer,225,576,424,124,0x1d302b,.98,brass,4);
    words(g,layer,this.t('mkt_case'),28,532,19,pale,'left',true);
    const choosing=quoteSeal(this.selected).reason==='chooseOld';
    words(g,layer,this.t(choosing?'mkt_pick_old':'desk_seal_help'),422,532,w.language==='zh'?15:13,gold,'right');
    const count=data.runRules[0].maxSeals;
    for (let i=0;i<count;i++) {
      const id=state.sealOrder[i], s=id&&byId(id), selected=i===this.marked, x=numberedX(i);
      const node=plate(g,layer,x,588,75,77,selected?0xe4cf9e:0x374239,1,selected?gold:brass,3);
      node.touchChildren=false;
      words(g,node,String(i+1),-29,-29,13,selected?rust:gold);
      if (!s) {words(g,node,'—',0,5,14,0xc7c5ae,'center');continue;}
      const name=localized(s,w);
      // The whole name: a long English name takes two lines, split at its last space, and lifts the stone.
      const split=name.lastIndexOf(' ');
      const lines=w.language==='en'&&name.length>10&&split>0?[name.slice(0,split),name.slice(split+1)]:[name];
      sealArt(w, s.slot, {x:0,y:lines.length>1?-8:-5,width:44,height:44,role:'seal',label:name,layer:node,fallbackDraw:()=>{}});
      lines.forEach((line,j)=>fitted(g,node,line,0,lines.length>1?20+11*j:25,69,w.language==='zh'?15:lines.length>1?11:13,
        selected?ink:pale,'center',false,11));
      const mark=()=>{if(!this.dragging&&Date.now()-this.lastDrag>=170)this.mark(i);};
      g.onTap(node,mark,{name:String(i+1)+' · '+name});
      g.gestures(node,{drag:d=>{
        if(!this.ready)return;
        if(d.phase==='start'){this.dragging=true;g.toFront(node);sfx(g,'lift');}
        if(!this.dragging)return;
        if(d.phase==='start'||d.phase==='move'){node.x=x+d.totalX;node.y=588+d.totalY;return;}
        this.dragging=false;this.lastDrag=Date.now();
        const to=Math.round((x+d.totalX-numberedX(0))/84);
        if(d.phase==='end'&&Math.abs(d.totalY)<54&&this.move(i,to))return;
        g.tween(node).to({x,y:588},.15,'quadOut');
      }});
    }
  }

  footer() {
    const g=this.game,w=this.wing,layer=this.sheet!,offer=this.offer;
    const old=this.replacement;
    const quote=quoteSeal(this.selected,old);
    const needsOld=quoteSeal(this.selected).reason==='chooseOld';
    const ids=state.lastBill?.cardIds;
    const current=ids&&prospectiveScore(ids,state.sealOrder)?.total;
    const previous=current;
    const next=quote.ok&&ids?prospectiveScore(ids,quote.sealOrder)?.total:current;
    let line=previous===undefined||next===undefined?this.reason(quote.reason,offer?.price??0):
      this.t('mkt_preview',{scores:quote.ok?previous+' → '+next:String(previous)});
    const material=this.selected==='material',book=this.selected==='book';
    const edit=material&&data.edits.find(e=>e.id===offer?.itemId);
    const study=quoteBook();
    if(edit)line=w.language==='zh'?edit.descriptionZh:edit.descriptionEn;
    if(book)line=offer?.itemId?study.base+' × '+study.multiplier+
      (offer.sold?'':'   →   '+study.nextBase+' × '+study.nextMultiplier):this.t('shop_max');
    const tag=plate(g,layer,225,661,422,56,pine,.97,brass,3);
    tag.hitArea={x:-211,y:-28,width:422,height:56};
    tag.touchChildren=false;
    if(material)paragraph(g,tag,line,-192,-7,380,16,gold,w.language,17);
    else {
      const size=w.language==='zh'?18:16;
      squeeze(words(g,tag,line,-192,0,size,gold),line,263,size);
      const label=this.t(book?'desk_guide':'mkt_trial');
      words(g,tag,label+'  ›',193,0,15,pale,'right');
      if(ids)g.onTap(tag,()=>book?this.openFolio():this.openTrial(),{name:line+' · '+label});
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
    plate(g,layer,225,782,408,28,pine,.88);
    words(g,layer,nextSeat,225,782,14,pale,'center');
  }
  buyFooter(label:string,why:string,departText:string,action:()=>void) {
    this.button(283,731,270,68,label,'primary',action,why);
    this.button(75,731,114,56,departText,'secondary',()=>this.leave());
  }

  openChoices() {
    if(!this.ready||!this.browsing||quoteSeal(this.selected).reason!=='chooseOld')return;
    this.choosing=true;this.cursor=0;sfx(this.game,'read');this.draw();
  }
  choose(index:number) {
    if(!this.ready||!this.choosing||!state.sealOrder[index])return;
    this.choosing=false;this.mark(index);
  }
  drawChoices() {
    const g=this.game,w=this.wing,layer=this.sheet!, incoming=byId(this.offer!.itemId)!;
    plate(g,layer,225,396,416,626,pine,.98,brass,4);
    words(g,layer,this.t('mkt_pick_old'),40,131,30,gold,'left',true);
    words(g,layer,localized(incoming,w)+' · '+this.t('mkt_cost',{n:this.offer!.price}),41,179,23,pale);
    words(g,layer,this.t('mkt_case'),41,216,17,pale);
    state.sealOrder.forEach((id,i)=>{
      const item=byId(id)!, active=i===this.cursor;
      const row=plate(g,layer,225,279+i*84,370,73,active?0xe7d4af:0x35453c,1,brass,4);
      row.touchChildren=false;
      words(g,row,String(i+1),-172,0,19,active?rust:gold);
      sealArt(w, item.slot, {x:-120,y:0,width:53,height:53,layer:row,role:'seal',fallbackDraw:()=>{}});
      words(g,row,localized(item,w),-79,-14,20,active?ink:pale,'left',true);
      paragraph(g,row,w.language==='zh'?item.shortZh:item.shortEn,-79,8,246,15,active?ink:pale,w.language,16);
      g.onTap(row,()=>{this.cursor=i;sfx(g,'pick');this.draw();},{name:String(i+1)+' · '+localized(item,w)});
    });
    this.button(82,737,124,56,this.t('cancel'),'text',()=>{this.choosing=false;this.draw();});
    this.button(295,737,245,68,this.t('mkt_use_slot',{n:this.cursor+1}),'primary',()=>this.choose(this.cursor));
  }
  openTrial() {
    if(!this.ready||!this.browsing||!state.lastBill||!seals.some(slot=>slot===this.selected))return;
    this.trial=true;this.trialOffer=quoteSeal(this.selected,this.replacement).ok;
    sfx(this.game,'read');this.draw();
  }
  drawTrial() {
    const g=this.game,w=this.wing,layer=this.sheet!;
    const quote=quoteSeal(this.selected,this.replacement);
    const bill=prospectiveScore(state.lastBill!.cardIds,this.trialOffer&&quote.ok?quote.sealOrder:state.sealOrder)!;
    plate(g,layer,225,386,416,620,vellum,1,brass,4);
    words(g,layer,this.t('mkt_trial'),38,123,32,ink,'left',true);
    words(g,layer,this.t(this.trialOffer?'mkt_trial_offer':'mkt_case'),407,128,16,rust,'right');
    const edict=this.receipt?.context?.edict;
    const capped=edict?.operation==='preSealBaseCap';
    words(g,layer,this.t('mkt_trial_head'),40,capped?159:184,20,ink);
    if(capped) {
      const cap=bill.preSealBaseCap;
      const note=cap?this.t('desk_cap',{a:cap.beforeBase,b:cap.base}):this.t('desk_edict_preSealBaseCap',{v:edict.value});
      fitLine(g,layer,note,40,191,370,17,rust);
    }
    const steps=bill.steps.filter(step=>step.kind==='seal');
    steps.forEach((step,i)=>{
      const item=byId(step.sealId!)!, y=245+i*77;
      const fired=step.triggered!==false;
      const row=plate(g,layer,225,y,374,68,fired?0xeedebf:0xdccfae,1,brass,3);
      sealArt(w, item.slot, {x:-151,y:0,width:47,height:47,layer:row,role:'seal',fallbackDraw:()=>{}});
      const title=(i+1)+' · '+localized(item,w);
      squeeze(words(g,row,title,-116,-13,19,ink,'left',true),title,211,19,true);
      const status=step.frozen?'desk_frozen':fired?'mkt_trial_hit':'mkt_trial_skip';
      words(g,row,this.t(status),171,-11,15,fired||step.frozen?rust:ink,'right');
      const transition=step.beforeBase+' × '+step.beforeMultiplier+'   →   '+step.base+' × '+step.multiplier;
      words(g,row,transition,-116,16,17,ink);
    });
    words(g,layer,this.t('desk_form_product',{b:bill.base,m:bill.multiplier,n:bill.total}),403,643,26,rust,'right',true);
    if(quote.ok){
      this.button(102,738,164,56,this.t(this.trialOffer?'mkt_case':'mkt_trial_offer'),'secondary',()=>{this.trialOffer=!this.trialOffer;sfx(g,'read');this.draw();});
      this.button(317,738,207,68,this.t('desk_close'),'primary',()=>{this.trial=false;this.draw();});
    } else this.button(225,738,300,62,this.t('desk_close'),'primary',()=>{this.trial=false;this.draw();});
  }

  drawLedger() {
    const g=this.game,w=this.wing,layer=this.sheet!,record=this.receipt;
    plate(g,layer,225,393,406,560,vellum,1,brass,3);
    words(g,layer,this.t('mkt_account'),52,164,35,ink,'left',true);
    words(g,layer,this.t('mkt_earned',{n:record?.reward??0}),54,242,23,0x425d42);
    const purchases=this.purchases;
    if (!purchases.length) words(g,layer,this.t('shop_empty'),55,314,19,ink);
    purchases.forEach((p,i)=>{
      let name=this.itemName(p.slot,p.itemId);
      if(p.slot==='material'&&p.cardId)name=this.t('shop_record_edit',{s:cardName(w,p.cardId),e:name});
      if(p.slot==='book')name=this.t('shop_record_book',{s:name,n:state.bookLevels[p.itemId]??0});
      paragraph(g,layer,name,49,303+i*50,267,18,ink,w.language,18);
      words(g,layer,'−'+this.t('mkt_cost',{n:p.price}),394,308+i*50,20,rust,'right');
    });
    words(g,layer,this.t('desk_purse')+'   '+state.feeBalance,55,572,25,ink,'left',true);
    this.button(225,720,300,60,this.t('desk_close'),'primary',()=>{this.ledger=false;sfx(g,'read');this.draw();});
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
    const x=numberedX(this.marked);
    // The visual receipt follows the paid stone. The transaction is already saved,
    // so leaving the shop during the flight can never charge or award a second time.
    if(!this.game.reducedMotion) {
      const stamp=sealArt(this.wing, incoming.slot, {x:this.selected==='seal1'?121:329,y:238,
        width:66,height:66,layer:this.sheet!,role:'seal',fallbackDraw:()=>{}});
      this.game.tween(stamp).to({x,y:577,scaleX:.65,scaleY:.65,rotation:6},.26,'quadOut')
        .to({alpha:0,rotation:0},.10,'quadOut');
      this.game.burst(x,576,{color:brass,count:6,size:2,speed:58,life:.28,gravity:75});
    }
    this.wing.juice.popup(394,109,'−'+quote.price,{color:gold});
    this.wing.ui.toast(this.t('mkt_bought',{s:localized(incoming,this.wing)}));
    return true;
  }
  openFolio() {
    if(!this.ready||!this.paid||!this.browsing)return false;
    this.sheet!.visible=false;
    for(const b of this.controls)b.remove();
    this.controls=[];
    sfx(this.game,'read');
    this.folio=openPatternFolio(this.game,this.wing,this.page,()=>{
      this.folio=undefined;
      if(this.ready)this.draw();
    },state.lastBill?.cardIds??[],this.selected==='book'?data.books.find(item=>item.id===this.offer?.itemId)?.patternId:undefined);
    return true;
  }
  openWorkshop() {
    if(!this.ready||!this.paid||!this.browsing)return false;
    const offer=state.shopOffers.find(row=>row.slot==='material');
    if(!offer||offer.sold)return false;
    const first=data.cards.find(card=>card.season===data.seasons[0].id&&card.rank===1);
    if(!first)return false;
    this.selected='material';this.targetCard=first.id;this.marked=-1;
    sfx(this.game,'open');this.draw();return true;
  }
  chooseCard(id:string) {
    if(!this.ready||!this.targetCard||!data.cards.some(c=>c.id===id))return false;
    this.targetCard=id;sfx(this.game,'pick');this.draw();return true;
  }
  closeBench() {
    if(!this.ready||!this.targetCard)return false;
    this.targetCard='';sfx(this.game,'open');this.draw();return true;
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
    this.targetCard='';sfx(this.game,'edit');this.draw();
    this.wing.juice.popup(394,109,'−'+q.price,{color:gold});
    this.wing.ui.toast(this.t('shop_finished',{s:name,e:edit}));return true;
  }
  buyBook() {
    if(!this.ready||!this.paid||!this.browsing||this.selected!=='book'||!this.offer)return false;
    const q=quoteBook(),name=this.itemName('book',this.offer.itemId);
    if(!q.ok){this.wing.ui.toast(this.reason(q.reason,q.price));return false;}
    if(!purchaseBook(this.wing))return false;
    sfx(this.game,'read');this.draw();
    this.wing.juice.popup(394,109,'−'+q.price,{color:gold});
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
    const keys=this.game.keys;
    if(document.activeElement?.closest('button,[role="button"]'))return;
    if(this.targetCard) {
      const card=data.cards.find(c=>c.id===this.targetCard)!;
      if(keys.pressed('backspace','n','pad:b')){this.closeBench();return;}
      if(keys.pressed('enter','space','pad:a')){void this.applyEdit();return;}
      const seasons=data.seasons, seasonIndex=seasons.findIndex(s=>s.id===card.season);
      const backward=keys.pressed('q','pageup','pad:lb'), forward=keys.pressed('e','pagedown','pad:rb');
      if(backward||forward) {
        const nextSeason=seasons[(seasonIndex+(backward?-1:1)+seasons.length)%seasons.length].id;
        const target=data.cards.find(c=>c.season===nextSeason&&c.rank===card.rank);
        if(target)this.chooseCard(target.id);return;
      }
      let offset=0;
      if(keys.pressed('left','arrowleft','pad:left'))offset=-1;
      else if(keys.pressed('right','arrowright','pad:right'))offset=1;
      else if(keys.pressed('up','arrowup','pad:up'))offset=-4;
      else if(keys.pressed('down','arrowdown','pad:down'))offset=4;
      if(offset) {
        const target=data.cards.find(c=>c.season===card.season&&c.rank===card.rank+offset);
        if(target)this.chooseCard(target.id);
      }
      return;
    }
    if(this.choosing){
      for(let i=0;i<state.sealOrder.length;i++)if(keys.pressed(String(i+1))){this.cursor=i;this.draw();return;}
      const prev=keys.pressed('up','arrowup','pad:up'),next=keys.pressed('down','arrowdown','pad:down');
      if(prev||next){this.cursor=Math.max(0,Math.min(state.sealOrder.length-1,this.cursor+(prev?-1:1)));this.draw();}
      else if(keys.pressed('enter','space','pad:a'))this.choose(this.cursor);
      else if(keys.pressed('backspace','pad:b')){this.choosing=false;this.draw();}
      return;
    }
    if(this.trial){
      if(keys.pressed('enter','t','pad:b')){this.trial=false;this.draw();}
      else if(keys.pressed('left','right','pad:left','pad:right')&&quoteSeal(this.selected,this.replacement).ok){this.trialOffer=!this.trialOffer;this.draw();}
      return;
    }
    if(this.ledger){if(keys.pressed('enter','l','pad:b')){this.ledger=false;this.draw();}return;}
    if(!this.paid){if(keys.pressed('enter'))this.leave();return;}
    if(keys.pressed('l')){this.ledger=true;this.draw();return;}
    if(keys.pressed('g')){this.openFolio();return;}
    if(keys.pressed('t')){this.openTrial();return;}
    if(keys.pressed('r')){this.openChoices();return;}
    if(keys.pressed('n','pad:b')){this.leave();return;}
    for(let i=0;i<stocks.length;i++){if(keys.pressed(String(i+1))){this.select(stocks[i]);return;}}
    if(keys.pressed('up','arrowup','pad:up')){this.marked=-1;this.draw();return;}
    if(keys.pressed('down','arrowdown','pad:down')){if(state.sealOrder.length){this.marked=0;this.draw();}return;}
    const left=keys.pressed('left','arrowleft','pad:left'), right=keys.pressed('right','arrowright','pad:right');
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
  plate(game,arrival,225,396,406,128,pine,.98,brass);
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
