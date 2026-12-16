import { picture } from '../art.ts';
import type { Play3DGame, PlayTextOptions, Sprite } from '@egret/3d';
import type { WingContext, WingUiRole, WingUiButton } from '@egret/wing/runtime';
import { playMood } from '../audio.ts';
import { session, startNew, resumeSaved, selectedTrack, nextRound, settleRace, resultDestination } from '../session.ts';
import { standings, raceClock } from '../championship.ts';
import { lastPlayerGate } from '../state.ts';
import { courseBackdrop, registerCups } from './cups.ts';
import { createMenuFocus } from './menu-focus.ts';
import { registerGarage, openGarage } from './garage.ts';
import { createTitleShowcase } from '../world.ts';
export { openGarage, garageStep, startFromGarage } from './garage.ts';

type Wing = WingContext<Play3DGame>;
type Game = Play3DGame;

const color = {
  ink: 0x112b30, deep: 0x102427, paper: 0xfff2d9,
  gold: 0xffcf76, mist: 0xbccdc3, brick: 0xad4f38, line: 0x52665e
};

/** The face of a title: SimSun or Georgia as drawn, then the serif faces of other systems, then the browser's serif. */
function titleFace(w: Wing) {
  return w.language === 'zh' ? '"SimSun", "Songti SC", "Noto Serif CJK SC", "Source Han Serif SC", serif'
    : 'Georgia, "Times New Roman", serif';
}

export function applyRaceTheme(w: Wing): void {
  w.ui.theme({
    palette: { primary: 0xffd078, onPrimary: 0x231b14, secondary: 0x344c59,
      onSecondary: 0xfffaeb, danger: 0x993e36, onDanger: 0xfff6ea,
      surface: 0x182a35, onSurface: 0xfff4df, muted: 0xb6cbd1 },
    font: { display: 46, title: 32, body: 24, caption: 20 },
    radius: 12, height: { primary: 68, secondary: 64, text: 64 }
  });
}

function words(game: Game, value: string, x: number, y: number, size: number,
    tone = color.paper, extra: PlayTextOptions = {}) {
  return game.text(value, { x, y, size, color: tone, ...extra });
}

function surface(game: Game, x: number, y: number, width: number, height: number,
    tone: number, alpha = 1) {
  const panel = game.rect(x + width / 2, y + height / 2, width, height, tone, game.ui);
  panel.alpha = alpha;
  return panel;
}

function entrance(game: Game, sprite: Sprite) {
  if (game.reducedMotion) return;
  const x = sprite.x;
  sprite.x = x - 10;
  sprite.alpha = 0;
  game.tween(sprite).to({ x, alpha: 1 }, 0.23, 'quadOut');
}

function screensButton(game: Game, w: Wing, id: string, x: number, y: number,
    width: number, role: WingUiRole, action: () => void, values?:Record<string,string|number>) {
  return w.ui.button(w.text(id,values), {
    x, y, width, role, height: role === 'primary' ? 68 : 64, size: role === 'primary' ? 26 : 20
  }, () => { game.sfx.play('silk-tap'); action(); });
}

function primaryKeys(game: Game) {
  return !game.asking && game.keys.pressed('space', 'enter');
}

function go(w: Wing, name: string) { void w.scenes.goto(name); }

function nameOf(w: Wing, id: string) {
  return session.data.drivers.find(r => r.id === id)?.[w.language] ?? id;
}

async function backdrop(game: Game, w: Wing) {
  const url = picture(w,'back-grid');
  if (url) return game.image(url, { x: 480, y: 270, width: 976, height: 550, layer: game.ui });
  surface(game, 0, 0, 960, 540, color.deep);
  return undefined;
}

async function portrait(game: Game, w: Wing, x: number, y: number, size: number) {
  const url = picture(w,'portrait-' + session.data.drivers.find(row=>row.id===session.loadout.driverId)!.art);
  if (url) return game.image(url, { x, y, width: size, height: size, layer: game.ui });
  return undefined;
}

let leaving = false;
let retryGrid:(()=>void)|undefined;
let markGridRetry:(()=>void)|undefined;
function resume(w: Wing) {
  if (leaving) return;
  const scene=resumeSaved(w);
  if (!scene) { w.ui.toast(w.text('grid.invalid')); return; }
  leaving = true;
  go(w, scene);
}

