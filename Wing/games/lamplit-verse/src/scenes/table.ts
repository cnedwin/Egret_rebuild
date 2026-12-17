import { writingCrane } from './river-crane.ts';
import { viewArt, hostArt } from './art-slots.ts';
import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import { data } from '../data.ts';
import { recitalPitch } from '../recital.ts';
import { currentStage, currentEncounter, currentHost, currentPlayLimit, discardSelected, moveCard, moveSeal, preview, previewSealMove, submitSelected, toggleCard } from '../rules.ts';
import { checkpoint, ensureDesk, finishReceipt, isChangingScene, navigate, tutorialComplete } from '../session.ts';
import { music, sfx } from '../sound.ts';
import { state, type Bill } from '../state.ts';
import { craftContribution, forecastInk, patternStats } from '../verse.ts';
import { text } from '../words.ts';
import { createScoreShow, prepareScoreShow } from './score-show.ts';
import { fitLine } from './chapter-paper.ts';
import { revealWindow } from './window-weather.ts';
import { paperBacking, paperSceneScope } from './desk-paper.ts';
import { openPatternFolio } from './pattern-folio.ts';
import { readingQuestion } from './shell-layout.ts';
import { cardDetail, cardName, cardOf, draftPoint, gold, hair, handPoint, ink, localized, measure, muted,
  pale, paper, paragraph, plate, seal, sealPoint, sealWidth, slip, squeeze, teal, words, type Point } from './desk-art.ts';

type Kind = 'card'|'seal';
type Piece = { kind: Kind, id: string, node: Sprite, point: Point, editId?:string, frozen?:boolean,
  veil?:Sprite, motion?:{stop():void}, stopInput?:()=>void };
let active: Desk | undefined;

/** Keyboard, touch and the fair autoplay policy all issue the same commands. */
export const tableActions = {
  ready: () => Boolean(active?.ready),
  reciting: () => Boolean(active?.show),
  select: (id:string) => active?.select(id) ?? false,
  draft: (ids:readonly string[]) => active?.draft(ids) ?? false,
  discard: () => active?.discard() ?? false,
  play: () => active?.play() ?? false,
  swap: (kind:Kind,id:string,index:number) => active?.move(kind,id,index) ?? false
};

class Desk {
  game: PlayGame;
  wing: WingContext;
  layer: Sprite;
  sheets: Sprite;
  hero: Sprite;
  host: Sprite;
  hostMount:Sprite;
  witness:Sprite;
  hostMotion?:{stop():void};
  cards = new Map<string,Piece>();
  seals = new Map<string,Piece>();
  drafts: { id:string, x:number, y:number, node:Sprite, stopDrag:()=>void }[] = [];
  draftNotes:PlayText[]=[];
  score: PlayText;
  private seatDigits?: Awaited<ReturnType<typeof prepareScoreShow>>;
  private visibleScore=0;
  fee: PlayText;
  pattern: PlayText;
  forecast: PlayText;
  branch: ReturnType<typeof writingCrane>;
  private branchFits = false;
  amount: PlayText;
  stock: PlayText;
  private hint?: ReturnType<PlayGame['hints']>;
  buttons: {play:WingUiButton,discard:WingUiButton};
  meter: Sprite;
  brush: Sprite;
  focusMark: Sprite;
  focus?: Piece;
  hovering?: Piece;
  dragging?: Piece;
  private draftOwner?: Sprite;
  private sealTarget = -1;
  private comparison: Sprite;
  private trialScore: PlayText;
  private difference: PlayText;
  held?: Piece;
  ignoreTapUntil=0;
  mouseOnDesk = false;
  popup?: Sprite;
  readingHost=false;
  folio?: ReturnType<typeof openPatternFolio>;
  popupButtons: WingUiButton[]=[];
  recitalNotes: Array<()=>void>=[];
  spoken?: SpeechSynthesisUtterance;
  show?: ReturnType<typeof createScoreShow>;
  leaving=false;
  get ready() { return !this.dragging && !this.draftOwner && this.wing.scenes.current==='table' && !isChangingScene() && !this.leaving && !this.show && !this.popup && !this.folio && !this.wing.pause.paused; }

