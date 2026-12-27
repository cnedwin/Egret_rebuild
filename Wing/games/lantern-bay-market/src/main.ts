import { marketTheme } from './scenes/theme.ts';
import { beforeAction, trackAction, trackEntry } from './market-events.ts';
import { wingPlay, type WingContext } from '@egret/wing/runtime';
import { Bitmap, createSharedMaterial2D, createTexturedGeometry2D, Mesh2D, Sprite, type PlayGame } from '@egret/2d';
import { configureFeel, loadMarket } from './content.ts';
import type { MarketData } from './data.ts';
import { createState, restoreState, snapshotForSave, report, type GameState } from './state.ts';
import { act, tick, advanceGuests, type Action, type Result } from './rules.ts';
import { createAutoplay } from './autoplay.ts';
import { fireworksPlaying } from './scenes/fireworks.ts';
import { buildCounter, STALL_POINT, type BoardFocus, type CounterActions } from './scenes/counter.ts';
import { buildLedger, type Page, type PageControl } from './scenes/ledger.ts';
import { revealRenovation, revealInstall } from './scenes/street.ts';
import { greet, sayLine } from './scenes/voices.ts';
import { bindScore } from './score.ts';
import { answer, flyCoins, marketMusic, feastMusic, prepareSound } from './feedback.ts';
import { W,H } from './stage.ts';
import { openingArt, welcomeArt, sceneArt, sceneTextures } from './scene-art.ts';
import { takeMountedPictures } from './scenes/widgets.ts';
import { arrange, sharpness } from './scenes/room.ts';
import { finePen } from './scenes/pen.ts';
import { cutStamps } from './scenes/stamps.ts';
import { flattenBay } from './scenes/bay-glaze.ts';
import { prepareMarketShaders } from './scenes/market-shaders.ts';
import { createBillVideo, hasRewardedPlacement, type RewardedHost } from './rewarded-bill.ts';

let state:GameState;
let data:MarketData;
let warmArt:ReturnType<typeof sceneTextures>;
let counter:ReturnType<typeof buildCounter>|undefined;
let detailCell=-1, lastSave=0, receiptWait=-1;
let demo:ReturnType<typeof createAutoplay>;
let moving=false, entered=false, visibilityBound=false, hidden=false;
let enteringFeedback:Result|null=null;
let locateCell:number|undefined;
let calendarBoardFocus:BoardFocus|undefined;
const pages:Page[]=['orders','stalls','calendar','receipt','goal','food','chains','decor','offline','feast'];
let announcingFeast=false;
let showRestoredFeast=false;
let heardCursor=0, voiceCooldown=0;
const billVideo=createBillVideo();
let frontSave:unknown=null;
let showReturnBill=false;

function time(wing:WingContext):number { return wing.autoplay ? demo.now() : Date.now(); }
function save(wing:WingContext,source=state):boolean {
  const snapshot=snapshotForSave(source,data);
  const stored=wing.autoplay ? wing.progress.save('slot3',snapshot) : wing.progress.save('auto',snapshot);
  // Pace automatic retries even when storage is full or private mode denied a write.
  lastSave=state.clockMs;
  return stored;
}
function go(wing:WingContext,id:string,refresh=false):void {
  if(moving || (!refresh && wing.scenes.current===id)) return;
  moving=true;
  // Hold the old scene until the destination art is decoded. A texture mount
  // begun by the last drag also has a frame to finish before its owner is released.
  const art = new Set(sceneArt(id,state,data,detailCell));
  for(const slot of takeMountedPictures())art.add(slot);
  if(wing.scenes.current==='title' || wing.scenes.current==='market') {
    for(const key of sceneArt(wing.scenes.current,state,data)) art.add(key);
  }
  void warmArt(art).then(()=>{
    if(typeof requestAnimationFrame==='function' && typeof document!=='undefined' && !document.hidden)
      return new Promise<void>(done=>requestAnimationFrame(()=>done()));
  }).then(()=>wing.scenes.goto(id)).finally(()=>{moving=false;});
}
function enter(wing:WingContext):void {
  if(!entered){
    entered=true;
    const saved=frontSave as Partial<GameState>|null;
    Object.assign(state,restoreState(saved??snapshotForSave(state,data),data,time(wing)));
    if(saved && !saved.feast && state.feast)showRestoredFeast=true;
    frontSave=null;
    trackEntry(state,wing);
    save(wing);
  }
}
function enterWithBill(wing:WingContext):boolean {
  if(entered)return false;
  enter(wing);
  if(!state.pendingBills.length){
    if(!showRestoredFeast)return false;
    showRestoredFeast=false;
    go(wing,'feast');
    return true;
  }
  receiptWait=-1;
  go(wing,'offline');
  return true;
}

