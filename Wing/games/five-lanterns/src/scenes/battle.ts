import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { adjacent } from '../board.ts';
import { aimWater, chargeMove, readClear, readSwap, swapDest, waterPlans } from '../battle-preview.ts';
import { actorAt, bondRules, cardOf, cards, elementRules, isFinalStage, stageAt, stageCount, type Card } from '../data.ts';
import { canPlay, castCard, currentScene, endTurn, forecastCast, previewCard, restore, snapshot, startRun, swap, targetOptions, type CardPreview, type Exchange } from '../rules.ts';
import { forecastIntent } from '../policy.ts';
import { openingGuide, type OpeningGuide } from '../tutorial.ts';
import { state, type Fighter, type GameState, type Side } from '../state.ts';
import { cue, speak, wavePitch } from '../sound.ts';
import { makeActors } from './actors.ts';
import { generationCue, lastGateCue } from '../light-cue.ts';
import { FiveLights } from './five-lights.ts';
import { journeySlot, savedJourney } from '../stage.ts';
import { bondHint, castReadout, elementName, factors, generationHint, hitTotal, markName, shortage } from './card-readout.ts';
import { confirmingJourney, lanternTheme } from './interface.ts';
import { MatchFlow } from './match-flow.ts';
import { handSlot, paidAt, turnHand } from './relay.ts';
import { nightWatch } from './night-watch.ts';
import { BoardView, Gallery, brass, battleLayout, titleLayout, cellAt, cellPoint, energyWell, ink, neighbor, paper, wellX } from './board-view.ts';

export type ArenaAction = { type: 'swap'; a: number; b: number } | { type: 'play'; index: number; targets?: number[] } | { type: 'end' };
type Focus = 'board' | 'hand' | 'controls';
type Segment = { delay: number; run(): void };
type IntentCard = { id:string; preview:CardPreview; available:number; paid?:boolean; targets?:number[] };
interface Named { id: string; zh?: string; en?: string; nameZh?: string; nameEn?: string }
let arena: Arena;
const getName = (row: Named | undefined, w: WingContext, fallback: string) =>
  (w.language === 'en' ? row?.en ?? row?.nameEn : row?.zh ?? row?.nameZh) || w.text(fallback);
const statusKeys = ['counter','chill','growth'] as const;
type Vitals = Pick<Fighter,'hp'|'block'|'counter'|'chill'|'growth'>;
type Row = Pick<Fighter,'hand'|'tempHand'|'reserve'|'dropPips'|'energy'>;
const rowOf = (who: Fighter): Row => ({hand:who.hand.slice(),tempHand:who.tempHand.slice(),
  reserve:who.reserve.slice(),dropPips:who.dropPips,energy:who.energy.slice()});
const opposite = (side: Side): Side => side === 'player' ? 'foe' : 'player';
function cardPips(card: Card,w: WingContext) {
  if(!card.hits && card.chill) return w.text('chill')+' '+card.chill;
  if(!card.hits) return '◇ '+card.block;
  return '↗ '+card.value+(card.hits>1?' ×'+card.hits:'');
}

class Arena {
  private art: Gallery;
  private board: BoardView;
  private actors: ReturnType<typeof makeActors>;
  private lights:FiveLights;
  private lamps:Sprite[]=[];
  private ribbons: Sprite;
  private handLayer: Sprite;
  private handTiles: Sprite[] = [];
  private newlyFunded = -1;
  private ui: Sprite;
  private flow: MatchFlow;
  private cover?: ReturnType<typeof nightWatch>;
  private labels: Record<string, PlayText> = {};
  private hpBars: Sprite[] = [];
  private previewBars: Sprite[] = [];
  private intentPanel!: Sprite;
  private intents: IntentCard[] = [];
  private resolvingIntent: IntentCard | null = null;
  private feeMarker!: Sprite;
  private sequence: Segment[] = [];
  private timeLeft = 0;
  private scenePending = false;
  private selectedCard = -1;
  private fundedPreview = -1;
  private selectedBead = -1;
  private tutorial: OpeningGuide | null = null;
  private focus: Focus = 'board';
  private focusCell = 45;
  private focusButton = 1;
  private keyFocus = false;
  private drag: { i:number; x:number; y:number; moved:boolean } | null=null;
  private charge:ReturnType<typeof chargeMove>=null;
  private lastGain='';
  private waveLine='';
  private hover = -1;
  private notice = '';
  private noticeEnds = 0;
  private pendingRow: {side: Side; row: Row} | null = null;
  private pendingVitals: Record<Side,Vitals> | null = null;
  private targetMode: {plans: ReturnType<typeof waterPlans>; picked:number[]} | null = null;
  private pipLights: Sprite[] = [];
  private badges: Partial<Record<Side,Sprite[]>> = {};
  private handStamp = '';
  private buttonStamp = '';
  private openingLabels?: PlayText[];
  private openingReady: Promise<unknown>;
  private hudStamp = '';
  private saved: GameState | null = null;
  private quitKeys: () => void;
  private swapHints?: ReturnType<PlayGame['hints']>;
  private t = 0;
  private spokeTechnique = false;
  private buttons: ReturnType<WingContext['ui']['button']>[] = [];

  constructor(private g: PlayGame, private w: WingContext, private title: boolean) {
    const previous = title && !w.autoplay ? savedJourney(w) : null;
    this.saved = previous ?? null;
    this.art = new Gallery(g, w);
    g.rect(225, 400, 450, 800, ink);
    const landscape = g.sprite();
    const stage=stageAt(state.stageIndex), foe=actorAt('foe',state.stageIndex);
    this.art.picture(landscape, stage.backdrop, 225, 77, 450, 154,'cover');
    const figures=g.sprite(undefined,landscape);
    figures.y=-3;
    this.actors = makeActors(g, w, this.art, actorAt('player').slot, foe.slot, getName(foe,w,'foe'),stage,figures);
    this.board = new BoardView(g, this.art, state.board, title ? titleLayout : battleLayout);
    this.flow = new MatchFlow(g, title ? titleLayout : battleLayout);
    this.ui = g.sprite(undefined, g.ui);
    this.drawFrame();
    this.ribbons = g.sprite(undefined, this.ui);
    this.handLayer = g.sprite(undefined, this.ui);
    this.lights=new FiveLights(g,this.art,landscape);
    if(isFinalStage(state.stageIndex)) this.art.preload([stage.victoryBackdrop]);
    if (title && !w.autoplay && w.asset('keeper-night')) {
      this.ui.visible=false;
      this.cover=nightWatch(g,w,this.art,!!this.saved,()=>{
        if(!this.cover || this.busy) return;
        const guide=openingGuide();
        if(guide?.type!=='swap' || !guide.opening) return;
        const cover=this.cover;
        this.cover=undefined;
        g.remove(cover.layer);
        this.ui.visible=true;
        this.action({type:'swap',a:guide.a,b:guide.b});
      },()=>this.begin(),()=>this.activateControl(0));
    }
    this.openingLabels=[];
    this.render();
    this.openingReady=Promise.allSettled(this.openingLabels.map(label=>label.ready));
    this.openingLabels=undefined;
    this.art.preload([...cards.map(card => card.slot), bondRules.origin.slot, bondRules.chain.slot]);
    this.quitKeys = g.keys.claim('Tab', () => arena === this && !this.w.pause.paused &&
      (this.w.scenes.current === 'battle' || this.w.scenes.current === 'title'));
  }