  constructor(game:PlayGame, wing:WingContext) {
    this.game=game; this.wing=wing;
    const t=(id:string)=>wing.text(id);
    const stage=currentStage(), encounter=currentEncounter(), host=currentHost();
    const view=viewArt(wing, stage.view, {x:225,y:400,width:458,height:812,role:'backdrop',
      fallbackDraw:g=>g.beginFill(teal).drawRect(-225,-400,450,800).endFill()});
    if(!game.reducedMotion){
      view.x+=Math.sign(host.gesture?.reach??-1)*3;
      game.tween(view).to({x:225,y:398},1.5,'quadOut');
    }
    this.layer=game.sprite(undefined,game.ui);
    this.sheets=game.sprite(undefined,game.ui);
    const layer=this.layer;
    revealWindow(game,layer,stage.view);
    const shade = (x:number,y:number,w:number,h:number,alpha:number) =>
      plate(game,layer,x,y,w,h,0x101e1f,alpha,undefined,0);
    shade(225,51,450,102,.91);
    const placeName=localized(stage,wing);
    fitLine(game,layer,placeName,17,25,wing.language==='zh'?225:190,wing.language==='zh'?25:20,pale,'left',true);
    fitLine(game,layer,wing.text('desk_seat_round',{n:data.stages.indexOf(stage)+1,s:t('desk_seat_'+encounter.seat)}),
      380,25,wing.language==='zh'?150:160,16,muted,'right');
    words(game,layer,t('desk_score'),18,72,16,muted);
    this.score=words(game,layer,'0',71,67,35,gold,'left',true);
    words(game,layer,wing.text('target')+' '+state.target,146,72,17,pale);
    const purse=words(game,layer,t('desk_purse'),294,78,15,muted);
    this.fee=words(game,layer,String(state.feeBalance),419,78,23,gold,'right',true);
    game.rect(225,101,420,2,hair,layer);
    this.meter=game.rect(15,101,420,2,gold,layer);
    this.meter.anchorOffsetX=-210;
    this.brush=game.sprite(undefined,layer);
    this.brush.touchEnabled=false;
    this.hero=game.sprite(undefined,layer);
    this.hostMount=game.sprite(undefined,this.hero);
    this.hostMount.x=379;this.hostMount.y=152;
    this.host=hostArt(wing, host.slot, {x:0,y:0,width:121,height:108,layer:this.hostMount,
      label:localized(host,wing),role:'host',fallbackDraw:()=>{}});
    // The whole sample and portrait form one named control on touch and in Wing's reader tree.
    this.hero.hitArea={x:12,y:102,width:425,height:99};
    this.hero.touchChildren=false;
    game.onTap(this.hero,()=>this.hostPage(),{name:wing.text('desk_read_host',{who:localized(host,wing)})});
    this.hostGesture(false);
    // The river painting is kept open until the per-slip score performance occupies this space.
    const wash=game.sprite(g=>g.beginLinearGradientFill(0,0,0,64,[
      {offset:0,color:0x132524,alpha:0},{offset:1,color:0x132524,alpha:.94}
    ]).drawRect(0,0,450,64).endFill(),this.hero);
    wash.y=190;
    this.hostStrip();
    // The form's name sits clear of the host's caption strip above it (181–205).
    this.pattern=words(game,this.hero,'',24,220,24,pale,'left',true);
    this.forecast=words(game,this.hero,'',25,243,16,gold);
    this.branch=writingCrane(game,this.hero,446,244,-.94);
    // Borrow the forecast row above the finger, clear of both the edict and the seal rack.
    this.comparison=plate(game,this.hero,225,229,424,46,0x122725,.98,hair,3);
    this.comparison.graphics.lineStyle(1,hair).moveTo(69,-15).lineTo(69,15)
      .lineStyle(2,gold).moveTo(-205,-8).lineTo(-205,-17).lineTo(-193,-17)
      .moveTo(205,8).lineTo(205,17).lineTo(193,17);
    this.trialScore=words(game,this.comparison,'',-70,0,22,pale,'center',true);
    this.difference=words(game,this.comparison,'',139,0,26,gold,'center',true);
    this.comparison.visible=false;
    // The host leans forward on entry over the purse; the purse stays readable above the portrait.
    game.toFront(purse);game.toFront(this.fee);
    wing.slot2d('table-desk',{x:225,y:527,width:450,height:548,layer,role:'furniture',
      fallbackDraw:g=>g.beginFill(0x172521,.57).drawRect(-225,-274,450,548).endFill()});
    shade(225,265,430,23,.92);
    words(game,layer,t('mkt_case'),18,267,16,gold,'left',true);
    words(game,layer,t('desk_seal_help'),427,267,13,muted,'right');
    wing.ui.button(t('desk_guide'),{x:383,y:303,width:83,height:56,role:'secondary',size:16,layer},()=>this.book());
    game.rect(225,340,415,1,hair,layer);
    words(game,layer,t('desk_draft'),18,356,17,pale,'left',true);
    this.amount=words(game,layer,'',429,356,15,muted,'right');
    for (let i=0;i<data.playSlots.length;i++) {
      const p=draftPoint(i);
      plate(game,layer,p.x,p.y,72,66,0x222e28,.84,hair,5);
      const mark=game.sprite(g=>g.lineStyle(1,hair,.55).moveTo(-6,0).lineTo(6,0)
        .moveTo(0,-6).lineTo(0,6),layer);
      mark.x=p.x; mark.y=p.y;
      wing.tag(mark,{id:p.id,label:String(p.order),role:'poem-position'});
    }
    game.rect(225,455,415,1,hair,layer);
    words(game,layer,t('desk_rack'),18,464,17,pale,'left',true);
    this.stock=words(game,layer,'',429,464,15,muted,'right');
    this.focusMark=plate(game,layer,0,0,80,3,gold,1,undefined,1);
    this.focusMark.visible=false;
    this.buttons={
      discard:wing.ui.button(wing.text('desk_discard',{n:state.discardsLeft}),{x:99,y:708,width:154,height:56,role:'secondary',size:20,layer},()=>this.discard()),
      play:wing.ui.button(wing.text('desk_play',{n:state.playsLeft}),{x:311,y:708,width:228,height:68,role:'primary',size:23,layer},()=>this.play())
    };
    this.witness=plate(game,layer,225,732,415,66,teal,.96,hair,5);
    fitLine(game,this.witness,localized(host,wing),-112,-15,282,17,gold,'left',true);
    paragraph(game,this.witness,this.quote(),-112,6,302,15,pale,wing.language,17);
    this.witness.visible=false;
    if(encounter.hasEdict){
      const caption=plate(game,layer,225,780,424,23,teal,.96,undefined,3);
      const quote='“'+this.quote()+'”';
      squeeze(words(game,caption,quote,0,0,16,pale,'center'),quote,407,16);
    }
    // The engine's native input uses the canvas transform; the mouse flag only distinguishes hover from a lifted finger.
    const mouseKind=(event:PointerEvent)=>{this.mouseOnDesk=event.pointerType==='mouse' || event.pointerType==='pen';};
    const leave=()=>{this.mouseOnDesk=false;};
    const canvas=game.canvas;
    canvas.addEventListener('pointermove',mouseKind);
    canvas.addEventListener('pointerdown',mouseKind);
    canvas.addEventListener('pointerleave',leave);
    let closed=false;
    paperSceneScope(game).use({dispose:()=>{
      closed=true;
      this.seatDigits?.dispose();
      this.hint?.dispose();
      this.stopRecital();
      this.show?.dispose();
      for(const p of this.cards.values())p.stopInput?.();
      for(const p of this.seals.values())p.stopInput?.();
      for(const draft of this.drafts)draft.stopDrag();
      if(active===this)active=undefined;
      canvas.removeEventListener('pointermove',mouseKind);
      canvas.removeEventListener('pointerdown',mouseKind);
      canvas.removeEventListener('pointerleave',leave);
    }});
    this.selectionHint(true);
    music(game,encounter.hasEdict?'host':'table');
    sfx(game,'deal');
    this.refresh();
    void prepareScoreShow(game,wing,layer,this.score,()=>this.visibleScore,()=>closed)
      .then(digits=>{if(closed) digits?.dispose(); else this.seatDigits=digits;})
      .catch(()=>{/* Keep the text fallback if the glyph page was unavailable. */});
  }

  /** The editable slot plays one action per reading. Its enclosing mount carries
   * the host's distinct lean, leaving a replacement animated rig in charge of its bones. */
  hostGesture(recital:boolean) {
    const mount=this.hostMount;
    this.hostMotion?.stop();
    this.wing.act(this.host,recital?'cheer':'attack');
    const x=recital?-158:379,y=recital?0:152;
    mount.x=x;mount.y=y;mount.rotation=0;
    const size=recital ? .7 : 1;
    mount.scaleX=mount.scaleY=size;
    if(this.game.reducedMotion)return;
    const {reach,bow,lift}=currentHost().gesture??{reach:-5,bow:-3,lift:4};
    this.hostMotion=this.game.tween(mount).to({x:x+reach,y:y-lift,rotation:bow},.25,'quadOut')
      .to({x,y,rotation:0},.48,'quadOut');
  }