function settleBill(game:PlayGame,wing:WingContext,id:number,multiplier:1|2) {
  if(state.pendingBills[0]?.id!==id)return;
  if(!hidden)tradeClock(game,wing);
  // Commit wallet, claim total and removal of this exact bill as one save.
  const next={...state,pendingBills:[...state.pendingBills]};
  const result=act(next,data,{type:'claimOffline',billId:id,multiplier});
  if(!result.ok)return;
  if(!save(wing,next)){game.toast(wing.text('saveFailed'));return;}
  Object.assign(state,next);
  billVideo.reset();
  wing.commercial.track('offline_claim',{bill:id,gold:result.gold,multiplier});
  wing.emitEvent('milestone','offline_claim',{gold:result.gold});
  if(hidden || moving || wing.scenes.current!=='offline')return;
  if(state.pendingBills.length){
    game.sfx.play('ledger');
    go(wing,'offline',true);
  } else {
    if(showRestoredFeast){
      showRestoredFeast=false;
      go(wing,'feast');
      return;
    }
    enteringFeedback=result;
    go(wing,'market');
  }
}

function collect(game:PlayGame,wing:WingContext,id:number,multiplier:1|2){
  if(hidden || moving || wing.pause.paused || state.pendingBills[0]?.id!==id)return;
  if(multiplier===1){settleBill(game,wing,id,1);return;}
  billVideo.watch(id,callbacks=>{
    if(typeof window==='undefined' || !hasRewardedPlacement(window as Window & RewardedHost)){
      callbacks.onSkip();
      return;
    }
    wing.commercial.rewardedAd({placement:'offline_double',rewardText:wing.text('countGold',{n:state.pendingBills[0].amount*2}),...callbacks});
  },()=>settleBill(game,wing,id,2));
}
function tradeClock(game:PlayGame,wing:WingContext,dt=0,now=time(wing)):void {
  const serial=state.nextTicket, arrivals=state.heardResidentIds.length, day=state.day;
  if(!wing.autoplay && dt>0) advanceGuests(state,data,dt*1000);
  const coins=tick(state,data,now,wing.autoplay);
  if(serial!==state.nextTicket || arrivals!==state.heardResidentIds.length || day!==state.day){
    if(serial!==state.nextTicket && !moving && wing.scenes.current==='market')game.sfx.play('order');
    save(wing);
  }
  if(coins && !moving && wing.scenes.current==='market') {
    const trading=data.street.stalls.filter(pos=>state.stalls[pos.id]?.item);
    const source=trading[state.onlineSalesGold%Math.max(1,trading.length)];
    flyCoins(game,wing,coins,source?.x??STALL_POINT.x,source?50+source.y:STALL_POINT.y);
  }
}
function controls(game:PlayGame,wing:WingContext):CounterActions {
  const back=()=>go(wing,'market');
  const open=(page:Page,cell=-1)=>{
    if(moving) return;
    if(enterWithBill(wing))return;
    if(page==='calendar' && wing.scenes.current==='market')calendarBoardFocus=counter?.boardFocus();
    game.sfx.play('tap');
    detailCell=cell;
    go(wing,page,true);
  };
  const apply=(action:Action,quiet=false)=>{
    if(moving || wing.pause.paused || hidden) return;
    const front=wing.scenes.current==='title';
    if(enterWithBill(wing))return;
    if(action.type==='claimOffline'){collect(game,wing,action.billId,action.multiplier);return;}
    const now=time(wing);
    const fastCraft=wing.autoplay && quiet && (action.type==='generate'||action.type==='drop');
    if(!fastCraft)tradeClock(game,wing,0,now);
    if(action.type==='claimTask' || action.type==='signDay'){
      // Persist the payment and its claim mark together, even on a double tap or failed write.
      const next={...state,claimedTasks:[...state.claimedTasks],taskProgress:{...state.taskProgress}};
      const reward=act(next,data,action,now);
      if(reward.ok){
        if(!save(wing,next)){game.toast(wing.text('saveFailed'));return;}
        Object.assign(state,next);
        const event=action.type==='signDay'?'calendar_stamp':'daily_task_claim';
        const fields={day:next.day,reward:reward.gold,energy:reward.energy,
          ...(action.type==='signDay'?{page:action.page}:{task:action.id})};
        wing.commercial.track(event,fields);
        wing.emitEvent('milestone',event,fields);
      }
      if(!reward.ok)trackAction(state,data,beforeAction(state),action,reward,wing);
      answer(game,wing,data,reward);
      return;
    }
    const first=!state.receipt, level=state.marketLevel;
    const previous=beforeAction(state);
    const result=act(state,data,action,now);
    trackAction(state,data,previous,action,result,wing);
    if(result.ok) {
      if(fastCraft && !result.feastOpened && (result.kind==='generate' ||
        result.kind==='merge'))return;
      save(wing);
      if(action.type==='renovate') {
        wing.emitEvent('milestone','renovation',{stall:action.stall,grade:action.toGrade});
      }
      if(action.type==='installDecor'){
        wing.commercial.track('decoration_installed',{decoration:action.id,level:state.marketLevel});
        wing.emitEvent('milestone','street_decoration',{id:action.id});
      }
      if(level!==state.marketLevel) {
        const firstDishes=Object.values(data.items).filter(item=>result.unlockedChains?.includes(item.chain) && item.tier<=3);
        void warmArt(firstDishes.map(item=>item.slot));
        game.sfx.play('lamp');
        marketMusic(data,data.levels.find(row=>row.level===state.marketLevel)!,false);
        if(!game.reducedMotion) game.flash(0xffe4ab,.12);
        wing.emitEvent('milestone','market_level',{level:state.marketLevel});
      }
      if(first && state.receipt) {
        receiptWait=1.45;
        if(!game.reducedMotion) game.flash(0xffdfad,.1);
        const guest=data.residents[state.receipt.customer];
        sayLine(wing,guest.voice.id,guest.voice,guest.voice);
        wing.emitEvent('milestone','opening_receipt',{gold:state.openingReceiptValue});
        wing.commercial.track('order_complete',{ticket:state.receipt.ticket,gold:state.receipt.gold});
      }
      if(result.feastOpened && state.feast){
        announcingFeast=true;
        wing.emitEvent('win','lantern_feast',{level:state.marketLevel,rate:state.feast.totalRate});
        wing.commercial.track('feast_complete',{signature:state.feast.signature,rate:state.feast.totalRate,orders:state.deliveredOrders});
        answer(game,wing,data,result);
        go(wing,'feast');
        return;
      }
    }
    if(result.ok && (front || (action.type==='renovate' && wing.scenes.current==='stalls') || action.type==='installDecor')){
      enteringFeedback=result;
      back();
    } else {
      answer(game,wing,data,result);
      if(result.ok && wing.scenes.current!=='market') {
        if(action.type==='deliver' && receiptWait>0) {receiptWait=-1;open('receipt');}
        else if(action.type==='selectOrder') {
          detailCell=data.street.stalls.findIndex(s=>s.id===action.stall);
          go(wing,'orders',true);
        }
        else back();
      }
    }
  };
  return {act:apply,open,start:()=>{if(!moving&&!enterWithBill(wing)){game.sfx.play('tap');back();}}};
}
function resumeMarket(_game:PlayGame,wing:WingContext):void {
    if(moving) return;
    const raw=wing.autoplay ? wing.progress.load('slot3') : wing.progress.load('auto');
    if(raw && wing.autoplay && typeof raw.clockMs==='number') demo.resumeFrom(raw.clockMs);
    if(raw)frontSave=raw;
    if(!enterWithBill(wing))go(wing,'market');
    heardCursor=state.heardResidentIds.length;
}
function register(game:PlayGame,wing:WingContext):void {
  const counterScene=(front:boolean)=>({
      label:wing.text('counter.title'),icon:'🏮',
      setup(plain:PlayGame,w:WingContext){
        const g=finePen(plain);
        marketMusic(data,data.levels.find(row=>row.level===state.marketLevel)!,false);
        if(front) {
          if(entered && !hidden) {tick(state,data,time(w),false);save(w);frontSave=snapshotForSave(state,data);}
          billVideo.reset();
          entered=false;
          receiptWait=-1;
        }
        const api=controls(g,w);
        if(front && !w.autoplay && w.progress.has('auto'))api.start=()=>resumeMarket(g,w);
        const enteringFromOpening=enteringFeedback?.kind==='merge' && state.tutorialStep===1;
        counter=buildCounter(g,w,state,data,api,front,front?undefined:locateCell,front?undefined:calendarBoardFocus);
        if(!front) {
          // Prepare likely next merges, arrivals and renovation previews after input is live.
          const near=new Set(Object.values(data.stalls).filter(stall=>!state.stalls[stall.id]).map(stall=>stall.facades[0]));
          for(const id of state.board) if(id && data.items[id]?.next) near.add(data.items[data.items[id].next!].slot);
          for(const [id,counter] of Object.entries(state.stalls)) {
            const next=data.stalls[id].facades[counter.grade];
            if(next) near.add(next);
          }
          for(const id of data.levels.find(l=>l.level===state.marketLevel)?.residents??[]) near.add(data.residents[id].slot);
          void warmArt(near);
        }
        calendarBoardFocus=undefined;
        locateCell=undefined;
        if(!front && enteringFeedback){
          if(enteringFeedback.kind==='merge' && enteringFeedback.to!==undefined)
            counter.pulseCell(enteringFeedback.to,true);
          if(enteringFeedback.kind==='renovate' && enteringFeedback.stall && enteringFeedback.fromGrade!==undefined)
            revealRenovation(g,w,state,data,enteringFeedback.stall,enteringFeedback.fromGrade);
          if(enteringFeedback.kind==='installDecor' && enteringFeedback.decorId)
            revealInstall(g,w,state,data,enteringFeedback.decorId);
          answer(g,w,data,enteringFeedback);
          enteringFeedback=null;
        }
        if(!front && !state.deliveredOrders && (state.tutorialDone.length===0 || enteringFromOpening)){
          sayLine(w,data.keeper.voice.id,data.keeper.voice,data.keeper.voice);
        }
      },
      update(dt:number){counter?.update(dt);}
  });
  wing.scenes.register('title',{...counterScene(true),pause:false,front:{resume:resumeMarket,y:774}});
  wing.scenes.register('market',counterScene(false));
  const labels:Partial<Record<Page,string>>={orders:'openOrders',stalls:'openStalls',calendar:'openCalendar',food:'openFood',chains:'counter.chain',decor:'decorPage',offline:'billTitle'};
  let turnTab:PageControl;
  for(const page of pages) wing.scenes.register(page,{
    label:page==='receipt'?data.goals.opening[wing.language]:(page==='goal'||page==='feast')?data.goals.feast[wing.language]:wing.text(labels[page]),icon:page==='calendar'?'📅':'🧾',
    setup(plain,w){
      const g=finePen(plain);
      counter=undefined;
      if(page==='feast' && state.feast){
        feastMusic(data);
        if(announcingFeast){
          announcingFeast=false;
          g.sfx.play('finale');
          if(!g.reducedMotion)g.flash(0xffda8c,.18);
          sayLine(w,data.goals.feast.voiceSlot,data.goals.feast.copy.voice,data.keeper.voice);
        }
      } else marketMusic(data,data.levels.find(row=>row.level===state.marketLevel)!,true);
      if(page==='offline')g.sfx.play('ledger');
      const api=controls(g,w);
      turnTab=buildLedger(g,w,state,data,page,detailCell,{
        act:api.act,open:api.open,back:()=>{g.sfx.play('tap');go(w,'market');},
        claimOffline:(id,multiplier)=>collect(g,w,id,multiplier),
        getAdState:()=>typeof window==='undefined' || !hasRewardedPlacement(window as Window & RewardedHost)
          ?'unsupported':billVideo.state(state.pendingBills[0]?.id??0),
        locate(item){
          if(moving)return;
          const chain=data.items[item].chain;
          let tier=data.items[item].tier;
          locateCell=-1;
          while(tier>1 && locateCell<0) {
            tier--;
            locateCell=state.board.findIndex(id=>id && data.items[id].chain===chain && data.items[id].tier===tier);
          }
          api.act({type:'selectChain',chain});
        }
      });
    },
    update(_dt,g,w) {
      if(g.asking || moving) return;
      turnTab?.update?.(_dt);
      if(g.keys.pressed('Backspace','pad:b')) {
        // A page that opened as a window closes as one, and goes back by itself.
        if(turnTab.close)turnTab.close();
        else go(w,page==='offline'?'stalls':'market');
      }
      else if(g.keys.pressed('ArrowLeft','pad:left')) turnTab?.(-1);
      else if(g.keys.pressed('ArrowRight','pad:right')) turnTab?.(1);
    }
  });
}
function closeStreet(wing:WingContext){
    if(hidden || !entered) return;
    tick(state,data,time(wing),false);
    save(wing);
    hidden=true;
}
function reopenStreet(wing:WingContext){
    if(!hidden) return;
    Object.assign(state,restoreState(snapshotForSave(state,data),data,time(wing)));
    save(wing);
    hidden=false;
    showReturnBill=state.pendingBills.length>0;
}
function bindLifecycle(game:PlayGame,wing:WingContext):void {
  if(visibilityBound || wing.autoplay || typeof document==='undefined') return;
  visibilityBound=true;
  const hide=()=>closeStreet(wing);
  const wake=()=>reopenStreet(wing);
  const visibility=()=>{if(document.hidden) hide();else wake();};
  document.addEventListener('visibilitychange',visibility);
  game.scope.use({dispose(){
    document.removeEventListener('visibilitychange',visibility);
    if(typeof window!=='undefined') { window.removeEventListener('pagehide',hide);window.removeEventListener('pageshow',wake); }
    visibilityBound=false;
  }});
  if(typeof window!=='undefined') { window.addEventListener('pagehide',hide);window.addEventListener('pageshow',wake); }
}