/** Called by the primary button and by the automatic driver. */
export function startFromGrid(w: Wing): void {
  if (leaving) return;
  if (retryGrid) { retryGrid(); return; }
  if (w.progress.has('auto')) { resume(w); return; }
  launchFromTitle(w);
}

function launchFromTitle(w:Wing){
  if(!startNew(w)){
    retryGrid=()=>launchFromTitle(w);
    markGridRetry?.();
    return;
  }
  leaving=true;go(w,'road');
}

let showSavedResult:(()=>void)|undefined;
let markNextRetry:(()=>void)|undefined;
export function continueResult(w: Wing) {
  if(leaving || w.scenes.current!=='end')return;
  if(session.stage!=='end'){
    if(settleRace(w))showSavedResult?.();
    return;
  }
  const stage=nextRound(w);
  if(stage==='end'){markNextRetry?.();return;}
  leaving=true;go(w,stage);
}

async function replaceRace(game: Game, w: Wing) {
  if (leaving || game.asking) return;
  const yes = await game.confirm(w.text('grid.replace'), {
    yes: w.text('grid.restart'), no: w.text('grid.keep')
  });
  if (yes && !leaving && w.scenes.current==='title') launchFromTitle(w);
}

/** Tailored silk and staggered chevrons use the original Wing button and its focus rectangle. */
function ribbon(button: WingUiButton, width: number, gold = false, height = gold ? 68 : 64) {
  const x = width / 2, y = height/2-2;
  const g = button.sprite.graphics.clear();
  const outline = gold ? 0x852d16 : 0x06282d;
  for (const offset of [4, 0]) {
    if (offset) g.beginFill(outline);
    else g.lineStyle(1.5, gold ? 0xffffcc : 0xf3cd82).beginLinearGradientFill(-x, -y, x, y, [
      { offset: 0, color: gold ? 0xfff0a4 : 0x17534e },
      { offset: 1, color: gold ? 0xffaa29 : 0x082b38 }
    ]);
    g.moveTo(-x, y+offset).lineTo(-x+10,-y+offset).lineTo(x,-y+offset)
      .lineTo(x-10,y+offset).lineTo(-x,y+offset).endFill();
  }
  g.lineStyle(2,outline,.65).moveTo(-x+6,y-4).lineTo(x-15,y-4);
  const caption=(button.sprite as WingUiButton['sprite'] & {label?: {width:number;scaleX:number}}).label;
  if (caption && caption.width > width-31) caption.scaleX=(width-31)/caption.width;
  button.sprite.hitArea={x:-x,y:-height/2,width,height};
}