  async ready() { await Promise.all([this.art.ready(),this.openingReady]); }
  startLevel() {
    if (state.levelSeconds !== null) return false;
    state.levelSeconds = 0;
    this.w.commercial.track('level_start', this.levelStats());
    return true;
  }
  private levelStats() {
    return {runId:state.runId, level:state.stageIndex+1, turns:state.turn,
      seconds:Math.floor(state.levelSeconds ?? 0), score:state.gatesCleared};
  }
  get lightCue() {return this.lights.cue;}
  dispose() { this.quitKeys?.(); this.clearSwapHints(); }
  private clearSwapHints() {
    this.swapHints?.dispose();
    this.swapHints=undefined;
  }
  get busy() { return this.scenePending || this.sequence.length > 0 || this.timeLeft > 0; }
  private caption(words: string, x: number, y: number, size: number, color = paper,
    align: 'left' | 'center' | 'right' = 'left', layer = this.ui, bold = false) {
    const label=this.g.text(words, { x, y, size:Math.max(lanternTheme.font.caption,size), color, align, layer, bold, baseline: 'middle',
      fontFamily: this.w.language === 'en' ? 'Georgia' : 'Microsoft YaHei' });
    this.openingLabels?.push(label);
    return label;
  }
  private drawFrame() {
    const {g, w, ui} = this;
    const {font,palette}=lanternTheme;
    const headlineY=20;
    g.rect(225,headlineY,450,headlineY*2,palette.surface,ui);
    const gate=getName(stageAt(state.stageIndex),w,'gate');
    const heading=this.caption(gate,12,headlineY,22,paper,'left',ui,true);
    this.fit(heading,77);
    this.labels.turn=this.caption('',378,20,16,paper,'right');
    this.labels.turn.visible=true;
    const count=stageCount(), spacing=Math.min(18,60/count);
    for(let i=0;i<count;i++) {
      const lamp=this.art.picture(ui,'icon-lamp',119+(i-(count-1)/2)*spacing,20,13,19);
      lamp.visible=true;
      lamp.alpha=i<state.gatesCleared?1:i===state.stageIndex?.67:.22;
      this.lamps.push(lamp);
    }
    const combat=g.sprite(undefined,ui);
    combat.visible=true;
    this.intentPanel=g.sprite(undefined,combat);
    this.intentPanel.graphics.beginFill(0x041922,.94).drawRoundRect(112,41,226,96,11).endFill()
      .lineStyle(1,0xeecc82,.55).drawRoundRect(112,41,226,96,11)
      .lineStyle(1,0xeecc82,.24).moveTo(120,65).lineTo(330,65).moveTo(120,112).lineTo(330,112);
    this.caption(w.text('intent'),122,53,16,brass,'left',combat,true);
    this.labels.foeImprint=this.caption('',328,53,16,paper,'right');
    for(let i=0;i<2;i++) {
      const y=77+i*22;
      this.labels['intent'+i]=this.caption('',122,y,16,paper,'left',combat,true);
      this.labels['intentFee'+i]=this.caption('',218,y,16,paper,'center',combat);
      this.labels['intentWhy'+i]=this.caption('',328,y,16,paper,'right',combat);
    }
    for(const [i,side] of (['player','foe'] as const).entries()) {
      const x=i?343:6, who=state[side];
      const plate=g.rect(x+50,115,102,41,palette.surface,combat); plate.alpha=.96;
      this.fit(this.caption(getName(actorAt(side,state.stageIndex),w,side)+' · '+elementName(w,who.affinity),
        x+50,104,16,paper,'center',combat,true),99);
      this.labels[side+'Hp']=this.caption('',x+50,123,16,paper,'center',combat);
      g.rect(x+50,135,98,4,0x493d37,combat);
      const bar=g.sprite(gr=>gr.beginFill(i?0xff6855:0x6cf5c5).drawRect(0,-2,98,4).endFill(),combat);
      bar.x=x+1; bar.y=135; this.hpBars.push(bar);
      const loss=g.sprite(gr=>gr.beginFill(0xffdb86).drawRect(0,-2,98,4).endFill(),combat);
      loss.y=135; loss.visible=false; this.previewBars.push(loss);
      this.badges[side]=statusKeys.map((key,j)=>{
        const badge=g.sprite(gr=>gr.beginFill(palette.surface,.94).drawRoundRect(-15,-10,32,20,4).endFill(),combat);
        badge.x=x+16+j*33; badge.y=84;
        this.art.picture(badge,'icon-'+key,-6,0,16,16);
        this.labels[side+key]=this.caption('',8,0,16,paper,'center',badge,true);
        return badge;
      });
    }
    g.rect(225,151,450,28,0x092f39,ui);
    for(let i=0;i<5;i++) {
      for(const foe of [false,true]) {
        const at=energyWell(i,foe);
        this.art.bead(foe?combat:ui,i,at.x-7,at.y,foe?16:20,foe?16:20);
        this.labels[(foe?'foeE':'e')+i]=this.caption('',at.x+4,at.y,16,paper,'left',foe?combat:ui,true);
      }
    }
    this.feeMarker=g.sprite(gr=>gr.lineStyle(1.4,paper).drawRoundRect(-19,-11,40,22,6),ui);
    this.feeMarker.y=151;
    this.labels.imprint=this.caption('',247,151,16,brass);
    this.labels.reserve=this.caption('',436,151,16,paper,'right');
    for(let i=0;i<6;i++) this.pipLights.push(g.rect(342+i*9,151,6,5,brass,ui));
    this.labels.allowance=this.caption('',157,20,16,brass);
    g.sprite(gr=>gr.beginLinearGradientFill(0,668,0,800,[
      {offset:0,color:0x103e49,alpha:1},{offset:1,color:0x03141d,alpha:1}
    ]).drawRect(0,668,450,132).endFill(),ui);
    this.labels.detail=this.caption('',225,685,font.body,paper,'center',ui,true);
    this.labels.detail2=this.caption('',225,709,16,brass,'center');
  }
  showNotice(words: string, duration = 1.25) {
    this.notice = words;
    this.noticeEnds = this.t + duration;
    this.hudStamp = '';
  }
  private row(side: Side): Row {
    return this.pendingRow?.side === side ? this.pendingRow.row : state[side];
  }
  private fit(label: PlayText, limit: number) {
    const fitReady = () => {
      if(label.isDisposed) return;
      label.scaleX=1;
      if(label.width>limit) label.scaleX=limit/label.width;
    };
    fitReady();
    void label.ready.then(fitReady,()=>{});
  }
  private costText(card:Card,preview:CardPreview,available:number,paid=false,showBalance=false) {
    const w=this.w;
    const price=preview.cost===card.cost ? String(preview.cost) : card.cost+'→'+preview.cost;
    const short=!paid && available<preview.cost;
    const amount=paid ? w.text('paid')+' '+preview.cost :
      short || showBalance ? available+'/'+preview.cost : w.text('cost')+' '+price;
    const reduction=(short || paid || showBalance) && preview.cost!==card.cost ? ' ('+price+')' : '';
    return amount+' '+elementName(w,card.elem)+reduction;
  }
  private intentEffect(card:Card,entry:IntentCard,full=false) {
    const {w}=this;
    const effects:string[]=[];
    if(card.hits) effects.push(w.text('playerSide')+' −'+(full?hitTotal(entry.preview):entry.preview.damage));
    if(card.block) effects.push(w.text('shield')+' +'+card.block);
    if(card.chill) effects.push(w.text('chill')+' +'+card.chill);
    if(full && card.targets) {
      const cells=entry.targets?.map(i=>String.fromCharCode(65+i%8)+(1+Math.floor(i/8))).join('+');
      effects.push(w.text('boardTarget')+' '+(cells || '×'+card.targets));
    }
    return (full?effects:effects.slice(0,1)).join(' · ');
  }
  private refreshIntent() {
    const energy=this.row('foe').energy.slice();
    const upcoming=forecastIntent().map(entry=>{
      const elem=cardOf(entry.id)!.elem, available=energy[elem];
      energy[elem]=Math.max(0,available-entry.preview.cost);
      return {...entry,available};
    });
    this.intents=this.resolvingIntent ? [this.resolvingIntent,...upcoming].slice(0,2) : upcoming;
  }
  private gainLine(gains:Map<number,number>) {
    return Array.from(gains,([elem,n])=>elementName(this.w,elem)+(n?' +'+n:this.w.language==='en'?' full':' 已满')).join('   ');
  }
  private readBoard(from:number,to:number) {
    this.fundedPreview=-1;
    const {w}=this,en=w.language==='en', who=state.player, mode=this.targetMode;
    const focus=this.drag?.i ?? this.focusCell;
    if(mode) {
      const aim=aimWater(mode.plans,mode.picked,focus);
      const complete=aim && (aim.group.length===1 || (mode.picked.length && !mode.picked.includes(focus)));
      const due=previewCard(this.selectedCard,'player')!;
      const plan=complete && !aim.terminal ? readClear(aim.board,aim.cells,who,due.cost) : null;
      this.board.preview(-1,-1,plan??undefined);
      const count=mode.plans[0].group.length;
      const title=w.text(count===2?'targetPair':'targetOne')+'  '+mode.picked.length+'/'+count;
      const tip=en?'A + marks an instant match':'带 + 的珠子可直接消除';
      const result=!aim?w.text('noTarget'):aim.terminal
        ? (en?'Final hit · No water conversion':'交战结束，不再化水') : !plan?tip:
        (en?'Water ':'水 ')+who.energy[3]+' → '+(who.energy[3]-due.cost)+
        (plan.cells.length?' → '+plan.energy[3]+'  ·  '+(en?'Clear ':'消 ')+plan.cells.length:(en?'  ·  No match':'  ·  不消珠'));
      return [title,this.notice || result];
    }
    const canSwap=who.swapsLeft && !this.busy && state.active==='player';
    const valid=canSwap && adjacent(from,to);
    const clear=valid ? readSwap(state.board,from,to,who) : undefined;
    this.board.preview(canSwap?from:-1,to,clear);
    if(!clear) return null;
    if(!clear.cells.length) return [w.text('invalid'),en?'No move spent':'不消耗换珠次数'];
    this.fundedPreview=clear.funded;
    const rewards=clear.drops.map(id=>getName(cardOf(id),w,'hand'));
    const card=clear.funded>=0 ? getName(cardOf(who.hand[clear.funded]),w,'hand') : '';
    const title=(en?'First clear · ':'首消 · ')+this.gainLine(clear.gains);
    const tip=[card && card+(en?' ready':' 可出'),rewards.length?(en?'Draw ':'落牌 ')+rewards.join(' / '):''].filter(Boolean);
    return [title,tip.join('  ·  ') || w.text('drop')+' '+(who.dropPips+clear.cells.length)+'/6'];
  }
  private updateHud() {
    const { w } = this;
    const active = state.active, side = state[active];
    const row = this.row('player'), foeRow = this.row('foe');
    const available = row.energy;
    const vitals = this.pendingVitals ?? state;
    const from=this.drag?.i ?? this.selectedBead;
    const to=this.hover>=0?this.hover:this.keyFocus && this.focus==='board'?this.focusCell:-1;
    const stamp = [active, state.turn, state.intent, ...(['player','foe'] as const).flatMap(s =>
      [vitals[s].hp,vitals[s].block,...statusKeys.map(key=>vitals[s][key]),state[s].lastElement,
        state[s].turnTag,state[s].cascaded,state[s].hand,state[s].energy]),
      row.dropPips,row.reserve.length,available,foeRow.dropPips,foeRow.energy,side.swapsLeft,side.castsLeft,
      this.resolvingIntent?.id,this.resolvingIntent?.targets,
      this.selectedCard, this.targetMode?.picked, !!this.targetMode, this.keyFocus, this.focus, this.focusButton,
      this.notice,this.waveLine,this.lastGain,from,to,this.focusCell,this.saved,state.playerCleared,this.busy,
      state.energySpent, state.stageIndex===0 && !state.energySpent ? state.board.join('') : ''].join('|');
    if (this.hudStamp === stamp) return;
    this.hudStamp = stamp;
    this.tutorial = this.busy || this.saved || this.targetMode ? null : openingGuide();
    const teach = this.tutorial;
    const showSwapHints=!this.title && !this.saved && active==='player' && state.stageIndex===0 && state.turn===1 &&
      !state.playerCleared && !state.energySpent && this.selectedCard<0 && !this.targetMode && from<0 && !this.busy;
    if(showSwapHints && !this.swapHints) {
      this.swapHints=this.g.hints([{action:w.text('focusBoard'),key:'enter',pad:'a',touch:w.text('touchSwap')}]);
    } else if(!showSwapHints && this.swapHints) {
      this.clearSwapHints();
    }
    this.labels.turn.text = w.text('turn', {n: state.turn});
    this.labels.playerHp.text = (vitals.player.block ? '◇' + vitals.player.block + '   ' : '') + vitals.player.hp + '/' + state.player.maxHp;
    this.labels.foeHp.text = vitals.foe.hp + '/' + state.foe.maxHp + (vitals.foe.block ? '   ◇' + vitals.foe.block : '');
    (['player','foe'] as const).forEach((s,i) => {
      const hp=vitals[s].hp/state[s].maxHp;
      const bar=this.hpBars[i];
      if(bar.scaleX!==hp) {
        if(this.g.reducedMotion) bar.scaleX=hp;
        else this.g.tween(bar).to({scaleX:hp},.15,'quadOut');
      }
      this.previewBars[i].visible=false;
      statusKeys.forEach((key,j) => {
        this.badges[s]![j].visible = vitals[s][key] > 0;
        this.labels[s+key].text = vitals[s][key];
      });
    });
    this.labels.imprint.text = w.text('drop')+' '+row.dropPips+'/6';
    this.labels.reserve.text = row.reserve.length ? w.text('reserve')+' '+row.reserve.length : '';
    this.fit(this.labels.imprint,88);
    this.fit(this.labels.reserve,92);
    this.pipLights.forEach((light,i) => { light.visible = !row.reserve.length; light.alpha=i<row.dropPips?1:.24; });
    this.labels.foeImprint.text = w.text('drop')+' '+foeRow.dropPips+'/6';
    this.fit(this.labels.foeImprint,74);
    this.refreshIntent();
    for (let i = 0; i < 2; i++) {
      const entry = this.intents[i], p = entry?.preview;
      const c = entry && cardOf(entry.id);
      const label = this.labels['intent' + i];
      label.text = c && p ? getName(c,w,'foe') : '';
      this.fit(label,56);
      label.color = c ? elementRules[c.elem].color : brass;
      const fee = this.labels['intentFee' + i];
      fee.text = entry && c ? this.costText(c,entry.preview,entry.available,entry.paid,true) : '';
      fee.color = c ? elementRules[c.elem].color : paper;
      this.fit(fee,70);
      const why = this.labels['intentWhy'+i];
      why.text = c && entry ? this.intentEffect(c,entry) : '';
      this.fit(why,69);
    }
    this.labels.allowance.text = (active === 'foe' ? w.text('waiting') : w.text('swaps', {n: side.swapsLeft}) + ' · ' + w.text('casts', {n: side.castsLeft}));
    for (let i = 0; i < 5; i++) {
      this.labels['e' + i].text = String(available[i]);
      this.labels['foeE' + i].text = String(foeRow.energy[i]);
    }
    let top='',bottom='';
    const en=w.language==='en',selected=cardOf(state.player.hand[this.selectedCard]);
    const preview=selected && active==='player' && !this.busy ? forecastCast(selected,side,state.foe,'player') : null;
    const p=preview?.preview;
    this.actors.aim(!!p && !p.missing && !!side.castsLeft && !!selected?.hits && !this.targetMode);
    this.charge=selected && p?.missing && !this.targetMode ? chargeMove(state.board,side,selected.elem) : null;
    const teachingElement=teach && teach.type!=='end'?teach.elem:undefined;
    const guidedMetal=!selected && active==='player' && side.turnTag==='shield' && side.castsLeft>0;
    this.feeMarker.visible=!!p || teachingElement!==undefined || guidedMetal;
    if(this.feeMarker.visible) this.feeMarker.x=wellX(selected?.elem ?? teachingElement ?? 2);
    this.fit(this.labels.allowance,139);
    this.fit(this.labels.turn,75);
    const boardInfo=this.readBoard(from,to);
    if(boardInfo) [top,bottom]=boardInfo;
    else if(this.title && this.saved) top='';
    else if(this.busy && this.waveLine) {
      top=this.waveLine;
      bottom=this.lastGain || this.notice;
    } else if(selected && preview && p) {
      const result=castReadout(w,selected,side,state.foe,preview);
      const reason=!side.castsLeft?w.text('castsUsed'):selected.targets && !targetOptions(this.selectedCard).length?w.text('noTarget'):'';
      const modifiers=factors(w,p);
      const hint=!modifiers && !result.extras ? bondHint(w,side,selected) : '';
      top=result.headline;
      bottom=[result.fee,reason || result.extras,reason?'':modifiers || hint].filter(Boolean).join('  ·  ');
      if(this.charge) bottom=[result.fee,w.text('swapArrow'),result.extras].filter(Boolean).join(' · ');
      if(!reason && !p.missing) {
        this.showLoss(0,preview.actor.hp);
        this.showLoss(1,preview.target.hp);
      }
    } else if(active==='foe') {
      const entry=this.intents[0],c=entry && cardOf(entry.id);
      if(c) {
        top=getName(c,w,'foe')+'  ·  '+this.intentEffect(c,entry,true);
        bottom=this.notice || [this.costText(c,entry.preview,entry.available,entry.paid),factors(w,entry.preview)].filter(Boolean).join(' · ');
      } else top=this.notice || w.text('waiting');
    } else if(teach?.type==='play') {
      const c=cardOf(side.hand[teach.index])!;
      const name=getName(c,w,'hand');
      top=w.text('hintCastNow',{name,n:teach.cost,elem:elementName(w,teach.elem)});
      const forecast=forecastCast(c,side,state.foe,'player');
      bottom=elementName(w,c.elem)+' '+available[c.elem]+'   ·   '+(c.hits ?
        w.text('damage')+' '+forecast.preview.damage+'   ·   '+(en?'Foe HP ':'敌方生命 ')+state.foe.hp+' → '+forecast.target.hp :
        cardPips(c,w));
    } else if(teach?.type==='swap') {
      top=this.notice || (teach.opening ? w.text('hintSwap') : w.text('hintMove',{elem:elementName(w,teach.elem)}));
      const clear=readSwap(state.board,teach.a,teach.b,side);
      bottom=elementName(w,teach.elem)+' '+available[teach.elem]+' → '+clear.energy[teach.elem];
    } else {
      const done=!side.swapsLeft && !side.castsLeft;
      top=this.notice || (this.busy?w.text('resolving'):w.text(done || teach?.type==='end'?'hintPassNow':'hintEnd'));
      if(!this.busy && side.castsLeft) {
        bottom=bondHint(w,side) || generationHint(w,side.lastElement);
        if(guidedMetal) {
          const needs=side.hand.flatMap((id,index)=>cardOf(id)?.tag==='sword'?[previewCard(index,active)!.missing]:[]);
          if(needs.length && Math.min(...needs)>0) bottom+='  ·  '+shortage(w,2,Math.min(...needs));
        }
      }
      if(!this.busy && !bottom) bottom=this.lastGain;
    }
    this.labels.detail.y=showSwapHints?684:bottom?685:696;
    this.labels.detail.text=showSwapHints?[top,bottom].filter(Boolean).join(' · '):top;
    this.labels.detail2.text=showSwapHints?'':bottom;
    this.fit(this.labels.detail,414);
    this.fit(this.labels.detail2,414);
    this.drawButtons();
  }
  refreshControls() { this.buttonStamp=''; this.drawButtons(); }
  private drawButtons() {
    const {g, w} = this;
    const controls: {id:number; key:string; primary:boolean; why?:string}[]=[];
    const selected=this.selectedCard>=0;
    if(this.title && !this.cover && !this.w.autoplay && this.busy){
      this.ribbons.visible=false;
      return;
    }
    if (this.targetMode) {
      controls.push({id:1,key:'cancel',primary:false},{id:0,key:'pickBead',primary:true});
    } else if (this.title) {
      if(this.saved) controls.push({id:0,key:'restart',primary:false});
      else if(selected) controls.push({id:0,key:'play',primary:false,why:this.castReason()});
      controls.push({id:1,key:this.saved?'continue':'start',primary:true});
    } else if (state.active==='player') {
      const ready=state.player.hand.some((_,i)=>canPlay(i));
      const pass=!selected && !ready && !state.player.swapsLeft;
      controls.push({id:1,key:'endTurn',primary:pass});
      if(!pass) {
        const move=this.tutorial?.type==='swap' ? this.tutorial : null;
        const key=this.charge?'swapArrow':selected?'play':ready?'selectCard':move?.opening?'pushEmber':move?'swapArrow':'pickSwap';
        controls.push({id:0,key,primary:true,why:selected && !this.charge?this.castReason():undefined});
      }
    }
    const buttonY=this.swapHints ? 725 : 758;
    const funding=this.charge && state.player.hand[this.selectedCard];
    const chargeLabel=funding ? (w.language==='en'?'Swap · ':'换珠 · ')+elementName(w,cardOf(funding)!.elem)+' +'+this.charge!.gain : '';
    const stamp=JSON.stringify([controls,buttonY,chargeLabel,this.busy,this.keyFocus && this.focus==='controls'?this.focusButton:-1]);
    if(stamp===this.buttonStamp) return;
    this.buttonStamp=stamp;
    this.buttons.forEach(button=>button.remove());
    this.buttons=[];
    g.remove(this.ribbons);
    this.ribbons=g.sprite(undefined,this.ui);
    for(const control of controls) {
      const x=control.primary ? controls.length===1?225:299 : 86;
      const width=control.primary?250:138;
      const why=control.why || (this.busy?w.text('resolving'):'');
      const label=control.key==='swapArrow' && chargeLabel ? chargeLabel : w.text(control.key);
      const button=w.ui.button(label,{x,y:buttonY,width,height:this.swapHints?44:56,layer:this.ribbons,
        role:control.primary?'primary':'secondary',size:control.primary?24:18,disabled:!!why,why},
        ()=>{if(!this.busy && !w.pause.paused && !g.asking) this.activateControl(control.id);});
      this.buttons.push(button);
      if(this.keyFocus && this.focus==='controls' && this.focusButton===control.id) {
        g.sprite(gr=>gr.lineStyle(2,paper).drawRoundRect(x-width/2+5,buttonY-21,width-10,42,5),this.ribbons);
      }
    }
  }
  private castReason() {
    const card=cardOf(state.player.hand[this.selectedCard]);
    if(!card) return this.w.text('selectCard');
    const p=previewCard(this.selectedCard,'player');
    if(p?.missing) return shortage(this.w,card.elem,p.missing);
    if(!state.player.castsLeft) return this.w.text('castsUsed');
    return canPlay(this.selectedCard)?'':this.w.text('noTarget');
  }
  private renderHand() {
    // Keep the paid print in its old slot until the cast reaches the other side.
    if(this.flow.paying) return;
    const {g,w} = this;
    const row = this.row('player');
    const ids = row.hand, available = row.energy;
    const stamp = [ids,row.tempHand,available,state.intent,state.active,state.player.castsLeft,
      state.player.lastElement,state.player.turnTag,state.player.cascaded,state.player.growth,
      state.foe.chill,state.foe.hp,state.foe.block,state.foe.counter,state.player.hp,
      this.intents.map(p=>[p.id,p.preview.cost,p.preview.hits,p.available,p.paid,p.targets,factors(w,p.preview)]),
      this.fundedPreview,this.selectedCard,this.tutorial?.type==='play' ? this.tutorial.index : -1].join('|');
    if (stamp === this.handStamp) return;
    this.handStamp = stamp;
    const funded=this.newlyFunded;
    this.newlyFunded=-1;
    this.handTiles=[];
    g.remove(this.handLayer);
    this.handLayer = g.sprite(undefined, this.ui);
    this.handLayer.y=168;
    if (state.active === 'foe' || ids.length === 0) {

      for (let slot=0;slot<this.intents.length;slot++) {
        const entry=this.intents[slot], c=entry && cardOf(entry.id);
        if(!c) continue;
        const x = 18+slot*211, width=this.intents.length===1 ? 414 : 202;
        const panel = g.sprite(p=>p.beginFill(entry.paid?0x382e27:0x242528).drawRoundRect(0,0,width,59,5).endFill()
          .lineStyle(entry.paid?1.6:1,entry.paid?elementRules[c.elem].color:0x705a42).drawRoundRect(0,0,width,59,5),this.handLayer);
        panel.x=x; panel.y=5;
        this.art.picture(panel,c.slot,32,29,49,44);
        this.fit(this.caption(getName(c,w,'intent'),61,12,14,elementRules[c.elem].color,'left',panel,true),width-69);
        const fee=this.costText(c,entry.preview,entry.available,entry.paid,true);
        this.fit(this.caption(fee,61,29,12,elementRules[c.elem].color,'left',panel),width-69);
        this.fit(this.caption(this.intentEffect(c,entry,true),61,46,12,paper,'left',panel),width-69);
      }
      return;
    }
    ids.forEach((id, i) => {
      const c = cardOf(id); if (!c) return;
      const {x,width:cw}=handSlot(ids.length,i);
      const p=state.player.hand[i]===id ? previewCard(i,'player') : null;
      const ready=!!p && available[c.elem]>=p.cost && canPlay(i);
      const chosen=this.selectedCard===i;
      const taught=this.selectedCard<0 && this.tutorial?.type==='play' && this.tutorial.index===i && ready;
      const active=chosen || taught;
      const color=elementRules[c.elem].color;
      const spark=ready && id==='spark' && c.elem===0;
      const border=active?0xffe09a:ready?color:0x466577;
      const tile=g.sprite(gr=>{
        if(spark) {
          // Lacquer under the print, with two brass petals folded around the foot.
          gr.beginLinearGradientFill(0,29,0,70,[
            {offset:0,color:chosen?0xfff1bb:0x9c3020,alpha:1},
            {offset:1,color:chosen?0xffc056:0x481420,alpha:1}
          ]).drawRoundRect(-cw/2,0,cw,70,7).endFill();
          for(const sign of [-1,1]){
            const edge=sign*cw/2;
            gr.beginFill(chosen?0x93291a:0xffbe54)
              .moveTo(edge,45).curveTo(edge-sign*2,61,edge-sign*15,68)
              .lineTo(edge-sign*4,67).lineTo(edge,62).lineTo(edge,45).endFill();
          }
        } else gr.beginFill(chosen?0xffdf9b:ready?0x0d3340:0x0b222e).drawRoundRect(-cw/2,0,cw,70,7).endFill();
        gr.lineStyle(active?2.5:1.2,border).drawRoundRect(-cw/2,0,cw,70,7);
        if(active) gr.lineStyle(0).beginFill(border).moveTo(-6,70).lineTo(6,70).lineTo(0,75).lineTo(-6,70).endFill();
      },this.handLayer);
      tile.x=x; tile.y=0;
      this.handTiles[i]=tile;
      if(i===funded)this.flow.fund(c.elem,paidAt(ids.length,i),tile);
      if(taught && !g.reducedMotion) {
        const crest=g.sprite(p=>p.lineStyle(2.4,0xfff2b1).drawRoundRect(-cw/2,0,cw,70,6),tile);
        g.tween(crest).to({scaleX:1.08,scaleY:1.04,alpha:0},.38,'quadOut');
      }
      const estimate=c.hits && p ? '↗ '+p.damage : cardPips(c,w);
      const name=getName(c,w,'hand');
      const cost=p?.cost??c.cost;
      const accessible=[name,w.text('cost')+' '+cost+' '+elementName(w,c.elem),c.hits && p?w.text('damage')+' '+p.damage:estimate,
        p?.missing?shortage(w,c.elem,p.missing):''].filter(Boolean).join(' · ');
      w.tag(tile,{id:'hand-'+i,label:accessible,role:'card'});
      this.art.picture(tile,c.slot,0,17,cw-5,29,'cover').alpha=ready?1:.44;
      const marked=p?.chain || p?.sameOrigin;
      const left=-cw/2+4;
      g.sprite(gr=>gr.beginFill(marked?0x523b17:0x031720,.96).drawRoundRect(left,4,36,22,6).endFill()
        .lineStyle(marked?2:1,color).drawRoundRect(left,4,36,22,6),tile);
      this.art.bead(tile,c.elem,left+10,15,17,17);
      const last=state.player.lastElement;
      const inherits=ready && last!=null && elementRules[last]?.generates===c.elem;
      if(i===this.fundedPreview || inherits || active){
        const edge=g.sprite(gr=>{
          gr.lineStyle(1.6,0xffdfa0).moveTo(-3,9).lineTo(-3,4).lineTo(2,0).lineTo(11,0)
            .moveTo(26,24).lineTo(34,24).lineTo(39,19).lineTo(39,13);
          if(inherits)gr.lineStyle(0).beginFill(elementRules[last!].color)
            .moveTo(5,26).lineTo(15,22).lineTo(25,26).lineTo(15,29).lineTo(5,26).endFill();
        },tile);
        edge.x=left;edge.y=3;
      }
      this.fit(this.caption(String(cost),left+26,15,16,marked?brass:paper,'center',tile,true),16);
      if(row.tempHand[i]) {
        g.sprite(gr=>gr.beginFill(ink,.93).drawCircle(cw/2-11,12,8).endFill()
          .lineStyle(1.8,0xffdb89).drawCircle(cw/2-11,12,5),tile);
      } else if(marked || chosen) {
        const x=cw/2-12;
        g.sprite(gr=>gr.beginFill(ink,.95).drawRoundRect(x-10,4,20,21,4).endFill(),tile);
        this.fit(this.caption(w.language==='en'?markName(w,c.elem)[0]:markName(w,c.elem),x,14,16,color,'center',tile,true),17);
      }
      const fg=chosen?ink:ready?paper:0xc2ced1;
      this.fit(this.caption(name,0,41,16,fg,'center',tile,true),cw-7);
      const value=p && available[c.elem]<cost ? available[c.elem]+'/'+cost : estimate;
      this.fit(this.caption(value,0,59,16,chosen?ink:spark?0xffe18e:ready?color:0xb5c7d1,'center',tile,true),cw-6);
      g.onTap(tile,()=>{
        if(!this.cover && !this.busy && !this.drag && state.active==='player' && !this.w.pause.paused && !g.asking) this.chooseCard(i);
      },{name:accessible});
    });
  }
  private showLoss(i:0|1,after:number) {
    const bar=this.hpBars[i],loss=this.previewBars[i];
    const end=after/(i?state.foe:state.player).maxHp;
    loss.visible=bar.scaleX>end;
    if(!loss.visible)return;
    loss.x=bar.x+98*end;
    loss.scaleX=bar.scaleX-end;
  }
  private render() {
    this.updateHud();
    this.renderHand();
    // Keep the promised slice gold through the wind-up. Its outer edge follows
    // the live bar on each hit, including split damage and a counterattack.
    if(this.pendingVitals && this.pendingRow?.side==='player'){
      this.showLoss(0,state.player.hp);
      this.showLoss(1,state.foe.hp);
    }
  }
  private goto(id: string) {
    this.scenePending = true;
    void this.ready().then(() => {
      if (arena === this && !this.ui.isDisposed) return this.w.scenes.goto(id);
    });
  }
  begin(restart = false) {
    if (!this.title || this.busy) return;
    if (this.saved && !restart) {
      if (!restore(this.saved)) return;
    } else if (restart) startRun(this.g.random.int(1, 2147483646));
    cue(this.g,'select');
    this.w.progress.save(journeySlot(this.w),snapshot());
    this.goto(currentScene());
  }
  private enqueue(delay: number, run: () => void) { this.sequence.push({ delay, run }); }
  private committed() {
    this.clearSwapHints();
    this.resolvingIntent = null;
    this.waveLine='';
    this.pendingRow = null;
    this.pendingVitals = null;
    this.w.progress.save(journeySlot(this.w),snapshot());
    const next=currentScene();
    if(next!=='battle'){
      if(next==='reward'){
        cue(this.g,'win');
          if(!this.lights.active) this.g.flash(0xfac16a,.15);
        this.w.emitEvent('milestone',getName(stageAt(state.stageIndex),this.w,'gate'));
      }
      if(!this.lights.holdingFinale && !this.lights.active) this.goto(next);
      return;
    }
    if (this.title) { this.goto('battle'); return; }
    this.render();
  }
  private flyCard(id: string, actor: Side, x: number, y: number, reserve: boolean) {
    const card = cardOf(id);
    if (!card) return;
    const row = this.row(actor);
    const n = Math.max(1,row.hand.length);
    const handX = 225 + Math.min(88,420/n)*(n-1)/2;
    const dest = actor==='foe' ? {x:reserve?294:225,y:reserve?52:93} :
      reserve ? {x:421,y:151} : {x:handX,y:202};
    if(this.g.reducedMotion) { cue(this.g,'drop'); return; }
    const leaf = this.art.picture(this.ui,card.slot,x,y,44,49);
    leaf.rotation = -14;
    this.g.tween(leaf).to({x:(x+dest.x)/2,y:Math.min(y,dest.y)-22,rotation:3},.15,'quadOut')
      .to({...dest,scaleX:.67,scaleY:.67,rotation:0},.17,'quadOut');
    this.g.after(.35,()=>{if(!leaf.isDisposed) this.g.remove(leaf);});
    cue(this.g,'drop');
  }
  private animateWaves(actor: Side, result: Exchange, seeds:number[]=[]) {
    const {g,w} = this;
    const row = this.row(actor);
    for (const [waveIndex,wave] of result.waves.entries()) {
      this.enqueue(.151,()=>{
        const en=w.language==='en';
        const chain=waveIndex ? (en?'Chain × ':'连消 × ')+(waveIndex+1) : (en?'Clear ':'消除 ')+wave.cleared.length+(en?'':' 珠');
        const gain=readClear(wave.before,wave.cleared,row);
        this.waveLine=chain+'   ·   '+this.gainLine(gain.gains);
        this.lastGain='';
        const order=this.flow.ignite(wave.cleared,wave.before,waveIndex,actor==='foe',en,
          gain.gains,waveIndex===0?seeds:[]);
        this.board.clear(order,waveIndex);
        cue(g,waveIndex || wave.cleared.length>=4?'cascade':'match',wavePitch(waveIndex));
      });
      this.enqueue(.133,()=>this.board.fall(wave.cleared,wave.after));
      this.enqueue(wave.drops?.length ? .33 : .126,()=> {
        const gain=readClear(wave.before,wave.cleared,row);
        // The pending hand still has its pre-credit balance. Only light a real threshold.
        const funded=actor==='player' && state.player.castsLeft && !g.reducedMotion ?
          row.hand.findIndex((id,i)=>{
            const c=cardOf(id);
            if(!c || state.player.hand[i]!==id || !canPlay(i))return false;
            const price=previewCard(i,'player')!.cost;
            return row.energy[c.elem]<price && gain.energy[c.elem]>=price;
          }) : -1;
        const balances:string[]=[];
        for(const [elem,n] of gain.gains) {
          balances.push(elementName(w,elem)+' '+row.energy[elem]+' → '+gain.energy[elem]);
          row.energy[elem]=gain.energy[elem];
          const label=this.labels[(actor==='foe'?'foeE':'e')+elem];
          if(!g.reducedMotion && n) {
            label.scaleX=label.scaleY=1.36;
            g.tween(label).to({scaleX:1,scaleY:1},.19,'quadOut');
          }
        }
        this.lastGain=balances.join('   ·   ');
        const previous = row.dropPips;
        row.dropPips=(previous+wave.cleared.length)%6;
        for(const [j,id] of (wave.drops??[]).entries()) {
          const cell=wave.cleared[5-previous+6*j];
          const from=cellPoint(cell,this.title?titleLayout:battleLayout);
          const full=row.hand.length>=6;
          if(full) row.reserve.push(id);
          else {row.hand.push(id); row.tempHand.push(true);}
          this.flyCard(id,actor,from.x,from.y,full);
        }
        this.newlyFunded=funded;
        if(wave.drops?.length) {
          const names=wave.drops.map(id=>getName(cardOf(id),w,'hand'));
          this.lastGain+=(w.language==='en'?'   ·   Draw ':'   ·   落牌 ')+names.join(' / ');
        } else cue(g,'energy',wavePitch(waveIndex));
      });
    }
    this.enqueue(.03,()=>{
      this.board.sync(state.board);
      if(result.reshuffled) {cue(g,'shuffle');this.showNotice(w.text('reshuffle'));}
    });
  }
  private effect(kind: string, side: Side, value: number, elem: number, linkedHit=false) {
    const {g,w} = this;
    const x = side==='foe'?388:59;
    const v = this.pendingVitals?.[side];
    const popup = (text: string,color: number,y=140,size=17) =>
      w.juice.popup(x,y,text,{color,size,rise:17});
    switch(kind) {
      case 'retaliate':
        if(this.pendingVitals) this.pendingVitals[opposite(side)].counter=0;
        this.actors.act(opposite(side),'attack');
        cue(g,'counter');
        popup(w.text('counter')+' '+value,elementRules[1].color,107);
        break;
      case 'damage':
        if(v) v.hp-=value;
        this.actors.act(side,v?.hp===0?'die':'hit');
        const finale=lastGateCue(state,side,v?.hp,g.reducedMotion);
        if(finale) {
          this.lights.lastGate(finale,stageAt(state.stageIndex).victoryBackdrop);
          this.lamps.forEach(lamp=>{lamp.alpha=1;});
        }
        if(!linkedHit) cue(g,'hit');
        if(!finale)this.flow.contact(side,elem,false);
        if(!g.reducedMotion && !linkedHit && !finale) {
          g.shake(value>=6?4:2,.13);
          if(value>=6) g.hitStop(value>=10?.05:.025);
        }
        // A small fire hit fits above the tongs, clear of the changing HP readout.
        if(side==='foe' && elem===0 && !linkedHit && value<10){
          w.juice.popup(365,60,'−'+value,{color:paper,size:23,rise:11});
        } else popup('−'+value,linkedHit && !g.reducedMotion?0xffe09b:paper,134,linkedHit && !g.reducedMotion?39:23);
        w.emitEvent('hit',w.text('damage')+' '+value);
        break;
      case 'absorb':
      case 'pierce':
        if(v) v.block-=value;
        cue(g,kind==='pierce'?'break':'guard');
        if(kind==='absorb') this.actors.act(side,'guard');
        this.flow.contact(side,elem,kind==='absorb');
        popup(w.text(kind==='pierce'?'armorBreak':'shield')+' −'+value,elementRules[2].color,148);
        break;
      case 'critical':
        popup(w.text('critical')+' ×'+value,elementRules[1].color,106);
        break;
      case 'block':
      case 'counter':
      case 'chill':
      case 'growth':
        if(v) v[kind]+=value;
        if(kind==='block')this.flow.contact(side,elem,true);
        cue(g,kind==='growth'?'grow':kind==='chill'?'shift':'guard');
        popup(w.text(kind==='block'?'shield':kind)+' +'+value,elementRules[kind==='growth'?4:kind==='chill'?3:1].color);
        break;
      case 'heal':
        if(v) v.hp+=value;
        cue(g,'grow'); popup('+'+value,elementRules[4].color,124,23);
        if(!g.reducedMotion) g.burst(x,134,{color:elementRules[4].color,count:7,size:2,life:.35});
        break;
      case 'reduce':
        if(v) v.chill=0;
        cue(g,'shift'); popup(w.text('chill')+' −'+value,elementRules[3].color,108);
        break;
    }
  }
  private resetTargets() {
    this.targetMode=null;
    this.board.waterChoices([],[]);
  }
  private refreshTargets() {
    const mode=this.targetMode;
    if(!mode) return;
    const plans=mode.plans.filter(({group})=>mode.picked.every(i=>group.includes(i)));
    const choices=plans.flatMap(plan=>plan.group);
    const scoring=new Set(plans.filter(plan=>plan.cells.length).flatMap(plan=>plan.group));
    this.board.waterChoices(choices,mode.picked,scoring);
  }
  private showLink(actor:Side, p:CardPreview, generationFrom:number|null) {
    const w=this.w, g=this.g;
    const bonded = p.sameOrigin || p.chain;
    const light=generationCue(generationFrom,g.reducedMotion);
    if(light) {
      this.lights.generation(light,w.text('generating'));
      cue(g,'generation');
      w.emitEvent('milestone',w.text('generating'));
    }
    if (!bonded && !p.generating && !p.overcoming) return;
    const x = actor==='player' ? 104 : 346;
    if (bonded && !g.reducedMotion && light?.kind!=='glow') {
      const seal=this.art.picture(this.ui,p.chain?bondRules.chain.slot:bondRules.origin.slot,x,117,30,30);
      g.tween(seal).to({y:94,scaleX:1.18,scaleY:1.18},.21,'quadOut').to({alpha:0},.37,'quadOut');
      g.after(.64,()=>{if(!seal.isDisposed) g.remove(seal);});
      g.burst(x,117,{color:brass,count:8,size:2,life:.26});
    }
    if(generationFrom===null) cue(g,'link');
    this.showNotice(factors(w,p),bonded?1.6:1.1);
  }
  private cast(index: number, targets?: number[]): boolean {
    const {g,w}=this, actor=state.active, who=state[actor];
    const card=cardOf(who.hand[index]);
    if(!card) return false;
    if(!canPlay(index)) {
      cue(g,'return');
      const need=previewCard(index,actor)?.missing ?? 0;
      const reason=need>0?shortage(w,card.elem,need):!who.castsLeft?w.text('castsUsed'):w.text('noTarget');
      this.showNotice(reason); w.ui.toast(reason);
      return false;
    }
    if(card.targets && !targets && actor==='player' && !w.autoplay) {
      const options=targetOptions(index);
      if(!options.length) {cue(g,'return');this.showNotice(w.text('noTarget'));return false;}
      this.selectedCard=index;
      this.focus='board';
      const plans=waterPlans(state.board,options,forecastCast(card,who,state.foe,'player'));
      this.targetMode={plans,picked:[]};
      this.focusCell=plans[0].group[0];
      this.keyFocus=true;
      this.refreshTargets();
      cue(g,'select');
      this.render();
      return true;
    }
    const before=rowOf(who);
    const fee=actor==='player'?paidAt(before.hand.length,index):{x:50,y:202};
    const converted=state.board.slice();
    for(const i of targets??[]) converted[i]=3;
    const vitals={player:{...state.player},foe:{...state.foe}};
    const result=castCard(index,targets);
    if(!result) {cue(g,'return');this.showNotice(w.text('noTarget'));return false;}
    this.startLevel(); // The playable title can commit the first card before entering battle.
    const stats=this.levelStats();
    if(result.preview.sameOrigin || result.preview.chain) {
      w.commercial.track('bond_triggered',{...stats,actor,card:card.id,bond:result.preview.sameOrigin?'origin':'chain'});
    }
    if(result.generationFrom!==null) {
      w.commercial.track('element_generation',{...stats,actor,card:card.id,from:elementRules[result.generationFrom].id,
        to:elementRules[card.elem].id,damageBoost:result.preview.generating});
    }
    if(currentScene()!=='battle') {
      w.commercial.track(state.outcome==='lost'?'level_lose':'level_win',stats);
    }
    if(actor==='foe') this.resolvingIntent={id:card.id,preview:result.preview,
      available:before.energy[card.elem],paid:true,targets:targets?.slice()};
    this.resetTargets();
    this.selectedCard=-1;
    this.pendingVitals=vitals;
    this.pendingRow={side:actor,row:before};
    before.energy[card.elem]-=result.preview.cost;
    before.hand.splice(index,1);
    before.tempHand.splice(index,1);
    const next=before.reserve.shift();
    if(next) {
      before.hand.push(next);before.tempHand.push(true);
      this.flyCard(next,actor,actor==='foe'?294:425,actor==='foe'?52:148,false);
    }
    if(actor==='player') {
      const paid=result.preview.cost, remaining=before.energy[card.elem];
      this.waveLine=getName(card,w,'hand')+'   ·   '+elementName(w,card.elem)+' '+(remaining+paid)+' → '+remaining;
      if(card.hits) this.lastGain=w.text('damage')+' '+hitTotal(result.preview)+'   ·   '+
        (w.language==='en'?'Foe HP ':'敌方生命 ')+vitals.foe.hp+' → '+state.foe.hp;
    }
    this.actors.act(actor,card.kind==='block'?'guard':'attack');
    cue(g,'cast');
    const foeId=actorAt('foe',state.stageIndex).id;
    if(!this.spokeTechnique) {
      const speech=foeId==='smith' && actor==='player' && result.preview.overcoming ? ['voice-smith-hit','lineSmithHit'] as const :
        foeId==='mason' && actor==='foe' && card.block ? ['voice-mason-shield','lineMasonShield'] as const :
        foeId==='boatman' && actor==='foe' && result.exchange ? ['voice-boat-shift','lineBoatShift'] as const : null;
      if(speech) {
        this.spokeTechnique=true;
        speak(w,speech[0]);
        this.showNotice(w.text(speech[1]),2.3);
      }
    }
    this.timeLeft=.14;
    if(result.generationFrom!==null || result.preview.overcoming || result.preview.chain || result.preview.sameOrigin) {
      this.enqueue(.12,()=>this.showLink(actor,result.preview,result.generationFrom));
    } else this.timeLeft=.25;
    const hand=actor==='player' && !g.reducedMotion && !(w.autoplay && g.timeScale>=8) && this.handTiles[index]
      ? {fold:turnHand(this.handTiles,index,before.hand.length),wick:this.actors.wick} : undefined;
    this.flow.cast(actor,card.elem,fee,card.kind==='attack',this.timeLeft===.14 ? .26 : .25,hand);
    for(const item of result.effects) {
      if(item.kind==='shift') {
        this.enqueue(.23,()=>{cue(g,'shift');this.board.convert(targets??[],converted);});
        if(result.exchange) this.animateWaves(actor,result.exchange,targets);
      } else {
        const beat=item.kind==='damage' ? .39 : item.kind==='critical' ? .14 : item.kind==='pierce' ? .20 : .13;
        this.enqueue(beat,
          ()=>this.effect(item.kind,item.side,item.value,card.elem,result.preview.generating && item.side!==actor));
      }
    }
    if(actor==='foe') {
      // Keep the paid promise visible through the guard or attack returning to rest.
      const duration=this.timeLeft+this.sequence.reduce((total,segment)=>total+segment.delay,0);
      if(duration<.62) this.enqueue(.62-duration,()=>{});
    }
    this.enqueue(0,()=>{
      if(currentScene()!=='battle') this.actors.act(state.outcome==='lost'?'foe':'player','cheer');
      this.committed();
    });
    this.render();
    return true;
  }
  action(action: ArenaAction): boolean {
    const {g,w}=this;
    if(this.busy || currentScene()!=='battle' || w.pause.paused) return false;
    if(this.title && this.saved) {this.begin();return true;}
    const actor=state.active;
    this.selectedBead=this.hover=-1;
    this.notice=this.lastGain='';
    if(action.type==='play') return this.cast(action.index,action.targets);
    if(action.type==='swap') {
      if(!adjacent(action.a,action.b)) return false;
      if(!state[actor].swapsLeft) {cue(g,'return');this.showNotice(w.text('swaps',{n:0}));return false;}
      const before=rowOf(state[actor]);
      const firstLight=actor==='player' && state.stageIndex===0 && state.playerCleared===0;
      const result=swap(action.a,action.b);
      this.board.exchange(action.a,action.b,!!result);
      this.timeLeft=result ? .106 : .255;
      if(!result) {
        cue(g,'return');this.showNotice(w.text('invalid'));
        w.emitEvent('miss',w.text('invalid'));return false;
      }
      this.pendingRow={side:actor,row:before};
      this.startLevel();
      cue(g,'swap');
      if(firstLight && result.waves[0].cleared.some(i=>result.waves[0].before[i]===0)) {
        speak(w,'voice-keeper-start');this.showNotice(w.text('lineKeeperStart'),1.4);
      }
      this.animateWaves(actor,result,[action.b,action.a]);
      this.enqueue(0,()=>this.committed());
    } else {
      this.resetTargets();
      const incoming=opposite(actor), oldHp=state[incoming].hp;
      this.startLevel();
      const shuffled=endTurn();
      this.selectedCard=-1; this.timeLeft=.26; cue(g,incoming==='player'?'turn-back':'turn');
      if(incoming==='player') {
        if(shuffled) this.enqueue(.12,()=>cue(g,'shuffle'));
        this.enqueue(.08,()=>cue(g,'card'));
      }
      const healed=state[incoming].hp-oldHp;
      if(healed>0) this.enqueue(.25,()=>this.effect('heal',incoming,healed,4));
      this.enqueue(0,()=>this.committed());
    }
    this.render();
    return true;
  }
  private chooseCell(i: number) {
    if (i<0) return;
    this.focusCell=i; this.focus='board';
    if(this.targetMode) {
      const mode=this.targetMode;
      if(mode.picked.includes(i)) {mode.picked=[]; this.notice=''; cue(this.g,'select');}
      else {
        const picked=[...mode.picked,i];
        const plan=aimWater(mode.plans,mode.picked,i);
        if(!plan) {cue(this.g,'return');this.showNotice(this.w.text('noTarget'));return;}
        if(picked.length===plan.group.length) {this.action({type:'play',index:this.selectedCard,targets:plan.group});return;}
        mode.picked=picked;
        this.focusCell=plan.group.find(cell=>!picked.includes(cell)) ?? i;
        this.notice='';
        cue(this.g,'select');
      }
      this.refreshTargets(); this.render(); return;
    }
    if(!state.player.swapsLeft) {cue(this.g,'return');this.showNotice(this.w.text('swaps',{n:0}));return;}
    if (this.selectedBead>=0 && adjacent(this.selectedBead,i)) {
      this.action({type:'swap',a:this.selectedBead,b:i}); return;
    }
    cue(this.g,'select');
    this.selectedBead = this.selectedBead===i ? -1 : i;
  }
  private chooseCard(i: number, confirm = true) {
    if(this.targetMode) return;
    if (i<0 || i>=state.player.hand.length) return;
    if (this.title && this.saved) { this.begin(); return; }
    this.focus='hand'; this.selectedBead=-1;
    if (confirm && this.selectedCard===i) {
      if(this.charge) { this.selectedCard=-1; this.focus='board'; this.render(); return; }
      this.action({type:'play',index:i}); return;
    }
    this.selectedCard=i; this.notice=''; cue(this.g,'select'); this.render();
    const reason=this.castReason();
    if(confirm && reason && !this.charge) this.w.ui.toast(reason);
  }
  private activateControl(which: number) {
    if(this.targetMode && which===0) {this.chooseCell(this.focusCell);return;}
    if(this.targetMode) {this.resetTargets();this.notice='';this.focus='hand';cue(this.g,'return');this.render();return;}
    if(this.title) {
      if(which===0 && this.saved) {
        void this.g.confirm(this.w.text('restartAsk'),{yes:this.w.text('restart'),no:this.w.text('cancel')})
          .then(ok=>{if(ok && !this.ui.isDisposed) this.begin(true);});
        return;
      }
      if(which===0 && !this.saved && this.selectedCard>=0) this.action({type:'play',index:this.selectedCard});
      else this.begin(which===0 && !!this.saved);
      return;
    }
    if(which===0 && this.charge) {
      const {a,b}=this.charge;
      this.action({type:'swap',a,b});
      return;
    }
    if(which===0 && this.selectedCard<0) {
      const ready=this.tutorial?.type==='play'?this.tutorial.index:state.player.hand.findIndex((_,i)=>canPlay(i));
      if(ready>=0) this.chooseCard(ready,false);
      else if(this.tutorial?.type==='swap') {
        const {a,b}=this.tutorial;
        this.action({type:'swap',a,b});
      } else if(state.player.swapsLeft) {
        this.focus='board'; this.keyFocus=true;
        this.selectedBead=this.focusCell;
        this.showNotice(this.w.text('swapNeighbor'));
        cue(this.g,'select');
      }
      return;
    }
    if(which===0) this.action({type:'play',index:this.selectedCard});
    else this.action({type:'end'});
  }
  private cancelDrag() {
    this.board.release();
    this.drag=null;
    this.hover=-1;
  }
  private pointer() {
    const p=this.g.pointer;
    const layout=this.title ? titleLayout : battleLayout;
    const i=cellAt(p.x,p.y,layout);
    if(p.pressed) {
      this.keyFocus=false;
      this.cancelDrag();
      if(i>=0) {
        this.drag={i,x:p.x,y:p.y,moved:false};
        this.notice='';
        this.focus='board';
      }
    }
    const drag=this.drag;
    if(!drag) return;
    if(this.g.keys.pressed('Backspace','pad:b','x') || (!p.down && !p.released)) {
      this.cancelDrag();
      return;
    }
    const dx=p.x-drag.x,dy=p.y-drag.y;
    const swiping=Math.max(Math.abs(dx),Math.abs(dy))>=23;
    drag.moved ||= swiping || i<0;
    const dest=i<0 || this.targetMode ? -1 : swapDest(drag.i,dx,dy,layout.pitch);
    this.hover=dest;
    if(!p.released) {
      if(!this.targetMode && state.player.swapsLeft && i>=0 && (!swiping || dest>=0))
        this.board.track(drag.i,dx,dy,dest);
      else this.board.release();
      return;
    }
    this.drag=null;
    this.hover=-1;
    if(dest>=0 && state.player.swapsLeft) {
      this.focusCell=dest;
      this.action({type:'swap',a:drag.i,b:dest});
      return;
    }
    this.board.release();
    if(!drag.moved && i===drag.i) this.chooseCell(i);
    else if(!this.targetMode && dest>=0) this.showNotice(this.w.text('swaps',{n:0}));
    else if(this.targetMode) this.keyFocus=true;
  }
  private keyboard() {
    const k=this.g.keys;
    if(k.pressed('Backspace','pad:b','x')) {
      if(this.targetMode) this.activateControl(1);
      else {
        this.selectedBead=this.selectedCard=-1;
        this.focus='board'; this.notice=''; cue(this.g,'return');
      }
      return;
    }
    if(k.pressed('Tab','pad:rb')) {
      this.keyFocus=true;
      this.focus=this.targetMode ? this.focus==='board'?'controls':'board' :
        this.focus==='board'?'hand':this.focus==='hand'?'controls':'board';
      if(this.focus==='hand' && state.player.hand.length) this.chooseCard(Math.max(0,this.selectedCard),false);
      this.focusButton=this.title?1:this.buttons.length>1?0:1;
      this.hudStamp=''; this.render(); return;
    }
    for(let i=0;i<6;i++) if(k.pressed(String(i+1))) {
      this.keyFocus=true; this.chooseCard(i); return;
    }
    const dx=Number(k.pressed('right','pad:right'))-Number(k.pressed('left','pad:left'));
    const dy=Number(k.pressed('down','pad:down'))-Number(k.pressed('up','pad:up'));
    if(dx||dy) {
      this.keyFocus=true;
      if(this.focus==='board') {
        const dest=neighbor(this.focusCell,dx,dx?0:dy);
        if(dest>=0) this.focusCell=dest;
      } else if(this.focus==='hand') {
        const n=state.player.hand.length;
        if(n) this.chooseCard((Math.max(0,this.selectedCard)+dx+dy+n)%n,false);
      } else this.focusButton=this.buttons.length>1 ? 1-this.focusButton : 1;
      this.render();
    }
    if(k.pressed('space','pad:y')) {
      if(this.targetMode) this.activateControl(1); else if(this.title) this.begin(); else this.action({type:'end'}); return;
    }
    if(k.pressed('enter','pad:a')) {
      if(this.title && !this.keyFocus && this.selectedBead<0 && this.selectedCard<0) { this.begin(); return; }
      this.keyFocus=true;
      if(this.focus==='board') this.chooseCell(this.focusCell);
      else if(this.focus==='hand') this.chooseCard(Math.max(0,this.selectedCard));
      else this.activateControl(this.focusButton);
    }
  }
  update(dt: number) {
    this.t+=dt;
    const realDt=dt/Math.max(.01,this.g.timeScale);
    if(state.levelSeconds!==null && currentScene()==='battle' && !this.w.pause.paused && !this.scenePending) {
      state.levelSeconds+=realDt;
    }
    this.lights.step(realDt);
    this.actors.step(this.lights.finale && !this.g.reducedMotion ? realDt*.53 : dt);
    this.flow.step(dt);
    if(this.scenePending) return;
    if(this.cover){
      this.cover.update(this.t,!this.busy && !this.w.pause.paused && !confirmingJourney() && !this.g.asking);
      return;
    }
    // At Wing's 8x transport ceiling, trim the resting beats between actions
    // in the fast review. The opening and all interactive play keep their score.
    let elapsed=dt*(this.w.autoplay && this.g.timeScale>=8 ? 1.8 : 1);
    while(this.sequence.length && elapsed>=this.timeLeft) {
      elapsed-=this.timeLeft;
      const next=this.sequence.shift()!;
      this.timeLeft=next.delay;
      next.run();
      if (this.scenePending) return;
    }
    this.timeLeft=Math.max(0,this.timeLeft-elapsed);
    if(this.notice && this.t>=this.noticeEnds) { this.notice=''; this.hudStamp=''; }
    if(this.drag && (this.busy || this.w.pause.paused || confirmingJourney() || this.g.asking)){
      this.cancelDrag();
    }
    if(!this.busy && currentScene()==='battle' && state.active==='player' && !this.w.pause.paused && !confirmingJourney() && !this.g.asking && !this.w.autoplay) {
      this.pointer();
      if(!this.busy && !this.drag) this.keyboard();
      if (this.scenePending) return;
    }
    if(!this.busy && !this.title && currentScene()!=='battle' && !this.lights.holdingFinale && !this.lights.active) {
      this.goto(currentScene());
      return;
    }
    this.render();
    const move=this.charge ?? (this.selectedCard<0 && this.tutorial?.type==='swap'?this.tutorial:null);
    const showMove=move && !this.drag && this.selectedBead<0;
    this.board.mark(this.targetMode?-1:this.drag?.i ?? this.selectedBead,
      this.targetMode?(this.drag?.i ?? this.focusCell):this.hover>=0?this.hover:this.keyFocus&&this.focus==='board'?this.focusCell:-1,
      showMove ? move : null,this.t);
  }
}

export function setupArena(game: PlayGame,w: WingContext,title: boolean) {
  arena?.dispose();
  arena=new Arena(game,w,title);
  if(!title && currentScene()==='battle' && arena.startLevel()) w.progress.save(journeySlot(w),snapshot());
  return arena.ready();
}
export function updateArena(dt: number,_game: PlayGame,_w: WingContext) { arena?.update(dt); }
export function performAction(_game: PlayGame,_w: WingContext,action: ArenaAction): boolean { return arena?.action(action) ?? false; }
export function isArenaBusy() { return !arena || arena.busy; }
export function arenaLightCue() {return arena?.lightCue ?? 'idle';}
export function enterTitleBattle() { arena?.begin(); }
export function registerBattle(w: WingContext) {
  w.scenes.register('battle',{label:w.text('gate',{n:1}),icon:'▦',setup:(g,wing)=>setupArena(g,wing,false),update:updateArena});
}


export function showArrival(words:string) { arena?.showNotice(words,2.25); }

export function refreshArenaControls() { arena?.refreshControls(); }
