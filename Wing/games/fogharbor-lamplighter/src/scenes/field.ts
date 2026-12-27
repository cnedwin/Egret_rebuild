import { artSlot } from '../artSlot.ts';
import { lampwright, contactInk, damageLabelX } from './lampwright.ts';
import { actorArt } from '../actorArt.ts';
// Rendering and input are adapters. The same fixed-step combat rules also run without Egret.
import type { PlayGame } from '@egret/2d';
import type { ShaderFilter2D } from '@egret/engine/shader2d';
import type { WingContext } from '@egret/wing/runtime';
import { music, sfx, speakKeeper } from '../audio.ts';
import { autoplayRescue, chooseAutoplayCard, followDischarge, showAutoplayDraft, steer, tour, voyagePlaybackSpeed } from '../autoplay.ts';
import { data } from '../data.ts';
import { movement, resetStick, suspendStick } from '../input.ts';
import { step } from '../rules.ts';
import { requireSavedReceipt } from '../economy.ts';
import { finishGame, goto, pendingDraftSave, saveGame, takeDraftCard } from '../session.ts';
import { cameraCenter } from '../tides.ts';
import { damageFigures } from './damageFigures.ts';
import { dischargeTrace } from './dischargeTrace.ts';
import { keepTexture } from './effectTexture.ts';
import { makeReadings } from './readings.ts';
import { inSight, sightOf } from './sight.ts';
import { lamplight, nightfall, softSpot } from './softLight.ts';
import { backdrop, onStage } from './view.ts';
import { button, cream, gold, ink, mist, navigation, type } from './paper.ts';
import { H, W } from '../stage.ts';
import { state, type Run, type Point } from '../state.ts';
import { makeEvolutionView } from './evolutionView.ts';
import { makeEncounterView } from './encounterView.ts';
import { guardLeft, beacons } from '../beacons.ts';
import { makeBeaconView } from './beaconView.ts';
import { harborAir } from './harborAir.ts';
import { lampShaders, loadLampShaders } from './lampShaders.ts';
import { makeShore } from './shore.ts';
import { makeSwarm,spriteSheetBatch } from './swarm.ts';
import { makeTideSignals } from './tideSignals.ts';
import { loadGearArt } from './gearArt.ts';
import { makeWeaponEffects } from './weaponEffects.ts';
import { starRiver } from './starRiver.ts';
import { openDraft } from './draft.ts';
import { makeFieldHud } from './fieldHud.ts';
import { openRescue, showRelight } from './rescueView.ts';
import { rescueSession, type RescueStatus } from '../rescueSession.ts';

const TICK = 1 / 30;
const frostRadius = 6;
const salt = 0xaff8e7;
const amber = 0xffc574;
type CombatEvent = ReturnType<typeof step>[number];

function frameCamera(game:PlayGame,run:Run){
  const center=cameraCenter(run);
  game.view.x=center.x-W/2;game.view.y=center.y-H/2;
}

function visible(game: PlayGame, point: Point) {
  return inSight(sightOf(game), point.x, point.y, 34);
}

// Keep the first frame independent of the texture queue, including on a cold start.
function departureLight(game: PlayGame, wing: WingContext) {
  const light = game.sprite(g => {
    for (const side of [-1, 1]) {
      g.lineStyle(1, gold, .55).moveTo(side * 32, 0).lineTo(side * 138, 0).endFill()
        .beginFill(gold).drawCircle(side * 32, 0, 2).endFill();
    }
    g.lineStyle(2, gold).drawCircle(0, -16, 6).endFill()
      .beginFill(0x15434b).drawRoundRect(-13, -13, 26, 30, 8).endFill()
      .lineStyle().beginFill(gold).drawRoundRect(-8, -9, 16, 22, 5).endFill()
      .beginFill(cream).drawCircle(0, 2, 5).endFill()
      .beginFill(gold).drawRect(-16, -15, 32, 3).drawRect(-16, 16, 32, 3).endFill();
  }, game.ui);
  light.x = W / 2;
  light.y = H / 2 - 53;
  light.touchEnabled = light.touchChildren = false;
  const zh = wing.language === 'zh';
  const label = zh ? '正在点亮引航灯…' : 'Lighting the beacons…';
  wing.tag(light, { id: 'departure-light', label, role: 'status' });
  // A transient view keeps the voyage's editable text and button numbers stable.
  const words = game.show({
    area: 'screen', label, root: { type: 'panel', width: 'fill', height: 'fill', children: [
      { type: 'text', text: data.map[wing.language], anchor: 'center', y: 6, align: 'center',
        size: 32, color: cream, bold: true, fontFamily: zh ? 'SimSun' : 'Georgia' },
      { type: 'text', text: label, anchor: 'center', y: 48, align: 'center',
        size: 19, color: mist, fontFamily: 'Microsoft YaHei UI' }
    ] }
  });
  return () => { words.close(); game.remove(light); };
}