/** Leave the lake, kite silhouette and driver's line of sight unobstructed. */
function regatta(game:Game,w:Wing,cup:boolean) {
  const top = 182, bottom = cup ? 373 : 300;
  const poster=game.sprite(g=>{
    g.beginLinearGradientFill(0,0,404,0,[
      {offset:0,color:0x102639,alpha:.86},{offset:.66,color:0x1b2033,alpha:.6},
      {offset:1,color:0x082742,alpha:0}
    ]).drawRect(0,0,404,385).endFill();
    // A tail crossing the mast, with two strands whipping above the title.
    g.beginFill(0xc33b20).moveTo(0,19).lineTo(364,19).lineTo(317,37)
      .lineTo(343,55).lineTo(0,63).lineTo(0,19).endFill();
    g.lineStyle(2,color.gold).moveTo(0,61).lineTo(324,54);
    for(const i of [0,1,2]){
      g.lineStyle(2-i*.5,0xffda89,.86-i*.18).moveTo(0,167+i*4)
        .curveTo(96,174+i*2,201,150+i*5).curveTo(278,133+i*8,370-i*15,149+i*12);
    }
    g.lineStyle(1.2,0xf0bf6f,.8).beginLinearGradientFill(0,0,365,0,[
      {offset:0,color:0x092435,alpha:.98},{offset:.68,color:0x0b3637,alpha:.91},{offset:1,color:0x0b3432,alpha:.76}
    ]).moveTo(-2,top).lineTo(381,top).lineTo(362,bottom).lineTo(-2,bottom).lineTo(-2,top).endFill();
    g.lineStyle().beginFill(0xd94125).drawRect(9,top+1,6,bottom-top-2).endFill();
    g.lineStyle(1,color.gold,.48).moveTo(31,top+47).lineTo(360,top+47);
    for(let i=0;i<4;i++){
      g.lineStyle(1.3,0x76c8b8,.2).moveTo(148,bottom-6-i*4)
        .curveTo(224,bottom-21-i*6,259,bottom-8-i*5);
    }
    for(let i=0;i<7;i++){
      const x=280+10*i;
      g.lineStyle().beginFill(color.gold,.55).drawRect(x,bottom-13-i%2*8,8,8).endFill();
    }
    // The garage badge and woven Egret label sit on the pier.
    g.lineStyle(1.5,color.gold).beginFill(0x062d34,.95).moveTo(0,391)
      .lineTo(312,391).lineTo(299,466).lineTo(0,466).endFill();
    g.lineStyle().beginFill(0x97291a).moveTo(0,466).lineTo(201,466).lineTo(177,485)
      .lineTo(189,501).lineTo(0,501).endFill();
    g.lineStyle(1,0xffdb86).moveTo(0,499).lineTo(183,499);
    const x=34;
    g.lineStyle(1.8,color.paper).moveTo(x-14,481).curveTo(x-5,479,x,486)
      .curveTo(x+4,478,x+16,476).moveTo(x,486).lineTo(x-6,492);
    // Set the acceleration marks outside the button, clear of translated and saved route names.
    for(const x of [687,699]) {
      g.lineStyle(5,0x883015).moveTo(x-5,414).lineTo(x+4,429).lineTo(x-10,444);
      g.lineStyle(2,0xffed87).moveTo(x-6,414).lineTo(x+3,429).lineTo(x-11,444);
    }
  },game.ui);
  poster.touchEnabled=false;
  // A loose flock traces the same mark as the cloth tag. One bounded pass, no animation in calm mode.
  if (!game.reducedMotion && !w.settings.values.calm) {
    for(const [index,offset] of [-20,0,21].entries()){
      const bird=game.sprite(g=>{
        g.lineStyle(1.8,0xffefcc).moveTo(-10,-4).curveTo(-4,-4,0,2).curveTo(4,-4,12,-5);
        g.lineStyle(1.2,0xffefcc).moveTo(0,2).lineTo(-4,5);
      },game.ui);
      bird.touchEnabled=false;
      bird.x=404-Math.abs(offset);bird.y=128+offset*.4;bird.alpha=0;
      game.tween(bird).wait(.4+index*.19).to({alpha:.96},.42,'quadOut').wait(2.1)
        .to({alpha:0},1,'quadIn').call(()=>{if(!bird.isDisposed)game.remove(bird);});
      game.tween(bird).wait(.4+index*.19).to({x:712,y:33+offset},3.4,'quadOut');
      game.tween(bird).to({scaleY:-.48},.42,'quadInOut').to({scaleY:1.15},.49,'quadInOut').loop(3);
    }
  }
  const club=words(game,w.text('grid.club'),79,27,20,color.paper,{bold:true});
  club.scaleX=Math.min(1,229/Math.max(1,club.width));
  const zh=w.language==='zh';
  const title=w.text('grid.title');
  for(const [offset,tone] of [[6,0x672017],[3,0xe25725],[0,0xfff1bc]]) {
    const lettering=words(game,title,24+offset*.53,66+offset,zh?78:70,tone,{fontFamily:titleFace(w),bold:true});
    lettering.scaleX=Math.min(1,322/Math.max(1,lettering.width));
    lettering.rotation=-3;
    entrance(game,lettering);
  }
  const maker=words(game,zh?'白鹭引擎 7':'Egret Engine 7',58,473,17,0xffedbe,{bold:true});
  maker.scaleX=Math.min(1,114/Math.max(1,maker.width));
}