  refresh() {
    this.refreshPieces('card',state.hand,this.cards);
    this.refreshPieces('seal',state.sealOrder,this.seals);
    this.draftOwner=undefined;
    for(const d of this.drafts){d.stopDrag();this.game.remove(d.node);}
    for(const note of this.draftNotes)this.game.remove(note);
    this.draftNotes=[];
    this.drafts=[];
    const ordered=state.hand.filter(id=>state.selected.includes(id));
    this.branch.set(ordered.map(cardOf));
    const bill=preview(), beats=bill?.steps.filter(s=>s.kind==='card');
    ordered.forEach((id,index)=>{
      const p=draftPoint(index);
      const node=slip(this.game,this.wing,this.layer,id,true,state.cardEdits[id]);
      node.x=p.x; node.y=p.y;
      const calm=()=>this.game.reducedMotion||this.wing.settings.values.calm;
      let slide:{stop():void}|undefined;
      if(!calm()){
        node.y-=4;node.alpha=.74;
        slide=this.game.tween(node).to({y:p.y,alpha:1},.13,'quadOut');
      }
      this.game.onTap(node,()=>{if(performance.now()>=this.ignoreTapUntil)this.select(id);},{name:cardName(this.wing,id,state.cardEdits[id])});
      const stopDrag=this.game.gestures(node,{drag:d=>{
        // A draft and a seal share the desk. Only the first drag can commit a change.
        if(d.phase==='start'){
          if(!this.ready)return;
          slide?.stop();node.alpha=1;
          this.draftOwner=node;
          this.game.toFront(node);
        }
        if(this.draftOwner!==node)return;
        if(d.phase==='move'||d.phase==='start') {
          node.x=p.x+d.totalX;node.y=p.y+d.totalY;
          return;
        }
        this.draftOwner=undefined;
        this.ignoreTapUntil=performance.now()+100;
        if(d.phase==='end'&&this.ready&&this.placeDraft(id,p.x+d.totalX,p.y+d.totalY))return;
        if(calm()||d.phase==='cancel'){node.x=p.x;node.y=p.y;}
        else slide=this.game.tween(node).to({x:p.x,y:p.y},.12,'quadOut');
      }});
      this.drafts.push({id,x:p.x,y:p.y,node,stopDrag});
      if(currentEncounter().hasEdict && beats?.[index]){
        const beat=beats[index], actual=beat.base-beat.beforeBase;
        const raw=craftContribution(cardOf(id),data.edits.find(e=>e.id===state.cardEdits[id])).points;
        this.draftNotes.push(words(this.game,this.layer,raw===actual?'+'+actual:raw+' → '+actual,
          p.x,445,14,raw===actual?pale:gold,'center',true));
      }
    });
    const limit=currentPlayLimit();
    const standard=data.runRules[0].maxSelected;
    this.amount.text=limit===standard?ordered.length+' / '+standard:
      text(this.wing,'desk_edict_counts',{n:ordered.length,p:limit,d:standard});
    this.stock.text=this.wing.text('desk_stock',{n:state.deck.length});
    this.buttons.play.text=this.wing.text('desk_play',{n:state.playsLeft});
    this.buttons.discard.text=this.wing.text('desk_discard',{n:state.discardsLeft});
    const needs=this.wing.text('desk_empty');
    if (!state.playsLeft || !ordered.length) this.buttons.play.disable(state.playsLeft?needs:this.wing.text('desk_no_play'));
    else if(ordered.length>limit)this.buttons.play.disable(text(this.wing,'desk_discard_only',{n:limit}));
    else this.buttons.play.enable();
    if (!state.discardsLeft || !ordered.length) this.buttons.discard.disable(state.discardsLeft?needs:this.wing.text('desk_no_discard'));
    else this.buttons.discard.enable();
    this.setScore(state.score);
    this.fee.text=String(state.feeBalance);
    this.updateHero();
    this.focusMarker();
  }

  refreshPieces(kind:Kind, ids:string[], map:Map<string,Piece>) {
    const edict=currentHost().edict;
    const frozenIds=kind==='seal' && currentEncounter().hasEdict && edict.operation==='freezeRightSeal'
      ? ids.slice(Math.max(0,ids.length-edict.value)) : [];
    const focusedId=this.focus?.kind===kind?this.focus.id:undefined;
    for (const [id,p] of map) if (!ids.includes(id) || (kind==='card' && p.editId!==state.cardEdits[id])
      || (kind==='seal' && !!p.frozen!==frozenIds.includes(id))) {
      if (this.focus===p) this.focus=undefined;
      if (this.hovering===p) this.hovering=undefined;
      p.stopInput?.();
      p.motion?.stop();
      this.game.remove(p.node); map.delete(id);
    }
    ids.forEach((id,index)=>{
      const at=kind==='card'?handPoint(index):sealPoint(index,ids.length);
      let p=map.get(id);
      if (!p) {
        const editId=kind==='card'?state.cardEdits[id]:undefined;
        const node=kind==='card'?slip(this.game,this.wing,this.layer,id,false,editId):seal(this.game,this.wing,this.layer,id,ids.length);
        node.x=at.x; node.y=at.y+(this.game.reducedMotion?0:6);
        const frozen=frozenIds.includes(id);
        let veil:Sprite|undefined;
        if(frozenIds.length) {
          const small=ids.length>2, x=small?0:-39, y=small?-10:0;
          veil=plate(this.game,node,x,y,small?48:49,small?28:35,0x282b2a,.91,0xcca87d,2);
          fitLine(this.game,veil,text(this.wing,'desk_frozen'),0,0,44,15,0xffdfb2,'center',true);
        }
        p={id,kind,node,point:at,editId,frozen,veil}; map.set(id,p);
        this.input(p);
      }
      p.point=at;
      if(p.veil)p.veil.visible=!!p.frozen;
      const selected=kind==='card' && state.selected.includes(id);
      p.node.renderEffect=selected?{outline:{color:gold,width:2,alpha:1}}:undefined;
      this.pose(p);
    });
    if(focusedId)this.focus=map.get(focusedId);
  }

  pose(p:Piece,at=p.point) {
    if(this.dragging===p) return;
    p.motion?.stop();
    if(this.game.reducedMotion || this.wing.settings.values.calm || this.wing.autoplay){
      p.node.x=at.x;p.node.y=at.y;p.node.rotation=0;return;
    }
    const raised=p===this.hovering?8:p.kind==='card'&&state.selected.includes(p.id)?4:0;
    const tilt=p===this.hovering && !this.game.reducedMotion?(p.point.x<225?-3:3):0;
    p.motion=this.game.tween(p.node).to({x:at.x,y:at.y-raised,rotation:tilt},.13,'quadOut');
  }