function makeField(game: PlayGame, wing: WingContext, run: Run) {
  requireSavedReceipt(run);
  frameCamera(game, run);
  game.world.x=-game.view.x;game.world.y=-game.view.y;
  const fieldScope=wing.scenes.scope;
  const lens=game.sprite();
  // The browser keeps submitting frames while setup awaits the artwork. Keep the
  // unfinished sea and HUD out of those frames without pausing the held pointer.
  lens.visible=false;
  const layer=()=>game.sprite(undefined,lens);
  const terrain=layer(),dusk=layer(),groundLight=layer(),gemsLayer=layer(),omenFloor=layer(),foeLayer=layer();
  const river=starRiver(game,gemsLayer,data.rules.gemCap,fieldScope);
  const champions=layer(),plate=layer(),heroLayer=layer(),lightning=layer(),zone=layer();
  const numbers=damageFigures(game,layer(),fieldScope),readings=makeReadings(game,fieldScope);
  // The readings and signals of a voyage. They go together when a choice is laid over the field.
  const chrome=game.sprite(undefined,game.ui);
  chrome.visible=false;
  plate.visible=false;
  const shore=makeShore(game,wing,terrain);
  const air=harborAir(game,groundLight,layer(),fieldScope);
  const beaconView=makeBeaconView(game,wing,groundLight);
  const cardArt=loadGearArt(game,wing);
  const drawWeapons=makeWeaponEffects(game,lightning,cardArt,omenFloor);
  const swarm=makeSwarm(game,wing,foeLayer,fieldScope);
  const signals=makeTideSignals(game,wing,zone,chrome);
  const artLoads:Promise<unknown>[]=[numbers.ready,readings.ready,air.ready,beaconView.ready,cardArt.ready,shore.ready,swarm.ready,signals.ready,river.ready];
  void loadLampShaders(game);
  const hero = actorArt(wing,data.character.slot, { layer: heroLayer, x: 0, y: 0,
    width: 44, height: 51, label: data.character[wing.language], role: 'player', fallbackDraw: () => {} });
  const joints=data.character.id==='cen' ? lampwright(game,wing,heroLayer,hero) : undefined;
  if(joints)artLoads.push(joints.ready);
  const marks=contactInk(game,zone);
  const encounters=makeEncounterView(game,wing,omenFloor,champions,chrome,readings);
  const pickupSizes=new Map(data.pickups.map(row=>[row.id,row.size]));
  const dropBatches=new Map<string,ReturnType<typeof spriteSheetBatch>>();
  for(const drop of data.pickups.filter(d=>d.kind==='xp' || d.id==='coin')){
    const url=artSlot(wing,drop.slot);
    if(url)artLoads.push(game.browser.loadTexture(url).then(lease=>{
      if(!keepTexture(fieldScope,lease))return;
      dropBatches.set(drop.id,spriteSheetBatch(fieldScope,gemsLayer,lease,data.rules.gemCap));
    }));
  }

  // Away from the lamp the sea floor falls into the night. The dusk lies under every light, star and enemy, so it takes
  // nothing from what the player has to see; the lamp opens a warm ring in it.
  nightfall(game,dusk,0x020c15,130,700,.66);
  const glow=game.sprite(undefined,groundLight);
  softSpot(game,glow,lamplight,236,180,{strength:.6});
  const footing=softSpot(game,groundLight,0x040c12,27,11,{strength:.9,light:false});
  const arcs=dischargeTrace(game,game.sprite(undefined,lightning),390,fieldScope);
  artLoads.push(arcs.ready);
  const guardHalo=game.sprite(g=>{
    g.lineStyle(3.2,0x96e7cf,.43).drawCircle(0,0,29).endFill()
      .lineStyle(1.1,0xf6dfa0,.98).drawCircle(0,0,27).endFill();
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4;
      g.lineStyle(1.5,0xf6dfa0,.85).moveTo(30*Math.cos(a),30*Math.sin(a))
        .lineTo(34*Math.cos(a),34*Math.sin(a)).endFill();
    }
  },zone);
  guardHalo.visible=false;
  // A window that is longer or higher than the stage shows water that the rules leave empty. Fog stands over it, so
  // nothing appears there out of the clear.
  backdrop(game,wing,(p,s)=>{
    const mist=0x061a26,thin=[{offset:0,color:mist,alpha:0},{offset:.3,color:mist,alpha:.26},{offset:1,color:mist,alpha:.9}];
    const end=s.x+s.width,foot=s.y+s.height;
    if(s.x<-1)p.beginLinearGradientFill(30,0,s.x,0,thin).drawRect(s.x,s.y,30-s.x,s.height).endFill()
      .beginLinearGradientFill(W-30,0,end,0,thin).drawRect(W-30,s.y,end-W+30,s.height).endFill();
    if(s.y<-1)p.beginLinearGradientFill(0,30,0,s.y,thin).drawRect(s.x,s.y,s.width,30-s.y).endFill()
      .beginLinearGradientFill(0,H-30,0,foot,thin).drawRect(s.x,H-30,s.width,foot-H+30).endFill();
  });
  game.ui.setChildIndex(chrome,game.ui.numChildren-1);
  const hud = makeFieldHud(game, wing, run, cardArt, chrome, readings);
  const fusion=makeEvolutionView(game,wing,cardArt,lens,plate,zone);
  // While a choice is laid over it, the field stands still behind frosted glass. A host that leaves filters out shows it
  // sharp under the same dark sheet.
  // When the light takes the keeper in, its rim runs over the whole figure and fades: a filter costs a pass of its own, so it
  // marks the moment and not the whole stay. After a rescue it stays as long as the lamp protects.
  const rimSeconds=1.1;
  let keeperRim:ShaderFilter2D|undefined,litAt=-9,sheltered=false;
  function lightKeeper() {
    const rescued=run.reviveProtectionLeft,guard=Math.max(rescued,guardLeft(run)),shaders=lampShaders(game);
    if(guard>0 && !sheltered)litAt=realTime;
    sheltered=guard>0;
    const shown=rescued>0?Math.min(1,rescued*2):sheltered?Math.min(1,2*(1-(realTime-litAt)/rimSeconds)):0;
    if(!(shown>0) || !shaders || run.phase==='rescue'){if(heroLayer.filters)heroLayer.filters=null;return;}
    keeperRim??=shaders.rim(0xffe0a0);
    keeperRim.uniforms.strength=shown*(game.reducedMotion?.75:.82+.18*Math.sin(realTime*6));
    if(!heroLayer.filters)heroLayer.filters=[keeperRim];
  }
  let frost=0,frosted=false;
  function cover(on:boolean){
    hud.cover(on);frosted=on;
    if(!on){frost=0;lens.renderEffect=undefined;}
  }
  function frostOver(dt:number){
    if(!frosted || frost===frostRadius)return;
    frost=game.reducedMotion?frostRadius:Math.min(frostRadius,frost+dt*frostRadius/.16);
    lens.renderEffect={blurRadius:Math.round(frost)};
  }
  artLoads.push(fusion.loaded);
  const pulseShot={id:0,shown:false,until:0};
  let showWhaleUntil=0;
  interface Bolt { points: Point[]; remaining: number }
  interface Ring { x: number; y: number; r: number; age: number; life: number; color: number }
  const bolts: Bolt[] = [];
  const rings: Ring[] = [];
  let whaleEnraged=false;
  let lastHeroAction=-1, lastNotice=-1;
  const lastSound = new Map<string, number>();
  let realTime = 0, accumulator = 0, nextSteer = -1, footfall = run.distanceWalked;
  let move: Point = { x: 0, y: 0 };
  if(wing.autoplay && tour.helm?.id===run.id && tour.helm.time===run.time){
    move=tour.helm.move;nextSteer=tour.helm.nextSteer;
  }
  tour.helm=undefined;
  let lastPopup = -1, lastBurst = -1, lastShake = -1;
  let leaving = false;
  let draft: ReturnType<typeof openDraft> | null = null;
  let rescue: ReturnType<typeof openRescue> | null = null;
  let rescueAge=0, rescueStatus:RescueStatus='ready';
  const activeRescue=()=>!leaving && fieldScope.state==='open' && wing.scenes.current==='field';
  const choice=rescueSession(wing,run,activeRescue,value=>{
    rescueStatus=value;
    rescue?.setStatus(value);
  },()=>{
    rescue?.close(); rescue=null;cover(false);
    resetStick();
    wing.act(hero,'cheer');
    showRelight(game,wing,run.x-game.view.x,run.y-game.view.y-16);
    music(game,run.bossSpawned&&!run.bossDefeated?'whale':run.strongAlive?'surge':data.map.music);
    wing.emitEvent('milestone',wing.text('rescueRelit',{hp:run.hp}),{reviveUsed:1,seconds:run.time});
    paintedAt=-1;paint(0);
  },endVoyage);

  function endVoyage() {
    if(leaving)return;
    leaving=true;
    rescue?.close();rescue=null;
    hud.close();resetStick();game.timeScale=1;
    finishGame(wing);
    void goto(game,wing,'end');
  }
  function offerRescue() {
    if(rescue)return;
    resetStick();accumulator=0;game.timeScale=1;
    music(game,'lost');
    cover(true);
    rescue=openRescue(game,wing,choice.watch,choice.settle);
    if(!saveGame(wing))game.toast(wing.text('saveFailed'));
  }

  function chooseFromBench() {
    if (draft) return;
    suspendStick(true);
    accumulator = 0;
    game.timeScale = 1;
    cover(true);
    draft = openDraft(game,wing,() => {
      draft?.close();
      draft = null;cover(false);
      suspendStick(false);
      // A second pending choice is dealt by the next update after this input has finished.
    },cardArt);
  }

  function sound(name: string, interval: number) {
    if (realTime - (lastSound.get(name) ?? -5) < interval) return;
    lastSound.set(name, realTime);
    sfx(game, name);
  }

  function wire(from: Point, to: Point, id: number) {
    if (bolts.length >= 30) bolts.shift();
    const dx = to.x - from.x, dy = to.y - from.y, span = Math.hypot(dx, dy) || 1;
    const points: Point[] = [from];
    const count = Math.max(2, Math.min(13, Math.ceil(span / 19)));
    for (let i = 1; i < count; i++) {
      const offset = Math.sin(id * 7.61 + i * 17.16) * Math.min(9, span * 0.1);
      points.push({ x: from.x + dx * i / count - dy * offset / span,
        y: from.y + dy * i / count + dx * offset / span });
    }
    points.push({ x: to.x, y: to.y });
    bolts.push({ points, remaining: 0.19 });
  }

  function ring(x: number, y: number, r: number, life: number, color: number) {
    if (rings.length >= 14) rings.shift();
    rings.push({ x, y, r, age: 0, life, color });
  }

  function witness(text:string){wing.emitEvent('milestone',text,{seconds:run.time});}

  function event(e: CombatEvent) {
    const onScreen=visible(game,e);
    if(e.type==='pulseHit'||e.type==='pulseRelease')fusion.record(e);
    // A cast has one network and one sound; real hits still travel through ordinary combat rules.
    if(e.castId!==undefined && (e.type==='hit'||e.type==='gem' || e.type==='kill'&&!data.encounters.some(row=>row.enemy===e.enemy)))return;
    if(wing.autoplay && e.type==='gem' && realTime-lastBurst<.065)return;
    switch (e.type) {
      case 'downed':
        wing.act(hero,'die');
        break;
      case 'evolutionStart': {
        const row=data.evolutions.find(v=>v.weapon===e.weapon);
        if(row){witness(row[wing.language]);wing.commercial.track('weapon_evolved',{id:row.id,seconds:run.time});}
        sound('fuse',.1);speakKeeper(wing,run.characterId,'fuse');wing.act(hero,'cheer');break;
      }
      case 'pulseWindup':
        sound('fuse',.22);break;
      case 'pulseRelease':
        sound('discharge',.25);wing.act(hero,'attack');
        if(!game.reducedMotion)ring(run.x,run.y,118,data.rules.chargeSweep,amber);
        if(!game.reducedMotion){game.shake(2,.12);game.flash(0xb9e8cf,.075);}
        break;
      case 'pulseEnd':
        if((e.value??0)>0){
          numbers.show('×'+e.value,run.x,run.y-62,{color:0xffc65c,size:Math.min(58,34+(e.value??0)*.16),rise:26,life:1.15});
          if((e.value??0)>=data.rules.chargeThreshold)witness((data.evolutions.find(v=>v.weapon===e.weapon)?.[wing.language]??'')+' × '+e.value);
        }
        if(run.galaxy)sound('stars',.45);
        break;
      case 'galaxyEnd':
        sound('star-land',.3);if(!game.reducedMotion)ring(run.x,run.y,43,.25,salt);break;
      case 'attack': {
        const weapon=data.weapons.find(row=>row.id===e.weapon);
        if(realTime-lastHeroAction>=0.12){wing.act(hero,'attack');joints?.strike();lastHeroAction=realTime;}
        if(weapon && weapon.kind!=='mark')sound(weapon.sound,0.085);
        if (weapon?.kind==='ring') ring(run.x,run.y,e.value ?? 86,0.32,amber);
        else if (weapon?.kind==='chain' && onScreen && bolts.length<12) {
          // Only the first segment comes from the lamp. Bounces still connect
          // the actual hit positions so the line never jumps back to the hero.
          const first=joints?.active && (e.fromX??run.x)===run.x && (e.fromY??run.y)===run.y;
          const origin=first ? {x:run.x+run.facing*18,y:run.y-36} :
            {x:e.fromX??run.x,y:(e.fromY??run.y)-8};
          wire(origin,{x:e.x,y:e.y-8},e.targetId??1);
        }
        break;
      }
      case 'return':
        if(visible(game,e)) sound('knife-return',0.08);
        break;
      case 'impact':
        if (visible(game,e)) {
          const weapon=data.weapons.find(row=>row.id===e.weapon);
          const lead=weapon?.kind==='mark';
          ring(e.x,e.y,e.value??30,lead?0.32:0.18,lead?amber:salt);
          if (lead && realTime-lastBurst>0.09) {
            lastBurst=realTime;
            game.burst(e.x,e.y,{color:amber,count:9,life:0.23*game.timeScale,speed:105,size:2.5});
            sound(weapon!.sound,0.14);
          }
        }
        break;
      case 'hit':
        if(onScreen)marks.hit(e.x,e.y,realTime);
        encounters.act(e.targetId,'hit');
        if(onScreen) swarm.act(e.targetId,'hit',realTime);
        if (visible(game,e) && realTime - lastPopup >= 0.065) {
          lastPopup = realTime;
          const y = e.y - 22, amount = e.value ?? 0;
          const { left, right } = sightOf(game);
          const x = left + damageLabelX(e.x - left, y, run.x - left, run.y, right - left);
          numbers.show(wing.text('field.number', { n: amount }), x, y, { color: amount >= 100 ? 0xffb347 : 0xfff0c4,
            size: 19 + Math.min(17, Math.sqrt(amount) * 1.05), rise: 24 });
        }
        sound('hit',0.12);
        break;
      case 'kill': {
        encounters.act(e.targetId,'die');
        encounters.fall(e.targetId);
        const elite=data.encounters.find(row=>row.enemy===e.enemy);
        if(elite){
          signals.announce(wing.language==='zh'?elite.fallZh:elite.fallEn);
          sound(elite.rank==='boss'?'whale-fall':'bronze-break',.2);
          wing.emitEvent('milestone',elite[wing.language],{eliteKills:run.eliteKills,bossHp:run.bossHp});
          wing.commercial.track('encounter_defeated',{enemy:elite.enemy,seconds:run.time});
          if(!run.strongAlive)music(game,data.map.music);
        }
        if(onScreen) swarm.act(e.targetId,'die',realTime);
        if(onScreen && !elite)swarm.fall(e.enemy,e.x,e.y,e.x<run.x?1:-1,run.foes.length>90);
        if (!(e.castId && game.reducedMotion) && visible(game,e) && realTime - lastBurst > 0.055) {
          lastBurst = realTime;
          game.burst(e.x,e.y - 5,{ color: salt, count: 6, life: 0.26 * game.timeScale, speed: 74, size: 1.8 });
          ring(e.x,e.y - 5,19,0.18,salt);
        }
        if (run.kills === 1 && !game.reducedMotion) game.shake(2, 0.11);
        sound('break',0.15);
        if(onScreen && realTime-lastNotice>.10){
          lastNotice=realTime;wing.emitEvent('hit',data.enemies.find(f=>f.id===e.enemy)?.[wing.language]??wing.text('repelled'),{id:e.targetId});
        }
        break;
      }
      case 'hurt':
        joints?.hurt();
        wing.act(hero,'hit');
        swarm.act(e.targetId,'attack',realTime);
        sound('hurt',0.13);
        if (realTime - lastShake >= 0.25) {
          lastShake = realTime;
          if(!game.reducedMotion){ game.shake(2,0.12); game.hitStop(0.045); }
        }
        ring(run.x,run.y,35,0.20,0xff9a69);
        wing.emitEvent('miss',data.character[wing.language]);
        break;
      case 'gem':
        if(!e.castId || !game.reducedMotion)ring(run.x,run.y - 5,16,0.14,salt);
        sound('gem',0.075);
        break;
      case 'beacon': {
        const crossing=e.value===beacons.length;
        const label=wing.language==='zh'?'引航灯':'Beacons';
        wing.emitEvent('milestone',label+' '+e.value+'/'+beacons.length,{seconds:run.time,beaconsLit:e.value});
        sound(crossing?'departure':'relight',.18);
        if(crossing && !game.reducedMotion){
          joints?.strike();
          ring(e.x,e.y-28,48,.47,amber);
          ring(e.x,e.y,85,.65,salt);
        }
        if(run.phase==='field')saveGame(wing);
        break;
      }
      case 'level':
        wing.act(hero,'cheer');
        ring(run.x,run.y,76,0.34,amber);
        sound('level',0.20);
        break;
      case 'encounterWarning':
        if(data.enemies.find(row=>row.id===e.enemy)?.rank==='boss'){signals.announce(wing.text('whale.warning'));sound('whale',1);music(game,'whale');}
        break;
      case 'encounterStart': {
        const row=data.encounters.find(row=>row.enemy===e.enemy);
        if(!row)break;
        signals.announce(row[wing.language]+' · '+(wing.language==='zh'?row.hintZh:row.hintEn));
        sound(row.rank==='elite'?'tide':'whale',.45);music(game,row.rank==='elite'?'surge':'whale');
        wing.emitEvent('milestone',row[wing.language],{at:run.time});
        if(row.rank==='boss')showWhaleUntil=realTime+.5;
        saveGame(wing);
        break;
      }
      case 'specialWindup': {
        const current=run.foes.find(f=>f.id===e.targetId);
        const move=data.encounters.find(c=>c.enemy===e.enemy)?.moves.find(m=>m.kind===current?.hazard?.kind);
        if(move && current?.rank==='elite')signals.announce(move[wing.language]+' · '+(wing.language==='zh'?move.hintZh:move.hintEn));
        if(onScreen)sound('brass-ready',.35);
        break;
      }
      case 'specialStrike':
        encounters.act(e.targetId,'attack');
        if(onScreen)sound('deep-strike',.30);
        break;
      case 'belly':
        sound('belly',.35);break;
      case 'bag':
        if(e.pickup==='coin' && realTime-(lastSound.get('coin')??-5)<.12)break;
        numbers.show('+'+e.value,run.x,run.y-40,{color:0xffd27a,size:25,rise:30,life:.8});
        ring(run.x,run.y,30,.26,amber);sound('coin',.16);break;
      case 'formation':
        signals.announce(wing.text('tide.form'),e);sound('surge',0.5);
        wing.emitEvent('milestone',wing.text('tide.form'),{at:e.value});
        break;
      case 'tide':
        signals.announce([wing.text('tide.reveal',{n:run.ring}),...data.landmarks.filter(p=>p.ring===run.ring).map(p=>p[wing.language])].join(' · '));sound('tide',0.4);
        break;
      case 'windup':
        if(onScreen){swarm.act(e.targetId,'attack',realTime);sound('windup',0.45);}
        break;
      case 'wave':
        sound('tide',0.35);
        saveGame(wing);
        break;
    }
  }

  let paintedAt=-1,paintedClock=0,compactUntil=-1;
  let previousTravel = run.distanceWalked;
  function poseKeeper(frameDt: number) {
    if (!joints) return beaconView.guideFrom(run);
    // Sample the last completed stride between ticks. Never move the hit box or
    // extrapolate travel beyond the distance allowed by the simulation.
    const speed = Math.hypot(run.vx, run.vy);
    const blend = wing.autoplay || run.phase !== 'field' || speed < 1
      ? 1 : Math.max(0, Math.min(1, accumulator / TICK));
    const travel = previousTravel + (run.distanceWalked - previousTravel) * blend;
    const wick=joints.draw(realTime,frameDt,travel,Math.min(1,speed/data.rules.walkSpeed),
      run.phase==='rescue',beaconView.lift,beaconView.light?.age);
    beaconView.guideFrom(run,wick);
  }
  function paint(realDt: number) {
    // World art follows collision. The articulated keeper also poses on intervening frames.
    if (paintedAt === run.time) {
      poseKeeper(realDt);
      return;
    }
    const frameDt = realDt;
    paintedAt=run.time;
    realDt=realTime-paintedClock;paintedClock=realTime;
    // Keep the full crowd and its warning geometry. After a slow crowded paint, briefly
    // share more actor skins and draw fewer ornamental star tails to avoid switching each tick.
    const crowded=run.foes.length>=160 || (run.galaxy?.pending??0)>=100;
    if(crowded && realDt>.042)compactUntil=realTime+1.15;
    const compact=crowded && realTime<compactUntil;
    frameCamera(game,run);
    const signs = zone.graphics.clear();
    shore.update(run,realDt);
    const opening=beaconView.paint(run,compact);
    air.paint(run,realDt,compact,opening,beaconView.light);
    swarm.paint(run,compact,beaconView.light);
    swarm.drift(realDt);
    encounters.paint(run,realDt);
    if(run.bossSpawned&&!run.bossDefeated&&!whaleEnraged){
      const whale=run.foes.find(f=>f.rank==='boss');
      if(whale && whale.hp<(whale.maxHp??whale.hp)*data.rules.bossEnrageFraction){
        whaleEnraged=true;game.music.intensity=.98;sound('whale',.65);
      }
    }
    signals.update(run,realDt);
    if(dropBatches.size) {
      for(const batch of dropBatches.values())batch.begin();
      river.begin();
      const trailBudget=compact?34:66;
      const stride=Math.max(1,Math.ceil((run.galaxy?.pending??0)/trailBudget));
      let trails=0;
      for(const gem of run.gems){
        if(!visible(game,gem))continue;
        const x=gem.x,y=gem.y-3+(gem.flight?0:Math.sin(realTime*3+gem.id)*1.5);
        const id=gem.pickup??'salt';
        const size=pickupSizes.get(id)!;
        dropBatches.get(id)?.add(x,y,size,size,1,1);
        if(!game.reducedMotion && (gem.pulling || gem.flight)){
          const trail=trails<trailBudget && Math.abs(gem.id)%stride===0;
          if(trail)trails++;
          river.star(run,gem,trail);
        }
      }
      river.finish();
      for(const coin of run.bags){
        if(coin.kind!=='coin' || !visible(game,coin))continue;
        const id=coin.pickup??'coin',size=pickupSizes.get(id)!;
        dropBatches.get(id)?.add(coin.x,coin.y-3+Math.sin(realTime*4+coin.id),size,size,1,1);
      }
      for(const batch of dropBatches.values())batch.finish();
    }
    const walk = Math.min(1,Math.hypot(run.vx,run.vy) / data.rules.walkSpeed);
    const pace = Math.sin(run.distanceWalked / 6);
    // The body stands at its parent's origin. A turn mirrors it exactly once, even at a slow walking speed.
    heroLayer.x = run.x;
    heroLayer.y = run.y - 19;
    heroLayer.scaleY = 1.17;
    heroLayer.scaleX = run.facing*heroLayer.scaleY;
    lightKeeper();
    hero.y = -Math.abs(pace) * walk * 2;
    hero.scaleY = 1 + Math.sin(realTime * 3.2) * 0.018 + Math.abs(pace) * walk * 0.025;
    hero.rotation = pace * walk * 2.3;
    const guard=Math.max(run.reviveProtectionLeft,guardLeft(run));
    guardHalo.visible=guard>0;
    if(guard>0){
      guardHalo.x=run.x;guardHalo.y=run.y-17;
      guardHalo.rotation=game.reducedMotion?0:realTime*24;
      guardHalo.alpha=.58+.37*Math.min(1,guard);
    }
    hero.alpha = run.invulnerable > 0 && !guard && !game.reducedMotion ? 0.69 + 0.30 * Math.abs(Math.cos(realTime * 25)) : 1;
    dusk.x=glow.x=footing.x=run.x;dusk.y=glow.y=footing.y=run.y;
    footing.y+=3;
    glow.alpha = game.reducedMotion ? 1 : 0.88 + 0.12 * Math.sin(realTime * 2.4);
    glow.scaleX=glow.scaleY=run.ember ? 1.38 : 1.07;
    if(run.phase==='rescue'){
      hero.rotation=-62;
      hero.y=12;
      hero.alpha=.74;
      glow.alpha=.11;
    }
    poseKeeper(frameDt);
    marks.paint(realDt);
    if (run.invulnerable > 0 && !guard) {
      signs.lineStyle(1,amber,0.86);
      for (let i = 0; i < 6; i++) {
        const a = i*Math.PI/3 + (game.reducedMotion?0:realTime);
        signs.moveTo(run.x + 18*Math.cos(a),run.y + 18*Math.sin(a)).drawArc(run.x,run.y,18,a,a+0.57);
      }
      signs.endFill();
    }
    if (run.distanceWalked - footfall > 37.7) {
      footfall = run.distanceWalked;
      sound(data.map.stepSound,0.18);
    }
    // Every arc is made of the ink of the great discharge: a white core in a soft teal glow, in one drawing for all.
    arcs.clear();
    for (let i = bolts.length - 1; i >= 0; i--) {
      const { points } = bolts[i], strength = (bolts[i].remaining -= realDt) / 0.19;
      if (strength <= 0) { bolts.splice(i,1); continue; }
      arcs.path(points,17,strength);
    }
    arcs.flush();
    const g = lightning.graphics.clear();
    g.smoothing = compact || rings.length > 3 ? 0 : 1.4;
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i]; r.age += realDt;
      if (r.age >= r.life) { rings.splice(i,1); continue; }
      const p = r.age/r.life;
      g.lineStyle(2-p,r.color,1-p).drawCircle(r.x,r.y,r.r*(0.18+0.82*p)).endFill();
    }
    drawWeapons(run);
    const envelope=fusion.update(run,realTime);
    hud.update(run);
    hud.dim(envelope);signals.dim(envelope);encounters.dim(envelope);
  }

  function advance(seconds: number) {
    if (leaving) return;
    numbers.advance(Math.min(.15,seconds/Math.max(.01,game.timeScale)));
    if(run.phase==='rescue'){
      offerRescue();
      frostOver(seconds);
      rescue?.update(seconds);
      if(wing.autoplay && run.phase==='rescue'){
        rescueAge+=seconds;
        autoplayRescue(rescueAge,rescueStatus,choice);
      }
      return;
    }
    if(run.phase==='end'){endVoyage();return;}
    if (draft) { frostOver(seconds); draft.update(seconds); return; }
    if(pendingDraftSave(run)){chooseFromBench();return;}
    if (run.phase==='draft') {
      if(wing.autoplay && !showAutoplayDraft(run)) takeDraftCard(wing,chooseAutoplayCard(run));
      else chooseFromBench();
      return;
    }
    if(wing.autoplay && !tour.returned && run.level>=2 && !run.pendingDrafts && run.levelSlow<=0 && saveGame(wing)) {
      tour.helm={id:run.id,time:run.time,move,nextSteer};
      tour.returned=true;leaving=true;hud.close();void goto(game,wing,'title');return;
    }
    const realDt = Math.min(0.15, seconds / Math.max(0.01,game.timeScale));
    realTime += realDt;
    const focus=!!(run.evolutionScene && Object.keys(run.evolved).length===1) ||
      realTime<pulseShot.until || realTime<showWhaleUntil;
    const atNormalSpeed=!wing.autoplay || focus || run.levelSlow>0 && showAutoplayDraft(run);
    const previewSpeed=atNormalSpeed?1:voyagePlaybackSpeed(run);
    const normalSpeed=guardLeft(run)>0 ? Math.min(3,previewSpeed) : previewSpeed;
    // The engine's clock speeds up the field; the remaining factor is integrated in fixed ticks.
    // VFX lifetimes use display seconds, so the first attack and upgrade stay legible on autoplay.
    game.timeScale = normalSpeed > 1 ? 3 : 1;
    accumulator+=realDt*normalSpeed;
    // Never let a slow frame accumulate unbounded catch-up work in accelerated playback.
    if(wing.autoplay)accumulator=Math.min(accumulator,10);
    if (!wing.autoplay) move = movement(game);
    let substeps=0;
    const frameStart=wing.autoplay?performance.now():0;
    while (accumulator + 1e-9 >= TICK && run.phase === 'field') {
      accumulator -= TICK;
      if (wing.autoplay && run.time >= nextSteer) {
        move = steer(run);
        nextSteer = run.time + 0.18 - 1e-9;
      }
      const priorSlow = run.levelSlow;
      previousTravel = run.distanceWalked;
      const events = step(TICK, move);
      let pulseFrame=false;
      for (const e of events) {
        if(wing.autoplay && followDischarge(pulseShot,e,realTime))pulseFrame=true;
        event(e);
      }
      const showMoment=wing.autoplay && (pulseFrame || events.some(e=>e.type==='evolutionStart' || e.type==='beacon' ||
        e.type==='formation' && run.time<201 ||
        e.type==='encounterStart' && data.enemies.find(row=>row.id===e.enemy)?.rank==='boss'));
      if(showMoment){accumulator=0;break;}
      if(wing.autoplay && ++substeps%12===0 && performance.now()-frameStart>9){accumulator=Math.min(accumulator,TICK);break;}
      if (priorSlow <= 0 && run.levelSlow > 0 && (!wing.autoplay || showAutoplayDraft(run))) { accumulator = 0; break; }
    }
    if ((run as Run).phase !== 'end') paint(realDt);
    if ((run as Run).phase === 'draft') {
      if(wing.autoplay && !showAutoplayDraft(run)) takeDraftCard(wing,chooseAutoplayCard(run));
      else {saveGame(wing);chooseFromBench();}
    } else if ((run as Run).phase==='rescue') offerRescue();
    else if ((run as Run).phase==='end') endVoyage();
  }
  const dismissLight = departureLight(game, wing);
  const loaded = Promise.all(artLoads);
  function reveal() {
    // onStage paints immediately at the latest size, then on subsequent resizes.
    onStage(game,wing,()=>{if(!leaving && fieldScope.state==='open' && !draft && !rescue){paintedAt=-1;paint(0);}});
    dismissLight();
    lens.visible=chrome.visible=true;
    if (run.phase === 'draft') chooseFromBench();
    if (run.phase === 'rescue') offerRescue();
  }
  return { advance, loaded, reveal };
}

