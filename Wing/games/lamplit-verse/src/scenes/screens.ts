import { inkBranch, slipSpray } from './ink-branch.ts';
import { frontRowY, readingQuestion } from './shell-layout.ts';
import { sealArt, viewArt } from './art-slots.ts';
import type { PlayButton, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { seatContext } from '../host.ts';
import { inscribedPages } from '../inscriptions.ts';
import { evaluateVerse } from '../verse.ts';
import { isRestorable } from '../rules.ts';
import { onePlaceEarlier, recordedImpressions } from '../impressions.ts';
import { navigate, recover, resume, returnToRun, startRun, visitShop } from '../session.ts';
import { state } from '../state.ts';
import { music, sfx } from '../sound.ts';
import { cardName, cardOf, gold, localized, pale, paragraph, plate, slip, words } from './desk-art.ts';

import { fitLine, folioStrip, page, poem } from './chapter-paper.ts';
import { journalActions, registerJournal } from './journal.ts';
import { text } from '../words.ts';
export { journalActions };
import { setupShop, updateShop } from './print-shop.ts';

function rule(game: PlayGame, layer: Sprite, x: number, y: number, width: number): void {
  game.sprite(g => { g.lineStyle(1, gold, .68).moveTo(x, y).lineTo(x + width, y); }, layer);
}

function button(wing: WingContext, game: PlayGame, id: string, y: number, tap: () => void,
    role: 'primary'|'secondary'|'text' = 'primary') {
  return wing.ui.button(text(wing,id), { x: 225, y, width: role === 'primary' ? 310 : 210, role },
    () => { sfx(game, 'ui'); tap(); });
}

/** A carved signature in the margin. It is part of the paper, outside the tap order. */
function craneSeal(game: PlayGame, page: Sprite, english: boolean) {
  const clay=0xa72e20, rice=0xffeac4;
  const seal=game.sprite(g=>{
    g.beginFill(0x25121a,.4).drawRoundRect(-21,-20,46,47,5,5).endFill();
    g.beginFill(clay).drawRoundRect(-23,-23,46,46,5,5).endFill();
    g.lineStyle(1.4,rice,.92).drawRoundRect(-19.6,-19.6,39.2,39.2,5,5);
    g.lineStyle(1.8,rice).moveTo(-17,-9).lineTo(-9,-13)
      .curveTo(2,-16,-3,-8).curveTo(-15,4,8,1)
      .moveTo(-10,-3).curveTo(-12,8,0,8).lineTo(-3,14)
      .moveTo(-11,14).lineTo(1,14)
      .moveTo(-3,3).curveTo(7,-6,13,9)
      .moveTo(5,-13).lineTo(15,-13).lineTo(10,-5);
    g.lineStyle().beginFill(rice).drawCircle(13,10,1.7).endFill();
    for(const [u,v] of [[-16,6],[17,1],[-1,-17],[18,-9],[-18,10]])g.beginFill(clay).drawRect(u,v,2,2).endFill();
  },page);
  seal.rotation=-4;
  seal.x=400;seal.y=53;
  fitLine(game,page,english?'Egret Engine 7':'白鹭引擎 7',397,96,94,15,0xfbe0aa,'center',true);
}

/** The title keeps Wing's controls, actions and focus rings. Only the painted face changes. */
function lacquer(node: Sprite, width: number, main: boolean) {
  const g=node.graphics, x=width/2, h=main?33:26;
  g.clear();
  g.beginLinearGradientFill(0,-h,0,h,main?[
    {offset:0,color:0xe86e3f},{offset:.15,color:0xc54424},{offset:1,color:0x822219}
  ]:[
    {offset:0,color:0x194345},{offset:1,color:0x0a2c31}
  ]).moveTo(-x+10,-h).lineTo(x-10,-h).lineTo(x,-h+10).lineTo(x,h-10)
    .lineTo(x-10,h).lineTo(-x+10,h).lineTo(-x,h-10).lineTo(-x,-h+10).lineTo(-x+10,-h).endFill();
  if(main)for(let i=0;i<22;i++){
    const start=-x+11+(i*137)%148;
    g.beginFill(i%3?0x7c1609:0xfde89d,.11)
      .drawEllipse(start,-29+(i*31)%56,33+(i*19)%101,1.3).endFill();
  }
  g.lineStyle(1.2,main?0xffde8e:0x92b5a9,main?.9:.52);
  for(const s of [-1,1]) {
    g.moveTo(s*x,0).lineTo(s*(x-5),0);
    for(const t of [-1,1]){
      g.moveTo(0,t*(h-4)).lineTo(s*(x-13),t*(h-4))
        .lineTo(s*(x-5),t*(h-12)).lineTo(s*(x-5),0);
      if(main)g.moveTo(s*(x-10),t*(h-5)).lineTo(s*(x-10),t*(h-15))
        .lineTo(s*(x-20),t*(h-15)).lineTo(s*(x-20),t*(h-10));
    }
    if(main)g.moveTo(s*138,0).lineTo(s*129,-5).lineTo(s*120,0).lineTo(s*129,5).lineTo(s*138,0);
  }
}

let turnPage: (dt:number)=>void = ()=>{};
function title(game: PlayGame, wing: WingContext): void {
  const leaf = page(game, wing, 'front-desk');
  // A save from another edition of the tables (a clone that changed its seats or slips) is read only once it
  // holds together; otherwise the title says so and offers a new scroll.
  const stored = wing.progress.has('auto');
  const loaded = stored ? wing.progress.load('auto') : null;
  const scroll = isRestorable(loaded) ? loaded : null;
  const unreadable = stored && !scroll;
  const unfinished = !!scroll && scroll.phase !== 'end';
  music(game, 'front');
  // Keep the moon, the crane and the first choice visible at once.
  game.sprite(g => {
    g.beginLinearGradientFill(0,0,0,211,[
      {offset:0,color:0x07192a,alpha:.85},{offset:.58,color:0x11293a,alpha:.65},
      {offset:1,color:0x163541,alpha:0}
    ]).drawRect(0,0,450,211).endFill();
    g.beginLinearGradientFill(0,356,0,800,[
      {offset:0,color:0x041f2a,alpha:0},{offset:.29,color:0x032929,alpha:.90},
      {offset:1,color:0x031e22,alpha:.97}
    ]).drawRect(0,356,450,444).endFill();
  },leaf);
  craneSeal(game,leaf,wing.language!=='zh');
  const quiet=()=>game.reducedMotion||wing.settings.values.calm;
  const proofs: {x:number, y:number, face:Sprite, spray:ReturnType<typeof slipSpray>, slipName:string}[]=[];
  let inscription:ReturnType<typeof words>|undefined, brushing='';
  const petals = Array.from({length:16},(_,i)=>
    game.sprite(g=>{
      const r = i%4===0 ? 4.4 : 2.6;
      g.beginFill(i%3 ? 0xffddba : 0xe67b58,.91).drawEllipse(-r,-r*.5,2*r,r).endFill();
      g.beginFill(0xfff1cb,.8).drawCircle(r*.6,0,.7).endFill();
    },leaf));
  let breeze=0;
  turnPage = dt => {
    const calm=quiet();
    if(!calm)breeze+=dt;
    let reading='';
    for(const proof of proofs) {
      const held=game.pointer.down && Math.abs(game.pointer.x-proof.x)<49 &&
        Math.abs(game.pointer.y-proof.y)<50;
      if(held)reading=proof.slipName;
      proof.spray(dt,held,calm);
      proof.face.scaleX=proof.face.scaleY=held&&!calm?1.07:1;
    }
    if(inscription && reading!==brushing) {
      brushing=reading;
      const label=reading||text(wing,'front_tip');
      inscription.text=label;
      inscription.color=reading?gold:pale;
      inscription.scaleX=1;
      inscription.scaleX=Math.min(1,379/Math.max(1,inscription.width));
    }
    petals.forEach((p,i)=>{
      p.visible=!calm;
      if(calm)return;
      const u=(i*.618+breeze*(.065+.018*(i%3)))%1;
      p.x=14+(i*153)%407+Math.sin(u*5+i*3)*37-u*23;
      p.y=86+u*383;
      p.alpha=Math.sin(u*Math.PI);
      p.rotation=u*300+i*39;
      p.scaleY=.25+.75*Math.abs(Math.sin(u*7+i));
    });
  };
  rule(game, leaf, 32, 38, 33);
  fitLine(game,leaf,unfinished?seatName(wing,scroll.encounterIndex):wing.text('firstSeat',{place:localized(data.stages.find(row=>row.id===data.encounters[0].stageId)!,wing)}),78,38,252,16,gold);
  fitLine(game, leaf, wing.text('title'), 28, 91,wing.language==='zh'?312:291,wing.language === 'zh' ? 69 : 46, pale, 'left', true);
  fitLine(game,leaf,wing.text('subtitle'),34,148,365,19,0xf9d49a,'left',true);
  if(!unfinished){
    game.sprite(g=>g.beginLinearGradientFill(0,0,431,0,[
      {offset:0,color:0x0a2430,alpha:.18},{offset:.08,color:0x0a2430,alpha:.9},
      {offset:.8,color:0x0a2430,alpha:.78},{offset:1,color:0x0a2430,alpha:0}
    ]).drawRect(0,168,450,32).endFill(),leaf);
    fitLine(game,leaf,text(wing,'front_goal',{limit:data.runRules[0].maxSelected,seats:data.encounters.length}),34,185,377,17,pale);
  }
  const rail=unfinished?419:449;
  if (unfinished) plate(game,leaf,225,501,410,212,0x071f23,.8,undefined,3);
  if (!unfinished && !scroll && wing.language==='zh') {
    rule(game,leaf,58,rail,91);
    rule(game,leaf,301,rail,91);
    game.sprite(g=>{
      for(const x of [154,296]){
        g.beginFill(gold).moveTo(x,rail-4).lineTo(x+4,rail).lineTo(x,rail+4)
          .lineTo(x-4,rail).lineTo(x,rail-4).endFill();
      }
    },leaf);
  }
  const invitation=unfinished?text(wing,'front_saved'):scroll?text(wing,'front_previous',{n:scroll.clearedEncounters}):wing.text('pickVerse');
  fitLine(game,leaf,invitation,225,unfinished?419:451,378,22,gold,'center',true);
  const fresh = async (id?: string) => {
    if (unfinished && !await game.confirm(wing.text('replaceRun'), { yes: wing.text('newRun'), no: wing.text('cancel') })) return;
    sfx(game, 'open');
    startRun(game, wing, id);
  };
  const cards=unfinished && scroll.hand.length?scroll.hand.slice(0,3):data.runRules[0].openingCards;
  cards.forEach((id, i) => {
    const backing = plate(game,leaf,112+i*113,(unfinished?500:538)+(i===1?-6:0),
      95,99,0x030e10,.7,0xab7745);
    backing.rotation=(i-1)*6;
    const light=game.sprite(p=>p.beginRadialGradientFill(0,0,85,[
      {offset:0,color:0xffe87b,alpha:.93},
      {offset:.55,color:0xffbc62,alpha:.72},
      {offset:1,color:0xffba49,alpha:0}
    ]).drawRect(-85,-85,170,170).endFill(),leaf);
    // The spray follows the slip's season even after a creator edits the opening hand.
    const season=cardOf(id).season;
    const spray=slipSpray(game,light,season);
    light.x=backing.x;light.y=backing.y-5;light.visible=false;
    const card = slip(game, wing, leaf, id, false);
    card.x = 112 + i * 113;
    card.y = (unfinished?495:533) + (i === 1 ? -6 : 0);
    card.rotation = (i - 1) * 6;
    game.onTap(card, () => { if (unfinished) resume(game,wing); else void fresh(id); },
      { name: (unfinished?wing.text('resumeSeat')+' · ':'')+cardName(wing,id) });
    proofs.push({x:card.x,y:card.y,face:card,spray,slipName:unfinished||unreadable?'':cardName(wing,id)});
    const rest = card.y;
    if (!quiet()) {
      card.y += 14; card.alpha = .45;
      game.tween(card).to({ y: rest, alpha: 1 }, .26 + i * .07, 'quadOut');
    }
  });
  inscription=fitLine(game,leaf,unfinished?wing.text('seatProgress',{n:scroll.clearedEncounters,max:data.encounters.length}):
    text(wing,unreadable?'unreadable':'front_tip'),225,unfinished?568:605,378,17,pale,'center');
  // Wing attaches the semantic tree after the first setup. Register the title actions on its first frame.
  game.after(0,()=>{
    if(leaf.isDisposed)return;
    // Use Wing’s translated footer labels and settings/credits screens. An unfinished scroll
    // already has its own Continue below the cards; a finished scroll can still be revisited.
    const footer:PlayButton[]=[];
    for(let i=0;i<game.ui.numChildren;i++){
      const node=game.ui.getChildAt(i);
      if(node.y===frontRowY && 'label' in node)footer.push(node as PlayButton);
    }
    footer.sort((a,b)=>a.x-b.x);
    footer.forEach((node,i)=>{
      const label=node.label.text;
      const fromEnd=footer.length-i;
      game.remove(node);
      // Wing's Continue offers any save; an unreadable one has nothing to continue.
      if(fromEnd===3 && (unfinished || unreadable))return;
      const three=footer.length===3 && !unfinished && !unreadable;
      const x=three?82+143*i:fromEnd===2?120:330;
      const control=wing.ui.button(label,{layer:leaf,x,y:frontRowY,width:three?131:179,role:'secondary',size:18},
        ()=>{if(fromEnd===1)wing.credits();else if(fromEnd===2)wing.settings.open();else resume(game,wing);});
      lacquer(control.sprite,three?131:179,false);
    });
    const enter=button(wing,game,unfinished?'resumeSeat':scroll?'retry':'start',unfinished?623:664,() => { if(unfinished) resume(game,wing); else void fresh(); });
    lacquer(enter.sprite,310,true);
    if(unfinished) button(wing,game,'newRun',698,() => { void fresh(); },'text');
  });
}

function sealMarks(game: PlayGame, wing: WingContext, leaf: Sprite, at: number): void {
  state.sealOrder.forEach((id,i) => {
    const seal = data.seals.find(row=>row.id===id)!;
    const n=state.sealOrder.length, gap=Math.min(119,365/n), x=225+(i-(n-1)/2)*gap;
    sealArt(wing, seal.slot, {x,y:at-2,width:35,height:35,layer:leaf,role:'seal',fallbackDraw:()=>{}});
    const name=localized(seal,wing), split=name.lastIndexOf(' ');
    const stacked=wing.language==='en' && n>=4 && split>0;
    const lines=stacked?[name.slice(0,split),name.slice(split+1)]:[name];
    lines.forEach((label,j)=>fitLine(game,leaf,label,x,at+(stacked?18:23)+j*14,gap-3,
      wing.language==='zh'?16:14,pale,'center'));
  });
}

function seatName(wing: WingContext, index: number): string {
  const seat=data.encounters[index], stage=data.stages.find(s=>s.id===seat.stageId)!;
  return localized(stage,wing)+'  ·  '+wing.text('desk_seat_'+seat.seat);
}

function seatView(index: number): string {
  return data.stages.find(s=>s.id===data.encounters[index]?.stageId)?.view ?? data.stages[0].view;
}

function pending(game:PlayGame,wing:WingContext,leaf:Sprite): void {
  const index=state.encounterIndex;
  words(game,leaf,seatName(wing,index),32,66,18,gold);
  words(game,leaf,wing.text('pendingReceipt'),32,123,40,pale,'left',true);
  plate(game,leaf,225,450,405,128,0x162927,.96,0xab895b);
  words(game,leaf,wing.text('pendingMessage',{t:data.encounters[index].target}),225,450,19,pale,'center');
  button(wing,game,state.hostSample?'resumeSeat':'start',705,()=>returnToRun(game,wing));
}

function receipt(game: PlayGame, wing: WingContext): void {
  recover(wing);
  const entry=state.receipts.at(-1);
  const index=entry?data.encounters.findIndex(e=>e.id===entry.encounterId):state.encounterIndex;
  const leaf=page(game,wing,seatView(index));
  if(!entry){pending(game,wing,leaf);return;}
  music(game,'win');
  const returning=journalActions.returned();
  if (!returning) sfx(game,'fee');
  plate(game,leaf,225,78,450,156,0x112323,.76,undefined,0);
  fitLine(game,leaf,seatName(wing,index),30,62,365,17,gold);
  words(game,leaf,wing.text('accepted'),30,114,44,pale,'left',true);
  poem(game,wing,leaf,327,entry.verseId);
  const imprint=inkBranch(game,leaf,41,388,.74);
  imprint.set(entry.bill.cardIds.map(cardOf));
  imprint.tick(0,true);
  imprint.root.alpha=.8;
  plate(game,leaf,225,526,398,213,0x172c29,.96,0x917951);
  const line=entry.bill,form=data.patterns.find(p=>p.id===line.patternId)!;
  words(game,leaf,localized(form,wing),225,443,23,pale,'center',true);
  words(game,leaf,line.base+' × '+line.multiplier+' = '+line.total,225,487,33,gold,'center');
  const cap=line.preSealBaseCap;
  if(cap && cap.beforeBase>cap.base)fitLine(game,leaf,text(wing,'desk_cap',{a:cap.beforeBase,b:cap.base}),
    225,518,365,16,pale,'center');
  const frozen=line.steps.find(step=>step.frozen);
  if(frozen) {
    const stone=data.seals.find(seal=>seal.id===frozen.sealId)!;
    fitLine(game,leaf,localized(stone,wing)+' · '+text(wing,'desk_frozen'),225,518,365,16,pale,'center');
  }
  rule(game,leaf,57,537,336);
  words(game,leaf,wing.text('desk_score')+' '+ entry.score+'   /   '+wing.text('target')+' '+entry.target,225,573,20,pale,'center');
  const base=data.encounters[index].fee;
  const voucher=wing.slot2d('fee-note',{x:67,y:611,width:65,height:44,layer:leaf,role:'receipt',
    label:wing.text('payment',{base,extra:entry.reward-base,n:state.feeBalance}),fallbackDraw:()=>{}});
  if(!returning && !game.reducedMotion){
    voucher.x=52;voucher.rotation=-9;voucher.alpha=.2;
    game.tween(voucher).to({x:67,rotation:0,alpha:1},.32,'quadOut');
  }
  const payment=wing.text('payment',{base,extra:entry.reward-base,n:state.feeBalance}).split('·');
  payment.forEach((part,i)=>fitLine(game,leaf,part.trim(),249,594+i*21,296,17,gold,'center'));
  button(wing,game,'journal_open',672,()=>journalActions.open(wing),'secondary');
  button(wing,game,state.phase==='result'?'enterShop':'resumeSeat',741,()=>receiptNext(game,wing));
}
function receiptNext(game:PlayGame,wing:WingContext):void {
  if(state.phase==='result') visitShop(wing); else returnToRun(game,wing);
}

/** Eight real chapter paintings unfold in filing order. Each leaf opens its own
 * ledger, so the player can trace the bound book back to its 24 paid verses. */
function boundLeaves(game:PlayGame,wing:WingContext,leaf:Sprite,arrive:boolean):void {
  const chapters=inscribedPages(state);
  chapters.forEach((chapter,i)=>{
    const x=78+(i%4)*98, y=200+Math.floor(i/4)*71;
    const fold=plate(game,leaf,x,y,94,64,i%2?0xcbb990:0xf5dfaf,1,0xb69048,1);
    // These eight straight paper edges use rectangular clips; the ink transition owns the image mask.
    const window=game.sprite(undefined,fold);
    window.clipRect={x:-43,y:-28,width:86,height:56};
    // Each leaf frames its place's window: the band of the painting where the stop's window light falls,
    // so views with the scenery at the top, like the night ferry, do not show only their dark desk.
    const focus=(chapter.stage.windowLight?.y ?? 280)/800;
    const middle=Math.max(-49,Math.min(49,77.5-focus*155));
    viewArt(wing, chapter.stage.view, {x:0,y:middle,width:87,height:155,layer:window,role:'chapter',
      label:localized(chapter.stage,wing),fallbackDraw:()=>{}});
    plate(game,fold,-27,-14,24,22,0x1a2926,.96,0xb69a6a,1);
    words(game,fold,String(i+1),-27,-14,16,gold,'center',true);
    const label=text(wing,'front_peek',{n:i+1,place:localized(chapter.stage,wing)});
    // The portrait extends beyond its paper window. Only the visible fold is a control.
    const tab=game.sprite(g=>g.beginFill(0xffffff,.001).drawRect(-47,-32,94,64).endFill(),fold);
    game.onTap(tab,()=>journalActions.open(wing,i),{name:label});
    if(arrive && !game.reducedMotion){
      fold.scaleX=.75;fold.alpha=.55;
      game.tween(fold).to({scaleX:1,alpha:1},.16+.035*i,'quadOut');
    }
  });
  fitLine(game,leaf,text(wing,'front_browse'),225,324,376,17,pale,'center');
  const last=chapters.at(-1);
  if(last)poem(game,wing,leaf,406,last.verse.id,125);
}

/** Replay only a genuine late additive impression at the instant of this last
 * hand. The final play had one use left before submission. */
function finalMargin(wing:WingContext):string {
  const bill=state.lastBill, sample=state.hostSample;
  if(!bill || !sample)return '';
  const context=seatContext(data.encounters[state.encounterIndex],sample.clueSeason,1,
    state.discardsLeft,state.cardEdits,state.bookLevels);
  if(context.edict?.operation==='freezeRightSeal'){
    const frozen=bill.steps.find(step=>step.frozen && data.seals.some(s=>s.id===step.sealId && s.operation==='multiplyMultiplier'));
    const stone=data.seals.find(s=>s.id===frozen?.sealId);
    const total=stone && onePlaceEarlier(bill,stone.id,context);
    if(total!==undefined)return text(wing,'front_tide_move',{seal:localized(stone!,wing),before:bill.total,after:total});
  }
  const seals=bill.steps.filter(step=>step.kind==='seal');
  for(const [i,step] of seals.entries()){
    const double=data.seals.find(s=>s.id===step.sealId);
    if(!step.triggered || double?.operation!=='multiplyMultiplier')continue;
    for(let j=i+1;j<seals.length;j++){
      const add=data.seals.find(s=>s.id===seals[j].sealId);
      if(!seals[j].triggered || add?.operation!=='addMultiplier')continue;
      const order=seals.map(s=>s.sealId!);
      order.splice(j,1);order.splice(i,0,add.id);
      const alternative=evaluateVerse(bill.cardIds,order,context);
      if(alternative && alternative.total>bill.total)return text(wing,'front_order',{
        add:localized(add,wing),double:localized(double,wing),n:alternative.total-bill.total});
    }
  }
  const form=data.patterns.find(p=>p.id===bill.patternId)!;
  let name=localized(form,wing),n=bill.initialBase*bill.initialMultiplier;
  for(const step of bill.steps){
    const gain=step.subtotal-step.beforeBase*step.beforeMultiplier;
    if(gain<=n)continue;
    const source=step.sealId?data.seals.find(s=>s.id===step.sealId):data.cards.find(c=>c.id===step.cardId);
    if(source){name=localized(source,wing);n=gain;}
  }
  return text(wing,'front_largest',{name,n});
}

async function end(game: PlayGame,wing: WingContext): Promise<void> {
  recover(wing);
  const won=state.outcome==='won';
  const leaf=page(game,wing,seatView(state.encounterIndex));
  if(state.outcome==='playing'){pending(game,wing,leaf);return;}
  plate(game,leaf,225,78,450,156,0x112323,.76,undefined,0);
  words(game,leaf,wing.text('seatProgress',{n:state.clearedEncounters,max:data.encounters.length}),32,64,17,gold);
  fitLine(game,leaf,wing.text(won?'endWin':'endLoss'),32,120,385,44,pale,'left',true);
  if (won) {
    const scope=game.scope.signal;
    const art=new Set([...inscribedPages(state).map(chapter=>chapter.stage.view),
      ...state.sealOrder.map(id=>data.seals.find(row=>row.id===id)!.slot),'folio']);
    await Promise.allSettled([...art].map(id=>wing.asset(id)).filter((url):url is string=>!!url)
      .map(url=>game.browser.loadTexture(url)));
    if(scope.aborted)return;
  }
  music(game,won?'win':'loss');
  const arrive=!journalActions.returned();
  if(arrive){sfx(game,won?'win':'loss');if(!game.reducedMotion)game.flash(won?0xaa7438:0x49342b,.10);}
  if(won){
    plate(game,leaf,225,247,408,181,0x192b26,.93,0x93784f);
    boundLeaves(game,wing,leaf,arrive);
  } else {
    folioStrip(game,wing,leaf,225,202,391,68);
    const wordsWritten=state.lastBill?.cardIds.map(id=>localized(data.cards.find(c=>c.id===id)!,wing));
    if(wordsWritten)fitLine(game,leaf,wordsWritten.join(wing.language==='zh'?'　':' · '),59,202,219,23,0x3a342b,'left',true);
    const blot=wing.slot2d('fx-ink',{x:327,y:206,width:86,height:26,layer:leaf,role:'ink',fallbackDraw:()=>{}});
    blot.alpha=.88;
    wing.slot2d('fx-ink',{x:378,y:202,width:10,height:5,layer:leaf,role:'ink',fallbackDraw:()=>{}});
    if(arrive && !game.reducedMotion){blot.scaleX=.55;game.tween(blot).to({scaleX:1},.35,'quadOut');}
    plate(game,leaf,225,314,397,141,0x192925,.96,0x8a7451);
    fitLine(game,leaf,seatName(wing,state.encounterIndex),225,260,362,16,gold,'center');
    fitLine(game,leaf,wing.text('shortfall',{n:state.target-state.score}),225,291,357,30,pale,'center',true);
    fitLine(game,leaf,wing.text('desk_score')+' '+state.score+'   /   '+wing.text('target')+' '+state.target,225,322,365,18,gold,'center');
    paragraph(game,leaf,finalMargin(wing),44,348,362,16,pale,wing.language,19);
  }
  plate(game,leaf,225,won?551:508,396,won?146:231,0x162724,.96,0x94764a);
  const bill=state.lastBill;
  const formula=bill?text(wing,'front_ledger',{base:bill.base,multiplier:bill.multiplier,n:bill.total}):wing.text('lastHand',{n:state.lastHandScore});
  fitLine(game,leaf,formula,225,won?499:410,370,21,pale,'center',true);
  if(won){
    fitLine(game,leaf,text(wing,'mkt_case'),225,525,365,16,gold,'center');
    sealMarks(game,wing,leaf,554);
  } else if(bill) {
    recordedImpressions(bill).forEach((mark,i)=>{
      const y=443+33*i, seal=data.seals.find(row=>row.id===mark.id)!;
      sealArt(wing, seal.slot, {x:56,y,width:28,height:28,layer:leaf,role:'seal',fallbackDraw:()=>{}});
      fitLine(game,leaf,localized(seal,wing),78,y,159,17,pale);
      fitLine(game,leaf,text(wing,'front_'+mark.status),263,y,92,16,mark.status==='frozen'?0xffb39a:gold,'center');
      fitLine(game,leaf,(mark.gain>=0?'+':'')+mark.gain,396,y,75,17,pale,'right',true);
    });
  }
  fitLine(game,leaf,wing.text('best',{n:state.record.best}),225,609,370,18,gold,'center');
  if(state.receipts.length) wing.ui.button(text(wing,'journal_open'),{x:333,y:659,width:185,role:'secondary'},()=>journalActions.open(wing));
  button(wing,game,'retry',742,()=>startRun(game,wing));
  // Keep navigation on its own row, clear of the lit action's outer glow.
  plate(game,leaf,114,659,180,56,0x172b2b,.95);
  wing.ui.button(text(wing,'toFront'),{x:114,y:659,width:180,role:'text'},()=>navigate(wing,'title'));
}

export function registerScreens(wing: WingContext): void {
  registerJournal(wing);
  const focusedControl=()=>document.activeElement?.closest('button,[role="button"]');
  wing.scenes.register('title',{pause:false,front:{resume,y:frontRowY},label:wing.text('title'),setup:title,
    update(dt,game,w){turnPage(dt); if(!readingQuestion() && !focusedControl() && game.keys.pressed('enter','space')) {
      const saved=w.progress.has('auto')?w.progress.load('auto'):null;
      if(isRestorable(saved) && saved.phase!=='end') resume(game,w);else startRun(game,w);
    }}});
  wing.scenes.register('result',{label:wing.text('accepted'),setup:receipt,
    update(_dt,game,w){if(game.keys.pressed('j'))journalActions.open(w);else if(!focusedControl() && game.keys.pressed('enter'))receiptNext(game,w);}});
  wing.scenes.register('shop',{label:wing.text('shop'),setup:setupShop,update:updateShop});
  wing.scenes.register('end',{pause:false,label:wing.text('bind'),setup:end,
    update(_dt,game,w){if(game.keys.pressed('j'))journalActions.open(w);else if(!focusedControl() && game.keys.pressed('enter')){
      if(state.outcome==='playing')returnToRun(game,w);else startRun(game,w);
    }}});
}
