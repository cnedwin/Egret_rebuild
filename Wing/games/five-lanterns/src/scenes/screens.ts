import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { actorAt, cardOf, elementRules, rewardAt, stageAt, stageCount, type Card } from '../data.ts';
import { chooseReward } from '../policy.ts';
import { claimReward, currentScene, restore, startRun, snapshot } from '../rules.ts';
import { state, type Fighter, type GameState } from '../state.ts';
import { cue, speak } from '../sound.ts';
import { setupArena, updateArena } from './battle.ts';
import { Gallery, brass, paper, ink } from './board-view.ts';
import { bridgeLight } from './bridge-light.ts';
import { lanternTheme } from './interface.ts';
import { elementName } from './card-readout.ts';
import { journeySlot, savedJourney } from '../stage.ts';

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

class LanternPage {
  art: Gallery;
  ui: Sprite;
  glow: (dt:number) => void;
  constructor(readonly game:PlayGame, readonly wing:WingContext, backdrop:string, lit:boolean, readonly book:GameState) {
    this.art = new Gallery(game,wing);
    game.rect(225,400,450,800,ink);
    this.glow = bridgeLight(game,this.art,lit,backdrop);
    this.ui = game.sprite();
    game.rect(225,264,450,44,0x14171b,this.ui).alpha = .93;
    game.rect(225,287,414,1,brass,this.ui);
    this.text(this.name(stageAt(book.stageIndex)),24,264,19,paper,'left',true);
    this.text(wing.text('clears',{n:book.gatesCleared,total:stageCount()}),426,264,15,brass,'right');
  }
  name(row:{zh:string; en:string}) { return this.wing.language === 'en' ? row.en : row.zh; }
  text(value:string,x:number,y:number,size:number,color=paper,align:'left'|'center'|'right'='left',
    bold=false,layer=this.ui,maxWidth=450) {
    const node=this.game.text(value,{x,y,size:Math.max(size,lanternTheme.font.caption),color,bold,align,layer,baseline:'middle',
      fontFamily:this.wing.language === 'en' ? 'Georgia' : 'Microsoft YaHei'});
    const fit=()=>{if(!node.isDisposed && node.width>maxWidth) node.scaleX=maxWidth/node.width;};
    fit();
    void node.ready.then(fit,()=>{});
    return node;
  }
  rule(y:number) { this.game.rect(225,y,398,1,0x594a39,this.ui); }
}