  setScore(n:number) {
    this.visibleScore=n;
    if(this.seatDigits) this.seatDigits.update(n);
    else {
      this.score.text=String(n);
      this.score.size=n>9999?23:n>999?28:35;
    }
    this.meter.scaleX=Math.max(.001,Math.min(1,n/state.target));
  }

  private describePiece(over?:Piece) {
    if(over?.kind==='card') this.stock.text=cardDetail(this.wing,over.id,state.cardEdits[over.id]);
    else if(over?.kind==='seal') {
      const item=data.seals.find(s=>s.id===over.id)!;
      this.stock.text=localized(item,this.wing)+' · '+(this.wing.language==='zh'?item.shortZh:item.shortEn)
        +(over.veil?.visible?' · '+text(this.wing,'desk_frozen'):'');
    } else this.stock.text=this.wing.text('desk_stock',{n:state.deck.length});
    squeeze(this.stock,this.stock.text,310,15);
  }

  // Keep the earned gold line in place while the player moves the seals.
  // The proposed span follows the trial receipt and vanishes as scoring starts.
  private traceLine(proposal:Bill|null) {
    const p=this.brush.graphics.clear();
    const line=forecastInk(state.score,state.target,state.playsLeft?proposal?.total??0:0);
    if (!line) return;
    const x=15+420*line.from,end=15+420*line.to;
    const color=line.qualifies?0xffce74:0x91d9ca;
    p.beginFill(color,.55).drawRect(x,97,end-x,3).endFill();
    p.beginFill(color,.96).drawRect(x,99,end-x,1).endFill();
    if (line.qualifies) {
      // Vermilion chop at the end of the rule, away from the host portrait.
      p.beginFill(0xa13a26).drawRoundRect(419,84,16,16,3).endFill();
      p.lineStyle(1,0xffde9f).drawRoundRect(420,85,14,14,2);
      p.lineStyle(2,0xffefca).moveTo(423,92).lineTo(426,95).lineTo(432,89);
    } else {
      p.lineStyle(2,color).moveTo(end,94).lineTo(end,101);
    }
  }

  updateHero() {
    this.describePiece(this.hovering??this.focus);
    const proposed=preview();
    this.traceLine(proposed);
    if(proposed) {
      this.pattern.text=localized(data.patterns.find(p=>p.id===proposed.patternId)!,this.wing);
      this.forecast.text=this.wing.text('desk_preview',{b:proposed.base,m:proposed.multiplier,n:proposed.total});
      const form=data.patterns.find(p=>p.id===proposed.patternId)!;
      const normal=patternStats(form,state.bookLevels[form.id]??0).multiplier;
      if(normal!==proposed.initialMultiplier)this.forecast.text+='   ·   '+text(this.wing,'desk_edict_multiplier',{a:normal,b:proposed.initialMultiplier});
      const cap=proposed.preSealBaseCap;
      if(cap && cap.beforeBase>cap.base)this.forecast.text+='   ·   '+text(this.wing,'desk_cap',{a:cap.beforeBase,b:cap.base});
    } else if(state.selected.length>currentPlayLimit()) {
      this.pattern.text=text(this.wing,'desk_discard_line');
      this.forecast.text=text(this.wing,'desk_discard_only',{n:currentPlayLimit()});
    } else {
      const firstPrompt=state.encounterIndex===0 && state.score===0 && !this.wing.save.get('learnedOpening',false) &&
        data.runRules[0].openingCards.every(id=>state.hand.includes(id));
      this.pattern.text=firstPrompt ? this.wing.text('desk_first', {words: data.runRules[0].openingCards.map(id=>localized(cardOf(id),this.wing)).join(this.wing.language==='zh'?'、':', ')}) : this.wing.text('desk_free');
      this.forecast.text=currentPlayLimit()<data.runRules[0].maxSelected
        ?text(this.wing,'desk_discard_only',{n:currentPlayLimit()}):this.wing.text('desk_empty');
    }
    // Measured before the field is laid out: the name shrinks toward 16 and then narrows to the row's 400.
    const name=this.pattern.text, full=this.wing.language==='zh'?24:23;
    const natural=measure(name,full,true);
    const size=Math.min(full,Math.max(16,Math.floor(full*400/Math.max(1,natural))));
    this.pattern.size=size;
    squeeze(this.pattern,name,400,size,true);
    const width=measure(this.forecast.text,16);
    this.forecast.scaleX=Math.min(1,401/Math.max(1,width));
    this.branchFits=Math.max(natural,width)<218;
    this.branch.root.visible=this.branchFits && !this.comparison.visible;
  }

  fail(key:string) { sfx(this.game,'no'); this.wing.ui.toast(this.wing.text(key)); return false; }

  private impression(index:number) {
    if(index<0 || this.game.reducedMotion) return;
    const anchor=draftPoint(index);
    const print=this.game.sprite(g=>{
      for(const dir of [-1,1]) {
        for(const sy of [-1,1]) {
          g.lineStyle(2,0xffda8d).moveTo(dir*22,sy*40)
            .lineTo(dir*34,sy*40).lineTo(dir*34,sy*27);
          g.beginFill(0xfff1b4).drawCircle(dir*39,sy*44,2.2).endFill();
          g.beginFill(0xe96c45).drawEllipse(dir*28-4,sy*45,8,4).endFill();
        }
      }
    },this.layer);
    print.x=anchor.x; print.y=anchor.y;
    print.scaleX=print.scaleY=.73;
    this.game.tween(print).to({scaleX:1.22,scaleY:1.18,alpha:0},.39,'quadOut');
    this.game.after(.41,()=>{if(!print.isDisposed) this.game.remove(print);});
  }

