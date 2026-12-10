import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { adjacent } from '../board.ts';
import { actorAt, bondRules, cardOf, cards, elementRules, isFinalStage, stageAt, stageCount, tuning, type Card } from '../data.ts';
import { canPlay, castCard, currentScene, endTurn, previewCard, restore, snapshot, startRun, swap, targetOptions, type CardPreview, type Exchange } from '../rules.ts';
import { forecastIntent } from '../policy.ts';
import { openingGuide, type OpeningGuide } from '../tutorial.ts';
import { state, type Fighter, type GameState, type Side } from '../state.ts';
import { cue, speak } from '../sound.ts';
import { makeActors } from './actors.ts';
import { generationCue, lastGateCue } from '../light-cue.ts';
import { FiveLights } from './five-lights.ts';
import { journeySlot, savedJourney } from '../stage.ts';
import { bondHint, elementName, factors, generationHint, hitTotal, markName, shortage } from './card-readout.ts';
import { confirmingJourney, lanternTheme } from './interface.ts';
import { MatchFlow } from './match-flow.ts';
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
  private ui: Sprite;
  private flow: MatchFlow;
  private cover?: ReturnType<typeof nightWatch>;
  private labels: Record<string, PlayText> = {};
  private hpBars: Sprite[] = [];
  private intentPanel!: Sprite;
  private intents: IntentCard[] = [];
  private resolvingIntent: IntentCard | null = null;
  private feeMarker!: Sprite;
  private sequence: Segment[] = [];
  private timeLeft = 0;
  private scenePending = false;
  private selectedCard = -1;
  private selectedBead = -1;
  private tutorial: OpeningGuide | null = null;
  private focus: Focus = 'board';
  private focusCell = 45;
  private focusButton = 1;
  private keyFocus = false;
  private drag: { i: number; x: number; y: number } | null = null;
  private hover = -1;
  private notice = '';
  private noticeEnds = 0;
  private pendingRow: {side: Side; row: Row} | null = null;
  private pendingVitals: Record<Side,Vitals> | null = null;
  private targetMode: {options: number[][]; picked: number[]} | null = null;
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
    this.fit(heading,91);
    this.labels.turn=this.caption('',374,20,16,paper,'right');
    this.labels.turn.visible=true;
    const count=stageCount(), spacing=Math.min(18,60/count);
    for(let i=0;i<count;i++) {
      const lamp=this.art.picture(ui,'icon-lamp',136+(i-(count-1)/2)*spacing,20,13,19);
      lamp.visible=true;
      lamp.alpha=i<state.gatesCleared?1:i===state.stageIndex?.67:.22;
      this.lamps.push(lamp);
    }
    const combat=g.sprite(undefined,ui);
    combat.visible=true;
    this.intentPanel=g.sprite(undefined,combat);
    this.intentPanel.graphics.beginFill(0x041922,.92).drawRoundRect(112,41,226,96,11).endFill()
      .lineStyle(1,0xeecc82,.55).drawRoundRect(112,41,226,96,11)
      .lineStyle(1,0xbca36f,.45).moveTo(224,65).lineTo(224,117);
    const intentTitle=this.caption(w.text('intent'),118,52,16,brass,'left',combat,true);
    intentTitle.visible=true;
    this.labels.foeImprint=this.caption('',332,52,16,paper,'right');
    this.labels.foeImprint.visible=true;
    for(let i=0;i<2;i++) {
      const x=118+i*110;
      this.labels['intent'+i]=this.caption('',x,72,16,paper,'left',combat,true);
      this.labels['intentFee'+i]=this.caption('',x,91,16,paper,'left',combat);
      this.labels['intentWhy'+i]=this.caption('',x,111,16,brass,'left',combat);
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
      this.badges[side]=statusKeys.map((key,j)=>{
        const badge=g.sprite(gr=>gr.beginFill(palette.surface,.94).drawRoundRect(-15,-10,32,20,4).endFill(),combat);
        badge.x=x+16+j*33; badge.y=84;
        this.art.picture(badge,'icon-'+key,-6,0,16,16);
        this.labels[side+key]=this.caption('',8,0,16,paper,'center',badge,true);
        return badge;
      });
    }
    g.rect(225,148,450,22,0x092f39,ui);
    for(let i=0;i<5;i++) {
      for(const foe of [false,true]) {
        const at=energyWell(i,foe);
        this.art.bead(foe?combat:ui,i,at.x-7,at.y,16,16);
        this.labels[(foe?'foeE':'e')+i]=this.caption('',at.x+4,at.y,16,paper,'left',foe?combat:ui,true);
      }
    }
    this.feeMarker=g.sprite(gr=>gr.lineStyle(1.4,paper).drawRoundRect(-17,-10,34,20,5),ui);
    this.feeMarker.y=148;
    this.labels.imprint=this.caption('',203,148,16,brass);
    this.labels.reserve=this.caption('',438,148,16,paper,'right');
    for(let i=0;i<6;i++) this.pipLights.push(g.rect(304+i*10,148,7,4,brass,ui));
    this.labels.allowance=this.caption('',174,20,16,brass);
    this.labels.allowance.visible=true;
    g.sprite(gr=>gr.beginLinearGradientFill(0,673,0,800,[
      {offset:0,color:0x103e49,alpha:1},{offset:1,color:0x03141d,alpha:1}
    ]).drawRect(0,673,450,127).endFill(),ui);
    this.labels.detail=this.caption('',225,681,font.body,paper,'center');
    this.labels.detail2=this.caption('',225,699,16,brass,'center');
    this.labels.linkGuide=this.caption('',225,717,16,paper,'center');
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
  private intentEffect(card:Card,entry:IntentCard) {
    const {w}=this;
    const effects:string[]=[];
    if(card.hits) effects.push(w.text('damage')+' '+hitTotal(entry.preview)+' → '+w.text('playerSide'));
    else if(card.block) effects.push(w.text('shield')+' '+card.block+' → '+w.text('foeSide'));
    else if(card.chill) effects.push(w.text('chill')+' '+card.chill+' → '+w.text('foeSide'));
    if(card.targets) {
      const cells=entry.targets?.map(i=>String.fromCharCode(65+i%8)+(1+Math.floor(i/8))).join('+');
      effects.push(w.text('boardTarget')+' '+(cells || '×'+card.targets));
    }
    return effects.join(' · ');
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
  private updateHud() {
    const { w } = this;
    const active = state.active, side = state[active];
    const row = this.row('player'), foeRow = this.row('foe');
    const available = row.energy;
    const vitals = this.pendingVitals ?? state;
    const stamp = [active, state.turn, state.intent, ...(['player','foe'] as const).flatMap(s =>
      [vitals[s].hp,vitals[s].block,...statusKeys.map(key=>vitals[s][key]),state[s].lastElement,
        state[s].turnTag,state[s].cascaded,state[s].hand,state[s].energy]),
      row.dropPips,row.reserve.length,available,foeRow.dropPips,foeRow.energy,side.swapsLeft,side.castsLeft,
      this.resolvingIntent?.id,this.resolvingIntent?.targets,
      this.selectedCard, this.targetMode?.picked, !!this.targetMode, this.keyFocus, this.focus, this.focusButton,
      this.notice, this.saved, state.playerCleared, this.busy,
      state.energySpent, state.stageIndex===0 && !state.energySpent ? state.board.join('') : ''].join('|');
    if (this.hudStamp === stamp) return;
    this.hudStamp = stamp;
    this.tutorial = this.busy || this.saved || this.targetMode ? null : openingGuide();
    const teach = this.tutorial;
    const showSwapHints=!this.title && !this.saved && active==='player' && state.stageIndex===0 && state.turn===1 &&
      !state.playerCleared && !state.energySpent && this.selectedCard<0 && !this.targetMode;
    if(showSwapHints && !this.swapHints) {
      this.swapHints=this.g.hints([{action:w.text('focusBoard'),key:'enter',pad:'a',touch:w.text('touchSwap')}]);
    } else if(!showSwapHints && this.swapHints) {
      this.clearSwapHints();
    }
    this.labels.turn.text = w.text('turn', {n: state.turn});
    this.labels.playerHp.text = (vitals.player.block ? '◇' + vitals.player.block + '   ' : '') + vitals.player.hp + '/' + state.player.maxHp;
    this.labels.foeHp.text = vitals.foe.hp + '/' + state.foe.maxHp + (vitals.foe.block ? '   ◇' + vitals.foe.block : '');
    (['player','foe'] as const).forEach((s,i) => {
      this.g.tween(this.hpBars[i]).to({scaleX: vitals[s].hp / state[s].maxHp}, .15, 'quadOut');
      statusKeys.forEach((key,j) => {
        this.badges[s]![j].visible = vitals[s][key] > 0;
        this.labels[s+key].text = vitals[s][key];
      });
    });
    this.labels.imprint.text = w.text('drop')+' '+row.dropPips+'/6';
    this.labels.reserve.text = row.reserve.length ? w.text('reserve')+' '+row.reserve.length : '';
    this.pipLights.forEach((light,i) => { light.visible = i<row.dropPips; });
    this.labels.foeImprint.text = w.text('drop')+' '+foeRow.dropPips+'/6';
    this.fit(this.labels.foeImprint,74);
    this.refreshIntent();
    for (let i = 0; i < 2; i++) {
      const entry = this.intents[i], p = entry?.preview;
      const c = entry && cardOf(entry.id);
      const label = this.labels['intent' + i];
      label.text = c && p ? getName(c,w,'foe') : '';
      this.fit(label,102);
      label.color = c ? elementRules[c.elem].color : brass;
      const fee = this.labels['intentFee' + i];
      fee.text = entry && c ? this.costText(c,entry.preview,entry.available,entry.paid,true) : '';
      fee.color = c ? elementRules[c.elem].color : paper;
      this.fit(fee,102);
      const why = this.labels['intentWhy'+i];
      why.text = c && entry ? this.intentEffect(c,entry) : '';
      this.fit(why,102);
    }
    this.labels.allowance.text = (active === 'foe' ? w.text('waiting') : w.text('swaps', {n: side.swapsLeft}) + ' · ' + w.text('casts', {n: side.castsLeft}));
    for (let i = 0; i < 5; i++) {
      this.labels['e' + i].text = String(available[i]);
      this.labels['foeE' + i].text = String(foeRow.energy[i]);
    }
    let top = '', bottom = '';
    const selected = cardOf(state.player.hand[this.selectedCard]);
    const projection = selected && active==='player' ? previewCard(this.selectedCard,'player') : null;
    const guidance = active==='player' && !this.targetMode && !this.saved && !projection?.sameOrigin && !projection?.chain
      ? bondHint(w,side,selected) : '';
    const modifiers = projection ? factors(w,projection) : '';
    let cardPrompt='';
    if(selected && teach?.type==='play') {
      const name=getName(cardOf(side.hand[teach.index]),w,'hand');
      cardPrompt=teach.index===this.selectedCard ? w.text('hintConfirmNow',{name}) :
        w.text('hintCastNow',{name,n:teach.cost,elem:elementName(w,teach.elem)});
    }
    this.labels.linkGuide.text = modifiers || cardPrompt || guidance ||
      (active==='player' && !this.saved && !this.targetMode && side.castsLeft ? generationHint(w,side.lastElement) : '');
    this.fit(this.labels.linkGuide,424);
    this.fit(this.labels.allowance,116);
    const guidedMetal = !selected && active==='player' && side.turnTag==='shield' && side.castsLeft>0;
    const teachingElement = teach && teach.type!=='end' ? teach.elem : undefined;
    this.feeMarker.visible = !!projection || teachingElement!==undefined || guidedMetal;
    if(this.feeMarker.visible) this.feeMarker.x=wellX(selected?.elem ?? teachingElement ?? 2);
    if (this.targetMode) {
      top = w.text(selected?.targets === 2 ? 'targetPair' : 'targetOne');
      bottom = this.notice || this.targetMode.picked.length+'/'+selected?.targets;
    } else if (this.title && this.saved) top = '';
    else if(selected && projection && projection.missing) {
      top = this.costText(selected,projection,available[selected.elem])+' · '+shortage(w,selected.elem,projection.missing);
      bottom = selected.hits ? w.text('damage')+' '+hitTotal(projection) : (w.language==='en' ? selected.descEn : selected.descZh);
    }
    else if (this.notice) top = this.notice;
    else if (selected && projection) {
      top = w.language === 'en' ? selected.descEn : selected.descZh;
      const fee = this.costText(selected,projection,available[selected.elem]);
      const consequence = selected.hits ? w.text('damage')+' '+hitTotal(projection) : cardPips(selected,w);
      const need = !side.castsLeft ? w.text('endTurn') : projection.missing ? shortage(w,selected.elem,projection.missing) :
        selected.targets && !targetOptions(this.selectedCard).length ? w.text('noTarget') : '';
      bottom = [fee,consequence,need].filter(Boolean).join(' · ');
    } else {
      if(active==='foe') {
        const entry=this.intents[0], card=entry && cardOf(entry.id);
        if(card) {
          top=(w.language==='en'?card.descEn:card.descZh);
          const short=entry.preview.cost-entry.available;
          bottom=[!entry.paid && short>0 ? shortage(w,card.elem,short) : '',factors(w,entry.preview)].filter(Boolean).join(' · ');
        }
      }
      else if(teach?.type==='swap') top=teach.opening ? w.text('hintSwap') : w.text('hintMove',{elem:elementName(w,teach.elem)});
      else if(teach?.type==='play') {
        const name=getName(cardOf(side.hand[teach.index]),w,'hand');
        top=w.text('hintCastNow',{name,n:teach.cost,elem:elementName(w,teach.elem)});
      } else if(!this.busy) top=w.text(teach?.type==='end' || (!side.swapsLeft && !side.castsLeft) ? 'hintPassNow' : 'hintEnd');
      if(this.title && !state.playerCleared) bottom=w.text('clears',{n:state.gatesCleared,total:stageCount()});
      if (guidedMetal) {
        const needs = side.hand.flatMap((id,index)=>{
          const option=cardOf(id)?.tag==='sword' ? previewCard(index,active) : null;
          return option ? [option.missing] : [];
        });
        if (needs.length && Math.min(...needs)>0) bottom=shortage(w,2,Math.min(...needs));
      }
    }
    const threeLines=!!top && !!bottom && !!this.labels.linkGuide.text;
    this.labels.detail.y=showSwapHints || threeLines?685:689;
    this.labels.detail2.y=threeLines?702:709;
    this.labels.linkGuide.y=threeLines?720:bottom?720:709;
    this.labels.detail.text = showSwapHints ? [top,bottom].filter(Boolean).join(' · ') : top;
    this.labels.detail2.text = showSwapHints ? '' : bottom;
    this.fit(this.labels.detail,426);
    this.fit(this.labels.detail2,426);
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
        const key=selected?'play':ready?'selectCard':move?.opening?'pushEmber':move?'swapArrow':'pickSwap';
        controls.push({id:0,key,primary:true,why:selected?this.castReason():undefined});
      }
    }
    const buttonY=this.swapHints ? 724 : 764;
    const stamp=JSON.stringify([controls,buttonY,this.busy,this.keyFocus && this.focus==='controls'?this.focusButton:-1]);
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
      const button=w.ui.button(w.text(control.key),{x,y:buttonY,width,height:this.swapHints?44:undefined,layer:this.ribbons,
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
    const {g,w} = this;
    const row = this.row('player');
    const ids = row.hand, available = row.energy;
    const stamp = [ids,row.tempHand,available,state.intent,state.active,state.player.castsLeft,
      state.player.lastElement,state.player.turnTag,state.player.cascaded,state.player.growth,
      state.foe.chill,state.foe.hp,state.foe.block,state.foe.counter,state.player.hp,
      this.intents.map(p=>[p.id,p.preview.cost,p.preview.hits,p.available,p.paid,p.targets,factors(w,p.preview)]),
      this.selectedCard,this.tutorial?.type==='play' ? this.tutorial.index : -1].join('|');
    if (stamp === this.handStamp) return;
    this.handStamp = stamp;
    g.remove(this.handLayer);
    this.handLayer = g.sprite(undefined, this.ui);
    this.handLayer.y=-106;
    if (state.active === 'foe' || ids.length === 0) {

      for (let slot=0;slot<this.intents.length;slot++) {
        const entry=this.intents[slot], c=entry && cardOf(entry.id);
        if(!c) continue;
        const x = 18+slot*211, width=this.intents.length===1 ? 414 : 202;
        const panel = g.sprite(p=>p.beginFill(entry.paid?0x382e27:0x242528).drawRoundRect(0,0,width,59,5).endFill()
          .lineStyle(entry.paid?1.6:1,entry.paid?elementRules[c.elem].color:0x705a42).drawRoundRect(0,0,width,59,5),this.handLayer);
        panel.x=x; panel.y=270;
        this.art.picture(panel,c.slot,32,29,49,44);
        this.fit(this.caption(getName(c,w,'intent'),61,12,14,elementRules[c.elem].color,'left',panel,true),width-69);
        const fee=this.costText(c,entry.preview,entry.available,entry.paid,true);
        this.fit(this.caption(fee,61,29,12,elementRules[c.elem].color,'left',panel),width-69);
        this.fit(this.caption(this.intentEffect(c,entry),61,46,12,paper,'left',panel),width-69);
      }
      return;
    }
    const stride = Math.min(88, 420 / Math.max(1, ids.length));
    const cw = Math.min(80, stride - 6);
    const origin = 225 - stride * (ids.length - 1) / 2;
    ids.forEach((id, i) => {
      const c = cardOf(id); if (!c) return;
      const x = origin + i * stride, y = this.selectedCard === i ? 264 : 266;
      const p = state.player.hand[i]===id ? previewCard(i,'player') : null;
      const ready = !!p && available[c.elem] >= p.cost && canPlay(i);
      const taught = this.tutorial?.type==='play' && this.tutorial.index===i && ready;
      const border = this.selectedCard === i ? paper : taught ? 0xffdc87 : ready ? elementRules[c.elem].color : 0x50727a;
      const tile = g.sprite(gr => {
        gr.beginFill(0x0a303e).drawRoundRect(-cw / 2, 0, cw, 67, 5).endFill()
          .lineStyle(taught ? 3 : this.selectedCard === i ? 2.4 : 1.2, border).drawRoundRect(-cw / 2, 0, cw, 67, 5);
        gr.beginFill(ready ? elementRules[c.elem].color : 0x3a6670).drawRect(-cw/2 + 4, 65, cw - 8, 2).endFill();
      }, this.handLayer);
      tile.x=x; tile.y=y;
      if((taught || (ready && this.selectedCard<0 && state.turn===1)) && !g.reducedMotion){
        const crest=g.sprite(p=>p.lineStyle(2.4,0xfff2b1).drawRoundRect(-cw/2,0,cw,67,6),tile);
        g.tween(crest).to({scaleX:1.13,scaleY:1.09,alpha:0},.34,'quadOut');
      }
      w.tag(tile,{id:'hand-'+i,label:getName(c,w,'hand'),role:'card'});
      this.art.picture(tile,c.slot,0,18,cw-5,33,'cover').alpha=ready?1:.78;
      const discounted = p && p.cost!==c.cost;
      const fee=p?.missing ? available[c.elem]+'/'+p.cost : discounted ? c.cost+'→'+p.cost : String(p?.cost ?? c.cost);
      const feeWidth=fee.length>1 ? Math.min(35,cw-33) : 23;
      g.sprite(gr => gr.beginFill(discounted?0x574528:0x031720,0.96).drawRoundRect(-cw/2 + 3, 2, feeWidth, 22, 4).endFill()
        .lineStyle(discounted?2:1,elementRules[c.elem].color).drawRoundRect(-cw/2 + 3,2,feeWidth,22,4),tile);
      this.fit(this.caption(fee,-cw/2+3+feeWidth/2,13,16,paper,'center',tile,true),feeWidth-3);
      const marked = p?.chain || p?.sameOrigin;
      const sealWidth = w.language==='en' ? 31 : 21;
      const seal = g.sprite(gr=>gr.beginFill(marked?0x625037:0x061a22,.96)
        .drawRoundRect(-sealWidth/2,-9,sealWidth,18,4).endFill()
        .lineStyle(marked?1.8:.8,elementRules[c.elem].color).drawRoundRect(-sealWidth/2,-9,sealWidth,18,4),tile);
      seal.x=cw/2-sealWidth/2-3; seal.y=12;
      this.fit(this.caption(markName(w,c.elem),0,0,w.language==='en'?10:12,elementRules[c.elem].color,'center',seal,true),sealWidth-3);
      if (row.tempHand[i]) {
        g.sprite(gr=>gr.beginFill(0x221e29,.95).drawCircle(cw/2-9,36,7).endFill()
          .lineStyle(1.6,0xffdb89).drawCircle(cw/2-9,36,4.5),tile);
      }
      this.fit(this.caption(getName(c,w,'hand'),0,42,w.language === 'en' ? 11 : 15,paper,'center',tile,true),cw-6);
      const estimate=c.hits && p ? '↗ '+p.damage : cardPips(c,w);
      this.caption(estimate,0,58,16,paper,'center',tile);
      tile.alpha=ready?1:.92;
      g.onTap(tile,()=>{
        if(!this.cover && !this.busy && state.active==='player' && !this.w.pause.paused && !g.asking) this.chooseCard(i);
      },{name:getName(c,w,'hand')+' · '+(p?this.costText(c,p,available[c.elem]):String(c.cost))});
    });
  }
  private render() { this.updateHud(); this.renderHand(); }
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
      reserve ? {x:421,y:148} : {x:handX,y:198};
    const leaf = this.art.picture(this.ui,card.slot,x,y,44,49);
    leaf.rotation = -14;
    this.g.tween(leaf).to({x:(x+dest.x)/2,y:Math.min(y,dest.y)-22,rotation:3},.15,'quadOut')
      .to({...dest,scaleX:.67,scaleY:.67,rotation:0},.17,'quadOut');
    this.g.after(.35,()=>{if(!leaf.isDisposed) this.g.remove(leaf);});
    cue(this.g,'drop');
  }
  private animateWaves(actor: Side, result: Exchange) {
    const {g,w} = this;
    const row = this.row(actor);
    for (const [waveIndex,wave] of result.waves.entries()) {
      this.enqueue(.151,()=>{
        this.flow.ignite(wave.cleared,wave.before,waveIndex,actor==='foe',w.language==='en');
        this.board.clear(wave.cleared,waveIndex);
        cue(g,waveIndex || wave.cleared.length>=4?'cascade':'match',1+Math.min(waveIndex,4)*.085);
      });
      this.enqueue(.133,()=>this.board.fall(wave.cleared,wave.after));
      this.enqueue(wave.drops?.length ? .33 : .126,()=> {
        const counts = new Map<number,number>();
        wave.cleared.forEach(i=>counts.set(wave.before[i],1+(counts.get(wave.before[i])??0)));
        for(const [elem,count] of counts) {
          const gain = Math.min(count,Math.max(0,tuning.energyCap-row.energy[elem]));
          row.energy[elem] += gain;
          const well=energyWell(elem,actor==='foe');
          w.juice.popup(well.x,well.y,
            gain?'+'+gain:row.energy[elem]+'/'+tuning.energyCap,{color:elementRules[elem].color,size:16,rise:13});
        }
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
        cue(g,'energy');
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
        if(!(g.reducedMotion && (linkedHit || finale)))
          g.burst(x,122,{color:elementRules[elem].color,count:12,size:3,speed:90,life:.32});
        if(!g.reducedMotion && !linkedHit && !finale) {
          g.shake(value>=6?4:2,.13);
          if(value>=6) g.hitStop(value>=10?.05:.025);
        }
        popup('−'+value,linkedHit && !g.reducedMotion?0xffe09b:paper,134,linkedHit && !g.reducedMotion?39:23);
        w.emitEvent('hit',w.text('damage')+' '+value);
        break;
      case 'absorb':
      case 'pierce':
        if(v) v.block-=value;
        cue(g,kind==='pierce'?'break':'guard');
        if(kind==='absorb') this.actors.act(side,'guard');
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
        cue(g,kind==='growth'?'grow':kind==='chill'?'shift':'guard');
        popup(w.text(kind==='block'?'shield':kind)+' +'+value,elementRules[kind==='growth'?4:kind==='chill'?3:1].color);
        break;
      case 'heal':
        if(v) v.hp+=value;
        cue(g,'grow'); popup('+'+value,elementRules[4].color,124,23);
        g.burst(x,134,{color:elementRules[4].color,count:7,size:2,life:.35});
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
    const choices=mode.options.filter(group=>mode.picked.every(i=>group.includes(i))).flat();
    this.board.waterChoices(choices,mode.picked);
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
    if (bonded && light?.kind!=='glow') {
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
      this.targetMode={options,picked:[]};
      this.focusCell=options[0][0];
      this.keyFocus=true;
      this.refreshTargets();
      cue(g,'select');
      this.render();
      return true;
    }
    const before=rowOf(who);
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
    for(const item of result.effects) {
      if(item.kind==='shift') {
        this.enqueue(.23,()=>{cue(g,'shift');this.board.convert(targets??[],converted);});
        if(result.exchange) this.animateWaves(actor,result.exchange);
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
    this.notice='';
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
      this.animateWaves(actor,result);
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
        const options=mode.options.filter(group=>picked.every(cell=>group.includes(cell)));
        if(!options.length) {cue(this.g,'return');this.showNotice(this.w.text('noTarget'));return;}
        if(picked.length===options[0].length) {this.action({type:'play',index:this.selectedCard,targets:options[0]});return;}
        mode.picked=picked;
        this.focusCell=options[0].find(cell=>!picked.includes(cell)) ?? i;
        this.notice='';
        cue(this.g,'select');
      }
      this.refreshTargets(); this.render(); return;
    }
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
    if (confirm && this.selectedCard===i) { this.action({type:'play',index:i}); return; }
    this.selectedCard=i; this.notice=''; cue(this.g,'select'); this.render();
    const reason=this.castReason();
    if(confirm && reason) this.w.ui.toast(reason);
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
    if(which===0 && this.selectedCard<0) {
      const ready=state.player.hand.findIndex((_,i)=>canPlay(i));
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
  private pointer() {
    const p=this.g.pointer;
    const i=cellAt(p.x,p.y,this.title ? titleLayout : battleLayout);
    if(p.pressed) {
      this.keyFocus=false;
      if(i>=0) this.drag={i,x:p.x,y:p.y};
    }
    if(!this.drag) return;
    const dx=p.x-this.drag.x,dy=p.y-this.drag.y;
    const swipe=Math.max(Math.abs(dx),Math.abs(dy))>=23;
    let dest=-1;
    if(swipe) dest=Math.abs(dx)>=Math.abs(dy) ? neighbor(this.drag.i,Math.sign(dx),0) : neighbor(this.drag.i,0,Math.sign(dy));
    this.hover=this.targetMode?-1:dest;
    if(!this.targetMode && p.down)this.board.track(this.drag.i,dx,dy);
    if(p.released) {
      if(!swipe || dest<0 || this.targetMode)this.board.release();
      const first=this.drag.i; this.drag=null; this.hover=-1;
      if(this.targetMode) {if(!swipe && i===first) this.chooseCell(first);}
      else if(swipe && dest>=0) this.action({type:'swap',a:first,b:dest});
      else if(!swipe && i===first) this.chooseCell(first);
    } else if(!p.down) { this.board.release();this.drag=null; this.hover=-1; }
  }
  private keyboard() {
    const k=this.g.keys;
    if(this.targetMode && k.pressed('Backspace','pad:b','x')) {this.activateControl(1);return;}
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
    this.flow.step(dt);
    const realDt=dt/Math.max(.01,this.g.timeScale);
    if(state.levelSeconds!==null && currentScene()==='battle' && !this.w.pause.paused && !this.scenePending) {
      state.levelSeconds+=realDt;
    }
    this.lights.step(realDt);
    this.actors.step(this.lights.finale && !this.g.reducedMotion ? realDt*.53 : dt);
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
      this.board.release();this.drag=null;this.hover=-1;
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
    const move=this.tutorial?.type==='swap' ? this.tutorial : null;
    const showMove=move && !this.drag && (this.selectedBead<0 || this.selectedBead===move.a);
    this.board.mark(this.drag?.i ?? this.selectedBead, this.hover>=0?this.hover:this.keyFocus&&this.focus==='board'?this.focusCell:-1,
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