function descriptionLines(text:string, en:boolean):string[] {
  // The row reserves two lines so long English effects keep their ordinary type size.
  const limit=en ? 35 : 17;
  if (text.length<=limit) return [text];
  let cut=en ? text.lastIndexOf(' ',limit) : text.lastIndexOf('，',limit)+1;
  if (cut<1) cut=limit;
  return [text.slice(0,cut).trim(),text.slice(cut).trim()];
}
function rewardPage(p:LanternPage) {
  const {game,wing,art,ui}=p;
  const offers=state.rewardOptions.map(id=>cardOf(id)).filter((c):c is Card=>!!c);
  const en=wing.language==='en';
  const ys=offers.map((_,i)=>396+i*102);
  const healRoom=Math.min(rewardAt(state.stageIndex)?.heal??0,state.player.maxHp-state.player.hp);
  const marks:Sprite[]=[];
  let index=-1, closed=false;
  p.text(wing.text('choose'),24,309,25,paper,'left',true);
  p.text(wing.text('reward',{n:healRoom}),24,335,15,brass);
  function select(i:number, sound=true) {
    if(closed || i<0 || i>=offers.length) return;
    if(sound) cue(game,'select');
    index=i;
    confirm.enable();
    marks.forEach((mark,j)=>{mark.visible=j===i;});
  }
  offers.forEach((c,i)=>{
    const y=ys[i], color=elementRules[c.elem].color;
    const row=game.sprite(g=>{
      g.beginFill(0x282728).drawRoundRect(18,-48,414,96,5).endFill()
        .lineStyle(1,0x65503e).drawRoundRect(18,-48,414,96,5)
        .beginFill(color).drawRect(19,-43,3,86).endFill();
    },ui);
    row.y=y;
    art.picture(row,c.slot,73,0,94,76,'cover');
    p.text(p.name(c),127,-26,21,paper,'left',true,row,188);
    art.bead(row,c.elem,338,-27,22,22);
    p.text(String(c.cost)+' '+elementName(wing,c.elem),355,-26,15,color,'left',true,row,66);
    const desc=en?c.descEn:c.descZh;
    descriptionLines(desc,en).forEach((line,j)=>p.text(line,127,-3+j*18,15,paper,'left',false,row,291));
    const owned=state.player.deck.filter(id=>cardOf(id)?.elem===c.elem).length;
    p.text(wing.text('deck')+' · '+elementName(wing,c.elem)+' ×'+owned,127,32,13,brass,'left',false,row);
    const mark=game.sprite(g=>g.lineStyle(2,color).drawRoundRect(18,-48,414,96,5),row);
    marks.push(mark);
    wing.tag(row,{id:'reward-'+c.id,label:p.name(c),role:'reward'});
    game.onTap(row,()=>select(i),{name:p.name(c)});
  });
  const deck=art.picture(ui,'card-back',53,724,40,54);
  p.text(wing.text('deck'),80,714,14,brass);
  const size=p.text(String(state.player.deck.length),80,736,20,paper,'left',true);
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
    const card=art.picture(ui,picked.slot,73,ys[index],94,76,'cover');
    if(game.reducedMotion) game.tween(card).to({alpha:0},.17,'quadOut');
    else game.tween(card).to({x:53,y:724,scaleX:.36,scaleY:.48},.39,'quadOut').to({alpha:0},.12,'quadOut');
    const heal=state.rewardHeal;
    p.text(p.name(picked)+' +1',24,673,16,paper,'left',true,ui,240);
    p.text(wing.text('hp')+' +'+heal,426,673,16,0xb5d99c,'right',true);
    wing.juice.popup(126,737,'+1',{size:15,color:0xffcb77,rise:13});
    if(heal) cue(game,'grow');
    game.after(.40,()=>{
      if(ui.isDisposed) return;
      size.text=String(state.player.deck.length);
      deck.scaleX=deck.scaleY=1.18;
      game.tween(deck).to({scaleX:1,scaleY:1},.2,'quadOut');
    });
    game.after(1.2,()=>{if(!ui.isDisposed && wing.scenes.current==='reward') void wing.scenes.goto(currentScene());});
    return true;
  }
  marks.forEach(mark=>{mark.visible=false;});
  const confirm=wing.ui.button(wing.text('resultButton'),{x:294,y:734,width:266,role:'primary',
    disabled:true,why:wing.text('selectReward')},claim);
  wing.tag(confirm.sprite,{id:'take-legacy',label:wing.text('resultButton'),role:'button'});
  autoReward=()=>{
    if(closed) return false;
    const recommended=offers.findIndex(c=>c.id===chooseReward());
    if(recommended<0) return false;
    select(recommended,false);
    return claim();
  };
  return (dt:number)=>{
    p.glow(dt);
    if(closed || !offers.length) return;
    const k=game.keys;
    if(k.pressed('down','right','Tab','pad:down','pad:right')) select((index+1)%offers.length);
    else if(k.pressed('up','left','pad:up','pad:left')) select(index<0?offers.length-1:(index+offers.length-1)%offers.length);
    else if(k.pressed('enter','pad:a')) {if(index<0) select(0); else claim();}
  };
}

