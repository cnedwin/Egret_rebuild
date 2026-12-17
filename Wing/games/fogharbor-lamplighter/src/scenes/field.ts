import { artSlot } from '../artSlot.ts';
import { lampwright, contactInk, damageLabelX } from './lampwright.ts';
import { actorArt } from '../actorArt.ts';
// Rendering and input are adapters. The same fixed-step combat rules also run without Egret.
import { Bitmap,type PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { music, sfx, speakKeeper } from '../audio.ts';
import { autoplayRescue, chooseAutoplayCard, followDischarge, showAutoplayDraft, steer, tour, voyagePlaybackSpeed } from '../autoplay.ts';
import { data } from '../data.ts';
import { effectTexture } from './effectTexture.ts';
import { movement, resetStick, suspendStick } from '../input.ts';
import { step } from '../rules.ts';
import { requireSavedReceipt } from '../economy.ts';
import { finishGame, goto, pendingDraftSave, saveGame, takeDraftCard } from '../session.ts';
import { cameraCenter } from '../tides.ts';
import { H, W } from '../stage.ts';
import { state, type Run, type Point } from '../state.ts';
import { makeEvolutionView } from './evolutionView.ts';
import { makeEncounterView } from './encounterView.ts';
import { guardLeft, beacons } from '../beacons.ts';
import { makeBeaconView } from './beaconView.ts';
import { harborAir } from './harborAir.ts';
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
const salt = 0xaff8e7;
const amber = 0xffc574;
type CombatEvent = ReturnType<typeof step>[number];

function frameCamera(game:PlayGame,run:Run){
  const center=cameraCenter(run);
  game.view.x=center.x-W/2;game.view.y=center.y-H/2;
}

function visible(game: PlayGame, point: Point) {
  return point.x >= game.view.x - 34 && point.x < game.view.x + W + 34
    && point.y >= game.view.y - 34 && point.y < game.view.y + H + 34;
}

function makeField(game: PlayGame, wing: WingContext, run: Run) {
  requireSavedReceipt(run);
  frameCamera(game, run);
  game.world.x=-game.view.x;game.world.y=-game.view.y;
  const lens=game.sprite();
  const layer=()=>game.sprite(undefined,lens);
  const terrain=layer(),groundLight=layer(),gemsLayer=layer(),omenFloor=layer(),foeLayer=layer();
  const river=starRiver(game,gemsLayer,data.rules.gemCap);
  const champions=layer(),plate=layer(),heroLayer=layer(),lightning=layer(),zone=layer();
  plate.visible=false;
  const shore=makeShore(game,wing,terrain);
  const air=harborAir(game,groundLight,layer());
  const beaconView=makeBeaconView(game,wing,groundLight);
  const cardArt=loadGearArt(game,wing);
  const drawWeapons=makeWeaponEffects(game,lightning,cardArt,omenFloor);
  const swarm=makeSwarm(game,wing,foeLayer);
  const signals=makeTideSignals(game,wing,zone);
  const artLoads:Promise<unknown>[]=[air.ready,beaconView.ready,cardArt.ready,shore.ready,swarm.ready,signals.ready,river.ready];
  const hero = actorArt(wing,data.character.slot, { layer: heroLayer, x: 0, y: 0,
    width: 44, height: 51, label: data.character[wing.language], role: 'player', fallbackDraw: () => {} });
  const joints=data.character.id==='cen' ? lampwright(game,wing,heroLayer,hero) : undefined;
  if(joints)artLoads.push(joints.ready);
  const marks=contactInk(game,zone);
  const encounters=makeEncounterView(game,wing,omenFloor,champions);
  const fieldScope=game.scope;
  const pickupSizes=new Map(data.pickups.map(row=>[row.id,row.size]));
  const dropBatches=new Map<string,ReturnType<typeof spriteSheetBatch>>();
  for(const drop of data.pickups.filter(d=>d.kind==='xp' || d.id==='coin')){
    const url=artSlot(wing,drop.slot);
    if(url)artLoads.push(game.browser.loadTexture(url).then(lease=>{
      if(fieldScope.state!=='open'){lease.release();return;}
      dropBatches.set(drop.id,spriteSheetBatch(game,gemsLayer,fieldScope.use(lease),data.rules.gemCap));
    }));
  }

  const glow=game.sprite(undefined,groundLight);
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
  // Rasterize the soft lamp once. Re-tessellating even a static radial gradient taxes crowd frames.
  artLoads.push(effectTexture(game,96,96,brush=>{
    const gradient=brush.createRadialGradient(48,48,2,48,48,47);
    gradient.addColorStop(0,'rgba(255,192,92,0.36)');gradient.addColorStop(.52,'rgba(211,167,79,0.13)');
    gradient.addColorStop(1,'rgba(211,167,79,0)');brush.fillStyle=gradient;brush.fillRect(0,0,96,96);
    brush.fillStyle='rgba(9,19,24,0.66)';brush.beginPath();brush.ellipse(48,51,14,4.5,0,0,Math.PI*2);brush.fill();
  }).then(lease=>{
    if(fieldScope.state!=='open'){lease?.release();return;}
    if(lease){
      const lamp=glow.addChild(fieldScope.use(new Bitmap(fieldScope.use(lease))));lamp.x=lamp.y=-48;
    }else{
      glow.graphics.beginFill(0xd3a74f,.06).drawCircle(0,0,44).endFill()
        .beginFill(0xe5b252,.09).drawCircle(0,0,29).endFill()
        .beginFill(0xffc05c,.16).drawCircle(0,0,15).endFill()
        .beginFill(0x091318,.66).drawEllipse(-14,-1.5,28,9).endFill();
    }
  }));
  const hud = makeFieldHud(game, wing, run, cardArt);
  const fusion=makeEvolutionView(game,wing,cardArt,lens,plate,zone);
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
    rescue?.close(); rescue=null;hud.cover(false);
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
    hud.cover(true);
    rescue=openRescue(game,wing,choice.watch,choice.settle);
    if(!saveGame(wing))game.toast(wing.text('saveFailed'));
  }

  function chooseFromBench() {
    if (draft) return;
    suspendStick(true);
    accumulator = 0;
    game.timeScale = 1;
    hud.cover(true);
    draft = openDraft(game,wing,() => {
      draft?.close();
      draft = null;hud.cover(false);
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
    if (rings.length >= 18) rings.shift();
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
          if(!game.reducedMotion)wing.juice.popup(run.x-game.view.x,run.y-game.view.y-52,'× '+e.value,{color:amber,size:25,rise:24});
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
          const y = e.y - game.view.y - 22;
          const x = damageLabelX(e.x - game.view.x, y, run.x - game.view.x, run.y - game.view.y, W);
          wing.juice.popup(x, y, wing.text('field.number', { n: e.value ?? 0 }),
            { color: 0xffe9ad, size: 21, rise: 19 });
        }
        sound('hit',0.12);
        break;
      case 'kill': {
        encounters.act(e.targetId,'die');
        const elite=data.encounters.find(row=>row.enemy===e.enemy);
        if(elite){
          signals.announce(wing.language==='zh'?elite.fallZh:elite.fallEn);
          sound(elite.rank==='boss'?'whale-fall':'bronze-break',.2);
          wing.emitEvent('milestone',elite[wing.language],{eliteKills:run.eliteKills,bossHp:run.bossHp});
          wing.commercial.track('encounter_defeated',{enemy:elite.enemy,seconds:run.time});
          if(!run.strongAlive)music(game,data.map.music);
        }
        if(onScreen) swarm.act(e.targetId,'die',realTime);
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
        wing.juice.popup(run.x-game.view.x,run.y-game.view.y-32,'+'+e.value,{color:amber,size:21,rise:23});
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
    encounters.paint(run);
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
    glow.x = run.x; glow.y = run.y;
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
    const g = lightning.graphics.clear();
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.remaining -= realDt;
      if (b.remaining <= 0) { bolts.splice(i,1); continue; }
      const strength = b.remaining / 0.19;
      for (let pass = 0; pass < 2; pass++) {
        g.lineStyle(pass ? 1.8 : 6.2,pass ? 0xfffddd : 0x4cecea,strength * (pass ? 1 : 0.56));
        g.moveTo(b.points[0].x,b.points[0].y);
        for (let j = 1; j < b.points.length; j++) g.lineTo(b.points[j].x,b.points[j].y);
        g.endFill();
      }
    }
    for (let i = rings.length - 1; i >= 0; i--) {
      const r = rings[i]; r.age += realDt;
      if (r.age >= r.life) { rings.splice(i,1); continue; }
      const p = r.age/r.life;
      g.lineStyle(1.8-p,r.color,1-p).drawCircle(r.x,r.y,r.r*(0.18+0.82*p)).endFill();
    }
    drawWeapons(run);
    const envelope=fusion.update(run,realTime);
    hud.update(run);
    hud.dim(envelope);signals.dim(envelope);encounters.dim(envelope);
  }

  function advance(seconds: number) {
    if (leaving) return;
    if(run.phase==='rescue'){
      offerRescue();
      rescue?.update(seconds);
      if(wing.autoplay && run.phase==='rescue'){
        rescueAge+=seconds;
        autoplayRescue(rescueAge,rescueStatus,choice);
      }
      return;
    }
    if(run.phase==='end'){endVoyage();return;}
    if (draft) { draft.update(seconds); return; }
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
  paint(0);
  const loaded = Promise.all(artLoads).then(() => {
    if (fieldScope.state !== 'open') return;
    paintedAt=-1;paint(0);
    if (run.phase === 'draft') chooseFromBench();
    if (run.phase === 'rescue') offerRescue();
  });
  return { advance, loaded };
}

export function registerField(wing: WingContext): void {
  let field: ReturnType<typeof makeField> | null = null;
  let version = 0;
  wing.scenes.register('field', {
    label: wing.text('field.scene'),
    async setup(game,w) {
      const id = ++version;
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
        if (id !== version || w.scenes.current !== 'field' || (error as Error)?.name === 'AbortError') return;
        throw error;
      }
      if (id === version && w.scenes.current === 'field') field = visit;
    },
    update(dt) { field?.advance(dt); }
  });
}
