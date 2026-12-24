import { moment } from '../telemetry.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { PlayButton, Sprite } from '@egret/2d';
import { beginPlay, enemyPoint, fireEncore, fireShot, trajectoryInfo, initializeFront, nudgeAim, selectTube, setAim } from '../rules.ts';
import { gameRows, countText, countWord,feel, content } from '../data.ts';
import { state } from '../state.ts';
import { keeperLine, speakKeeper, music, sound, drumSound } from '../audio.ts';
import { strikeDrum } from '../projectiles.ts';
import { firePad, mountSaluteDrum } from './salute-drum.ts';
import { save, resume, unfinishedSave } from '../persistence.ts';
import { cartouche, drawStreet, glowing, hangSign, label } from './street.ts';
import { drawFlower } from './fight-effects.ts';
import { leap, mainButton, notice } from './paper-ui.ts';
import { foot, head, shifts } from './screen-fit.ts';
import { makeStreetPhysics } from './physics.ts';
import { makeFightView } from './fight-view.ts';
import { mountTubeRack, tubeName } from './tube-rack.ts';
import { releasePreviewFollowup, showingTubePatterns } from '../autoplay.ts';
import { aimWords, readAimButton, readerHasFocus, readScene } from './reading.ts';
import { thumbBearing } from '../formation-sight.ts';
import { mountPrint, warmPrints } from './prints.ts';
import { mountPauseSeal } from './shell.ts';
import { firstWatchGuide } from './first-watch-guide.ts';
import { firstFlightPace, shownPatterns } from '../preview-flight.ts';

interface BattleControls { aim(angle:number):void; fire():void; select(id:string):boolean; available():boolean; visitWorkshop():void; }
let actions:BattleControls|null=null;
let cleanup:(()=>void)|null=null;
let openingRun=-1;
export function battleControls() { return actions; }

