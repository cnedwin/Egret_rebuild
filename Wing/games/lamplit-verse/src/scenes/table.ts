import { writingCrane } from './river-crane.ts';
import { deskArt, hostArt } from './art-slots.ts';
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
import { followStand, standNow } from './arrange.ts';
import { backdrop, type Backdrop } from './backdrop.ts';
import { behindWindows } from './depth.ts';
import { openFolio } from './folio.ts';
import { lamplit, onPaper, sumInks, tint } from './ink-words.ts';
import { lacquer } from './lacquer.ts';
import { lampLight, rim } from './lamp-light.ts';
import { Names } from './names.ts';
import { inkedLine, paperUi } from './paper-ui.ts';
import { createScoreShow, prepareScoreShow } from './score-show.ts';
import { fitLine } from './chapter-paper.ts';
import { paperSceneScope } from './desk-paper.ts';
import { readingQuestion } from './shell-layout.ts';
import { deskPlaces, type DeskPlaces, type Stand } from './stand.ts';
import { Windows } from './windows.ts';
import { cardDetail, cardName, cardOf, gold, hair, ink, localized, measure, muted, nightInk, outlined,
  pale, paper, paragraph, plate, seal, sealWidth, slip, squeeze, teal, words, type Point } from './desk-art.ts';

type Kind = 'card'|'seal';
type Piece = { kind: Kind, id: string, node: Sprite, point: Point, editId?:string, frozen?:boolean,
  veil?:Sprite, frame?:Sprite, motion?:{stop():void}, stopInput?:()=>void };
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
  private view: Backdrop;
  private windows: Windows;
  private names: Names;
  private places: DeskPlaces;
  /** Everything between two rules of the desk stands in a group of its own, so a taller screen moves a row as a whole. */
  private rows: Record<'bar'|'wood'|'seals'|'draft'|'rack'|'foot',Sprite>;
  private inkstone: Point = {x:431,y:352};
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
  private forecast: ReturnType<typeof inkedLine>;
  private wash: Sprite;
  private ember: Sprite;
  private strip?: Sprite;
  private heroTapped=false;
  branch: ReturnType<typeof writingCrane>;
  private branchFits = false;
  amount: PlayText;
  stock: PlayText;
  private hint?: ReturnType<PlayGame['hints']>;
  buttons: {play:WingUiButton,discard:WingUiButton};
  private guide: WingUiButton;
  meter: Sprite;
  brush: Sprite;
  focusMark: Sprite;
  focus?: Piece;
  hovering?: Piece;
  dragging?: Piece;
  private draftOwner?: Sprite;
  private sealTarget = -1;
  private comparison: Sprite;
  private trialScore: ReturnType<typeof inkedLine>;
  private difference: PlayText;
  ignoreTapUntil=0;
  mouseOnDesk = false;
  readingHost=false;
  folio?: ReturnType<typeof openFolio>;
  recitalNotes: Array<()=>void>=[];
  spoken?: SpeechSynthesisUtterance;
  show?: ReturnType<typeof createScoreShow>;
  leaving=false;
  /** The desk stays in sight behind a sheet, so every action asks here first. */
  get ready() { return !this.dragging && !this.draftOwner && this.wing.scenes.current==='table' && !isChangingScene() && !this.leaving && !this.show && !this.windows.open && !this.folio && !this.wing.pause.paused; }
  private get calm() { return this.game.reducedMotion || this.wing.settings.values.calm; }

  constructor(game:PlayGame, wing:WingContext) {
    this.game=game; this.wing=wing;
    const t=(id:string)=>wing.text(id);
    const stage=currentStage(), encounter=currentEncounter(), host=currentHost();
    this.places=deskPlaces(standNow());
    this.view=backdrop(game,wing,game.world,stage.view,12);
    if(!game.reducedMotion){
      const {picture}=this.view;
      picture.x=Math.sign(host.gesture?.reach??-1)*3;
      game.tween(picture).to({x:0,y:-2},1.5,'quadOut');
    }
    const layer=this.layer=game.sprite(undefined,game.ui);
    this.names=new Names(game);
    this.windows=new Windows(game,wing,paperUi(game,wing));
    const {ui}=this.windows;
    this.rows={bar:game.sprite(undefined,layer),wood:game.sprite(undefined,layer),seals:game.sprite(undefined,layer),
      draft:game.sprite(undefined,layer),rack:game.sprite(undefined,layer),foot:game.sprite(undefined,layer)};
    const {bar,wood,seals,draft,rack,foot}=this.rows;
    const placeName=localized(stage,wing);
    fitLine(game,bar,placeName,17,25,wing.language==='zh'?225:190,wing.language==='zh'?25:20,pale,'left',true);
    fitLine(game,bar,wing.text('desk_seat_round',{n:data.stages.indexOf(stage)+1,s:t('desk_seat_'+encounter.seat)}),
      380,25,wing.language==='zh'?150:160,16,muted,'right');
    words(game,bar,t('desk_score'),18,70,16,muted);
    this.score=words(game,bar,'0',71,65,35,gold,'left',true);
    words(game,bar,wing.text('target')+' '+state.target,146,70,18,pale);
    const purse=words(game,bar,t('desk_purse'),294,76,15,muted);
    this.fee=words(game,bar,String(state.feeBalance),419,76,23,gold,'right',true);
    game.rect(225,99,420,5,0x0a1514,bar);
    this.meter=game.rect(15,99,420,5,gold,bar);
    this.meter.anchorOffsetX=-210;
    this.brush=game.sprite(undefined,bar);
    this.brush.touchEnabled=false;
    // The whole sample and portrait form one named control on touch and in Wing's reader tree.
    this.hero=game.sprite(undefined,layer);
    this.wash=game.sprite(undefined,this.hero);
    this.hostMount=game.sprite(undefined,this.hero);
    this.host=hostArt(wing, host.slot, {x:0,y:0,width:121,height:108,layer:this.hostMount,
      label:localized(host,wing),role:'host',fallbackDraw:()=>{}});
    this.hostGesture(false);
    // The river painting is kept open until the per-slip score performance occupies this space.
    // The form's name sits clear of the host's caption strip above it.
    this.pattern=outlined(game,this.hero,'',24,this.places.form.y,this.places.form.size);
    // A hand that would file the verse lights its total.
    this.ember=lampLight(game,this.hero,0xffa63e,this.places.sum.size*2.1,.8);
    this.ember.visible=false;
    this.forecast=inkedLine(ui,this.hero,[''],24,this.places.sum.y,
      {size:this.places.sum.size,width:404,color:pale,brush:true,stroke:rim(this.places.sum.size),strokeColor:nightInk});
    this.branch=writingCrane(game,this.hero,446,this.places.crane.y,-this.places.crane.size);
    // Borrow the forecast rows above the finger, clear of both the edict and the seal rack.
    this.comparison=game.sprite(undefined,this.hero);
    this.trialScore=inkedLine(ui,this.comparison,[''],-200,0,{size:22,width:262,color:pale,align:'center',brush:true});
    this.difference=words(game,this.comparison,'',139,0,26,gold,'center',true);
    this.comparison.visible=false;
    // The host leans forward on entry over the purse; the purse stays readable above the portrait.
    const wallet=game.sprite(undefined,layer);
    wallet.touchEnabled=false;
    wallet.addChild(purse); wallet.addChild(this.fee);
    deskArt(game,wing,{x:225,y:527,width:450,height:548,layer:wood,role:'furniture',
      fallbackDraw:g=>g.beginFill(0x172521,.57).drawRect(-225,-274,450,548).endFill()});
    plate(game,seals,225,265,430,24,0x101e1f,.92,undefined,3);
    words(game,seals,t('mkt_case'),18,266,17,gold,'left',true);
    fitLine(game,seals,t('desk_seal_help'),427,266,300,15,muted,'right');
    this.guide=wing.ui.button(t('desk_guide'),{x:383,y:303,width:83,height:54,role:'secondary',size:17,layer:seals},()=>this.book());
    lacquer(this.guide.sprite,83,false,54);
    game.rect(225,340,415,1,hair,seals);
    words(game,draft,t('desk_draft'),18,356,18,pale,'left',true);
    this.amount=words(game,draft,'',429,356,16,muted,'right');
    for (let i=0;i<data.playSlots.length;i++) {
      const p=data.playSlots[i];
      plate(game,draft,p.x,p.y,72,66,0x222e28,.84,hair,5);
      const mark=game.sprite(g=>g.lineStyle(1,hair,.55).moveTo(-6,0).lineTo(6,0)
        .moveTo(0,-6).lineTo(0,6),draft);
      mark.x=p.x; mark.y=p.y;
      wing.tag(mark,{id:p.id,label:String(p.order),role:'poem-position'});
    }
    game.rect(225,455,415,1,hair,rack);
    words(game,rack,t('desk_rack'),18,466,18,pale,'left',true);
    this.stock=words(game,rack,'',429,466,16,muted,'right');
    this.focusMark=plate(game,layer,0,0,80,4,gold,1,undefined,2);
    this.focusMark.visible=false;
    this.buttons={
      discard:wing.ui.button(wing.text('desk_discard',{n:state.discardsLeft}),{x:99,y:708,width:154,height:58,role:'secondary',size:20,layer:foot},()=>this.discard()),
      play:wing.ui.button(wing.text('desk_play',{n:state.playsLeft}),{x:311,y:708,width:228,height:68,role:'primary',size:24,layer:foot},()=>this.play())
    };
    lacquer(this.buttons.discard.sprite,154,false,58);
    lacquer(this.buttons.play.sprite,228,true,68);
    this.witness=plate(game,foot,225,732,415,66,teal,.96,hair,5);
    fitLine(game,this.witness,localized(host,wing),-112,-15,282,17,gold,'left',true);
    paragraph(game,this.witness,this.quote(),-112,6,302,15,pale,wing.language,17);
    this.witness.visible=false;
    if(encounter.hasEdict){
      const caption=plate(game,foot,225,780,424,25,teal,.96,undefined,3);
      const quote='“'+this.quote()+'”';
      squeeze(words(game,caption,quote,0,0,16,pale,'center'),quote,407,16);
    }
    behindWindows({layers:[this.view.root,layer],close:()=>this.windows.back()});
    this.windows.onCover=covered=>{
      this.names.hush(covered);
      this.guide.sprite.visible=this.buttons.play.sprite.visible=this.buttons.discard.sprite.visible=!covered;
      this.selectionHint(!covered);
      this.focusMarker();
      if(!covered) this.readingHost=false;
    };
    followStand(stand=>this.stand(stand));
    this.recite();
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
    void prepareScoreShow(game,wing,bar,this.score,()=>this.visibleScore,()=>closed)
      .then(digits=>{if(closed) digits?.dispose(); else this.seatDigits=digits;})
      .catch(()=>{/* Keep the text fallback if the glyph page was unavailable. */});
  }

  /** Puts every row where this window has room for it: once as the desk is laid out, and again when the window changes. */
  private stand(stand:Stand) {
    const {game,layer,rows}=this, was=this.places, at=this.places=deskPlaces(stand);
    this.view.place(stand);
    layer.y=stand.top;
    const above=stand.top-stand.screen.y;
    rows.bar.graphics.clear().beginFill(0x101e1f,.92).drawRect(0,-above,450,102+above).endFill();
    rows.seals.y=at.seals; rows.draft.y=at.draft; rows.rack.y=at.rack; rows.foot.y=at.buttons;
    // The desk is as wide as the page and reaches the lower edge of the screen. Its inkstone stays in the right corner.
    const size=(at.desk.bottom-at.desk.top)/548, {wood}=rows;
    wood.scaleX=wood.scaleY=size;
    wood.x=450-450*size; wood.y=at.desk.top-253*size;
    wood.clipRect={x:450-450/size,y:240,width:450/size,height:575};
    this.inkstone={x:450-19*size,y:at.desk.top+99*size};
    const {top,bottom}=at.band;
    this.wash.graphics.clear().beginLinearGradientFill(0,top-22,0,bottom,[
      {offset:0,color:0x132524,alpha:0},{offset:.34,color:0x132524,alpha:.8},{offset:1,color:0x0f1e1d,alpha:.96}
    ]).drawRect(0,top-22,450,bottom-top+22).endFill();
    this.pattern.y=at.form.y;
    this.forecast.label.place({y:at.sum.y-at.sum.size});
    const {root}=this.branch;
    root.y=at.crane.y; root.scaleX=-at.crane.size; root.scaleY=at.crane.size;
    const high=(46+38*at.open)/2;
    this.comparison.x=225; this.comparison.y=(top+bottom)/2;
    this.comparison.graphics.clear().lineStyle(1,hair).beginFill(0x122725,.98).drawRoundRect(-212,-high,424,2*high,6).endFill()
      .moveTo(69,8-high).lineTo(69,high-8)
      .lineStyle(2,gold).moveTo(-205,15-high).lineTo(-205,6-high).lineTo(-193,6-high)
      .moveTo(205,high-15).lineTo(205,high-6).lineTo(193,high-6);
    if(!this.show && at.open!==was.open) this.hostGesture(false,true);
    if(!this.strip || at.open!==was.open) {
      this.hostStrip();
      // The slips are cut to the height of their row.
      for(const p of this.cards.values()) {p.stopInput?.(); p.motion?.stop(); game.remove(p.node);}
      this.cards.clear();
      this.focus=this.hovering=undefined;
    }
    if(this.seals.size && !this.show) this.refresh();
  }
  private handAt=(i:number):Point=>({x:65+(i%4)*107,y:this.places.slip.y+Math.floor(i/4)*this.places.slip.pitch});
  private draftAt=(i:number):Point=>({x:data.playSlots[i].x,y:data.playSlots[i].y+this.places.draft});
  private sealAt=(i:number,count:number):Point=>({x:count<=2?98+i*141:17+(i+.5)*316/count,y:303+this.places.seals});

  /** The editable slot plays one action per reading. Its enclosing mount carries
   * the host's distinct lean, leaving a replacement animated rig in charge of its bones. */
  hostGesture(recital:boolean, still=false) {
    const mount=this.hostMount;
    this.hostMotion?.stop();
    if(!still) this.wing.act(this.host,recital?'cheer':'attack');
    const at=this.places.host;
    const x=recital?-158:at.x,y=recital?0:at.y;
    mount.x=x;mount.y=y;mount.rotation=0;
    mount.scaleX=mount.scaleY=recital ? .7 : at.size;
    if(this.game.reducedMotion || still)return;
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
      const p=this.draftAt(index);
      const node=slip(this.game,this.wing,this.layer,id,true,state.cardEdits[id]);
      node.x=p.x; node.y=p.y;
      const calm=()=>this.calm;
      let slide:{stop():void}|undefined;
      if(!calm()){
        node.y-=4;node.alpha=.74;
        slide=this.game.tween(node).to({y:p.y,alpha:1},.13,'quadOut');
      }
      this.names.give(node,{x:-36.5,y:-33,width:73,height:66},cardName(this.wing,id,state.cardEdits[id]),
        ()=>{if(performance.now()>=this.ignoreTapUntil)this.select(id);});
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
          p.x,p.y+39,17,raw===actual?lamplit.base:lamplit.multiplier,'center',true));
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
      const at=kind==='card'?this.handAt(index):this.sealAt(index,ids.length);
      let p=map.get(id);
      if (!p) {
        const editId=kind==='card'?state.cardEdits[id]:undefined;
        const node=kind==='card'?slip(this.game,this.wing,this.layer,id,false,editId,this.places.slip.height):seal(this.game,this.wing,this.layer,id,ids.length);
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
      this.frame(p,selected);
      this.pose(p);
    });
    if(focusedId)this.focus=map.get(focusedId);
  }

  /** The gilt frame of a chosen slip. A slip is a plain rectangle, so its edge is drawn once and needs no effect. */
  private frame(p:Piece, chosen:boolean) {
    if(chosen && !p.frame) {
      const {slip}=this.places;
      p.frame=this.game.sprite(g=>g.beginFill(gold).drawRoundRect(-50,-slip.height/2-3,100,slip.height+9,9).endFill());
      p.node.addChildAt(p.frame,0);
    }
    if(p.frame) p.frame.visible=chosen;
  }

  pose(p:Piece,at=p.point) {
    if(this.dragging===p) return;
    p.motion?.stop();
    if(this.calm || this.wing.autoplay){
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
    squeeze(this.stock,this.stock.text,310,16);
  }

  // Keep the earned gold line in place while the player moves the seals.
  // The proposed span follows the trial receipt and vanishes as scoring starts.
  private traceLine(proposal:Bill|null) {
    const p=this.brush.graphics.clear();
    const line=forecastInk(state.score,state.target,state.playsLeft?proposal?.total??0:0);
    if (!line) return;
    const x=15+420*line.from,end=15+420*line.to;
    const color=line.qualifies?0xffce74:0x91d9ca;
    p.beginFill(color,.55).drawRect(x,96.5,end-x,5).endFill();
    p.beginFill(color,.96).drawRect(x,100,end-x,1.5).endFill();
    if (line.qualifies) {
      // Vermilion chop at the end of the rule, away from the host portrait.
      p.beginFill(0xa13a26).drawRoundRect(419,84,16,16,3).endFill();
      p.lineStyle(1,0xffde9f).drawRoundRect(420,85,14,14,2);
      p.lineStyle(2,0xffefca).moveTo(423,92).lineTo(426,95).lineTo(432,89);
    } else {
      p.lineStyle(2,color).moveTo(end,93).lineTo(end,102);
    }
  }

  updateHero() {
    this.describePiece(this.hovering??this.focus);
    const proposed=preview(), {wing,places}=this, notes:string[]=[];
    this.traceLine(proposed);
    let said:string, sum=false;
    if(proposed) {
      const form=data.patterns.find(p=>p.id===proposed.patternId)!;
      this.pattern.text=localized(form,wing);
      said=wing.text('desk_preview',{b:proposed.base,m:proposed.multiplier,n:proposed.total});
      sum=true;
      const normal=patternStats(form,state.bookLevels[form.id]??0).multiplier;
      if(normal!==proposed.initialMultiplier)notes.push(text(wing,'desk_edict_multiplier',{a:normal,b:proposed.initialMultiplier}));
      const cap=proposed.preSealBaseCap;
      if(cap && cap.beforeBase>cap.base)notes.push(text(wing,'desk_cap',{a:cap.beforeBase,b:cap.base}));
    } else if(state.selected.length>currentPlayLimit()) {
      this.pattern.text=text(wing,'desk_discard_line');
      said=text(wing,'desk_discard_only',{n:currentPlayLimit()});
    } else {
      const firstPrompt=state.encounterIndex===0 && state.score===0 && !wing.save.get('learnedOpening',false) &&
        data.runRules[0].openingCards.every(id=>state.hand.includes(id));
      this.pattern.text=firstPrompt ? wing.text('desk_first', {words: data.runRules[0].openingCards.map(id=>localized(cardOf(id),wing)).join(wing.language==='zh'?'、':', ')}) : wing.text('desk_free');
      said=currentPlayLimit()<data.runRules[0].maxSelected
        ?text(wing,'desk_discard_only',{n:currentPlayLimit()}):wing.text('desk_empty');
    }
    // The numbers have the size of the row; the words around them are a caption.
    const big=places.sum.size, small=Math.max(17,Math.round(big*.44));
    const runs=sum ? sumInks(said,lamplit,big) : [{text:said,color:gold}];
    for(const note of notes) runs.push({text:'   '+note,color:lamplit.multiplier});
    this.forecast.write(runs,small);
    const spoken=runs.map(run=>typeof run==='string' ? [run,small] as const : [run.text,run.size??small] as const);
    const width=spoken.reduce((total,[words,size])=>total+measure(words,size,true),0);
    // A hand that is enough for this seat lights the total it would write.
    const files=!!proposed && !!forecastInk(state.score,state.target,state.playsLeft?proposed.total:0)?.qualifies;
    this.ember.visible=files && !this.calm;
    if(files && proposed) {
      const shrink=Math.min(1,404/Math.max(1,width)), points=measure(String(proposed.total),big,true);
      const before=spoken.slice(0,spoken.findIndex(([words])=>words===String(proposed.total) && words!==spoken[1][0]));
      const start=(before.length ? before : spoken.slice(0,-1)).reduce((total,[words,size])=>total+measure(words,size,true),0);
      this.ember.x=24+(start+points/2)*shrink; this.ember.y=places.sum.y;
      this.ember.scaleX=Math.max(1,points*shrink/big/1.6);
    }
    // Measured before the field is laid out: the name shrinks toward 18 and then narrows to its row.
    const name=this.pattern.text, full=places.form.size, room=places.open>.4 ? 300 : 400;
    const natural=measure(name,full,true);
    const size=Math.min(full,Math.max(18,Math.floor(full*room/Math.max(1,natural))));
    this.pattern.size=size;
    squeeze(this.pattern,name,room,size,true);
    // Beside a taller band the crane stands over the end of the sum, so only the name has to leave it room.
    this.branchFits=(places.open>.4 ? natural : Math.max(natural,width))<250;
    this.branch.root.visible=this.branchFits && !this.comparison.visible;
  }

  fail(key:string) { sfx(this.game,'no'); this.wing.ui.toast(this.wing.text(key)); return false; }

  private impression(index:number) {
    if(index<0 || this.game.reducedMotion) return;
    const anchor=this.draftAt(index);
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
    return this.ready && this.shift(kind,id,index);
  }
  private shift(kind:Kind,id:string,index:number) {
    if(!(kind==='card'?moveCard(id,index):moveSeal(id,index))) return false;
    sfx(this.game,'place'); this.refresh(); checkpoint(this.wing); return true;
  }
  placeDraft(id:string,x:number,y:number) {
    const slot=data.playSlots.findIndex((_,i)=>{const p=this.draftAt(i); return Math.abs(x-p.x)<=39 && Math.abs(y-p.y)<=36;});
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
    for(const piece of this.cards.values()) { this.frame(piece,false); this.pose(piece); }
    this.buttons.play.disable(); this.buttons.discard.disable();
    sfx(this.game,'submit');
    this.show=createScoreShow(this.game,this.wing,{bill,priorScore:prior,target:state.target,
      stand:standNow(),inkstone:this.inkstone,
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
        const {x,y,size}=this.places.host;
        Object.assign(this.hostMount,{x,y,rotation:0,scaleX:size,scaleY:size});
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
    this.focusMark.visible=!!p && !this.windows.open && !this.show;
    if(p) {
      this.focusMark.x=p.point.x;this.focusMark.y=p.point.y+(p.kind==='card'?this.places.slip.height/2+4:30);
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
    this.focusMark.x=index<0?p.point.x:this.sealAt(index,order.length).x;
    this.comparison.visible=!!trial?.bill;
    this.traceLine(trial?.bill??preview());
    this.pattern.visible=this.forecast.label.visible=!this.comparison.visible;
    if(this.comparison.visible) this.ember.visible=false;
    this.branch.root.visible=this.branchFits && !this.comparison.visible;
    if(!trial?.bill || trial.delta===null) {if(index<0) this.updateHero(); return;}
    const {bill,delta}=trial;
    const {open}=this.places, large=Math.round(24+12*open);
    this.trialScore.write(sumInks(this.wing.text('desk_preview',{b:bill.base,m:bill.multiplier,n:bill.total}),lamplit,large),17);
    this.difference.text=delta>0?'+'+delta:delta<0?'−'+(-delta):'±0';
    this.difference.size=Math.round(28+16*open);
    this.difference.color=delta>0?0x98edc2:delta<0?0xff9979:gold;
    squeeze(this.difference,this.difference.text,126,this.difference.size,true);
  }

  input(p:Piece) {
    const {game,wing}=this;
    const name=p.kind==='card'?cardName(wing,p.id,p.editId):localized(data.seals.find(s=>s.id===p.id)!,wing)
      +(p.frozen?' · '+text(wing,'desk_frozen'):'');
    const wide=p.kind==='card'?94:sealWidth(state.sealOrder.length), high=p.kind==='card'?this.places.slip.height:56;
    this.names.give(p.node,{x:-wide/2,y:-high/2,width:wide,height:high},name,()=>{
      if(!this.ready || performance.now()<this.ignoreTapUntil) return;
      this.focus=p;
      if(p.kind==='card') this.select(p.id); else this.detail(p);
    });
    const stopGesture=game.gestures(p.node,{
      hold:()=>{if(this.ready)this.detail(p);},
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

  /** One slip or one seal on a sheet of its own: what it does, and the two ways it can be moved. */
  detail(p:Piece) {
    if(!this.ready)return;
    this.focus=p; this.hovering=undefined;this.pose(p);
    sfx(this.game,'lift');
    const {game,wing,windows}=this, {body}=windows.show(410,352);
    const row=p.kind==='card'?cardOf(p.id):data.seals.find(s=>s.id===p.id)!;
    if(p.kind==='card') {
      const print=slip(game,wing,body,p.id,false,p.editId);
      print.x=80;print.y=88;print.scaleX=print.scaleY=1.16;print.rotation=-2;
    } else windows.ui.picture({in:body,x:22,y:26,width:116,height:116,picture:data.seals.find(s=>s.id===p.id)!.slot});
    fitLine(game,body,localized(row,wing),154,46,232,29,ink,'left',true);
    const desc=p.kind==='card'?cardDetail(wing,p.id,p.editId):this.description(p.id);
    windows.ui.label({in:body,x:154,y:72,width:232,size:18,color:ink,lineSpacing:4,wordWrap:true,maxLines:6,
      text:[...p.frozen?[{text:this.edictCaption()+' ',color:0xa3381f}]:[],...tint(desc,onPaper)]});
    const order=p.kind==='card'?state.hand:state.sealOrder;
    const i=order.indexOf(p.id);
    for(const [index,delta] of [-1,1].entries()) {
      const possible=i+delta>=0 && i+delta<order.length;
      windows.button(body,wing.text(delta<0?'desk_moveleft':'desk_moveright'),205+(index-.5)*188,240,174,
        ()=>{windows.close();this.shift(p.kind,p.id,i+delta);},{enabled:possible});
    }
    windows.button(body,wing.text('desk_close'),205,307,270,()=>windows.close(),{main:true});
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
  /** The host's sample at the head of the desk: the slips of the line, what it scored, and what the host asks. */
  hostStrip() {
    const {game,wing,places}=this, sample=state.hostSample!, {open}=places;
    if(this.strip) game.remove(this.strip);
    const root=this.strip=game.sprite(undefined,this.hero);
    this.hero.setChildIndex(root,this.hero.getChildIndex(this.hostMount)+1);
    const {y,width,height}=places.strip, right=width/2-14, left=12+width/2;
    const strip=plate(game,root,left,y,width,height,0x122725,.88,hair);
    const name=localized(currentHost(),wing), top=-height/2+13+3*open;
    fitLine(game,strip,name,13-width/2,top,right,17+3*open,pale,'left',true);
    words(game,strip,wing.text('desk_host_score',{n:sample.bill.total}),right,top,15+2*open,gold,'right');
    // A tile is 33 wide for a Chinese word. English words share the room left of the label at the right, at 13
    // units down to 11 and then narrowed, so a long word is not squeezed into a Chinese tile.
    const host=currentHost(), edict=currentEncounter().hasEdict, zh=wing.language==='zh';
    const label=edict?(zh?host.edictZh:host.edictEn):wing.text('desk_host_recount');
    const labelSize=(zh?15:13)+Math.round(2*open), tile=33+9*open;
    const names=sample.bill.cardIds.map(id=>localized(cardOf(id),wing));
    const start=9.5-width/2, room=right-measure(label,labelSize)-8-start;
    const natural=names.map(word=>zh?tile:Math.max(tile,measure(word,13+3*open,true)+8));
    const scale=Math.min(1,(room-5*(names.length-1))/natural.reduce((a,b)=>a+b,0));
    const lettering=zh?20+6*open:Math.max(11,Math.round((13+3*open)*scale));
    const rest=top+36+7*open;
    let from=start;
    sample.bill.cardIds.forEach((id,i)=>{
      const wide=zh?tile*scale:Math.max(26,natural[i]*scale);
      const node=plate(game,strip,from+wide/2,rest,wide,30+9*open,paper,1,hair,2);
      from+=wide+5;
      fitLine(game,node,names[i],0,0,wide-4,lettering,ink,'center',true);
      if(!game.reducedMotion) {
        node.y=rest-10;node.alpha=.15;
        game.tween(node).wait(i*.12).to({alpha:1,y:rest},.17,'quadOut');
      }
    });
    words(game,strip,label,right,rest,labelSize,gold,'right');
    const caption=plate(game,root,225,places.caption.y,424,places.caption.height,edict?0x54362a:teal,.97,edict?hair:undefined,3);
    const said=edict?this.edictCaption():this.quote(), size=15+Math.round(2*open);
    squeeze(words(game,caption,said,-200,0,size,edict?gold:pale),said,400,size);
    const area={x:12,y:102,width:425,height:places.caption.y+places.caption.height/2-104};
    this.hero.hitArea=area;
    if(!this.heroTapped) {
      this.heroTapped=true;
      this.hero.touchChildren=false;
      game.onTap(this.hero,()=>this.hostPage());
    }
    this.names.call(root,area,wing.text('desk_read_host',{who:name}),()=>this.hostPage());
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
    const {game,wing}=this, {ui}=this.windows;
    const add=bill.steps.filter(s=>s.kind==='card').map(s=>s.base-s.beforeBase);
    const whole=bill.initialBase+add.reduce((a,b)=>a+b,0);
    words(game,pane,wing.text('desk_word_sum'),-181,y,16,0x6f573a);
    inkedLine(ui,pane,[bill.initialBase+add.map(n=>' + '+n).join('')+' = ',{text:String(whole),color:onPaper.base,size:27}],
      -181,y+28,{size:21,width:362,color:ink,brush:true});
    const cap=bill.preSealBaseCap;
    if(cap && cap.beforeBase>cap.base)
      fitLine(game,pane,text(wing,'desk_cap',{a:cap.beforeBase,b:cap.base}),-181,y+52,360,16,0x853b31);
    inkedLine(ui,pane,sumInks(wing.text('desk_form_product',{b:bill.base,m:bill.multiplier,n:bill.total}),onPaper,30),
      -181,y+76,{size:20,width:362,color:ink,brush:true});
  }
  book() {
    if(!this.ready)return;
    sfx(this.game,'read');
    this.folio=openFolio(this.windows,()=>{this.folio=undefined;},state.hand.filter(id=>state.selected.includes(id)));
  }
  hostPage() {
    if(!this.ready)return;
    const {game,wing,windows}=this, sample=state.hostSample!, host=currentHost(), bill=sample.bill;
    // The rule of the last seat stands under the count, on a longer sheet.
    const height=currentEncounter().hasEdict ? 724 : 624, {body}=windows.show(424,height);
    const pane=game.sprite(undefined,body);
    pane.x=212;pane.y=358;
    this.readingHost=true;
    sfx(game,'read');
    windows.ui.picture({in:pane,x:92,y:-346,width:104,height:93,picture:host.slot});
    fitLine(game,pane,wing.text('desk_read_host',{who:localized(host,wing)}),-181,-315,266,27,ink,'left',true);
    paragraph(game,pane,'“'+this.quote()+'”',-181,-275,262,17,ink,wing.language);
    words(game,pane,wing.text('desk_clue',{c:cardName(wing,sample.clueId)}),-181,-211,18,0x853b31);
    this.exampleRack(pane,bill.cardIds,-153,sample.cardEdits);
    bill.steps.filter(s=>s.kind==='card').forEach((step,i)=>{
      const id=step.cardId!, craft=data.edits.find(e=>e.id===sample.cardEdits[id]);
      const raw=craftContribution(cardOf(id),craft).points, actual=step.base-step.beforeBase;
      const x=(i-(bill.cardIds.length-1)/2)*76;
      words(game,pane,actual===raw?'+'+actual:raw+' → '+actual,x,-87,18,actual===raw?onPaper.base:0x853b31,'center',true);
    });
    const form=data.patterns.find(row=>row.id===bill.patternId)!;
    const normal=patternStats(form,sample.bookLevels[form.id]??0).multiplier;
    inkedLine(windows.ui,pane,[localized(form,wing)+'   ',{text:String(bill.initialBase),color:onPaper.base},{text:' × ',color:onPaper.sign},
      {text:normal===bill.initialMultiplier?String(bill.initialMultiplier):'('+normal+' → '+bill.initialMultiplier+')',color:onPaper.multiplier}],
      -181,-51,{size:22,width:362,color:ink,brush:true});
    this.billArithmetic(pane,bill,-16);
    const chain=bill.steps.filter(s=>s.kind==='seal').map(s=>{
      const item=data.seals.find(r=>r.id===s.sealId)!;
      if(s.frozen)return localized(item,wing)+' · '+text(wing,'desk_frozen');
      if(s.triggered===false)return localized(item,wing)+' —';
      return localized(item,wing)+' '+(s.beforeBase!==s.base?s.beforeBase+' → '+s.base:'×'+s.beforeMultiplier+' → ×'+s.multiplier);
    }).join('   ·   ');
    if(chain)paragraph(game,pane,chain,-181,94,360,15,ink,wing.language,17);
    if(currentEncounter().hasEdict) {
      words(game,pane,wing.language==='zh'?host.edictZh:host.edictEn,-181,166,21,0x853b31,'left',true);
      windows.ui.label({in:pane,x:-181,y:186,width:362,size:17,color:ink,lineSpacing:3,wordWrap:true,text:tint(this.edictCaption(),onPaper)});
    }
    windows.button(body,wing.text('desk_listen'),91,height-56,136,()=>this.recite());
    windows.button(body,wing.text('desk_close'),284,height-56,234,()=>windows.close(),{main:true});
  }

  /**
   * Escape and a pad's Start close the open sheet or the folio first (`wing.pause.back`): Wing's pause menu opens only
   * over the desk itself, and a question of the game's own keeps the key.
   */
  back():boolean {
    if(active!==this||readingQuestion())return false;
    return this.windows.back();
  }

  update(dt:number) {
    if(this.leaving)return;
    if(this.show) {this.show.update(dt);return;}
    if(!this.wing.pause.paused && !this.windows.open)this.branch.tick(dt,this.calm);
    const k=this.game.keys;
    // A focused accessibility button receives its own native Enter/Space click.
    // Consuming that same key here could submit the line while selecting a slip.
    const nativeFocus=typeof document!=='undefined' && document.activeElement?.closest('button,[role="button"]');
    if(this.folio){this.folio.update();return;}
    if(this.windows.keys(()=>{
      if(k.pressed('g')) {this.windows.close();return true;}
      if(this.readingHost && k.pressed('r','pad:y')) {this.recite();return true;}
      return false;
    }))return;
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
    if(k.pressed('g','pad:select')) {this.book();return;}
    if(k.pressed('h')) {this.hostPage();return;}
    const order=[...state.sealOrder.map(id=>this.seals.get(id)!),...state.hand.map(id=>this.cards.get(id)!)];
    let i=this.focus?order.indexOf(this.focus):-1;
    const left=k.pressed('left','pad:left'), right=k.pressed('right','pad:right');
    const up=k.pressed('up','pad:up'),down=k.pressed('down','pad:down');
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
    const before=k.pressed('BracketLeft','pad:l1'),after=k.pressed('BracketRight','pad:r1');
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
        const view=backdrop(game,w,game.world,currentStage().view);
        followStand(stand=>view.place(stand));
        plate(game,game.ui,225,335,380,80,0x182b29,.94,hair);
        words(game,game.ui,w.text(state.outcome==='won'?'endWin':state.seatOutcome==='lost'?'endLoss':'accepted'),225,335,24,pale,'center',true);
        w.ui.button(w.text('resumeSeat'),{x:225,y:695,width:270,height:60,role:'primary'},()=>navigate(w,state.phase));
      }
    },
    update(seconds) {active?.update(seconds);}
  });
}
