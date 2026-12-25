import type { PlayGame, SkinUi, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { actorAt, cardOf, elementRules, rewardAt, stageAt, stageCount, type Card } from '../data.ts';
import { chooseReward } from '../policy.ts';
import { claimReward, currentScene, restore, startRun, snapshot } from '../rules.ts';
import { state, type Fighter, type GameState } from '../state.ts';
import { cue, speak } from '../sound.ts';
import { setupArena, updateArena } from './battle.ts';
import { Gallery, brass, paper, ink } from './board-view.ts';
import { bridgeLight } from './bridge-light.ts';
import { lanternTheme, lettering } from './interface.ts';
import { elementName } from './card-readout.ts';
import { followStand } from './arrange.ts';
import { deckBook } from './deck-book.ts';
import { behindWindows, sceneEffect } from './depth.ts';
import { deckButton, lanternUi, legacyRow, nameOf } from './lantern-ui.ts';
import { lightOf, rim, sayAmount } from './lights.ts';
import { Shelf } from './shelf.ts';
import type { Stand } from './stand.ts';
import { surround } from './surround.ts';
import { amountColor, tint } from './tinted-words.ts';
import { H, W, journeySlot, savedJourney } from '../stage.ts';
import { fine } from './pen.ts';

let step: ((dt: number) => void) | undefined;
let autoReward: (() => boolean) | undefined;
let announcedRun = -1;
let titlePreview: {player:Fighter; saved:GameState} | undefined;

export function displayedBook():GameState {
  return titlePreview?.player===state.player ? titlePreview.saved : state;
}

function seed(game: PlayGame): number {
  return Math.floor(game.random.next() * 4294967296);
}
function resume(game: PlayGame, wing: WingContext): void {
  if (!restore(savedJourney(wing))) return;
  cue(game, 'select');
  void wing.scenes.goto(currentScene());
}
function startAgain(game: PlayGame, wing: WingContext): void {
  startRun(seed(game));
  wing.progress.save(journeySlot(wing), snapshot());
  cue(game, 'card');
  void wing.scenes.goto('battle');
}
export function takeRewardExit(): boolean {
  return autoReward?.() ?? false;
}

/**
 * A picture of the bridge over what there is to choose or to read. The page is one layer, so that a window over it can
 * put all of it out of focus. `arrange` places it: the picture takes half of what a tall phone has to spare.
 */
class LanternPage {
  readonly art: Gallery;
  readonly root: Sprite;
  readonly skin: SkinUi;
  readonly step: (dt:number) => void;
  /** Where the picture ends and the page begins, for the present window. */
  seam = 262;
  constructor(readonly game:PlayGame, readonly wing:WingContext, backdrop:string, lit:boolean, readonly book:GameState,
    beside=backdrop) {
    this.root = game.sprite();
    this.art = new Gallery(game,wing);
    this.skin = lanternUi(game,wing);
    const base=game.rect(225,400,450,800,ink,this.root);
    const sides=surround(game,this.art,beside,this.root);
    const view=bridgeLight(game,this.art,lit,backdrop,this.root);
    this.step = view.step;
    const veil=game.sprite(undefined,this.root), band=game.sprite(undefined,this.root);
    this.text(this.name(stageAt(book.stageIndex)),20,-19,22,{bold:true,outlined:true,layer:band,maxWidth:200});
    this.text(wing.text('clears',{n:book.gatesCleared,total:stageCount()}),430,-19,16,
      {color:brass,align:'right',bold:true,outlined:true,layer:band});
    this.frame=stand=>{
      const {x,y,width,height}=stand.screen;
      Object.assign(base,{x:x+width/2,y:y+height/2,width:width+4,height:height+4});
      this.seam=stand.top+262+Math.max(0,stand.foot-stand.top-H)*.5;
      sides(stand);
      view.place(y,this.seam);
      band.y=this.seam;
      veil.graphics.clear()
        .beginLinearGradientFill(0,this.seam-74,0,this.seam,[{offset:0,color:ink,alpha:0},{offset:1,color:ink,alpha:.94}])
        .drawRect(0,this.seam-74,W,74).endFill()
        .beginLinearGradientFill(0,this.seam,0,y+height,[{offset:0,color:0x0d3440,alpha:1},{offset:1,color:0x03121a,alpha:1}])
        .drawRect(0,this.seam,W,y+height-this.seam).endFill()
        .lineStyle(1.6,brass,.8).moveTo(0,this.seam).lineTo(W,this.seam);
    };
  }
  private readonly frame: (stand:Stand) => void;
  /** Places the frame first, then what the page holds, now and whenever the window changes. */
  follow(place:(stand:Stand) => void, close?:() => boolean) {
    behindWindows({layers:[this.root],close});
    followStand(stand=>{this.frame(stand); place(stand);});
  }
  name(row:{zh:string; en:string}) { return nameOf(row,this.wing); }
  text(value:string,x:number,y:number,size:number,
    {color=paper,align='left',bold=false,layer=this.root,maxWidth=450,outlined=false}:Style={}) {
    const real=Math.max(size,lanternTheme.font.caption);
    const node=this.game.text(value,{x,y,size:real,color,bold,align,layer,baseline:'middle',
      ...lettering(value,this.wing.language),...(outlined ? {stroke:rim(real),strokeColor:0x02121b} : {})});
    const fit=()=>{if(!node.isDisposed && node.width>maxWidth) node.scaleX=maxWidth/node.width;};
    fit();
    void node.ready.then(fit,()=>{});
    return node;
  }
}
interface Style { color?:number; align?:'left'|'center'|'right'; bold?:boolean; layer?:Sprite; maxWidth?:number; outlined?:boolean }

function rewardPage(p:LanternPage) {
  const {game,wing,skin:ui,root}=p;
  const offers=state.rewardOptions.map(id=>cardOf(id)).filter((c):c is Card=>!!c);
  const healRoom=Math.min(rewardAt(state.stageIndex)?.heal??0,state.player.maxHp-state.player.hp);
  let index=-1, closed=false, onDeck=false;
  const head=game.sprite(undefined,root);
  p.text(wing.text('choose'),20,28,28,{bold:true,layer:head,maxWidth:410});
  ui.label({in:head,x:20,y:47,size:17,color:brass,text:tint(wing.text('reward',{n:healRoom}))});

  // Three cards in a list: it lights the one that is chosen, and gives way under a finger.
  const list=ui.list<Card>({in:root,x:18,width:414,layout:'column',align:'stretch',justify:'stretch',gap:10,
    item:legacyRow(game,wing,card=>state.player.deck.filter(id=>cardOf(id)?.elem===card.elem).length),items:offers,
    onShow:(row,card)=>{wing.tag(row,{id:'reward-'+card.id,label:p.name(card),role:'reward'});},
    onTap:(_card,i)=>select(i)});
  function select(i:number, sound=true) {
    if(closed || i<0 || i>=offers.length) return;
    if(sound) cue(game,'select');
    index=i;
    list.selected=i;
    confirm.enable();
  }

  const book=deckBook(game,wing,ui);
  const deck=ui.button({in:root,x:14,width:140,height:66,skin:deckButton,text:wing.text('deck'),sound:false,
    onTap:()=>book.open(state.player.deck)});
  const size=ui.label({in:deck,loose:true,x:57,y:30,size:24,bold:true,color:paper,text:state.player.deck.length});
  const ring=ui.shape({in:deck,loose:true,left:-3,right:-3,top:-3,bottom:-3,radius:16,opacity:0,stroke:2.4,strokeColor:paper,visible:false});
  wing.tag(deck,{id:'see-deck',label:wing.text('deck'),role:'button'});
  wing.pause.back(book.close);

  function claim() {
    if(closed || !offers[index]) return false;
    const picked=offers[index];
    const level=state.stageIndex+1;
    if(!claimReward(picked.id)) return false;
    closed=true;
    wing.commercial.track('legacy_selected',{runId:state.runId,level,card:picked.id});
    wing.progress.save(journeySlot(wing),snapshot());
    confirm.disable(p.name(picked)+' +1');
    cue(game,'card');
    list.touchChildren=deck.touchEnabled=deck.touchChildren=false;
    offers.forEach((_,i)=>{const row=list.row(i); if(row && i!==index) game.tween(row).to({alpha:.32},.2,'quadOut');});
    // The card itself flies from its row into the deck.
    const row=list.row(index);
    const from={x:18+61,y:list.y+(row ? row.y+row.height/2 : 0)}, to={x:deck.x+31,y:deck.y+33};
    const card=ui.picture({in:root,...from,width:104,height:104,anchor:[52,52],picture:picked.slot});
    if(game.reducedMotion) game.tween(card).to({alpha:0},.17,'quadOut');
    else {
      sceneEffect(card,{glow:{color:elementRules[picked.elem].color,alpha:.9,blur:10,strength:1.6}});
      game.tween(card).to({scaleX:1.16,scaleY:1.16},.1,'quadOut').to({...to,scaleX:.36,scaleY:.42},.33,'quadInOut').to({alpha:0},.1,'quadOut');
    }
    const heal=state.rewardHeal, below=(list.y+list.height+deck.y)/2;
    p.text(p.name(picked)+' +1',20,below,18,{bold:true,maxWidth:240});
    p.text(wing.text('hp')+' +'+heal,430,below,18,{color:0x8ff0c8,align:'right',bold:true});
    if(heal) cue(game,'grow');
    game.after(.42,()=>{
      if(root.isDisposed) return;
      size.set({text:state.player.deck.length,color:amountColor});
      sayAmount(game,new Shelf(game),root,'+1',deck.x+104,deck.y-4,{color:amountColor,size:24,rise:16,light:0xffb13d});
      if(game.reducedMotion) return;
      deck.scaleX=deck.scaleY=1.1;
      game.tween(deck).to({scaleX:1,scaleY:1},.22,'quadOut');
    });
    game.after(1.2,()=>{if(!root.isDisposed && wing.scenes.current==='reward') void wing.scenes.goto(currentScene());});
    return true;
  }
  const confirm=wing.ui.button(wing.text('resultButton'),{x:298,y:734,width:256,layer:root,role:'primary',
    disabled:true,why:wing.text('selectReward')},claim);
  wing.tag(confirm.sprite,{id:'take-legacy',label:wing.text('resultButton'),role:'button'});
  autoReward=()=>{
    if(closed) return false;
    const recommended=offers.findIndex(c=>c.id===chooseReward());
    if(recommended<0) return false;
    select(recommended,false);
    return claim();
  };
  p.follow(({foot})=>{
    const line=foot-66, top=p.seam+82;
    head.y=p.seam;
    // On a tall phone the rows grow, and what they do not need stands free above the buttons.
    list.place({y:top,height:Math.min(376,line-86-top)});
    deck.place({y:line-33});
    confirm.sprite.y=line;
  },book.close);
  return (dt:number)=>{
    p.step(dt);
    if(book.keys() || closed || !offers.length) return;
    const k=game.keys, last=offers.length;
    if(k.pressed('d','pad:y')) {book.open(state.player.deck); return;}
    // The deck is the last stop of the arrows, after the three cards.
    const step=Number(k.pressed('down','right','Tab','pad:down','pad:right'))-Number(k.pressed('up','left','pad:up','pad:left'));
    if(step) {
      const now=onDeck ? last : index;
      const next=now<0 ? (step>0 ? 0 : last-1) : (now+step+last+1)%(last+1);
      onDeck=next===last;
      ring.visible=onDeck;
      if(onDeck) cue(game,'select'); else select(next);
    }
    else if(k.pressed('enter','pad:a')) {
      if(onDeck) book.open(state.player.deck);
      else if(index<0) select(0);
      else claim();
    }
  };
}

function endPage(p:LanternPage) {
  const {game,wing,root,art,book}=p;
  const won=book.outcome==='won', finished=book.outcome!=='playing';
  const heading=finished ? (book.archivedDuel && won?'gifted':won?'won':'lost') : 'subtitle';
  const over=game.sprite(undefined,root), head=game.sprite(undefined,root), gates=game.sprite(undefined,root),
    legacies=game.sprite(undefined,root), record=game.sprite(undefined,root);
  p.text(wing.text(heading),225,0,wing.language==='en'?31:36,
    {color:won ? 0xffdf9a : paper,align:'center',bold:true,layer:head,maxWidth:410});
  p.text(wing.text('rested',{hp:book.player.hp,max:book.player.maxHp,n:book.totalTurns}),225,37,17,
    {align:'center',layer:head,maxWidth:410});
  if(won && !book.archivedDuel)
    p.text(wing.text('lineKeeperWin'),225,-64,21,{align:'center',bold:true,layer:over,outlined:true});
  if(book.outcome==='lost') {
    const foe=actorAt('foe',book.stageIndex), last=book.lastDefeat;
    const c=last&&cardOf(last.cardId);
    // The foe is named above; the line below says what struck, and how hard.
    const source=last?.attacker==='player'?wing.text('player'):'';
    p.text(p.name(foe),225,-88,21,{align:'center',bold:true,layer:over,outlined:true});
    const line=last ? [source,c?p.name(c):'',last.counter?wing.text('counter'):wing.text('damage'),String(last.damage)].filter(Boolean).join(' · ') : '';
    if(line) p.text(line,225,-60,17,{color:brass,align:'center',bold:true,layer:over,maxWidth:397,outlined:true});
  }
  gates.graphics.lineStyle(1.6,0x8a6a40).moveTo(94,0).lineTo(356,0);
  const count=stageCount();
  for(let i=0;i<count;i++) {
    const width=396/count, x=27+width*(i+.5), lit=i<book.gatesCleared;
    game.circle(x,0,25,lit?0x5a3f26:0x12303a,gates);
    if(lit) lightOf(game,gates,0xffab3a,46).x=x;
    const lamp=art.picture(gates,'icon-lamp',x,-4,28,41);
    lamp.alpha=lit ? 1 : .32;
    const seal=game.sprite(fine(g=>g.lineStyle(1.4,lit?0xffca77:0xafa692).beginFill(0x272624)
      .drawCircle(0,0,7).endFill()),gates);
    seal.x=x+19; seal.y=15;
    if(lit) seal.graphics.lineStyle(1.9,0xffca77).moveTo(-3.4,0).lineTo(-1,2.4).lineTo(3.4,-3);
    p.text(p.name(stageAt(i)),x,41,17,{color:lit?paper:0xaaa69c,align:'center',bold:lit,layer:gates,maxWidth:width-4});
  }
  const line=(layer:Sprite, y:number)=>game.rect(225,y,410,1,0xf1c780,layer).alpha=.28;
  line(legacies,-24);
  p.text(wing.text('choose'),24,0,17,{color:brass,bold:true,layer:legacies});
  book.legacies.forEach((id,i)=>{
    const c=cardOf(id); if(!c) return;
    const stride=Math.min(191,386/book.legacies.length), element=elementRules[c.elem];
    const item=game.sprite(undefined,legacies);
    item.x=38+i*stride; item.y=52;
    item.scaleX=item.scaleY=stride/191;
    art.picture(item,c.slot,26,0,72,62,'cover');
    item.graphics.lineStyle(1.5,element.color).drawRect(-11,-32,74,64);
    p.text(p.name(c),72,-14,20,{bold:true,layer:item,maxWidth:110});
    art.bead(item,c.elem,82,15,21,21);
    p.text(String(c.cost)+' '+elementName(wing,c.elem),98,15,17,{color:element.color,bold:true,layer:item});
  });
  if(!book.legacies.length) p.text('—',225,48,22,{color:brass,align:'center',layer:legacies});
  line(record,-24);
  p.text(wing.text('record',{n:book.finishedRuns,wins:book.record.wins}),225,2,18,{align:'center',layer:record,maxWidth:410});
  p.text(wing.text('best',{n:book.record.furthest}),225,28,16,{color:brass,align:'center',layer:record,maxWidth:410});
  const actions=[()=>{
    if(book!==state) restore(book);
    if(finished) startAgain(game,wing);
    else {cue(game,'select');void wing.scenes.goto(currentScene());}
  },()=>{cue(game,'select');void wing.scenes.goto('title');}];
  let selected=0,leaving=false,keyed=false;
  const choose=(i:number)=>{if(!leaving){leaving=true;actions[i]();}};
  const buttons=[finished?'playAgain':'continue','back'].map((id,i)=>wing.ui.button(wing.text(id),{
    x:225,y:i?749:671,width:i?180:320,layer:root,role:i?'secondary':'primary'
  },()=>choose(i)));
  const focus=game.sprite(fine(),root);
  const drawFocus=()=>{
    const active=buttons[selected].sprite, width=selected?172:312, height=selected?48:60;
    focus.graphics.clear();
    if(keyed) focus.graphics.lineStyle(2,paper).drawRoundRect(active.x-width/2,active.y-height/2,width,height,6);
  };
  p.follow(({foot})=>{
    // The four groups share what the window leaves between the picture and the buttons.
    const {seam}=p, room=foot-167-seam;
    over.y=seam;
    head.y=seam+room*.1;
    gates.y=seam+room*.36;
    legacies.y=seam+room*.6;
    record.y=seam+room*.91;
    buttons.forEach((button,i)=>{button.sprite.y=foot-(i ? 47 : 124);});
    drawFocus();
  });
  if(finished && announcedRun!==book.runId) {
    announcedRun=book.runId;
    if(!won || book.archivedDuel) game.flash(won?0xf6c56c:0x773239,.22);
    cue(game,won?'win':'loss');
    if(won && !book.archivedDuel) speak(wing,'voice-keeper-win');
    wing.emitEvent(won?'win':'fail',wing.text(won?'won':'lost'));
  }
  return (dt:number)=>{
    p.step(dt);
    if(leaving) return;
    if(game.keys.pressed('down','up','Tab','pad:down','pad:up')) {
      selected=1-selected;
      keyed=true;
      drawFocus();
      cue(game,'select');
    }
    if(game.keys.pressed('enter','pad:a')) choose(selected);
  };
}

async function afterword(game:PlayGame, wing:WingContext, reward:boolean) {
  autoReward=undefined; step=undefined;
  if(reward && currentScene()!=='reward') {
    if(titlePreview?.player===state.player) restore(titlePreview.saved);
    if(currentScene()!=='reward') {void wing.scenes.goto(currentScene());return;}
  }
  const book=reward ? state : displayedBook();
  const won=book.outcome==='won';
  const backdrop=won && !book.archivedDuel?stageAt(book.stageIndex).victoryBackdrop:stageAt(book.stageIndex).backdrop;
  const page=new LanternPage(game,wing,backdrop,reward || won || book.outcome==='playing',book);
  step=reward?rewardPage(page):endPage(page);
  await page.art.ready();
}

export function registerScreens(wing: WingContext): void {
  wing.scenes.register('title', {
    label: wing.text('title'), pause: false, front: {customControls: true, y: 30, get resume() { return savedJourney(wing) ? resume : undefined; }},
    setup(game, w) {
      autoReward=undefined; step=undefined;
      const prior = w.autoplay ? null : savedJourney(w);
      const hasJourney=prior && restore(prior);
      const saved=hasJourney ? snapshot() : undefined;
      const savedRunId=state.runId;
      startRun(w.autoplay || (!hasJourney && !state.finishedRuns) ? 3 : seed(game));
      // This first-gate tableau is only a preview. Continue must still be able to load this journey.
      if(hasJourney) state.runId=savedRunId;
      titlePreview=saved ? {player:state.player,saved} : undefined;
      return setupArena(game, w, true);
    },
    update: updateArena
  });
  wing.scenes.register('reward', {
    label:wing.text('choose'),setup:(g,w)=>afterword(g,w,true),update:dt=>{step?.(dt);}
  });
  wing.scenes.register('end', {
    label:wing.text('record',{n:state.finishedRuns,wins:state.record.wins}),pause:true,
    setup:(g,w)=>afterword(g,w,false),update:dt=>{step?.(dt);}
  });
}