function enterStreet(game:PlayGame,w:WingContext,front:boolean) {
  cleanup?.();
  const awaitingEncore=()=>state.phase==='cleared' && state.pendingIgnitionIds.includes(state.selectedTube);
  if (front && state.outcome!=='playing' && !awaitingEncore() && state.phase!=='encore') initializeFront();
  if (!front && state.phase==='front') beginPlay();
  drawStreet(game,w);
  const sign=hangSign(game,w);
  const bossWave=!!content.waves[state.wave-1]?.boss;
  music(game,front?'front':bossWave?'boss':'lane');
  const {rules}=content;
  // Decorative paper sparks stay behind the actors. Only an actual contact
  // can light a rosette. Both pools live and die with this street.
  // Sparks, flowers and lamps are gradients that are added to the street. They light what they pass over, stay smooth at
  // any size and take none of the few filters that a frame may have.
  const sparks = game.reducedMotion ? [] : Array.from({length:22},(_,i)=>{
    const hue=i%3===0?0xff5a2a:0xffb04a,reach=i%4===0?12:8;
    const ember=game.sprite(g=>glowing(g,hue,.8,reach).beginFill(0xffe9b8).drawCircle(0,0,reach*.17).endFill(),game.world);
    ember.blendMode='add';
    return ember;
  });
  interface Flower {node:Sprite;life:number;span:number;whole:number}
  function sow(colors:number[],petals:number):Flower[] {
    return game.reducedMotion?[]:colors.map(color=>{
      const node=game.sprite(g=>drawFlower(g,color,petals,59),game.world);
      node.blendMode='add';node.visible=false;
      return {node,life:0,span:0,whole:1};
    });
  }
  // On the title the watch has not begun: now and then a flower opens over the roofs, behind the puppets.
  const festive=front?sow([0xffb53e,0xff7a5c,0x7fe6d4],34):[];
  let festival=.5,shown=0;
  const art=makeFightView(game,w,sign);
  const flowers=sow([0xff6132,0xffc552,0x44e6d0,0xffc552],16);
  let paperTime=0;
  function light(x:number,y:number,large:boolean,from=flowers,span=large?1.3:.86,whole=.42){
    const flower=from.find(f=>!f.node.visible);
    if(!flower) return;
    flower.life=flower.whole=whole;
    flower.span=span;
    Object.assign(flower.node,{x,y,alpha:1,visible:true,scaleX:.25,scaleY:.25});
  }
  function flutter(dt:number){
    paperTime+=dt;
    const {y,height}=game.screen;
    sparks.forEach((s,i)=>{
      const t=(i*.618+paperTime*(.07+.011*(i%5)))%1;
      s.x=(i%2?44:406)+(i%6-2.5)*15+Math.sin(t*5+i)*14;
      s.y=y+height-150-(height-240)*t;
      s.alpha=Math.sin(t*Math.PI)*.94;
    });
    if(festive.length && (festival-=dt)<=0) {
      festival=1.15+.7*(shown*.618%1);
      light(shown%2?78+70*(shown*.38%1):372-70*(shown*.38%1),205+130*(shown*.618%1),false,festive,1.1+.5*(shown*.73%1),1.25);
      shown++;
    }
    for(const f of [...flowers,...festive]) {
      if(!f.node.visible) continue;
      f.life=Math.max(0,f.life-dt);
      const remain=f.life/f.whole;
      f.node.scaleX=f.node.scaleY=(1-remain*remain*remain*.84)*f.span;
      f.node.rotation=(1-remain)*14;
      f.node.alpha=remain**.7;
      f.node.visible=f.life>0;
    }
  }
  const preview=firstFlightPace(shownPatterns);
  let transitioning=false, finishing=0, slow=0, didHit=false, fullSalute=false;
  let encoreFlight=!front && state.phase==='encore';
  let knownHp=state.hp, knownTurn=state.turn;
  let grab:{x:number;y:number;angle:number;wasDrag:boolean;canDrag:boolean}|null=null;
  let held=0;
  let speaking=0;
  let disposed=false;

  const resumed=front && state.phase!=='front';
  const savedAtGate=front && !resumed && !w.autoplay && unfinishedSave(w);
  const continueAtGate=()=>{transitioning=true;dispose();resume(game,w);};
  if(front && !resumed) {
    const motto=gameRows<{id:string;goalZh:string;goalEn:string}>(w,'strings').find(row=>row.id==='start')!;
    const en=w.language==='en';
    const goal=(en?motto.goalEn:motto.goalZh).replace('{n}',String(content.rules.fullNight));
    const venue=en?content.arena.en:content.arena.zh;
    cartouche(game,225,166,en?362:238,34,head(game));
    label(game,venue+'  ·  '+goal,225,166,18,0xffe2a4,false,head(game));
  }
  const messageBase=718;
  cartouche(game,225,messageBase,422,25,foot(game));
  const helper=label(game,'',225,messageBase,18,0xffeccb,false,foot(game));
  const lesson=firstWatchGuide(game,w,!w.autoplay && !front);
  const drum=!front && !w.autoplay?mountSaluteDrum(game,w,beat):null;
  const firstMessage=()=>drum?.message() || lesson.message() || (fullSalute?w.text('rowSalute',{n:countWord(rules.maxBounces,w.language)}):speaking>0?keeperLine(w,'start'):
    state.ammoSpent===0?w.text('hintCorridor'):front?w.text('hintDrag'):w.text('currentTube',{name:tubeName(w)}));
  helper.text=firstMessage();
  const mountFire=()=>mainButton(game,w,w.text(resumed||savedAtGate?'continue':'fire'),
    {...firePad,size:26,layer:foot(game)},savedAtGate?continueAtGate:fire);
  let primary=front?undefined:mountFire();
  let locale=w.language, wording=aimWords(w);
  const angleValue=()=>Math.round(state.aimAngle)+'°';
  const angleCaption=()=>wording.angle.replace('{n}',angleValue());
  readScene(w,()=>[w.text('wave',{n:state.wave}),content.waves[state.wave-1][w.language],w.text('turn',{n:state.turn}),w.text('gateHp',{n:state.hp}),
    countText(w,'shotsLeft',{n:state.ammo}),angleCaption(),helper.text].join(' · '));
  function visitWorkshop() {
    if (!front || transitioning) return;
    transitioning=true; dispose(); sound(game,'click'); void w.scenes.goto('workshop');
  }
  if (front) {
    // Wing attaches front controls after setup. Keep its dialog actions and localized
    // names, giving the utility row the same secondary weight as the rest of the booth.
    game.after(0,()=>{
      if(w.scenes.current!=='title') return;
      // Wing's own front and its accessibility projection are now mounted.
      // A control created in the boot setup cannot yet register its reader name.
      primary=mountFire();
      const native:PlayButton[]=[];
      for(let i=0;i<game.ui.numChildren;i++) {
        const node=game.ui.getChildAt(i) as PlayButton;
        if(node.y===770 && node.label?.text) native.push(node);
      }
      const labels=native.map(node=>node.label.text);
      for(const node of native) game.remove(node);
      const [settings=w.text('settings'),credits=w.text('credits')]=labels.slice(-2);
      const shopWord=gameRows<{id:string;shortZh:string;shortEn:string}>(w,'strings').find(row=>row.id==='workshop')!;
      const links:{text:string;tap:()=>void}[]=[
        {text:w.language==='en'?shopWord.shortEn:shopWord.shortZh,tap:visitWorkshop},
        {text:settings,tap:()=>w.settings.open()},
        {text:credits,tap:()=>w.credits()}
      ];
      if(savedAtGate) {
        links.unshift({text:w.text('start'),tap:fire});
      }
      const spacing=links.length===4?107:139;
      links.forEach((link,i)=>w.ui.button(link.text,{
        x:225+(i-(links.length-1)/2)*spacing,y:764,width:spacing-6,height:64,
        size:19,role:'text',layer:foot(game)
      },link.tap));
    });
  }
  // The same two-degree increments as a keyboard tap are reachable with one
  // thumb, switch activation or a screen reader. No precision drag is required.
  cartouche(game,100,668,178,66,foot(game));
  const knobs:Sprite[]=[];
  const turn=label(game,w.text('turn',{n:state.turn}),100,655,18,0xffeccb,false,foot(game),true);
  const angleLabel=label(game,angleValue(),100,682,20,0xffca63,true,foot(game),true);
  for (const side of [-1,1] as const) {
    const knob=game.sprite(v=>{
      v.beginFill(0x172235,.001).drawRect(-32,-32,64,64).endFill();
      v.lineStyle(1.5,0xd9a55c).beginLinearGradientFill(0,-22,0,22,[{offset:0,color:0x47617f},{offset:.5,color:0x26364f},
        {offset:1,color:0x141d2f}]).drawCircle(side*5,0,21).endFill();
      v.lineStyle(3.2,0xffd98c).moveTo(side,-8).lineTo(side*10,0).lineTo(side,8);
    },foot(game));
    knob.x=100+side*56;knob.y=668;
    knobs.push(knob);
    const nudge=()=>{
      if(resumed) return;
      if(!game.reducedMotion) w.juice.squash(knob,.88,.88,.12);
      if(!ready()) {notice(game,w,blockReason());return;}
      nudgeAim(side);
      angleLabel.text=angleValue();
      sound(game,'aim');
    };
    game.onTap(knob,nudge);
    readAimButton(side,knob.x,()=>side<0?wording.left:wording.right,ready,()=>resumed||w.pause.paused,nudge);
    knob.visible=!resumed;
  }
  const threshold=rules.rowY+rules.gateRow*rules.rowPitch;
  const warning=mountPrint(game,w,'ui-breach',{x:121,y:threshold,width:30,height:30,role:'gate-warning'});
  warning.visible=false;
  if(!front) mountPauseSeal(game,w);
  const updateRack=front?()=>{}:mountTubeRack(game,w,switchTo,id=>{
    if(!ready()) return blockReason();
    if(id===state.selectedTube) return w.text('tubeEquipped');
    return state.phase==='cleared' && !state.pendingIgnitionIds.includes(id)?w.text('settlingWave'):'';
  });
  // Wing's device-aware hint strip appears only during the first playable turn.
  const phone=typeof matchMedia==='function'?matchMedia('(any-pointer: coarse), (max-width: 449px)'):null;
  const hints=!w.autoplay && !front && !phone?.matches && game.width<=game.canvas.clientWidth && Object.keys(state.inventory).length===1 && state.turn===1 && state.ammoSpent<=1
    ? game.hints([{action:w.text('fire'),key:'space',pad:'a',touch:w.text('hintRelease')}]) : null;
  let hintEnded=false;
  let previousDisplay='';
  const world=makeStreetPhysics({
    travel:art.travel,
    curved:preview.curved,
    weapon(mark){
      preview.impact(mark.stage,!!state.shot?.projectiles.some(p=>p.generation===1),
        !!mark.continues,mark.points.length,mark.bounces??0);
      art.weapon(mark);
    },
    bounce(p,obstacle,face) {
      drum?.contact(p,face);
      art.bounce(p,obstacle,face);
    },
    bloom:art.bloom,
    corridor:art.corridor,
    salvo(_p,rowY,face) {
      fullSalute=true;
      art.salvo(face,rowY);
      helper.text=firstMessage();
    },
    hit(id,x,y,damage,killed,last,salvo) {
      didHit=true;
      art.hit(id,x,y,damage,killed,last,salvo);
      if(killed || salvo) light(x,y,last || !!salvo);
      if(last) {
        // The time scale slows every battlefield tween and ribbon as well as physics. The
        // hold below uses real elapsed time, so a fast automatic preview sees the same beat.
        // 末妖离场时下调引擎时钟；计时结束还原倍率，收弹和结算仍沿用同一物理步序。
        const slowLength=w.autoplay?(state.wave>1?.1:state.runId>1?.55:1):1;
        slow=game.reducedMotion?0:feel(w,'slowTime')*slowLength;
        if (slow>0) game.timeScale=feel(w,'slowScale');
      }
    },
    settled() {
      preview.settled();
      if(encoreFlight) { finishing=.55; save(w,'win'); return; }
      if (!didHit) {
        sound(game,'miss');
        w.emitEvent('miss',tubeName(w));
      }
      if(state.hp<knownHp) {
        sound(game,'breach');
        leap(game,'−'+(knownHp-state.hp),225,616,46,0xff8a72);
        if(!game.reducedMotion) game.flash(0xa33239,.12);
      } else if (state.turn!==knownTurn) sound(game,'step');
      if(state.turn!==knownTurn) lesson.advanced();
      knownTurn=state.turn; knownHp=state.hp;
      if(state.phase==='draft' || state.outcome!=='playing') {
        const cleared=state.outcome!=='lost';
        w.emitEvent(cleared?'milestone':'fail',cleared?w.text('wave',{n:state.wave}):w.text('loss'));
        if(cleared) {
          w.commercial.track('level_win',moment());
          const art=state.draftOffers.map(id=>{
            const card=content.upgrades[id];
            return (card.kind==='passive'?content.passives[card.target]:content.tubes[card.target]).slot;
          });
          warmPrints(game,w,['ui-slip',...art]);
        } else {
          w.commercial.track('level_lose',moment());
          w.commercial.track('run_lose',moment());
        }
        const hold=fullSalute?feel(w,'saluteHold'):feel(w,'finishHold');
        const holdLength=w.autoplay?(state.wave===1?(state.runId>1?.28:.35):.05):1;
        finishing=slow+hold*holdLength;
        if(!w.autoplay && !game.reducedMotion && !fullSalute) game.flash(cleared?0xf2bb67:0xa33239,.14);
        save(w,cleared?'draft':'loss');
      } else save(w,'level');
    }
  });

  function ready() {
    return !transitioning && !w.pause.paused &&
      (state.phase==='front' || state.phase==='aim' || awaitingEncore() || (front && resumed)) &&
      (resumed || art.settledFormation()) && !finishing;
  }
  function blockReason() {
    if(state.phase==='aim' && !finishing) return lesson.moving();
    return w.text(state.phase==='flight'||state.phase==='encore'?'waiting':'settlingWave');
  }
  function switchTo(id:string):boolean {
    if(front || !ready() || !selectTube(id)) return false;
    sound(game,'switch');
    helper.text=firstMessage();
    updateRack();
    save(w,'level');
    return true;
  }
  function beat() {
    if(disposed || transitioning || w.pause.paused || drum?.cue()!=='open' || !strikeDrum()) return;
    art.beat();
    drumSound(game);
    save(w,'level');
  }
  function fire() {
    if(!ready()) return;
    if(resumed) { transitioning=true; dispose(); resume(game,w); return; }
    if(front) beginPlay();
    const opening=state.ammoSpent===0;
    const encore=awaitingEncore();
    if(!(encore?fireEncore():fireShot())) return;
    lesson.released();
    if(w.autoplay && showingTubePatterns() && (opening || trajectoryInfo(state.aimAngle).enemyId)) preview.begin(content.tubes[state.selectedTube],opening);
    encoreFlight=encore;
    didHit=false; fullSalute=false;
    if(opening) {
      if(!front) openingLine();
      w.commercial.track('run_start',moment());
      w.commercial.track('level_start',moment());
      w.emitEvent('milestone',w.text('fire'));
    }
    if (!front) art.launch();
    save(w,'level');
    if(front) {
      transitioning=true;
      dispose();
      void w.scenes.goto('level');
    }
  }
  actions={aim:setAim,fire,select:switchTo,available:()=>ready() && (!w.autoplay || (art.signatureHold()<=0 && !preview.active())),visitWorkshop};

  // A cancelled native pointer must never commit a shot. Normal release is still consumed
  // exclusively by the routed Wing pointer snapshot, including touch/pen ownership.
  const inputLife=new AbortController();
  function cancelGrab() {grab=null;held=0;}
  game.canvas.addEventListener('pointercancel',e=>{if(e.isPrimary) cancelGrab();},{signal:inputLife.signal});
  globalThis.addEventListener?.('blur',cancelGrab,{signal:inputLife.signal});
  globalThis.addEventListener?.('pagehide',cancelGrab,{signal:inputLife.signal});
  function dispose() {
    if(disposed) return;
    disposed=true;
    inputLife.abort();
    world.dispose();
    art.dispose();
    actions=null;
    cleanup=null;
    game.timeScale=1;
    if(hints && !hintEnded){hints.dispose();hintEnded=true;}
  }
  cleanup=dispose;
  if(!front) w.pause.items([
    {text:w.text('save'),tap(){ if(save(w,'level')) notice(game,w,w.text('saved')); }},
    {text:w.text('workshop'),tap(){
      save(w,'level');w.pause.close();dispose();void w.scenes.goto('workshop');
    }},
    {text:w.text('leaveSaved'),leave:true,tap(){
      if(save(w,'level')) {w.pause.close();dispose();void w.scenes.goto('title');}
    }}
  ]);
  // Apply final pointer coordinates on the release frame as well. A tap on the battlefield chooses
  // a direction; the visible launch control or a second tap on the desk commits it. Returning a
  // drag to its origin cancels it. Native buttons own their own pointer presses.
  function controls(dt:number) {
    const canFire=ready();
    if(!canFire && drum?.cue()!=='open') {cancelGrab();return;}
    const keys=game.keys;
    const semantic=readerHasFocus();
    const pressed=!semantic && (keys.pressed('space')||keys.pressed('pad:a')||keys.pressed('enter'));
    if(!canFire) {
      cancelGrab();
      if(pressed) beat();
      return;
    }
    if(pressed) {fire();return;}
    const axis=semantic?0:keys.axis().x;
    if(Math.abs(axis)>.12) {
      const side=axis<0?-1:1;
      if(held===0) { nudgeAim(side);sound(game,'aim'); }
      else if(held>.18) setAim(state.aimAngle+side*rules.heldAnglePerSecond*dt);
      held+=dt;
    } else held=0;
    if(!front && !semantic) {
      const ids=Object.keys(state.inventory);
      for(let i=0;i<Math.min(4,ids.length);i++) if(keys.pressed(String(i+1))) switchTo(ids[i]);
      const cycle=keys.pressed('pad:l1')?-1:keys.pressed('pad:r1')?1:0;
      if(cycle && ids.length>1) switchTo(ids[(ids.indexOf(state.selectedTube)+ids.length+cycle)%ids.length]);
    }
    const p=game.pointer;
    // The controls keep their own presses. On a long screen they stand lower and the readouts higher than on the stage.
    const {head:up,foot:down}=shifts();
    if(p.pressed && p.y>146+up && p.y<714+down && !((p.y>=636+down && p.x<=188 || p.y>=627+down && p.x>=270))) {
      grab={x:p.x,y:p.y,angle:state.aimAngle,wasDrag:false,canDrag:p.y>=480};
      if(grab.canDrag) sound(game,'aim');
    }
    if(!grab) return;
    const dx=p.x-grab.x,dy=p.y-grab.y,dist=Math.hypot(dx,dy);
    if(grab.canDrag && (dist>=rules.thumbStart || grab.wasDrag)) {
      grab.wasDrag=true;
      setAim(thumbBearing(grab.angle,dx,dy));
      helper.text=dist>=rules.dragThreshold?w.text('hintRelease'):firstMessage();
    }
    if(p.released) {
      const start=grab; grab=null;
      if(start.wasDrag && Math.abs(dx)>=rules.thumbStart && Math.abs(state.aimAngle-start.angle)>=rules.thumbLearnAngle) lesson.steered();
      helper.text=firstMessage();
      if(start.wasDrag) {
        if(dist>=rules.dragThreshold) fire();
      } else if(Math.hypot(p.x-rules.originX,p.y-rules.originY)<53) fire();
      else if(p.y<rules.originY) {
        setAim(Math.atan2(p.x-rules.originX,rules.originY-p.y)*180/Math.PI);
        sound(game,'aim');
      }
    } else if(!p.down) {grab=null;helper.text=firstMessage();}
  }
  art.update(0);
  updateRack();
  if (!front && state.phase==='flight' && state.ammoSpent===1 && (state.shot?.age??1)<rules.step) {
    art.launch();
  }
  function openingLine() {
    if (openingRun===state.runId) return;
    openingRun=state.runId;
    speakKeeper(w,'start');
    speaking=1.8;
    helper.text=firstMessage();
  }
  if (!front && state.ammoSpent===1 && (state.shot?.age??1)<rules.step) openingLine();
  let lastFrame=performance.now();
  if(!front && w.autoplay && showingTubePatterns() && state.shot) preview.begin(content.tubes[state.selectedTube],state.ammoSpent===1);
  return function update(dt:number) {
    if (transitioning || w.pause.paused) return;
    if(locale!==w.language) {
      locale=w.language;wording=aimWords(w);
      game.canvas.setAttribute?.('aria-label',w.text('title'));
    }
    const openingSalute=state.runId===1 && state.wave===1 && state.ammoSpent===1;
    const ignition=art.ignitionHold()>0;
    const showcase=openingSalute || ignition || preview.slowFlight();
    const ordinary=w.autoplay && !front?(ignition?1:openingSalute?2.2:preview.slowFlight()?1.8:24):1;
    if (slow<=0) game.timeScale=ordinary;
    const now=performance.now();
    const real=Math.min(.12,Math.max(0,(now-lastFrame)/1000));
    lastFrame=now;
    preview.frame(real);
    if(!front && state.outcome==='playing') state.playSeconds+=real;
    if(speaking>0) {
      speaking=Math.max(0,speaking-real);
      if(!speaking) helper.text=firstMessage();
    }
    if (slow>0) {
      slow=Math.max(0,slow-real);
      if(slow===0) game.timeScale=ordinary;
    }
    if(finishing>0) {
      finishing=Math.max(0,finishing-real,art.signatureHold());
      if(!finishing && preview.active()) finishing=rules.step;
      if(!finishing) {
        transitioning=true;
        dispose();
        void w.scenes.goto(state.outcome==='lost'?'loss':state.outcome==='won'?'win':'draft');
        return;
      }
    }
    if(!front && (state.phase==='draft' || (state.outcome!=='playing' && !awaitingEncore() && state.phase!=='encore')) && !finishing) finishing=.45;
    controls(real);
    if(transitioning) return;
    if(!front || !resumed) {
      // Ordinary preview shots run the same Egret contact solver with a larger
      // fixed-step budget. Opening rail strikes and first ignition stay visible.
      const fast=w.autoplay && !front && !!state.shot && !showcase && art.ignitionHold()<=0;
      if(fast) {
        // Armored formations have more simultaneous impact marks. Leave more
        // render frames between those volleys so the paper bursts can clear.
        const volley=rules.ammo;
        for(let i=0;i<volley;i++) {
          const shot=state.shot!;
          while(state.shot===shot) world.advance(rules.step);
          if(i+1===volley || !releasePreviewFollowup() || preview.active()) break;
          // An expired turn has moved the ranks before the next shell fires.
          art.update(0);
        }
      } else world.advance(preview.slowFlight()?preview.seconds(real,game.timeScale):dt);
    }
    flutter(dt);
    // 仅借实际拖距做蓄势，松手条件、角度和弹速仍由原输入及物理步决定。
    const pull=grab?.wasDrag?Math.hypot(game.pointer.x-grab.x,game.pointer.y-grab.y)/rules.dragThreshold:0;
    art.update(preview.slowFlight()?preview.seconds(real,game.timeScale):dt,real,pull);
    updateRack();
    const canFire=ready();
    lesson.draw(canFire);
    const angle=angleValue();
    if(angleLabel.text!==angle) angleLabel.text=angle;
    warning.visible=!front && state.enemies.some(enemy=>enemyPoint(enemy).y>=threshold-rules.rowPitch);
    drum?.update(real);
    const cue=drum?.cue();
    const stamp=[w.language,state.turn,state.phase,canFire,cue].join('/');
    if(stamp!==previousDisplay) {
      previousDisplay=stamp;
      for(const knob of knobs) knob.alpha=canFire?1:.5;
      if(turn) turn.text=w.text('turn',{n:state.turn});
      if(grab===null) helper.text=firstMessage();
      if(drum && primary) primary.sprite.visible=cue!=='open' && cue!=='locked';
      if(hints && !hintEnded) {
        const action=drum && cue==='open'?drum.action:canFire?w.text('fire'):'';
        hints.set(action?[{action,key:'space',pad:'a',touch:cue==='open'?action:w.text('hintRelease')}]:[]);
      }
      if(!front && !canFire) {
        primary?.disable(blockReason());
      } else if(primary) {
        primary.text=w.text(resumed||savedAtGate?'continue':'fire');
        primary.enable();
      }
    }
    if(hints && !hintEnded && (state.turn>1 || phone?.matches || game.canvas.clientWidth<game.width)) {hints.dispose();hintEnded=true;}
  };
}

export function registerLevel(wing:WingContext):void {
  let tick:((dt:number)=>void)|null=null;
  wing.scenes.register('title',{label:wing.text('title'),icon:'🏮',pause:false,front:{y:770,resume(game,w){cleanup?.();resume(game,w);}},
    setup(game,w) { tick=enterStreet(game,w,true); },
    update(seconds) {tick?.(seconds);}
  });
  wing.scenes.register('level',{label:wing.text('goStreet'),icon:'🧨',
    setup(game,w) { tick=enterStreet(game,w,false); },
    update(seconds) {tick?.(seconds);}
  });
}
