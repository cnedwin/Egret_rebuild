import { inkBranch, slipSpray } from './ink-branch.ts';
import { frontRowY, readingQuestion } from './shell-layout.ts';
import { sealArt, viewArt } from './art-slots.ts';
import type { PlayButton, PlayGame, Sprite, TextRun } from '@egret/2d';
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

import { standNow } from './arrange.ts';
import { dusk, fitLine, folioStrip, page, poem } from './chapter-paper.ts';
import { inkNumbers, lamplit, sumInks } from './ink-words.ts';
import { lacquered } from './lacquer.ts';
import { lampGlow, lampLight } from './lamp-light.ts';
import { inkedLine, paperUi } from './paper-ui.ts';
import { journalActions, registerJournal } from './journal.ts';
import { text } from '../words.ts';
export { journalActions };
import { setupShop, updateShop } from './print-shop.ts';

function rule(game: PlayGame, layer: Sprite, x: number, y: number, width: number): void {
  game.sprite(g => { g.lineStyle(1, gold, .68).moveTo(x, y).lineTo(x + width, y); }, layer);
}

function button(wing: WingContext, game: PlayGame, layer: Sprite, id: string, y: number, tap: () => void,
    role: 'primary'|'secondary' = 'primary', x = 225, width = role === 'primary' ? 310 : 210) {
  return lacquered(wing,text(wing,id),{ x, y, width, role, layer },
    () => { sfx(game, 'ui'); tap(); });
}
/** A number that stands out of the words around it. */
const figure = (value: number|string, color: number, size: number): TextRun => ({ text: String(value), color, size, bold: true });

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