function endPage(p:LanternPage) {
  const {game,wing,ui,art,book}=p;
  const won=book.outcome==='won', finished=book.outcome!=='playing';
  const heading=finished ? (book.archivedDuel && won?'gifted':won?'won':'lost') : 'subtitle';
  p.text(wing.text(heading),225,314,wing.language==='en'?30:34,paper,'center',true,ui,400);
  p.text(wing.text('rested',{hp:book.player.hp,max:book.player.maxHp,n:book.totalTurns}),225,348,16,paper,'center');
  if(won && !book.archivedDuel) {
    game.rect(225,222,450,36,0x131920,ui).alpha=.72;
    p.text(wing.text('lineKeeperWin'),225,222,18,paper,'center');
  }
  if(book.outcome==='lost') {
    const foe=actorAt('foe',book.stageIndex), last=book.lastDefeat;
    const c=last&&cardOf(last.cardId);
    const source=last?.attacker==='player'?wing.text('player'):p.name(foe);
    game.rect(225,216,450,52,0x17191c,ui).alpha=.83;
    p.text(p.name(foe),225,205,19,paper,'center',true);
    const line=last ? [source,c?p.name(c):'',last.counter?wing.text('counter'):wing.text('damage'),String(last.damage)].filter(Boolean).join(' · ') : '';
    if(line) p.text(line,225,227,14,brass,'center',false,ui,397);
  }
  game.rect(225,392,262,1,0x705638,ui);
  const count=stageCount();
  for(let i=0;i<count;i++) {
    const width=396/count, x=27+width*(i+.5), lit=i<book.gatesCleared;
    game.circle(x,392,23,lit?0x58402e:0x22262a,ui);
    const lamp=art.picture(ui,'icon-lamp',x,388,26,38);
    lamp.alpha=lit ? 1 : .32;
    const seal=game.sprite(g=>g.lineStyle(1.4,lit?0xffca77:0xafa692).beginFill(0x272624)
      .drawCircle(0,0,6).endFill(),ui);
    seal.x=x+17; seal.y=406;
    if(lit) seal.graphics.lineStyle(1.7,0xffca77).moveTo(-3,0).lineTo(-1,2).lineTo(3,-3);
    p.text(p.name(stageAt(i)),x,430,14,lit?paper:0xaaa69c,'center',lit,ui,width-4);
  }
  p.rule(452);
  p.text(wing.text('choose'),24,474,15,brass);
  book.legacies.forEach((id,i)=>{
    const c=cardOf(id); if(!c) return;
    const stride=Math.min(191,386/book.legacies.length);
    const item=game.sprite(undefined,ui);
    item.x=38+i*stride; item.y=520;
    item.scaleX=item.scaleY=stride/191;
    art.picture(item,c.slot,26,0,72,58,'cover');
    p.text(p.name(c),68,-12,19,paper,'left',true,item,110);
    p.text(elementName(wing,c.elem)+' '+c.cost,68,13,14,elementRules[c.elem].color,'left',false,item);
  });
  if(!book.legacies.length) p.text('—',225,518,22,brass,'center');
  p.rule(563);
  p.text(wing.text('record',{n:book.finishedRuns,wins:book.record.wins}),225,591,17,paper,'center');
  p.text(wing.text('best',{n:book.record.furthest}),225,619,15,brass,'center');
  const actions=[()=>{
    if(book!==state) restore(book);
    if(finished) startAgain(game,wing);
    else {cue(game,'select');void wing.scenes.goto(currentScene());}
  },()=>{cue(game,'select');void wing.scenes.goto('title');}];
  let selected=0,leaving=false;
  const choose=(i:number)=>{if(!leaving){leaving=true;actions[i]();}};
  const buttons=[finished?'playAgain':'continue','back'].map((id,i)=>wing.ui.button(wing.text(id),{
    x:225,y:i?749:671,width:i?180:320,role:i?'secondary':'primary'
  },()=>choose(i)));
  const focus=game.sprite(undefined,ui);
  if(finished && announcedRun!==book.runId) {
    announcedRun=book.runId;
    if(!won || book.archivedDuel) game.flash(won?0xf6c56c:0x773239,.22);
    cue(game,won?'win':'loss');
    if(won && !book.archivedDuel) speak(wing,'voice-keeper-win');
    wing.emitEvent(won?'win':'fail',wing.text(won?'won':'lost'));
  }
  return (dt:number)=>{
    p.glow(dt);
    if(leaving) return;
    if(game.keys.pressed('down','up','Tab','pad:down','pad:up')) {
      selected=1-selected;
      const active=buttons[selected].sprite;
      const width=selected?172:312, height=selected?48:60;
      focus.graphics.clear().lineStyle(2,paper).drawRoundRect(active.x-width/2,active.y-height/2,width,height,6);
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