export function registerScreens(wing: Wing): void {
  let hero: Sprite | undefined;
  let showcase: ReturnType<typeof createTitleShowcase> | undefined;
  let age = 0,titleGarage=false;
  let titleMenu:ReturnType<typeof createMenuFocus>;

  wing.scenes.register('title', {
    label: wing.text('grid.title'), icon: '🪁', pause: false,
    front: { customControls:true, y: 506, resume(_game, w) { resume(w); } },
    async setup(game, w) {
      // Ends when this screen does: a picture that comes after lands on no layer, and is not this screen's.
      const screen=w.scenes.scope.signal;
      const pad=game.keys.gamepad();
      titleGarage=!!pad?.value(2);
      titleMenu=createMenuFocus(game,w);
      leaving = false; retryGrid=undefined; hero = undefined; showcase = undefined; age = 0;
      game.timeScale = 1;
      playMood(game, 'shed');
      // Keep the live course behind the regatta banners.
      showcase = createTitleShowcase(game, w);
      w.scenes.scope.use({ dispose(){ showcase?.dispose(); showcase = undefined; } });
      // Keep the 2D backdrop available without covering the 3D scene.
      const background=backdrop(game,w).then(node=>{
        if(!node||screen.aborted)return;
        hero=node;
        node.alpha=0;
        node.visible=false;
        game.ui.setChildIndex(node,0);
      });

      const saved=w.progress.has('auto');
      const track=saved?session.course.track:selectedTrack();
      const cupId=saved?session.run?.cupId:session.choice.mode==='cup'?session.choice.id:undefined;
      const cup=session.data.cups.find(c=>c.id===cupId);

      regatta(game,w,!!cup);
      const emblem=picture(w,'icon');
      const icon=emblem?game.image(emblem,{x:44,y:40,width:40,height:40,layer:game.ui}):undefined;

      let action=saved?'grid.continue':'grid.start',round=1;
      if(cup){
        round=cup.tracks.indexOf(track.id)+1;
        words(game,w.text('cup.gridTitle',{cup:cup[w.language],cars:session.race.cars.length}),42,195,22,color.gold,{bold:true});
        const firstRound=Math.floor((Math.max(1,round)-1)/3)*3;
        cup.tracks.slice(firstRound,firstRound+3).forEach((id,i)=>{
          const venue=session.data.tracks.find(t=>t.id===id)!;
          const y=235+i*35,active=firstRound+i+1===round;
          if(active)surface(game,32,y-1,4,26,color.gold);
          const tone=active?color.paper:color.mist;
          words(game,String(firstRound+i+1).padStart(2,'0'),44,y,19,active?color.gold:color.mist);
          words(game,venue[w.language],84,y,20,tone,{bold:active});
          words(game,w.text('cup.laps',{n:venue.laps}),352,y,18,tone,{align:'right'});
        });
        action=saved?'cup.resumeRound':'cup.startRound';
      }else{
        words(game,w.text('grid.stage',{track:track[w.language]}),42,204,22,color.gold,{bold:true});
        words(game,w.text('grid.spec',{laps:track.laps,cars:session.race.cars.length}),42,238,19);
      }
      words(game,w.text('race.limit',{s:track.timeLimitS}),42,cup?341:270,18,color.gold);
      if(saved && session.stage==='end')action='result.sheet';
      if(saved && session.stage==='podium')action='cup.podium';
      ribbon(titleMenu.button(w.text('grid.map'),{x:842,y:42,width:162,height:64,role:'secondary',size:20},()=>go(w,'courses')),162);

      const face=portrait(game,w,64,427,76).then(image=>{
        if(image)image.name=w.text('grid.drivenBy',{name:nameOf(w,session.loadout.driverId)});
      });
      words(game, w.text('grid.drivenBy', { name: nameOf(w, session.loadout.driverId) }), 108, 402, 20, color.paper, { bold: true });
      const frame=session.data.vehicles.find(r=>r.id===session.loadout.vehicleId);
      const part=session.data.parts.find(r=>r.id===session.loadout.partId);
      const kart=words(game, [frame?.[w.language],part?.[w.language]].join(' · '), 108, 432, w.language==='zh'?18:17, color.mist);
      if(kart.width>186)kart.scaleX=186/kart.width;
      ribbon(titleMenu.button(w.text('grid.garage'),{x:399,y:429,width:165,height:64,role:'secondary',size:20},()=>openGarage(w)),165);
      if (saved) {
        ribbon(titleMenu.button(w.text('grid.restart'),{x:591,y:429,width:151,height:64,role:'secondary',size:20},()=>void replaceRace(game,w)),151);
      }
      const launchButton=titleMenu.button(w.text(action,{n:round}),{x:824,y:429,width:208,height:68,role:'primary',size:26},()=>startFromGrid(w),true);
      ribbon(launchButton,208,true);
      // The launch ribbon already resumes the saved round. Keep a single action for it.
      const zh=w.language==='zh';
      ribbon(titleMenu.button(zh?'设置':'Settings',
        {x:399,y:506,width:155,height:46,role:'secondary',size:19},()=>w.settings.open()),155,false,46);
      ribbon(titleMenu.button(zh?'制作人员':'Credits',
        {x:562,y:506,width:155,height:46,role:'secondary',size:19},()=>w.credits()),155,false,46);
      markGridRetry=()=>{launchButton.text=w.text('grid.retryStart');ribbon(launchButton,208,true);};
      await Promise.all([background,icon,face]);
      void hero;
    },
    update(dt, game, w) {
      age += dt;
      showcase?.step(dt);
      const garage=!!game.keys.gamepad()?.value(2);
      if (!game.asking && (game.keys.pressed('g') || garage&&!titleGarage)) openGarage(w);
      else titleMenu.update();
      titleGarage=garage;
    }
  });

  registerGarage(wing);

  registerCups(wing);

  let resultConfirmHeld=false,resultBackHeld=false;
  wing.scenes.register('end', {
    pause: false, label: wing.text('result.sheet'), icon: '🏁',
      async setup(game,w) {
        leaving = false;markNextRetry=undefined;showSavedResult=undefined;
        const destination=resultDestination();
        // Let this setup finish before changing screens so the podium gets its own input handlers.
        if(destination!=='end')return;
        const pad=game.keys.gamepad();
        resultConfirmHeld=Boolean(pad?.value(0));resultBackHeld=Boolean(pad?.value(1));
        game.timeScale = 1;
        const race=session.race;
      const player=race.cars[0];
      const order=[...race.cars].sort((a,b)=>a.position-b.position);
      const won=race.outcome==='won';
      const difficulty=session.data.difficulties.find(d=>d.id===race.difficultyId);
      const run=session.run, cup=run&&session.data.cups.find(c=>c.id===run.cupId);
      const resultMs=player.finishMs ?? 0;
      const finishLabel=(ms:number|null)=>ms===null?w.text('result.dnf'):raceClock(ms);
      courseBackdrop(game,w,'ledger',.91);
      playMood(game,won?'pier':'reprise'); game.sfx.play(won?'silk-win':'silk-lose');

      const stageName=cup?w.text('cup.route',{n:cup.tracks.indexOf(race.trackId)+1,total:cup.tracks.length}):difficulty?.[w.language];
      words(game,[session.course.track[w.language],stageName].filter(Boolean).join('  /  '),38,37,20,color.gold);
      const heading = words(game,w.text('result.rank',{rank:player.position}),35,88,59,
        color.paper,{fontFamily:titleFace(w),bold:true});
      entrance(game,heading);
      words(game,w.text(won?'result.podium':player.finishMs===null?'result.timeout':'result.finish'),
        39,172,28,color.gold,{bold:true});
      surface(game,40,241,330,2,color.line);
      words(game,w.text('result.personal'),40,260,20,color.mist);
      words(game,finishLabel(player.finishMs),38,299,42,color.paper,{bold:true});
      const newBest=player.finishMs!==null && (session.previousBestMs===0 || resultMs < session.previousBestMs);
      words(game,w.text('result.best',{time:session.previousBestMs>0?raceClock(session.previousBestMs):'—'}),40,354,18,color.mist);
      if(session.previousBestMs>0&&resultMs>0){
        const delta=resultMs-session.previousBestMs;
        words(game,w.text('cup.delta',{time:(delta<0?'−':'+')+raceClock(Math.abs(delta))}),40,381,18,color.mist);
      }
      const third=order[2];
      if(player.finishMs===null){
        const gate=lastPlayerGate(race);
        const last=gate?w.text('result.lastGate',gate):w.text('result.noGate');
        words(game,last,40,405,18,color.gold);
      }
      else if(!won && third && third.finishMs!==null) {
        words(game,w.text('result.diff',{time:raceClock(Math.max(0,resultMs-third.finishMs))}),40,408,17,color.gold);
      }
      surface(game,407,39,512,392,color.ink);
      words(game,w.text('result.field'),432,54,24,color.gold,{bold:true});
      order.forEach((car,i) => {
        const y=101+i*40;
        const isPlayer=car===player;
        if(isPlayer) {surface(game,419,y-3,487,35,0x3b4f49); surface(game,419,y-3,4,35,color.gold);}
        words(game,String(i+1).padStart(2,'0'),435,y+1,20,isPlayer?color.gold:color.mist,{bold:true});
        words(game,nameOf(w,car.driverId),492,y,22,color.paper,{bold:isPlayer});
        if(!run&&isPlayer) words(game,w.text('result.you'),642,y+2,18,color.gold);
        words(game,finishLabel(car.finishMs),889,y+1,20,
          isPlayer?color.gold:color.paper,{align:'right'});
      });
      let notice:Sprite|undefined, retry:ReturnType<typeof screensButton>|undefined;
      showSavedResult=()=>{
        showSavedResult=undefined;
        retry?.remove();
        notice?.parent?.removeChild(notice);
        if(newBest){
          words(game,w.text('result.new'),369,263,17,color.gold,{align:'right'});
          game.sfx.play('silk-award');
        }
        const savedRun=session.run;
        if(savedRun){
          const totals=standings(savedRun),results=savedRun.rounds.at(-1)!.results;
          const scoreOf=(id:string)=>results.find(r=>r.driverId===id)?.points??0;
          const totalOf=(id:string)=>totals.find(r=>r.driverId===id)?.points??0;
          words(game,w.text('cup.score',{n:scoreOf(player.driverId),total:totalOf(player.driverId)}),39,211,18);
          words(game,w.text('cup.roundTotals'),672,62,17,color.mist,{align:'center'});
          order.forEach((car,i)=>{
            words(game,'+'+scoreOf(car.driverId)+'  /  '+totalOf(car.driverId),672,103+i*40,18,car===player?color.gold:color.mist,{align:'center'});
          });
          screensButton(game,w,'grid.back',146,481,210,'secondary',()=>go(w,'title'));
        }else{
          const replay=screensButton(game,w,'result.retry',146,481,210,'secondary',()=>{
            if(leaving)return;
            if(!startNew(w)){replay.text=w.text('grid.retryStart');return;}
            leaving=true;go(w,'road');
          });
        }
        const next=cup&&savedRun&&savedRun.rounds.length<cup.tracks.length;
        const advance=screensButton(game,w,savedRun?(next?'cup.advance':'cup.podium'):'grid.back',805,481,226,'primary',()=>continueResult(w));
        if(next)markNextRetry=()=>{advance.text=w.text('grid.retryStart');};
      };
      if(session.stage==='end')showSavedResult();
      else {
        notice=words(game,w.text('result.pending'),39,211,18,color.gold);
        retry=screensButton(game,w,'result.retrySave',805,481,226,'primary',()=>continueResult(w));
      }
    },
    update(_dt,game,w) {
      const destination=resultDestination();
      if(destination!=='end'){if(!leaving){leaving=true;go(w,destination);}return;}
      const pad=game.keys.gamepad(),confirm=Boolean(pad?.value(0)),back=Boolean(pad?.value(1));
      const confirmPressed=confirm&&!resultConfirmHeld,backPressed=back&&!resultBackHeld;
      resultConfirmHeld=confirm;resultBackHeld=back;
      if(leaving||game.asking)return;
      if(game.keys.pressed('escape')||backPressed) {
        if(session.stage!=='end'){w.ui.toast(w.text('result.pending'));return;}
        if(!session.run)w.progress.erase('auto');go(w,'title');
      }
      else if(primaryKeys(game)||confirmPressed) continueResult(w);
    }
  });
}