  select(id:string) {
    if(!this.ready || !state.hand.includes(id)) return false;
    if(!toggleCard(id)) return this.fail('desk_limit');
    sfx(this.game,'pick');
    this.hovering=undefined;
    this.refresh();
    this.impression(this.drafts.findIndex(d=>d.id===id));
    checkpoint(this.wing); return true;
  }
  draft(ids:readonly string[]) {
    if(!this.ready || state.selected.length || !ids.length || ids.length>data.runRules[0].maxSelected
      || new Set(ids).size!==ids.length || ids.some(id=>!state.hand.includes(id)))return false;
    for(const id of ids)toggleCard(id);
    sfx(this.game,'pick');this.hovering=undefined;
    this.refresh();checkpoint(this.wing);return true;
  }
  discard() {
    if(!this.ready) return false;
    if(!discardSelected()) return this.fail(state.discardsLeft?'desk_empty':'desk_no_discard');
    sfx(this.game,'discard');
    this.hovering=undefined;
    this.refresh(); checkpoint(this.wing); return true;
  }
  move(kind:Kind,id:string,index:number) {
    if(!this.ready) return false;
    if(!(kind==='card'?moveCard(id,index):moveSeal(id,index))) return false;
    sfx(this.game,'place'); this.refresh(); checkpoint(this.wing); return true;
  }
  placeDraft(id:string,x:number,y:number) {
    const slot=data.playSlots.findIndex(p=>Math.abs(x-p.x)<=39 && Math.abs(y-p.y)<=36);
    if(slot<0)return false;
    const others=state.selected.filter(other=>other!==id);
    if(!state.selected.includes(id) && !toggleCard(id))return this.fail('desk_limit');
    const target=others[Math.min(slot,others.length)];
    const from=state.hand.indexOf(id);
    if(target) {
      const at=state.hand.indexOf(target);
      moveCard(id,at-(from<at?1:0));
    } else if(others.length) {
      const last=state.hand.indexOf(others[others.length-1]);
      moveCard(id,last+(from<last?0:1));
    }
    sfx(this.game,'place'); this.refresh(); checkpoint(this.wing);return true;
  }
  selectionHint(visible:boolean) {
    if(!visible || state.encounterIndex!==0 || this.wing.save.get('learnedOpening',false)){
      this.hint?.dispose();
      this.hint=undefined;
      return;
    }
    this.hint??=this.game.hints([{action:this.wing.text('desk_seat_hint'),
      touch:this.wing.text('desk_tap'),key:'space',pad:'a'}]);
  }
  play() {
    if(!this.ready) return false;
    if(state.selected.length>currentPlayLimit()){
      sfx(this.game,'no');this.wing.ui.toast(text(this.wing,'desk_discard_only',{n:currentPlayLimit()}));return false;
    }
    const prior=state.score;
    const bill=submitSelected();
    if(!bill) return this.fail(state.playsLeft?'desk_empty':'desk_no_play');
    // A fast submission can overtake the host's introductory chimes. Give
    // the submitted line its own rising scale from the very first slip.
    this.stopRecital();
    this.selectionHint(false);
    checkpoint(this.wing);
    const opening=data.runRules[0].openingCards;
    if(state.encounterIndex===0 && bill.cardIds.length===opening.length &&
        opening.every((id,i)=>bill.cardIds[i]===id) && !this.wing.save.get('learnedOpening',false)) {
      this.wing.save.set('learnedOpening',true);
      tutorialComplete(this.wing,bill.patternId,bill.total);
    }
    if(state.seatOutcome!=='playing') finishReceipt(this.wing);
    this.hovering=undefined;
    this.hero.visible=false;
    this.traceLine(null);
    this.witness.visible=true;
    this.witness.addChild(this.hostMount);
    this.hostGesture(true);
    this.buttons.play.sprite.visible=this.buttons.discard.sprite.visible=false;
    this.focusMark.visible=false;
    for(const piece of this.cards.values()) { piece.node.renderEffect=undefined; this.pose(piece); }
    this.buttons.play.disable(); this.buttons.discard.disable();
    sfx(this.game,'submit');
    this.show=createScoreShow(this.game,this.wing,{bill,priorScore:prior,target:state.target,
      bloomMultiplier:currentEncounter().bloomMultiplier,
      verseId:currentStage().verseId,
      verse:localized(data.verses.find(row=>row.id===currentStage().verseId)!,this.wing),
      pattern:localized(data.patterns.find(p=>p.id===bill.patternId)!,this.wing),
      cardAnchors:this.drafts,sealAnchors:Array.from(this.seals.values(),p=>({id:p.id,x:p.point.x-(state.sealOrder.length<=2?39:0),y:p.point.y-(state.sealOrder.length<=2?0:10),node:p.node})),
      onVisibleTotal:(total:number)=>this.setScore(total),
      onDone:()=>{
        this.show=undefined;
        this.witness.visible=false;
        this.hostMotion?.stop();this.hero.addChildAt(this.hostMount,0);
        Object.assign(this.hostMount,{x:379,y:152,rotation:0,scaleX:1,scaleY:1});
        this.buttons.play.sprite.visible=this.buttons.discard.sprite.visible=true;
        this.hero.visible=true;
        if(state.phase==='table') {this.refresh();this.selectionHint(true);}
        else {
          this.leaving=true;
          navigate(this.wing,state.phase);
        }
      }});
    return true;
  }

  focusMarker() {
    const p=this.focus;
    this.focusMark.visible=!!p && !this.popup && !this.show;
    if(p) {
      this.focusMark.x=p.point.x;this.focusMark.y=p.point.y+(p.kind==='card'?46:28);
      this.focusMark.scaleX=p.kind==='card'?1:Math.min(1,(sealWidth(state.sealOrder.length)-6)/80);
    }
  }

  // Hit the fixed centres even while displaced stones slide into the proposed order.
  private sealDestination(p:Piece,x:number,y:number) {
    const order=state.sealOrder;
    const reach=(sealWidth(order.length)+4)/2;
    return order.findIndex(id=>{
      const q=this.seals.get(id)!;
      return q!==p && Math.abs(x-q.point.x)<reach && Math.abs(y-q.point.y)<29;
    });
  }

  private trySeal(p:Piece,index:number) {
    if(index===this.sealTarget)return;
    this.sealTarget=index;
    const trial=index<0?null:previewSealMove(p.id,index);
    const order=trial?.order??state.sealOrder;
    order.forEach((id,i)=>{
      const stone=this.seals.get(id)!, slot=this.seals.get(state.sealOrder[i])!;
      if(stone.veil)stone.veil.visible=!!slot.frozen;
      if(stone!==p)this.pose(stone,slot.point);
    });
    this.describePiece(p);
    this.focusMark.x=index<0?p.point.x:sealPoint(index,order.length).x;
    this.comparison.visible=!!trial?.bill;
    this.traceLine(trial?.bill??preview());
    this.pattern.visible=this.forecast.visible=!this.comparison.visible;
    this.branch.root.visible=this.branchFits && !this.comparison.visible;
    if(!trial?.bill || trial.delta===null)return;
    const {bill,delta}=trial;
    this.trialScore.text=this.wing.text('desk_preview',{b:bill.base,m:bill.multiplier,n:bill.total});
    this.difference.text=delta>0?'+'+delta:delta<0?'−'+(-delta):'±0';
    this.difference.color=delta>0?0x98edc2:delta<0?0xff9979:gold;
    squeeze(this.trialScore,this.trialScore.text,256,22,true);
    squeeze(this.difference,this.difference.text,110,26,true);
  }