let turnPage: (dt:number)=>void = ()=>{};
function title(game: PlayGame, wing: WingContext): void {
  const leaf = page(game, wing, 'front-desk'), head = leaf.row(0), foot = leaf.row(1);
  // A tall phone shows more of the river, and the three slips larger.
  const open = Math.min(1, standNow().spare / 174);
  // A save from another edition of the tables (a clone that changed its seats or slips) is read only once it
  // holds together; otherwise the title says so and offers a new scroll.
  const stored = wing.progress.has('auto');
  const loaded = stored ? wing.progress.load('auto') : null;
  const scroll = isRestorable(loaded) ? loaded : null;
  const unreadable = stored && !scroll;
  const unfinished = !!scroll && scroll.phase !== 'end';
  // A scroll to go on with adds a row of its own: all above it move up, so that the main button glows clear of it.
  const lift = unfinished ? 8 + 8*open : 0;
  music(game, 'front');
  // Keep the moon, the crane and the first choice visible at once.
  game.sprite(g => {
    g.beginLinearGradientFill(0,0,0,211,[
      {offset:0,color:0x07192a,alpha:.85},{offset:.58,color:0x11293a,alpha:.65},
      {offset:1,color:0x163541,alpha:0}
    ]).drawRect(0,-400,450,611).endFill();
  },head);
  game.sprite(g => {
    g.beginLinearGradientFill(0,356,0,800,[
      {offset:0,color:0x041f2a,alpha:0},{offset:.29,color:0x032929,alpha:.90},
      {offset:1,color:0x031e22,alpha:.97}
    ]).drawRect(0,356,450,844).endFill();
  },foot);
  craneSeal(game,head,wing.language!=='zh');
  const quiet=()=>game.reducedMotion||wing.settings.values.calm;
  const proofs: {x:number, y:number, face:Sprite, spray:ReturnType<typeof slipSpray>, slipName:string}[]=[];
  let inscription:ReturnType<typeof words>|undefined, brushing='';
  const air = leaf.row(.5);
  // The lamp on the desk breathes over the slips.
  const lamp = lampLight(game,foot,0xffa94a,190,.5);
  lamp.x = 225; lamp.y = (unfinished ? 500 : 530)-lift; lamp.scaleX = 1.15; lamp.scaleY = .62;
  const petals = Array.from({length:16},(_,i)=>
    game.sprite(g=>{
      const r = i%4===0 ? 4.4 : 2.6;
      g.beginFill(i%3 ? 0xffddba : 0xe67b58,.91).drawEllipse(-r,-r*.5,2*r,r).endFill();
      g.beginFill(0xfff1cb,.8).drawCircle(r*.6,0,.7).endFill();
    },air));
  let breeze=0;
  turnPage = dt => {
    const calm=quiet();
    if(!calm)breeze+=dt;
    lamp.alpha=calm ? .8 : .8+.13*Math.sin(breeze*2.1)+.05*Math.sin(breeze*5.3);
    let reading='';
    for(const proof of proofs) {
      const held=game.pointer.down && Math.abs(game.pointer.x-proof.x)<49*larger &&
        Math.abs(game.pointer.y-foot.y-proof.y)<50*larger;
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
      p.y=86-40*open+u*(383+80*open);
      p.alpha=Math.sin(u*Math.PI);
      p.rotation=u*300+i*39;
      p.scaleY=.25+.75*Math.abs(Math.sin(u*7+i));
    });
  };
  rule(game, head, 32, 38, 33);
  fitLine(game,head,unfinished?seatName(wing,scroll.encounterIndex):wing.text('firstSeat',{place:localized(data.stages.find(row=>row.id===data.encounters[0].stageId)!,wing)}),78,38,252,16,gold);
  fitLine(game, head, wing.text('title'), 28, 91,wing.language==='zh'?312:291,wing.language === 'zh' ? 69 : 46, pale, 'left', true);
  fitLine(game,head,wing.text('subtitle'),34,148,365,19,0xf9d49a,'left',true);
  if(!unfinished){
    game.sprite(g=>g.beginLinearGradientFill(0,0,431,0,[
      {offset:0,color:0x0a2430,alpha:.18},{offset:.08,color:0x0a2430,alpha:.9},
      {offset:.8,color:0x0a2430,alpha:.78},{offset:1,color:0x0a2430,alpha:0}
    ]).drawRect(0,168,450,32).endFill(),head);
    fitLine(game,head,text(wing,'front_goal',{limit:data.runRules[0].maxSelected,seats:data.encounters.length}),34,185,377,17,pale);
  }
  const larger=1+.17*open, rail=(unfinished?419:449)-15*open-lift;
  if (unfinished) plate(game,foot,225,501-8*open-lift,410,212+26*open,0x071f23,.8,undefined,8);
  if (!unfinished && !scroll && wing.language==='zh') {
    rule(game,foot,58,rail,91);
    rule(game,foot,301,rail,91);
    game.sprite(g=>{
      for(const x of [154,296]){
        g.beginFill(gold).moveTo(x,rail-4).lineTo(x+4,rail).lineTo(x,rail+4)
          .lineTo(x-4,rail).lineTo(x,rail-4).endFill();
      }
    },foot);
  }
  const invitation=unfinished?text(wing,'front_saved'):scroll?text(wing,'front_previous',{n:scroll.clearedEncounters}):wing.text('pickVerse');
  fitLine(game,foot,invitation,225,rail+(unfinished?0:2),378,22+Math.round(2*open),gold,'center',true);
  const fresh = async (id?: string) => {
    if (unfinished && !await game.confirm(wing.text('replaceRun'), { yes: wing.text('newRun'), no: wing.text('cancel') })) return;
    sfx(game, 'open');
    startRun(game, wing, id);
  };
  const cards=unfinished && scroll.hand.length?scroll.hand.slice(0,3):data.runRules[0].openingCards;
  cards.forEach((id, i) => {
    const x=225+(i-1)*113*larger, y=(unfinished?495:533)+(i===1?-6:0)-5*open-lift;
    const backing = plate(game,foot,x,y+5,95*larger,99*larger,0x030e10,.7,0xab7745);
    backing.rotation=(i-1)*6;
    const light=game.sprite(p=>lampGlow(p,0,0,92*larger,0xffc466),foot);
    // The spray follows the slip's season even after a creator edits the opening hand.
    const season=cardOf(id).season;
    const spray=slipSpray(game,light,season);
    light.x=x;light.y=y;light.visible=false;
    const holder = game.sprite(undefined,foot);
    holder.scaleX=holder.scaleY=larger;
    const card = slip(game, wing, holder, id, false);
    holder.x = x;
    holder.y = y;
    holder.rotation = (i - 1) * 6;
    game.onTap(card, () => { if (unfinished) resume(game,wing); else void fresh(id); },
      { name: (unfinished?wing.text('resumeSeat')+' · ':'')+cardName(wing,id) });
    proofs.push({x,y,face:card,spray,slipName:unfinished||unreadable?'':cardName(wing,id)});
    if (!quiet()) {
      holder.y += 14; holder.alpha = .45;
      game.tween(holder).to({ y, alpha: 1 }, .26 + i * .07, 'quadOut');
    }
  });
  inscription=fitLine(game,foot,unfinished?wing.text('seatProgress',{n:scroll.clearedEncounters,max:data.encounters.length}):
    text(wing,unreadable?'unreadable':'front_tip'),225,(unfinished?568:605)+3*open-lift,378,17,pale,'center');
  // Wing attaches the semantic tree after the first setup. Register the title actions on its first frame.
  game.after(0,()=>{
    if(leaf.layer.isDisposed)return;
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
      lacquered(wing,label,{layer:foot,x,y:frontRowY,width:three?131:179,role:'secondary',size:18},
        ()=>{if(fromEnd===1)wing.credits();else if(fromEnd===2)wing.settings.open();else resume(game,wing);});
    });
    button(wing,game,foot,unfinished?'resumeSeat':scroll?'retry':'start',unfinished?620-7*open:664,() => { if(unfinished) resume(game,wing); else void fresh(); });
    if(unfinished) button(wing,game,foot,'newRun',697-4*open,() => { void fresh(); },'secondary',225,240);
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