// A phone held sideways shows the market upright and turned. On a computer the bay fills the window beside it.
const touch=typeof matchMedia==='function' && matchMedia('(pointer: coarse)').matches;
// A plain monitor gets as many pixels as it shows, so that words stay sharp in a large window.
const pixelRatio=touch?undefined:sharpness();

await wingPlay({
  width:W,height:H,background:0x06202a,pauseButton:{x:424,y:26},
  fit: 'expand',orientation:touch?'portrait':'any',wholeWindow:true,arrange,
  ...(pixelRatio?{pixelRatio}:{}),
  async setup(plain,wing){
    const game=finePen(plain);
    if(!data){
      [data]=await Promise.all([loadMarket(wing),configureFeel(wing)]);
      demo=createAutoplay(data);
      const savedAt=(raw:unknown)=>{
        const at=(raw as Partial<GameState>)?.clockMs;
        return Number.isSafeInteger(at)&&at>=0?at:time(wing);
      };
      const migrate=(raw:unknown)=>restoreState(raw,data,savedAt(raw));
      wing.progress.configure({version:6,defaults:()=>createState(data,time(wing)),migrations:{0:()=>createState(data,time(wing)),1:migrate,2:migrate,3:migrate,4:migrate,5:migrate}});
      const raw=wing.autoplay ? null : wing.progress.load('auto');
      frontSave=raw;
      state=raw ? restoreState(raw,data,savedAt(raw)) : createState(data,time(wing));
      heardCursor=state.heardResidentIds.length;
      lastSave=state.clockMs;
    }
    await cutStamps(game,data.board,{createSharedMaterial2D,createTexturedGeometry2D,Mesh2D});
    void flattenBay(game,data.board,{Bitmap,Sprite});
    void prepareMarketShaders(game);
    warmArt=sceneTextures(game,wing);
    await warmArt(wing.asset('lantern-welcome')
      ? welcomeArt(state,data,!wing.autoplay && wing.progress.has('auto'))
      : openingArt(state,data));
    wing.ui.theme(marketTheme);
    wing.pause.items([{text:wing.text('saveMarket'),tap:()=>{
      tick(state,data,time(wing),false);
      const ok=save(wing);
      game.toast(wing.text(ok?'savedMarket':'saveFailed'));
    }},{text:wing.text('billCloseShop'),leave:true,tap:()=>{
      // The market's own way back to the front, in place of Wing's: the front saves the open market as it arrives.
      wing.pause.close();
      go(wing,'title');
    }}]);
    prepareSound(game,data);
    bindScore(game,wing);
    if(wing.autoplay) game.timeScale=3;
    bindLifecycle(game,wing);
    register(game,wing);
    await wing.scenes.start('title',game);
    // Warm the full counter after the first two offerings can be merged.
    void warmArt(sceneArt('title',state,data));
  },
  update(dt,plain,wing){
    if(!data || !state) return;
    const game=finePen(plain);
    if(!hidden && !wing.pause.paused){
      if(wing.autoplay) demo.advance(dt);
      if(showReturnBill&&!moving){
        showReturnBill=false;
        if(state.pendingBills.length){receiptWait=-1;go(wing,'offline',true);}
      }
      if(!moving) wing.scenes.step(dt,game);
      if(entered && wing.scenes.current!=='title'){
        tradeClock(game,wing,dt);
        if(state.clockMs-lastSave>=data.economy.autosaveMs) save(wing);
        voiceCooldown=Math.max(0,voiceCooldown-dt);
        if(!moving && wing.scenes.current==='market' && voiceCooldown===0 && heardCursor<state.heardResidentIds.length){
          const id=state.heardResidentIds[heardCursor++], person=data.residents[id];
          if(person && (person.voice.event==='arrival'||person.voice.event==='order')){
            greet(game,wing,person,state.guests.find(g=>g.id===id)?.x??225);
            voiceCooldown=3.2;
          }
        }
      }
      if(receiptWait>=0){
        receiptWait-=dt;
        if(receiptWait<=0) {
          receiptWait=-1;
          if(wing.scenes.current==='market') go(wing,'receipt');
        }
      }
      if(wing.autoplay && !moving)
        demo.step(dt,wing.scenes.current,state,data,receiptWait>=0,{
          ...controls(game,wing),back:()=>go(wing,'market'),
          pace:scale=>{game.timeScale=scale;},previewDrop:(from,to)=>counter?.previewDrop(from,to),
          fireworksPlaying:()=>fireworksPlaying(game),
          away:(elapsedMs)=>{closeStreet(wing);demo.elapseAway(elapsedMs);reopenStreet(wing);}
        });
    }
    // Publish the win together with its photograph once the archive is mounted.
    wing.state({scene:wing.scenes.current,...report(state),outcome:announcingFeast?'playing':state.outcome});
  }
});