  input(p:Piece) {
    const {game,wing}=this;
    const name=p.kind==='card'?cardName(wing,p.id,p.editId):localized(data.seals.find(s=>s.id===p.id)!,wing)
      +(p.frozen?' · '+text(wing,'desk_frozen'):'');
    game.onTap(p.node,()=>{
      if(!this.ready || performance.now()<this.ignoreTapUntil) return;
      this.focus=p;
      if(p.kind==='card') this.select(p.id); else this.detail(p);
    },{name});
    const stopGesture=game.gestures(p.node,{
      hold:()=>{if(this.ready){this.held=p;this.detail(p);}},
      drag:d=>{
        if(d.phase==='start') {
          if(!this.ready)return;
          p.motion?.stop();
          this.dragging=p; this.hovering=undefined; this.focus=p; this.focusMarker();
          game.toFront(p.node); sfx(game,'lift');
        }
        if(this.dragging!==p)return;
        const x=p.point.x+d.totalX,y=p.point.y+d.totalY;
        if(d.phase==='start'||d.phase==='move') {
          p.node.x=x; p.node.y=y;
          p.node.rotation=game.reducedMotion||wing.settings.values.calm?0:3;
          if(p.kind==='seal')this.trySeal(p,this.sealDestination(p,x,y));
          return;
        }
        this.dragging=undefined;
        // A moving sprite can still be the native release target. Consume only
        // that release so it cannot select a slipped card or reopen a stone.
        this.ignoreTapUntil=performance.now()+100;
        const released=d.phase==='end' && this.ready;
        if(p.kind==='seal'){
          const target=released?this.sealDestination(p,x,y):-1;
          this.trySeal(p,-1);
          if(target>=0 && this.move('seal',p.id,target))return;
        } else if(released) {
          if(this.placeDraft(p.id,x,y))return;
          const target=Array.from(this.cards.values()).find(q=>Math.abs(x-q.point.x)<54 && Math.abs(y-q.point.y)<55);
          if(target&&target!==p && this.move('card',p.id,state.hand.indexOf(target.id)))return;
        }
        this.pose(p);
      }
    });
    p.stopInput=stopGesture;
  }