function pending(game:PlayGame,wing:WingContext,leaf:ReturnType<typeof page>): void {
  const index=state.encounterIndex, head=leaf.row(0), middle=leaf.row(.5);
  dusk(game,head,180);
  words(game,head,seatName(wing,index),32,66,18,gold);
  words(game,head,wing.text('pendingReceipt'),32,123,40,pale,'left',true);
  plate(game,middle,225,450,405,128,0x162927,.96,0xab895b);
  words(game,middle,wing.text('pendingMessage',{t:data.encounters[index].target}),225,450,19,pale,'center');
  button(wing,game,leaf.row(1),state.hostSample?'resumeSeat':'start',705,()=>returnToRun(game,wing));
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
  const ui=paperUi(game,wing), head=leaf.row(0), verse=leaf.row(.34), ledger=leaf.row(.64), foot=leaf.row(1);
  dusk(game,head,190);
  fitLine(game,head,seatName(wing,index),30,62,365,17,gold);
  words(game,head,wing.text('accepted'),30,114,46,pale,'left',true);
  // The verse that was filed lies in the light of the lamp.
  const lamp=lampLight(game,verse,0xffb14a,210,.75);
  lamp.x=225; lamp.y=327; lamp.scaleX=1.25; lamp.scaleY=.8;
  poem(game,wing,verse,327,entry.verseId);
  const imprint=inkBranch(game,verse,41,388,.74);
  imprint.set(entry.bill.cardIds.map(cardOf));
  imprint.tick(0,true);
  imprint.root.alpha=.8;
  plate(game,ledger,225,526,398,213,0x172c29,.96,0x917951);
  const line=entry.bill,form=data.patterns.find(p=>p.id===line.patternId)!;
  words(game,ledger,localized(form,wing),225,443,24,pale,'center',true);
  inkedLine(ui,ledger,sumInks(line.base+' × '+line.multiplier+' = '+line.total,lamplit),37,485,{size:40,width:376,align:'center',brush:true});
  const cap=line.preSealBaseCap;
  if(cap && cap.beforeBase>cap.base)fitLine(game,ledger,text(wing,'desk_cap',{a:cap.beforeBase,b:cap.base}),
    225,518,365,16,pale,'center');
  const frozen=line.steps.find(step=>step.frozen);
  if(frozen) {
    const stone=data.seals.find(seal=>seal.id===frozen.sealId)!;
    fitLine(game,ledger,localized(stone,wing)+' · '+text(wing,'desk_frozen'),225,518,365,16,pale,'center');
  }
  rule(game,ledger,57,534,336);
  inkedLine(ui,ledger,[wing.text('desk_score')+' ',figure(entry.score,lamplit.points,27),'   /   '+wing.text('target')+' ',figure(entry.target,pale,22)],
    37,561,{size:19,width:376,align:'center',color:pale});
  const base=data.encounters[index].fee;
  const voucher=wing.slot2d('fee-note',{x:67,y:603,width:65,height:44,layer:ledger,role:'receipt',
    label:wing.text('payment',{base,extra:entry.reward-base,n:state.feeBalance}),fallbackDraw:()=>{}});
  if(!returning && !game.reducedMotion){
    voucher.x=52;voucher.rotation=-9;voucher.alpha=.2;
    game.tween(voucher).to({x:67,rotation:0,alpha:1},.32,'quadOut');
  }
  const parts=wing.text('payment',{base,extra:entry.reward-base,n:state.feeBalance}).split('·').length;
  for(let i=0;i<parts;i++)inkedLine(ui,ledger,inkNumbers(values=>wing.text('payment',values).split('·')[i].trim(),{
    base:figure(base,lamplit.points,21),extra:figure(entry.reward-base,lamplit.points,21),n:figure(state.feeBalance,lamplit.points,21)}),
    101,588+i*23,{size:17,width:296,align:'center',color:0xe9d5a8});
  button(wing,game,foot,'journal_open',672,()=>journalActions.open(wing),'secondary');
  button(wing,game,foot,state.phase==='result'?'enterShop':'resumeSeat',741,()=>receiptNext(game,wing));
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
    viewArt(game, wing, chapter.stage.view, {x:0,y:middle,width:87,height:155,layer:window,role:'chapter',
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
  const ui=paperUi(game,wing), head=leaf.row(0), main=leaf.row(.34), ledger=leaf.row(.66), foot=leaf.row(1);
  dusk(game,head,190);
  words(game,head,wing.text('seatProgress',{n:state.clearedEncounters,max:data.encounters.length}),32,64,17,gold);
  fitLine(game,head,wing.text(won?'endWin':'endLoss'),32,120,385,46,pale,'left',true);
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
    plate(game,main,225,247,408,181,0x192b26,.93,0x93784f);
    boundLeaves(game,wing,main,arrive);
  } else {
    folioStrip(game,wing,main,225,202,391,68);
    const wordsWritten=state.lastBill?.cardIds.map(id=>localized(data.cards.find(c=>c.id===id)!,wing));
    if(wordsWritten)fitLine(game,main,wordsWritten.join(wing.language==='zh'?'　':' · '),59,202,219,23,0x3a342b,'left',true);
    const blot=wing.slot2d('fx-ink',{x:327,y:206,width:86,height:26,layer:main,role:'ink',fallbackDraw:()=>{}});
    blot.alpha=.88;
    wing.slot2d('fx-ink',{x:378,y:202,width:10,height:5,layer:main,role:'ink',fallbackDraw:()=>{}});
    if(arrive && !game.reducedMotion){blot.scaleX=.55;game.tween(blot).to({scaleX:1},.35,'quadOut');}
    plate(game,main,225,314,397,141,0x192925,.96,0x8a7451);
    fitLine(game,main,seatName(wing,state.encounterIndex),225,260,362,16,gold,'center');
    inkedLine(ui,main,inkNumbers(values=>wing.text('shortfall',values),{n:figure(state.target-state.score,lamplit.multiplier,38)}),
      45,291,{size:27,width:360,align:'center',color:pale,brush:true});
    inkedLine(ui,main,[wing.text('desk_score')+' ',figure(state.score,lamplit.points,22),'   /   '+wing.text('target')+' ',figure(state.target,pale,20)],
      45,324,{size:18,width:360,align:'center',color:gold});
    paragraph(game,main,finalMargin(wing),44,350,362,16,pale,wing.language,19,'center');
  }
  plate(game,ledger,225,won?551:508,396,won?146:231,0x162724,.96,0x94764a);
  const bill=state.lastBill;
  const formula=bill?text(wing,'front_ledger',{base:bill.base,multiplier:bill.multiplier,n:bill.total}):wing.text('lastHand',{n:state.lastHandScore});
  inkedLine(ui,ledger,sumInks(formula,lamplit,29),40,won?500:410,{size:20,width:370,align:'center',color:pale,brush:true});
  if(won){
    fitLine(game,ledger,text(wing,'mkt_case'),225,527,365,16,gold,'center');
    sealMarks(game,wing,ledger,555);
  } else if(bill) {
    recordedImpressions(bill).forEach((mark,i)=>{
      const y=443+33*i, seal=data.seals.find(row=>row.id===mark.id)!;
      sealArt(wing, seal.slot, {x:56,y,width:28,height:28,layer:ledger,role:'seal',fallbackDraw:()=>{}});
      fitLine(game,ledger,localized(seal,wing),78,y,159,17,pale);
      fitLine(game,ledger,text(wing,'front_'+mark.status),263,y,92,16,mark.status==='frozen'?0xffb39a:gold,'center');
      fitLine(game,ledger,(mark.gain>=0?'+':'')+mark.gain,396,y,75,20,mark.gain>0?lamplit.points:0xa9b3a8,'right',true);
    });
  }
  inkedLine(ui,ledger,inkNumbers(values=>wing.text('best',values),{n:figure(state.record.best,lamplit.points,23)}),40,607,{size:18,width:370,align:'center',color:gold});
  button(wing,game,foot,'toFront',664,()=>navigate(wing,'title'),'secondary',state.receipts.length?117:225,186);
  if(state.receipts.length) button(wing,game,foot,'journal_open',664,()=>journalActions.open(wing),'secondary',333,186);
  button(wing,game,foot,'retry',742,()=>startRun(game,wing));
}

export function registerScreens(wing: WingContext): void {
  registerJournal(wing);
  const focusedControl=()=>document.activeElement?.closest('button,[role="button"]');
  wing.scenes.register('title',{pause:false,front:{resume,y:frontRowY},label:wing.text('title'),setup:title,
    update(dt,game,w){turnPage(dt); if(!readingQuestion() && !focusedControl() && game.keys.pressed('enter','space','pad:a')) {
      const saved=w.progress.has('auto')?w.progress.load('auto'):null;
      if(isRestorable(saved) && saved.phase!=='end') resume(game,w);else startRun(game,w);
    }}});
  wing.scenes.register('result',{label:wing.text('accepted'),setup:receipt,
    update(_dt,game,w){if(game.keys.pressed('j','pad:y'))journalActions.open(w);else if(!focusedControl() && game.keys.pressed('enter','pad:a'))receiptNext(game,w);}});
  wing.scenes.register('shop',{label:wing.text('shop'),setup:setupShop,update:updateShop});
  wing.scenes.register('end',{pause:false,label:wing.text('bind'),setup:end,
    update(_dt,game,w){if(game.keys.pressed('j','pad:y'))journalActions.open(w);else if(!focusedControl() && game.keys.pressed('enter','pad:a')){
      if(state.outcome==='playing')returnToRun(game,w);else startRun(game,w);
    }}});
}
