import { createSkinUi, type PlayGame, type PlayText, type Sprite } from '@egret/2d';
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
import { confirmingJourney, lanternTheme, lettering } from './interface.ts';
import { MatchFlow } from './match-flow.ts';
import { handSlot, paidAt, turnHand, type Point } from './relay.ts';
import { nightWatch } from './night-watch.ts';
import { BoardView, Gallery, brass, battleLayout, titleLayout, cellAt, cellPoint, energyWell, ink, neighbor, paper, wellX, type Backdrop } from './board-view.ts';
import { followStand } from './arrange.ts';
import { behindWindows, sceneEffect } from './depth.ts';
import { duelPlaces, drawnStand, type DuelPlaces, type Stand } from './stand.ts';
import { surround } from './surround.ts';
import { Gauge } from './gauge.ts';
import { framed } from './pen.ts';
import { rim, sayAmount, type Saying } from './lights.ts';
import { tintBriefly } from './tinted-words.ts';
import { Shelf } from './shelf.ts';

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
  private shelf:Shelf;
  private lamps:Sprite[]=[];
  private ribbons: Sprite;
  private handLayer: Sprite;
  private handTiles: Sprite[] = [];
  private newlyFunded = -1;
  private ui: Sprite;
  private flow: MatchFlow;
  private cover?: ReturnType<typeof nightWatch>;
  private labels: Record<string, PlayText> = {};
  private gauges: Gauge[] = [];
  private stand: Stand = drawnStand;
  private duel: DuelPlaces = duelPlaces(drawnStand);
  /** The wells and the hand, in the coordinates of the board. */
  private deck: Sprite;
  private words: ReturnType<typeof createSkinUi>;
  private detail!: ReturnType<ReturnType<typeof createSkinUi>['label']>;
  private detail2!: ReturnType<ReturnType<typeof createSkinUi>['label']>;
  private wanted=new Map<Arena['detail'],{words:string;middle:number}>();
  private asked=new Map<Arena['detail'],string>();
  private said=new Map<Arena['detail'],string>();
  private amounts:Record<Side,{node:Sprite;lift:number}[]>={player:[],foe:[]};
  private placeFrame: (() => void)[] = [];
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
  private openingLabels?: PlayText[];
  private openingReady: Promise<unknown>;
  private hudStamp = '';
  private saved: GameState | null = null;
  private quitKeys: () => void;
  private swapHints?: ReturnType<PlayGame['hints']>;
  private t = 0;
  private spokeTechnique = false;
  private buttons: {stamp:string; seat:Sprite; button:ReturnType<WingContext['ui']['button']>}[] = [];

  constructor(private g: PlayGame, private w: WingContext, private title: boolean) {
    const previous = title && !w.autoplay ? savedJourney(w) : null;
    this.saved = previous ?? null;
    this.art = new Gallery(g, w);
    this.shelf = new Shelf(g);
    const stage=stageAt(state.stageIndex), foe=actorAt('foe',state.stageIndex);
    const base = g.rect(225, 400, 450, 800, ink);
    const beside = surround(g, this.art, stage.backdrop);
    // The camera owns this layer: it leans in on the duel and leaves the hand and the board still.
    const landscape = g.sprite();
    const backdrop = this.art.backdrop(landscape, stage.backdrop, {width:1400,height:228});
    const dusk = g.sprite(undefined, landscape);
    this.actors = makeActors(g, w, this.art, actorAt('player').slot, foe.slot, getName(foe,w,'foe'),stage,
      g.sprite(undefined,landscape));
    const field = g.sprite();
    this.board = new BoardView(g, this.art, state.board, field, title ? titleLayout : battleLayout);
    this.ui = g.sprite(undefined, g.ui);
    this.words = createSkinUi(g, {locale: w.language==='en' ? 'en' : 'zh-CN'});
    this.deck = g.sprite(undefined, this.ui);
    this.drawFrame();
    this.ribbons = g.sprite(undefined, this.ui);
    this.handLayer = g.sprite(undefined, this.deck);
    this.flow = new MatchFlow(g, title ? titleLayout : battleLayout, this.art, this.shelf);
    // Over the beats of the board: beads that clear may not cover the words of the ring.
    this.lights=new FiveLights(g,this.art,landscape,this.shelf,w.scenes.scope);
    if(isFinalStage(state.stageIndex)) this.art.preload([stage.victoryBackdrop]);
    // A window has the title page behind it until the run begins, and the battle from then on.
    const behind=()=>this.cover ? [this.cover.layer] : [g.world,this.ui];
    behindWindows({get layers() {return behind();}});
    if (title && !w.autoplay && w.asset('keeper-night')) {
      this.ui.visible=field.visible=landscape.visible=false;
      this.cover=nightWatch(g,w,this.art,!!this.saved,()=>{
        if(!this.cover || this.busy) return;
        const guide=openingGuide();
        if(guide?.type!=='swap' || !guide.opening) return;
        const cover=this.cover;
        this.cover=undefined;
        g.remove(cover.layer);
        this.ui.visible=field.visible=landscape.visible=true;
        this.action({type:'swap',a:guide.a,b:guide.b});
      },()=>this.begin(),()=>this.activateControl(0));
    }
    this.openingLabels=[];
    followStand(stand=>{
      this.stand=stand;
      const duel=this.duel=duelPlaces(stand), {x,y,width,height}=stand.screen;
      Object.assign(base,{x:x+width/2,y:y+height/2,width:width+4,height:height+4});
      beside(stand,duel.bottom);
      // The scenery starts under the status bar and spans the whole window, however wide it is.
      const sky=stand.top+26;
      backdrop.place({x,y:sky,width,height:duel.bottom+2-sky},.5,.55);
      dusk.graphics.clear().beginLinearGradientFill(0,duel.top,0,duel.bottom,[
        {offset:0,color:ink,alpha:.62},{offset:.26,color:ink,alpha:0},
        {offset:.6,color:ink,alpha:.05},{offset:1,color:ink,alpha:.82}]).drawRect(x,sky,width,duel.bottom+2-sky).endFill();
      field.y=this.deck.y=stand.drop;
      this.actors.place(duel);
      this.flow.stand(duel,stand.drop);
      this.lights.stand(stand);
      for(const place of this.placeFrame) place();
      this.cover?.arrange(stand);
      this.hudStamp='';
      this.render();
      this.write(true);
    });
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
    align: 'left' | 'center' | 'right' = 'left', layer = this.ui, bold = false, stroke = 0) {
    const label=this.shelf.text(words, { x, y, size:Math.max(lanternTheme.font.caption,size), color, align, layer, bold, baseline: 'middle',
      // A number that changes stays until the new one is drawn: the page never blinks.
      retainLastText:true,
      ...lettering(words,this.w.language),
      ...(stroke ? {stroke, strokeColor: 0x02121b} : {}) });
    this.openingLabels?.push(label);
    return label;
  }
  /** Words on the scenery and the bars keep an outline: it is what makes them readable where the picture is bright. */
  private outlined(words: string, size: number, color = paper, align: 'left' | 'center' | 'right' = 'left', layer = this.ui) {
    return this.caption(words,0,0,size,color,align,layer,true,rim(size));
  }
  /** A long English name stands in two rows. In one it would be squeezed to half its width. */
  private headline(words: string, limit: number, layer: Sprite) {
    const cut=words.length>11 ? words.lastIndexOf(' ') : -1;
    const rows=cut<0 ? [words] : [words.slice(0,cut),words.slice(cut+1)];
    rows.forEach((part,i)=>{
      const label=this.outlined(part,cut<0 ? 22 : 16,paper,'left',layer);
      label.x=12;
      label.y=cut<0 ? 20 : 12+17*i;
      this.fit(label,limit);
    });
  }
  /** Makes the frame once. What `placeFrame` holds puts each part where the present window wants it. */
  private drawFrame() {
    const {g, w, ui, deck} = this;
    const {font,palette}=lanternTheme;
    const bar=g.sprite(undefined,ui);
    this.headline(getName(stageAt(state.stageIndex),w,'gate'),77,bar);
    this.labels.turn=this.caption('',386,20,16,paper,'right',bar);
    this.labels.allowance=this.caption('',157,20,16,brass,'left',bar,true);
    const count=stageCount(), spacing=Math.min(18,60/count);
    for(let i=0;i<count;i++) {
      const lamp=this.art.picture(bar,'icon-lamp',119+(i-(count-1)/2)*spacing,20,15,22);
      lamp.alpha=i<state.gatesCleared?1:i===state.stageIndex?.67:.22;
      this.lamps.push(lamp);
    }
    this.placeFrame.push(()=>{
      const {screen,top}=this.stand;
      bar.y=top;
      bar.graphics.clear().beginFill(palette.surface,.97).drawRect(screen.x,screen.y-top,screen.width,40+top-screen.y).endFill()
        .lineStyle(1,brass,.5).moveTo(screen.x,40).lineTo(screen.x+screen.width,40);
    });

    const combat=g.sprite(undefined,ui);
    const panel=g.sprite(undefined,combat);
    const promise=this.caption(w.text('intent'),122,0,16,brass,'left',combat,true);
    this.labels.foeImprint=this.caption('',328,0,16,paper,'right',combat);
    for(let i=0;i<2;i++) {
      this.labels['intent'+i]=this.caption('',122,0,17,paper,'left',combat,true);
      this.labels['intentFee'+i]=this.caption('',218,0,16,paper,'center',combat);
      this.labels['intentWhy'+i]=this.caption('',328,0,17,0xffb59c,'right',combat,true);
    }
    const wells=g.sprite(undefined,combat);
    this.placeFrame.push(()=>{
      const {panel:at,wells:row}=this.duel, {open}=this.stand, y=at.y;
      const upper=y+24+3*open, lower=y+71+9*open;
      panel.graphics.clear().beginFill(0x041922,.93).drawRoundRect(at.x,y,at.width,at.height,11).endFill()
        .lineStyle(1.2,0xeecc82,.6).drawRoundRect(at.x,y,at.width,at.height,11)
        .lineStyle(1,0xeecc82,.24).moveTo(at.x+8,upper).lineTo(at.x+at.width-8,upper)
        .moveTo(at.x+8,lower).lineTo(at.x+at.width-8,lower);
      promise.y=this.labels.foeImprint.y=y+12+2*open;
      for(let i=0;i<2;i++) for(const name of ['intent','intentFee','intentWhy'])
        this.labels[name+i].y=y+36+22*i+open*(6+2*i);
      wells.y=row;
    });

    for(const [i,side] of (['player','foe'] as const).entries()) {
      const x=i?394:56, who=state[side], row=elementRules[who.affinity];
      const plate=g.sprite(undefined,combat);
      plate.x=x;
      const name=this.outlined(getName(actorAt(side,state.stageIndex),w,side),16,paper,'left',plate);
      // English names are long: the element is its bead there, which the board teaches, and the name has the room.
      const english=w.language==='en';
      const element=english ? this.art.bead(plate,who.affinity,39,0,18,18)
        : this.outlined(elementName(w,who.affinity),16,row.color,'right',plate);
      name.x=-47;
      if(!english) element.x=48;
      this.fit(name,english?74:72);
      const gauge=new Gauge(g,plate,94,i ? {high:0xff9c86,low:0xe0432f} : {high:0x9dffdf,low:0x1fb488});
      this.gauges.push(gauge);
      const hp=this.labels[side+'Hp']=this.outlined('',17,0xffffff,'center',plate);
      const badges=this.badges[side]=statusKeys.map((key,j)=>{
        const badge=g.sprite(gr=>gr.beginFill(palette.surface,.94).drawRoundRect(-16,-11,34,22,6).endFill()
          .lineStyle(1,brass,.5).drawRoundRect(-16,-11,34,22,6),plate);
        badge.x=-35+j*36;
        this.art.picture(badge,'icon-'+key,-7,0,17,17);
        this.labels[side+key]=this.caption('',8,0,16,paper,'center',badge,true);
        return badge;
      });
      this.placeFrame.push(()=>{
        const {plate:at}=this.duel, {open}=this.stand, w=at.width, thick=17+5*open;
        plate.y=at.y;
        plate.graphics.clear().beginLinearGradientFill(0,0,0,at.height,[
          {offset:0,color:palette.surface,alpha:.78},{offset:.5,color:palette.surface,alpha:.95}
        ]).drawRoundRect(-w/2,0,w,at.height,9).endFill()
          .lineStyle(1.4,row.color,.75).drawRoundRect(-w/2,0,w,at.height,9);
        name.y=element.y=10+4*open;
        gauge.resize(thick);
        gauge.node.y=hp.y=at.height-4-thick/2;
        for(const badge of badges) badge.y=-13;
      });
    }

    g.rect(225,151,450,28,0x092f39,deck);
    // Five beads and then five numbers, not in turn: pictures that follow one another reach the screen in one go.
    for(const foe of [false,true]) {
      const layer=foe?wells:deck, side=foe?17:21, places=[0,1,2,3,4].map(i=>energyWell(i,foe,0));
      places.forEach((at,i)=>this.art.bead(layer,i,at.x-7,at.y,side,side));
      places.forEach((at,i)=>{this.labels[(foe?'foeE':'e')+i]=this.caption('',at.x+4,at.y,foe?16:17,paper,'left',layer,true);});
    }
    this.feeMarker=g.sprite(gr=>gr.lineStyle(1.6,0xffe09a).drawRoundRect(-19,-12,40,24,7),deck);
    this.feeMarker.y=151;
    this.labels.imprint=this.caption('',247,151,16,brass,'left',deck);
    this.labels.reserve=this.caption('',436,151,16,paper,'right',deck);
    for(let i=0;i<6;i++) this.pipLights.push(g.rect(342+i*9,151,6,6,brass,deck));

    const foot=g.sprite(undefined,ui);
    this.detail=this.words.label({in:foot,size:font.body,bold:true,color:paper,align:'center',wordWrap:false,maxLines:1});
    this.detail2=this.words.label({in:foot,size:16,color:brass,align:'center',wordWrap:false,maxLines:1});
    this.placeFrame.push(()=>{
      const {screen,drop}=this.stand, y=668+drop;
      foot.graphics.clear().beginLinearGradientFill(0,y,0,screen.y+screen.height,[
        {offset:0,color:0x103e49,alpha:1},{offset:1,color:0x03141d,alpha:1}
      ]).drawRect(0,y,450,screen.y+screen.height-y).endFill();
    });
  }
  /** The height below the board that the drawn print does not have. */
  private get spare() {return this.stand.foot-this.stand.drop-800;}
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
    this.labels.playerHp.text = (vitals.player.block ? '◇' + vitals.player.block + '  ' : '') + vitals.player.hp + '/' + state.player.maxHp;
    this.labels.foeHp.text = vitals.foe.hp + '/' + state.foe.maxHp + (vitals.foe.block ? '  ◇' + vitals.foe.block : '');
    (['player','foe'] as const).forEach((s,i) => {
      this.fit(this.labels[s+'Hp'],90);
      this.gauges[i].moveTo(vitals[s].hp/state[s].maxHp);
      this.gauges[i].promise();
      statusKeys.forEach((key,j) => {
        const amount=vitals[s][key];
        this.badges[s]![j].visible = amount > 0;
        if(amount>0) this.labels[s+key].text = String(amount);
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
      this.fit(fee,w.language==='en' ? 70 : 82);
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
    this.fit(this.labels.allowance,150);
    this.fit(this.labels.turn,78);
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
    const foot=668+this.stand.drop, spare=this.spare;
    this.wanted.set(this.detail,{words:showSwapHints?[top,bottom].filter(Boolean).join(' · '):top,
      middle:foot+(showSwapHints?16:bottom?17:28)+spare*.24});
    this.wanted.set(this.detail2,{words:showSwapHints?'':bottom,middle:foot+41+spare*.4});
    this.drawButtons();
  }
  /**
   * The two lines under the board, drawn narrower where they would not fit. The upper one has its amounts in gold and
   * elements in their colours. Skinned words become a picture as soon as they are set, one for each colour, so this
   * runs once a frame, when all of its actions are done, and a line that stands for one frame alone is left out. A line
   * keeps a room of its own: the old words stay where they are until the new ones are drawn.
   */
  private write(now=false) {
    for(const [line,{words,middle}] of this.wanted) {
      const next=words+'@'+middle, stays=now || this.asked.get(line)===next;
      this.asked.set(line,next);
      if(!stays || this.said.get(line)===next) continue;
      this.said.set(line,next);
      line.set({text:line===this.detail ? tintBriefly(words) : words,width:undefined});
      const room=Math.max(418,line.width);
      line.place({width:room,x:225,y:middle-line.height/2,anchor:[room/2,0],scale:[418/room,1]});
    }
  }
  refreshControls() { this.clearButtons(); this.drawButtons(); }
  /** Takes away the buttons that are not among these. */
  private clearButtons(stamps:string[]=[]) {
    this.buttons=this.buttons.filter(({stamp,seat,button})=>{
      if(stamps.includes(stamp)) return true;
      button.remove(); this.g.remove(seat);
      return false;
    });
  }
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
    const buttonY=this.stand.foot-(this.swapHints ? 75 : 42);
    const funding=this.charge && state.player.hand[this.selectedCard];
    const chargeLabel=funding ? (w.language==='en'?'Swap · ':'换珠 · ')+elementName(w,cardOf(funding)!.elem)+' +'+this.charge!.gain : '';
    this.ribbons.visible=true;
    const rows=controls.map(({id,key,primary,why})=>{
      const x=primary ? controls.length===1?225:299 : 86, words=key==='swapArrow' && chargeLabel || w.text(key);
      const focused=this.keyFocus && this.focus==='controls' && this.focusButton===id;
      return {id,x,words,focused,role:primary?'primary' as const:'secondary' as const,
        why:why || (this.busy?w.text('resolving'):''),stamp:[id,x,buttonY,words,focused].join('|')};
    });
    this.clearButtons(rows.map(({stamp})=>stamp));
    this.buttons=rows.map(({id,x,words,focused,role,why,stamp})=>{
      const same=this.buttons.find(one=>one.stamp===stamp);
      if(same) {
        // The same button, open or closed for now: its words stay on the screen instead of being drawn anew.
        const {button}=same;
        if(!why) { if(button.disabled) button.enable(); }
        else if(!button.disabled || button.why!==why) button.disable(why);
        return same;
      }
      const seat=g.sprite(undefined,this.ribbons), width=role==='primary'?250:138;
      const button=w.ui.button(words,{x,y:buttonY,width,height:this.swapHints?44:56,layer:seat,
        role,size:role==='primary'?24:18,disabled:!!why,why},
        ()=>{if(!this.busy && !w.pause.paused && !g.asking) this.activateControl(id);});
      if(focused) g.sprite(gr=>gr.lineStyle(2,paper).drawRoundRect(x-width/2+5,buttonY-21,width-10,42,5),seat);
      return {stamp,seat,button};
    });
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
    this.shelf.remove(this.handLayer);
    this.handLayer = g.sprite(undefined, this.deck);
    this.handLayer.y=168;
    if (state.active === 'foe' || ids.length === 0) {

      for (let slot=0;slot<this.intents.length;slot++) {
        const entry=this.intents[slot], c=entry && cardOf(entry.id);
        if(!c) continue;
        const x = 18+slot*211, width=this.intents.length===1 ? 414 : 202, color=elementRules[c.elem].color;
        const panel = g.sprite(gr=>framed(gr,0,0,width,62,9,entry.paid?2.2:1.2,entry.paid?color:0x6d7f80,
          p=>p.beginLinearGradientFill(0,0,0,62,[{offset:0,color:entry.paid?0x4a3320:0x12303b,alpha:1},
            {offset:1,color:entry.paid?0x24180f:0x081a22,alpha:1}])),this.handLayer);
        panel.x=x; panel.y=5;
        this.art.picture(panel,c.slot,33,31,54,52,'cover');
        const title=this.outlined(getName(c,w,'intent'),18,color,'left',panel);
        title.x=68; title.y=18;
        this.fit(title,entry.paid?58:66);
        // What the name leaves of the row goes to the cost, which is long when a bond has lowered it.
        this.fit(this.caption(this.costText(c,entry.preview,entry.available,entry.paid,true),width-9,18,16,color,'right',panel),
          width-17-title.x-title.width);
        this.words.label({in:panel,x:68,y:34,size:17,bold:true,color:paper,
          text:tintBriefly(this.intentEffect(c,entry,true)),maxWidth:width-76,maxLines:1});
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
      const border=active?0xffe09a:ready?color:0x466577, line=active?2.5:1.2;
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
          gr.lineStyle(line,border).drawRoundRect(-cw/2,0,cw,70,7);
        } else framed(gr,-cw/2,0,cw,70,7,line,border,p=>p.beginFill(chosen?0xffdf9b:ready?0x0d3340:0x0b222e));
        if(active) gr.lineStyle(0).beginFill(border).moveTo(-6,70).lineTo(6,70).lineTo(0,75).lineTo(-6,70).endFill();
      },this.handLayer);
      tile.x=x; tile.y=0;
      // One filter, on the card in hand only. Without filters the gold print and its border still say which one it is.
      if(chosen) sceneEffect(tile,{glow:{color:0xffc45a,alpha:g.reducedMotion?.6:.95,blur:9,strength:1.5}});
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
      g.sprite(gr=>framed(gr,left,4,36,22,6,marked?2:1,color,p=>p.beginFill(marked?0x523b17:0x031720)),tile);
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
      // Dimmed, not written in grey: the same words come off the shelf when the card can be paid.
      const title=this.caption(name,0,41,16,chosen?ink:paper,'center',tile,true);
      title.alpha=chosen || ready ? 1 : .76;
      this.fit(title,cw-7);
      const value=p && available[c.elem]<cost ? available[c.elem]+'/'+cost : estimate;
      this.fit(this.caption(value,0,59,16,chosen?ink:spark?0xffe18e:ready?color:0xb5c7d1,'center',tile,true),cw-6);
      g.onTap(tile,()=>{
        if(!this.cover && !this.busy && !this.drag && state.active==='player' && !this.w.pause.paused && !g.asking) this.chooseCard(i);
      },{name:accessible});
    });
  }
  private showLoss(i:0|1,after:number) {
    this.gauges[i].promise(after/(i?state.foe:state.player).maxHp);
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
    // Places are the deck's own. The foe's hand is up in the duel, which moves by itself.
    const row0 = this.duel.panel.y-this.stand.drop;
    const dest = actor==='foe' ? {x:reserve?294:225,y:row0+(reserve?12:54)} :
      reserve ? {x:421,y:151} : {x:handX,y:202};
    if(this.g.reducedMotion) { cue(this.g,'drop'); return; }
    const leaf = this.art.picture(this.deck,card.slot,x,y,44,49);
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
  private effect(kind: string, side: Side, value: number, elem: number, linkedHit=false, overcomes=false) {
    const {g,w} = this;
    const duel=this.duel, at=side==='foe'?duel.foe:duel.hero, size=at.size/.67;
    const v = this.pendingVitals?.[side];
    // Amounts stand in front of the portrait and rise into the open sky. The hardest hit is written largest.
    const chest={x:Math.max(50,Math.min(400,at.x)),y:duel.plate.y-15*size};
    const popup = (text: string,color: number,scale=19) => this.say(side,text,chest,{color,size:scale*(.9+.1*size)});
    switch(kind) {
      case 'retaliate':
        if(this.pendingVitals) this.pendingVitals[opposite(side)].counter=0;
        this.actors.act(opposite(side),'attack');
        cue(g,'counter');
        popup(w.text('counter')+' '+value,elementRules[1].color);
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
        if(!finale)this.flow.contact(side,elem,false,value);
        if(!g.reducedMotion && !linkedHit && !finale) {
          g.shake(value>=6?4:2,.13);
          if(value>=6) g.hitStop(value>=10?.05:.025);
        }
        // A linked hit is written in gold and half as large again.
        this.say(side,'−'+value,chest,{color:linkedHit||overcomes?0xffd75e:0xfff1e0,
          size:(24+Math.min(12,value)*.9+(linkedHit?10:0))*(.85+.15*size),light:elementRules[elem].color});
        w.emitEvent('hit',w.text('damage')+' '+value);
        break;
      case 'absorb':
      case 'pierce':
        if(v) v.block-=value;
        cue(g,kind==='pierce'?'break':'guard');
        if(kind==='absorb') this.actors.act(side,'guard');
        this.flow.contact(side,elem,kind==='absorb');
        popup(w.text(kind==='pierce'?'armorBreak':'shield')+' −'+value,elementRules[2].color);
        break;
      case 'critical':
        popup(w.text('critical')+' ×'+value,elementRules[1].color,24);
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
        cue(g,'grow'); popup('+'+value,elementRules[4].color,26);
        if(!g.reducedMotion) g.burst(chest.x,chest.y,{color:elementRules[4].color,count:9,size:2.4,life:.42});
        break;
      case 'reduce':
        if(v) v.chill=0;
        cue(g,'shift'); popup(w.text('chill')+' −'+value,elementRules[3].color);
        break;
    }
  }
  /** One amount before a portrait. Those said just before it rise above it, and one that would leave the sky goes. */
  private say(side:Side, words:string, at:Point, look:Saying) {
    const {g}=this, {drop,top}=this.stand, tall=look.size*1.2, sky=at.y-top-40-tall/2;
    const amounts=this.amounts[side].filter(({node})=>!node.isDisposed);
    for(const older of amounts) {
      older.lift+=tall;
      const y=at.y-drop-older.lift;
      if(older.lift>sky) g.remove(older.node);
      else if(g.reducedMotion) older.node.y=y;
      else g.tween(older.node).to({y},.09,'quadOut');
    }
    // Beside the promise between the two, not over it.
    const room=side==='player' ? [0,110] as const : [340,450] as const;
    amounts.push({node:sayAmount(g,this.shelf,this.flow.host,words,at.x,at.y-drop,{room,...look}),lift:0});
    this.amounts[side]=amounts;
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
  private showLink(actor:Side, elem:number, p:CardPreview, generationFrom:number|null) {
    const w=this.w, g=this.g;
    const bonded = p.sameOrigin || p.chain;
    const light=generationCue(generationFrom,g.reducedMotion);
    if(light) {
      this.lights.generation(light,w.text('generating'));
      cue(g,'generation');
      w.emitEvent('milestone',w.text('generating'));
    }
    if (!bonded && !p.generating && !p.overcoming) return;
    if (bonded && !g.reducedMotion && light?.kind!=='glow') {
      const at=actor==='player' ? this.duel.hero : this.duel.foe, x=at.x+(actor==='player'?50:-44), y=this.duel.plate.y+20;
      const seal=this.art.picture(this.ui,p.chain?bondRules.chain.slot:bondRules.origin.slot,x,y,34,34);
      g.tween(seal).to({y:y-28,scaleX:1.18,scaleY:1.18},.21,'quadOut').to({alpha:0},.37,'quadOut');
      g.after(.64,()=>{if(!seal.isDisposed) g.remove(seal);});
      g.burst(x,y,{color:brass,count:8,size:2,life:.26});
    }
    // The rings of a generation fill the screen themselves; the weaker element is only knocked aside.
    if (p.overcoming && !light) this.flow.overcome(elem,state[opposite(actor)].affinity,w.text('overcoming')+' ×1.25');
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
      this.flyCard(next,actor,actor==='foe'?294:425,actor==='foe'?this.duel.panel.y-this.stand.drop+12:148,false);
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
      this.enqueue(.12,()=>this.showLink(actor,card.elem,result.preview,result.generationFrom));
    } else this.timeLeft=.25;
    const hand=actor==='player' && !g.reducedMotion && !(w.autoplay && g.timeScale>=8) && this.handTiles[index]
      ? {fold:turnHand(this.handTiles,index,before.hand.length),wick:()=>this.actors.wick(this.flow.host)} : undefined;
    this.flow.cast(actor,card.elem,fee,card.kind==='attack',this.timeLeft===.14 ? .26 : .25,hand);
    for(const item of result.effects) {
      if(item.kind==='shift') {
        this.enqueue(.23,()=>{cue(g,'shift');this.board.convert(targets??[],converted);});
        if(result.exchange) this.animateWaves(actor,result.exchange,targets);
      } else {
        const beat=item.kind==='damage' ? .39 : item.kind==='critical' ? .14 : item.kind==='pierce' ? .20 : .13;
        this.enqueue(beat,
          ()=>this.effect(item.kind,item.side,item.value,card.elem,result.preview.generating && item.side!==actor,
            result.preview.overcoming && item.side!==actor));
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
    const i=cellAt(p.x,p.y-this.stand.drop,layout);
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
    if(k.pressed('Tab','pad:r1')) {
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
    this.write();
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