  modal():Sprite {
    this.selectionHint(false);
    // Wing publishes named controls which are visible on stage. Hide the actual
    // desk (including its semantic controls) while a sheet takes input.
    this.layer.visible=false;
    const shade=plate(this.game,this.sheets,225,400,450,800,0x0c1817,.78,undefined,0);
    shade.hitArea={x:-225,y:-400,width:450,height:800}; shade.touchEnabled=true;
    this.game.onTap(shade,()=>this.closePopup());
    this.popup=shade;
    this.focusMark.visible=false;
    return shade;
  }
  closePopup() {
    for(const b of this.popupButtons)b.remove();
    this.popupButtons=[];
    if(this.popup)this.game.remove(this.popup);
    this.popup=undefined;
    this.readingHost=false;
    this.layer.visible=true;
    this.selectionHint(true);
    // Hiding a held object also hides it from the captured pointer-up. Rebuild
    // that single input target on return, preserving its identity in the hand.
    const held=this.held;
    if(held){
      this.held=undefined;
      held.stopInput?.();
      this.game.remove(held.node);
      const pieces=held.kind==='card'?this.cards:this.seals;
      pieces.delete(held.id);
      this.refreshPieces(held.kind,held.kind==='card'?state.hand:state.sealOrder,pieces);
      this.focus=pieces.get(held.id);
    }
    this.focusMarker();
  }
  detail(p:Piece) {
    if(!this.ready)return;
    this.focus=p; this.hovering=undefined;this.pose(p);
    sfx(this.game,'lift');
    const shade=this.modal(), {game,wing}=this;
    const pane=plate(game,shade,0,132,398,306,teal,1,hair);
    game.onTap(pane,e=>e.stopPropagation());
    const row=p.kind==='card'?cardOf(p.id):data.seals.find(s=>s.id===p.id)!;
    words(game,pane,localized(row,wing),0,-88,27,pale,'center',true);
    const desc=p.kind==='card'?cardDetail(wing,p.id,p.editId):(p.frozen?this.edictCaption()+'  ':'')+this.description(p.id);
    paragraph(game,pane,desc,-173,-49,346,17,gold,wing.language);
    const order=p.kind==='card'?state.hand:state.sealOrder;
    const i=order.indexOf(p.id);
    for(const [index,delta] of [-1,1].entries()) {
      const invalid=i+delta<0 || i+delta>=order.length;
      this.popupButtons.push(wing.ui.button(wing.text(delta<0?'desk_moveleft':'desk_moveright'),{
        layer:pane,x:(index-.5)*185,y:22,width:167,height:56,role:'secondary',disabled:invalid,
        why:invalid?wing.text(delta<0?'desk_at_first':'desk_at_last'):undefined
      },()=>{this.closePopup();this.move(p.kind,p.id,i+delta);}));
    }
    this.popupButtons.push(wing.ui.button(wing.text('desk_close'),{layer:pane,x:0,y:104,width:270,height:68,role:'primary'},()=>this.closePopup()));
  }
  description(id:string) {
    const item=data.seals.find(row=>row.id===id)!;
    return this.wing.language==='zh'?item.descriptionZh:item.descriptionEn;
  }
  quote() {
    const host=currentHost(), en=this.wing.language==='en';
    return currentEncounter().hasEdict?(en?host.lineEn:host.lineZh):(en?host.sampleEn:host.sampleZh);
  }
  edictCaption() {
    const host=currentHost(), season=data.seasons.find(s=>s.id===state.hostSample!.clueSeason)!;
    return text(this.wing,'desk_edict_'+host.edict.operation,{
      s:localized(season,this.wing),v:host.edict.value,d:data.runRules[0].maxSelected
    });
  }
  stopRecital() {
    this.recitalNotes.splice(0).forEach(stop=>stop());
    if(this.spoken) {
      this.spoken.onerror=null;
      this.spoken=undefined;
      window.speechSynthesis.cancel();
    }
  }
  recite() {
    this.stopRecital();
    const suffix=currentEncounter().hasEdict?'edict':'sample';
    const lang=this.wing.language, volume=this.wing.settings.values.voice;
    if(volume<=0 || this.wing.say('voice-'+currentHost().id+'-'+suffix+(lang==='en'?'-en':'')))return;
    // Where no recorded/spoken voice is available, give each actual slip a
    // pentatonic note from its printed rank, in the host's submitted order.
    const chime=()=>{
      if(this.layer.isDisposed)return;
      state.hostSample!.bill.cardIds.forEach((id,i)=>{
        const rank=cardOf(id).rank-1;
          const pitch=recitalPitch(rank);
        this.recitalNotes.push(this.game.after(.08+.18*i,()=>{
          this.game.sfx.play('sfx-step',{pitch,volume:volume*.75});
        }));
      });
    };
    if(typeof window.speechSynthesis!=='undefined' && typeof SpeechSynthesisUtterance!=='undefined') {
      const speech=window.speechSynthesis;
      const voice=speech.getVoices().find(v=>v.lang.toLowerCase().startsWith(lang));
      if(voice) {
        const chosen=state.hostSample!.bill.cardIds.map(id=>localized(cardOf(id),this.wing));
        const utterance=new SpeechSynthesisUtterance(this.quote()+' '+chosen.join(lang==='zh'?'，':', '));
        utterance.voice=voice;utterance.lang=voice.lang;utterance.volume=volume;utterance.rate=.9;
        this.spoken=utterance;
        utterance.onerror=e=>{
          if(this.spoken===utterance && e.error!=='canceled' && e.error!=='interrupted')chime();
          if(this.spoken===utterance)this.spoken=undefined;
        };
        utterance.onend=()=>{if(this.spoken===utterance)this.spoken=undefined;};
        speech.speak(utterance);
        return;
      }
    }
    chime();
  }
  hostStrip() {
    const {game,wing}=this, sample=state.hostSample!;
    const strip=plate(game,this.hero,167,145,308,74,0x122725,.85,hair);
    const name=localized(currentHost(),wing);
    words(game,strip,name,-141,-25,16,pale,'left',true);
    words(game,strip,wing.text('desk_host_score',{n:sample.bill.total}),140,-25,14,gold,'right');
    // A tile is 33 wide for a Chinese word. English words share the room left of the label at the right, at 13
    // units down to 11 and then narrowed, so a long word is not squeezed into a Chinese tile.
    const host=currentHost(), edict=currentEncounter().hasEdict, zh=wing.language==='zh';
    const label=edict?(zh?host.edictZh:host.edictEn):wing.text('desk_host_recount');
    const labelSize=zh?15:13;
    const names=sample.bill.cardIds.map(id=>localized(cardOf(id),wing));
    const room=140-measure(label,labelSize)-8+144.5;
    const natural=names.map(word=>zh?33:Math.max(33,measure(word,13,true)+8));
    const scale=Math.min(1,(room-5*(names.length-1))/natural.reduce((a,b)=>a+b,0));
    const lettering=zh?20:Math.max(11,Math.round(13*scale));
    let left=-144.5;
    sample.bill.cardIds.forEach((id,i)=>{
      const width=zh?33:Math.max(26,natural[i]*scale);
      const node=plate(game,strip,left+width/2,11,width,30,paper,1,hair,2);
      left+=width+5;
      fitLine(game,node,names[i],0,0,width-4,lettering,ink,'center',true);
      if(!game.reducedMotion) {
        node.y=1;node.alpha=.15;
        game.tween(node).wait(i*.12).to({alpha:1,y:11},.17,'quadOut');
      }
    });
    words(game,strip,label,140,10,labelSize,gold,'right');
    const caption=plate(game,this.hero,225,193,424,23,edict?0x54362a:teal,.97,edict?hair:undefined,3);
    const said=edict?this.edictCaption():this.quote();
    squeeze(words(game,caption,said,-200,0,15,edict?gold:pale),said,400,15);
    this.recite();
  }
  pagePane(height:number) {
    if(this.popup)this.closePopup();
    const shade=this.modal();
    const pane=plate(this.game,shade,0,0,416,height,paper,1,hair);
    paperBacking(this.game,this.wing,pane,416,height);
    this.game.onTap(pane,e=>e.stopPropagation());
    return pane;
  }
  pageButton(layer:Sprite,label:string,x:number,y:number,width:number,run:()=>void,primary=false) {
    this.popupButtons.push(this.wing.ui.button(label,{layer,x,y,width,height:primary?68:56,
      size:this.wing.language==='zh'?18:16,role:primary?'primary':'secondary'},run));
  }
  exampleRack(pane:Sprite,ids:string[],y:number,edits:Record<string,string>) {
    ids.forEach((id,i)=>{
      const node=slip(this.game,this.wing,pane,id,true,edits[id]);
      node.x=(i-(ids.length-1)/2)*76;node.y=y;
      if(this.wing.language==='en') {
        const label=cardOf(id).en;
        words(this.game,pane,label,node.x,y+43,Math.min(15,Math.floor(115/label.length)),ink,'center');
      }
    });
  }
  billArithmetic(pane:Sprite,bill:Bill,y:number) {
    const {game,wing}=this;
    const add=bill.steps.filter(s=>s.kind==='card').map(s=>s.base-s.beforeBase);
    const base=bill.initialBase+add.map(n=>' + '+n).join('')+' = '+(bill.initialBase+add.reduce((a,b)=>a+b,0));
    words(game,pane,wing.text('desk_word_sum'),-181,y,15,ink);
    fitLine(game,pane,base,-181,y+26,360,21,ink,'left',true);
    const cap=bill.preSealBaseCap;
    if(cap && cap.beforeBase>cap.base)
      fitLine(game,pane,text(wing,'desk_cap',{a:cap.beforeBase,b:cap.base}),-181,y+47,360,16,0x853b31);
    words(game,pane,wing.text('desk_form_product',{b:bill.base,m:bill.multiplier,n:bill.total}),
      -181,y+69,24,0x853b31,'left',true);
  }
  book() {
    if(!this.ready)return;
    sfx(this.game,'read');
    this.layer.visible=false;
    this.selectionHint(false);
    this.folio=openPatternFolio(this.game,this.wing,this.sheets,()=>{
      this.folio=undefined;
      this.selectionHint(true);
      this.layer.visible=true;
      this.focusMarker();
    },state.hand.filter(id=>state.selected.includes(id)));
  }
  hostPage() {
    if(!this.ready)return;
    const {game,wing}=this, sample=state.hostSample!, host=currentHost(), bill=sample.bill;
    const pane=this.pagePane(710);
    this.readingHost=true;
    sfx(game,'read');
    fitLine(game,pane,wing.text('desk_read_host',{who:localized(host,wing)}),-181,-313,360,25,ink,'left',true);
    paragraph(game,pane,'“'+this.quote()+'”',-181,-273,362,17,ink,wing.language);
    words(game,pane,wing.text('desk_clue',{c:cardName(wing,sample.clueId)}),-181,-213,17,0x853b31);
    this.exampleRack(pane,bill.cardIds,-153,sample.cardEdits);
    bill.steps.filter(s=>s.kind==='card').forEach((step,i)=>{
      const id=step.cardId!, craft=data.edits.find(e=>e.id===sample.cardEdits[id]);
      const raw=craftContribution(cardOf(id),craft).points, actual=step.base-step.beforeBase;
      const x=(i-(bill.cardIds.length-1)/2)*76;
      words(game,pane,actual===raw?'+'+actual:raw+' → '+actual,x,-89,16,actual===raw?ink:0x853b31,'center',true);
    });
    const form=data.patterns.find(row=>row.id===bill.patternId)!;
    const normal=patternStats(form,sample.bookLevels[form.id]??0).multiplier;
    const initial=normal===bill.initialMultiplier?bill.initialBase+' × '+bill.initialMultiplier:
      bill.initialBase+' × ('+normal+' → '+bill.initialMultiplier+')';
    const heading=localized(form,wing)+'   '+initial;
    squeeze(words(game,pane,heading,-181,-51,21,ink,'left',true),heading,361,21,true);
    this.billArithmetic(pane,bill,-16);
    const chain=bill.steps.filter(s=>s.kind==='seal').map(s=>{
      const item=data.seals.find(r=>r.id===s.sealId)!;
      if(s.frozen)return localized(item,wing)+' · '+text(wing,'desk_frozen');
      if(s.triggered===false)return localized(item,wing)+' —';
      return localized(item,wing)+' '+(s.beforeBase!==s.base?s.beforeBase+' → '+s.base:'×'+s.beforeMultiplier+' → ×'+s.multiplier);
    }).join('   ·   ');
    if(chain)paragraph(game,pane,chain,-181,90,360,15,ink,wing.language,17);
    if(currentEncounter().hasEdict) {
      words(game,pane,wing.language==='zh'?host.edictZh:host.edictEn,-181,163,21,0x853b31,'left',true);
      paragraph(game,pane,this.edictCaption(),-181,193,360,16,ink,wing.language);
    }
    this.pageButton(pane,wing.text('desk_listen'),-119,286,124,()=>this.recite());
    this.pageButton(pane,wing.text('desk_close'),71,286,232,()=>this.closePopup(),true);
  }

