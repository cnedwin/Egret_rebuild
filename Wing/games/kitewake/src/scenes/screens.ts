import { picture } from '../art.ts';
import type { Play3DGame, PlayTextOptions, Sprite } from '@egret/3d';
import type { WingContext, WingUiRole } from '@egret/wing/runtime';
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

export function registerScreens(wing: Wing): void {
  let hero: Sprite | undefined;
  let showcase: ReturnType<typeof createTitleShowcase> | undefined;
  let age = 0,titleGarage=false;
  let titleMenu:ReturnType<typeof createMenuFocus>;

  wing.scenes.register('title', {
    label: wing.text('grid.title'), icon: '🪁', pause: false,
    front: { y: 506, resume(_game, w) { resume(w); } },
    async setup(game, w) {
      // Ends when this screen does: a picture that comes after lands on no layer, and is not this screen's.
      const screen=w.scenes.scope.signal;
      const pad=game.keys.gamepad();
      titleGarage=!!pad?.value(2);
      titleMenu=createMenuFocus(game,w);
      leaving = false; retryGrid=undefined; hero = undefined; showcase = undefined; age = 0;
      game.timeScale = 1;
      playMood(game, 'shed');
      // Drive the live 3D Golden Dusk Ferry Showcase stage!
      showcase = createTitleShowcase(game, w);
      w.scenes.scope.use({ dispose(){ showcase?.dispose(); showcase = undefined; } });
      // Keep back-grid loaded as a subtle instant-boot curtain that immediately yields the stage to live 3D.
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

      // Smooth translucent Guofeng ink-teal scroll cards instead of 12 stepped bars & double solid-black bottom wall!
      const chrome = game.sprite(pen => {
        // Left vertical scroll card holding title & cup itinerary (leaves centre & right golden bay 100% unobstructed!)
        pen.beginFill(0x0d2128, 0.78).drawRoundRect(20, 18, 354, cup ? 364 : 292, 16).endFill();
        pen.lineStyle(1.6, color.gold, 0.58).drawRoundRect(20, 18, 354, cup ? 364 : 292, 16);
        pen.lineStyle(1, 0x6f948e, 0.28).drawRoundRect(25, 23, 344, cup ? 354 : 282, 13);
        // Inner itinerary inset
        pen.lineStyle().beginFill(0x132c35, 0.72).drawRoundRect(30, 192, 334, cup ? 178 : 106, 11).endFill();
        pen.lineStyle(1, color.gold, 0.25).drawRoundRect(30, 192, 334, cup ? 178 : 106, 11);

        // Lower-left floating driver badge card
        pen.lineStyle().beginFill(0x0d2128, 0.84).drawRoundRect(20, 392, 286, 74, 14).endFill();
        pen.lineStyle(1.5, color.gold, 0.62).drawRoundRect(20, 392, 286, 74, 14);

        // Soft floating pill behind Wing's centered front settings/credits footer at y=506
        const footerW = w.progress.latest() ? 496 : 336;
        pen.lineStyle().beginFill(0x0c1d24, 0.62).drawRoundRect(480 - footerW / 2, 480, footerW, 50, 14).endFill();
        pen.lineStyle(1, 0x6f948e, 0.30).drawRoundRect(480 - footerW / 2, 480, footerW, 50, 14);
      }, game.ui);
      chrome.touchEnabled = false;

      const emblem = picture(w,'icon');
      const icon=emblem?game.image(emblem, { x: 56, y: 50, width: 42, height: 42, layer: game.ui }):undefined;
      words(game, w.text('grid.club'), 86, 39, 19, color.mist);
      surface(game, 36, 88, 52, 3, color.gold);
      const title = words(game, w.text('grid.title'), 34, 104, w.language === 'zh' ? 56 : 50,
        color.paper, { fontFamily: titleFace(w), bold: true });
      entrance(game, title);

      let action=saved?'grid.continue':'grid.start',round=1;
      if(cup){
        round=cup.tracks.indexOf(track.id)+1;
        words(game,w.text('cup.gridTitle',{cup:cup[w.language],cars:session.race.cars.length}),42,202,22,color.gold,{bold:true});
        const firstRound=Math.floor((Math.max(1,round)-1)/3)*3;
        cup.tracks.slice(firstRound,firstRound+3).forEach((id,i)=>{
          const venue=session.data.tracks.find(t=>t.id===id)!;
          const y=242+i*35,active=firstRound+i+1===round;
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
      words(game,w.text('race.limit',{s:track.timeLimitS}),42,cup?344:270,18,color.gold);
      if(saved && session.stage==='end')action='result.sheet';
      if(saved && session.stage==='podium')action='cup.podium';
      titleMenu.button(w.text('grid.map'),{x:842,y:42,width:162,height:64,role:'secondary',size:20},()=>go(w,'courses'));

      const face=portrait(game,w,64,427,76).then(image=>{
        if(image)image.name=w.text('grid.drivenBy',{name:nameOf(w,session.loadout.driverId)});
      });
      words(game, w.text('grid.drivenBy', { name: nameOf(w, session.loadout.driverId) }), 108, 402, 20, color.paper, { bold: true });
      const frame=session.data.vehicles.find(r=>r.id===session.loadout.vehicleId);
      const part=session.data.parts.find(r=>r.id===session.loadout.partId);
      const kart=words(game, [frame?.[w.language],part?.[w.language]].join(' · '), 108, 432, w.language==='zh'?18:17, color.mist);
      if(kart.width>186)kart.scaleX=kart.scaleY=186/kart.width;
      titleMenu.button(w.text('grid.garage'),{x:399,y:429,width:165,height:64,role:'secondary',size:20},()=>openGarage(w));
      if (saved) {
        titleMenu.button(w.text('grid.restart'),{x:591,y:429,width:151,height:64,role:'secondary',size:20},()=>void replaceRace(game,w));
      }
      const launchButton=titleMenu.button(w.text(action,{n:round}),{x:824,y:429,width:208,height:68,role:'primary',size:26},()=>startFromGrid(w),true);
      // Wing draws this centred footer after setup. Include its existing actions in the same focus order.
      const footer=[...(w.progress.latest()?[()=>resume(w)]:[]),()=>w.settings.open(),()=>w.credits()];
      footer.forEach((tap,i)=>titleMenu.add({x:480+(i-(footer.length-1)/2)*162,y:506,width:150,height:44,tap}));
      markGridRetry=()=>{launchButton.text=w.text('grid.retryStart');};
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