// Register this screen only after a failure. A normal scene change retires every
// pending image, screen listener and control of the failed visit before showing it.
function registerDepartureError(wing: WingContext) {
  let keys: ReturnType<typeof navigation> | undefined;
  wing.scenes.register('departure-error', {
    label: wing.language === 'zh' ? '海图加载失败' : 'Could not load the harbor',
    pause: false,
    setup(game, w) {
      const scene = w.scenes.scope;
      const zh = w.language === 'zh';
      const title = zh ? '海图加载失败' : 'Could not load the harbor';
      const help = zh ? '本次航程已保留。请检查网络或游戏文件后重试。'
        : 'Your voyage is on hold. Check your connection or game files and retry.';
      const panel = game.sprite(g => {
        g.lineStyle(1.5, gold, .74).beginFill(ink).drawRoundRect(94, 124, 772, 294, 18).endFill();
        g.lineStyle(1, gold, .45).moveTo(322, 157).lineTo(638, 157).endFill();
      }, game.ui);
      type(game, title, W / 2, 201, 32, cream, true, panel, 'center');
      type(game, help, W / 2, 253, 20, mist, false, panel, 'center');
      const go = (id: 'field' | 'title') => {
        if (scene.state !== 'open' || w.scenes.current !== 'departure-error') return;
        // Retry this run in memory, including any draft or rescue still pending.
        void goto(game, w, id);
      };
      const retry = button(game, w, zh ? '重试' : 'Retry', 608, 348, 224, () => go('field'), true, panel);
      const back = button(game, w, zh ? '返回标题' : 'Back to title', 352, 348, 224, () => go('title'), false, panel);
      w.tag(retry.node, { id: 'departure-retry', label: retry.caption.text, kind: 'button', role: 'button' });
      w.tag(back.node, { id: 'departure-title', label: back.caption.text, kind: 'button', role: 'button' });
      keys = navigation(game, [retry, back]);
      scene.use({ dispose() { keys = undefined; } });
    },
    update(_dt, game, w) {
      if (game.keys.pressed('escape', 'pad:b')) void goto(game, w, 'title');
      else keys?.();
    }
  });
}