  /**
   * Escape and a pad's Start close the open sheet or the folio first (`wing.pause.back`): Wing's pause menu opens only
   * over the desk itself, and a question of the game's own keeps the key.
   */
  back():boolean {
    if(active!==this||readingQuestion())return false;
    if(this.folio){this.folio.close();return true;}
    if(this.popup){this.closePopup();return true;}
    return false;
  }

  update(dt:number) {
    if(this.leaving)return;
    if(this.show) {this.show.update(dt);return;}
    if(!this.wing.pause.paused)this.branch.tick(dt,this.game.reducedMotion||this.wing.settings.values.calm);
    const k=this.game.keys;
    // A focused accessibility button receives its own native Enter/Space click.
    // Consuming that same key here could submit the line while selecting a slip.
    const nativeFocus=typeof document!=='undefined' && document.activeElement?.closest('button,[role="button"]');
    if(this.folio){this.folio.update();return;}
    if(this.popup) {
      if(k.pressed('g','pad:b'))this.closePopup();
      else if(k.pressed('r','pad:y') && this.readingHost)this.recite();
      return;
    }
    if(!this.ready)return;
    const hover=this.mouseOnDesk&&!this.game.pointer.down
      ?[...this.cards.values(),...this.seals.values()].find(p=>this.game.pointer.over(p.node)):undefined;
    if(hover!==this.hovering) {
      const old=this.hovering;this.hovering=hover;
      if(old)this.pose(old);
      if(hover)this.pose(hover);
      this.updateHero();
    }
    if(nativeFocus)return;
    if(k.pressed('enter','pad:y')) {this.play();return;}
    if(k.pressed('d','pad:x')) {this.discard();return;}
    if(k.pressed('g','pad:back')) {this.book();return;}
    if(k.pressed('h')) {this.hostPage();return;}
    const order=[...state.sealOrder.map(id=>this.seals.get(id)!),...state.hand.map(id=>this.cards.get(id)!)];
    let i=this.focus?order.indexOf(this.focus):-1;
    const left=k.pressed('left','arrowleft','pad:left'), right=k.pressed('right','arrowright','pad:right');
    const up=k.pressed('up','arrowup','pad:up'),down=k.pressed('down','arrowdown','pad:down');
    if(left||right||up||down) {
      if(i<0)i=state.sealOrder.length;
      else if(left||right)i+=(right?1:-1);
      else if(up)i-=i<state.sealOrder.length+4 ? state.sealOrder.length : 4;
      else i+=i<state.sealOrder.length?state.sealOrder.length:4;
      this.focus=order[Math.max(0,Math.min(order.length-1,i))];
      this.updateHero();
      this.focusMarker();
    }
    const p=this.focus??this.cards.get(state.hand[0]);
    if(!p)return;
    if(k.pressed('space','pad:a')) {
      if(p.kind==='card') this.select(p.id);else this.detail(p);
    }
    const before=k.pressed('[','bracketleft','pad:lb'),after=k.pressed(']','bracketright','pad:rb');
    if(before||after) {
      const list=p.kind==='card'?state.hand:state.sealOrder;
      const target=list.indexOf(p.id)+(before?-1:1);
      if(target>=0 && target<list.length)this.move(p.kind,p.id,target);
    }
  }
}

export function registerTable(wing:WingContext) {
  wing.scenes.register('table',{
    label:wing.text('desk_label'),
    async setup(game,w) {
      active=undefined;
      if(ensureDesk(game,w)) {
        // Decode the opening hand with the scene so its live actors can mount
        // immediately, even if the player exchanges a slip on the first frame.
        const scope=paperSceneScope(game);
        const arrival=game.sprite(undefined,game.ui);
        plate(game,arrival,225,396,406,128,teal,.98,hair);
        fitLine(game,arrival,localized(currentStage(),w),225,374,374,31,pale,'center',true);
        words(game,arrival,w.text('desk_seat_'+currentEncounter().seat)+'  ·  '+w.text('target')+' '+state.target,225,423,18,gold,'center');
        const urls=[currentStage().view,currentHost().slot,'table-desk','slip-border',
          ...state.hand.map(id=>cardOf(id).slotId),
          ...state.sealOrder.map(id=>data.seals.find(row=>row.id===id)!.slot)].map(id=>w.asset(id)).filter(Boolean);
        await Promise.allSettled(urls.map(url=>game.browser.loadTexture(url)));
        if(scope.signal.aborted)return;
        active=new Desk(game,w);
        w.pause.back(()=>active?.back()??false);
        game.remove(arrival);
      } else {
        viewArt(wing, currentStage().view, {x:225,y:400,width:450,height:800,role:'backdrop'});
        plate(game,game.ui,225,335,380,80,0x182b29,.94,hair);
        words(game,game.ui,w.text(state.outcome==='won'?'endWin':state.seatOutcome==='lost'?'endLoss':'accepted'),225,335,24,pale,'center',true);
        w.ui.button(w.text('resumeSeat'),{x:225,y:695,width:270,height:60,role:'primary'},()=>navigate(w,state.phase));
      }
    },
    update(seconds) {active?.update(seconds);}
  });
}