export function registerField(wing: WingContext): void {
  let field: ReturnType<typeof makeField> | null = null;
  let version = 0;
  wing.scenes.register('field', {
    label: wing.text('field.scene'),
    async setup(game,w) {
      const id = ++version;
      const scene = w.scenes.scope;
      const current = () => id === version && w.scenes.current === 'field' &&
        scene.state === 'open' && game.scope.state === 'open';
      field = null;
      if (!state.run) { goto(game,w,'title'); return; }
      game.timeScale = 1;
      music(game,state.run.bossSpawned&&!state.run.bossDefeated?'whale':state.run.strongAlive?'surge':data.map.music);
      if (state.run.time === 0) {
        sfx(game,'departure');
        speakKeeper(w,state.run.characterId,'out');
      }
      const visit = makeField(game,w,state.run);
      try {
        await visit.loaded;
      } catch (error) {
        if (!current()) return;
        console.warn('[Fogharbor] Failed to load the field', error);
        // Restarting from inside setup joins this same setup. Change screens on
        // its first step instead, after the original departure has settled.
        game.after(0, () => {
          if (!current()) return;
          registerDepartureError(w);
          void goto(game, w, 'departure-error');
        });
        return;
      }
      if (!current()) return;
      visit.reveal();
      field = visit;
    },
    update(dt) { field?.advance(dt); }
  });
}
