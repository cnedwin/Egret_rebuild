import type { Run } from '../state.ts';
import type { Content } from '../content.ts';
import { runMetrics } from '../runMoments.ts';
import { localName } from '../data.ts';
import { InstancedMesh3D, Object3D, type Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { battleNotices } from '../battleNotices.ts';
import { arenaHud } from '../arenaHud.ts';
import { arenaQuality } from '../arenaQuality.ts';
import { pickArt, previewActions, steer } from '../autoplay.ts';
import { choose } from '../growth.ts';
import { choiceView } from '../choiceView.ts';
import { combatView } from '../combatView.ts';
import { dashInputTick } from '../movement.ts';
import { step, type CombatEvent } from '../rules.ts';
import { awaitingSettlement, completeTutorial, beginRun, save, finish, expedition, session } from '../session.ts';
import { closestBoss, bossPresentation } from '../bossPresentation.ts';
import { previewHold } from '../previewHold.ts';
import type { BossActor } from '../bossPresentation.ts';
import { makeIsland, makeHero, shoreCamera } from '../world.ts';
import { skyFinale } from '../skyFinale.ts';
import { shouldShowFinale } from '../finaleRules.ts';
type Game = Play3DGame;
type Wing = WingContext<Game>;
let renderSnapshot: Record<string,number> = {};
export const arenaRenderSnapshot = () => renderSnapshot;
function enterIsland(g:Game, w:Wing, run:Run, content:Content) {
  const character = content.characters[run.characterId];
  const island = makeIsland(g, w, content.map), hero = makeHero(g, w, character, content.map.terrain);
  w.tag(hero,{id:character.id,label:localName(w,character),role:'player',tunableKeys:['impactStrength','brushTrailSeconds','featherTrailSeconds']});
  hero.x = run.x;
  hero.z = run.z;
  hero.rotationY = run.facing * 180 / Math.PI;
  g.camera.fov = shoreCamera.fov;
  g.camera.keepWidthBelow = 1.2;
  g.camera.x = run.x;
  g.camera.y = shoreCamera.y;
  g.camera.z = run.z + shoreCamera.z;
  g.camera.lookAt(run.x, shoreCamera.lookY, run.z);
  const anchor = g.add(new Object3D(), {x: run.x, z: run.z});

  g.follow(anchor, { x: 0, y: shoreCamera.y, z: shoreCamera.z, lookY: shoreCamera.lookY, smooth: w.autoplay ? 0 : 9 });
  arenaQuality(g,w,content,island,hero,() => Boolean(run.offers.length) || run.outcome !== 'playing');
  return { character, hero, island, anchor };
}

function enterArena(g:Game,w:Wing) {
  let ended=false;
  // Entering the island directly in Wing is a normal new expedition after
  // a finished one; Continue enters the saved results separately.
  const run = session.run && (session.run.outcome === 'playing' || awaitingSettlement()) ? session.run : beginRun(w);
  const content = expedition(run);
  const { character, hero, island, anchor } = enterIsland(g,w,run,content);
  let bossPanX=0, bossPanZ=0;
  const landscape=new Set(g.scene.children);
  const permanentUi=new Set(Array.from({length:g.ui.numChildren},(_,i)=>g.ui.getChildAt(i)));
  const notices = battleNotices(g,w);
  const view = combatView(g, w, content, run, hero);
  const hud = arenaHud(g, w, content, run);
  const conduct = bossPresentation(g,w,content,run,notices.show);
  g.timeScale = 1;
  const writeCheckpoint = () => {
    if (save(w))
      return true;
    notices.show(w.text('arenaSaveFailed'), 'system', 2.5);
    return false;
  };
  w.pause.items([{ text: w.text('arenaSave'), leave: true, tap() {
        if (writeCheckpoint()) {
          g.sfx.play('tap');
          void w.scenes.goto('title');
        }
      } }]);
  let residual = 0, displayTime = 0, nextFoot = 0, settled = false, endHold = 0, slowRemaining = 0;
  const nextPreview = new Map<string, number>();
  let finale:((seconds:number)=>void)|undefined;
  const showResult=()=>{
    ended=true;
    void w.scenes.goto('end');
  };
  const seenWarnings = new Set<string>();
  const learnedTells = new Set<string>();
  const lessons = {
    houndTell: 'readHound', guardTell: 'readGuard', archerTell: 'readArcher',
    blastTell: 'readBurst', eliteTell: 'readEnvoy'
  };
  const bell=content.map.landmarks.find(site=>site.scenery==='east-bell');
  let insideBelfry=!!bell && Math.hypot(run.x-bell.x,run.z-bell.z)<3, nextBell=0;
  let showUntil = 0;
  let moved = run.travelMeters >= content.rules.tutorial.moveMeters, learnedBlade = run.weaponDamage > 0;
  const hz = content.rules.ticksPerSecond;
  const checkpointTicks = hz * content.rules.checkpointSeconds;
  // pressedButtons includes a right-button click shorter than one simulation tick.
  // Preserve the edge through fast rendering and consume it on exactly one fixed step.
  let dashAt = 0;
  let lastFrame=performance.now();
  const inputScope = new AbortController();
  w.scenes.scope.use({dispose:()=>inputScope.abort()});
  const clearOnMenu = w.pause.back(() => { dashAt = 0; return false; });
  w.scenes.scope.use({ dispose: clearOnMenu });
  g.canvas.addEventListener('contextmenu', event => {
    if (!w.pause.paused) event.preventDefault();
  }, {signal:inputScope.signal});
  window.addEventListener('blur', () => { dashAt = 0; }, {signal:inputScope.signal});
  let lastTip = -100, lastSave = Math.floor(run.tick / checkpointTicks);
  let nextTourCheckpoint = 0;
  let inspectedHand=false;
  const applyArt=(id:string, presented:boolean) => {
    const chosenLevel = run.level;
    if (!choose(run,content,id)) return;
    if(presented) {
      cards.close();
      inspectedHand=true;
    }
    dashAt = 0;
    if(presented) residual = 0;
    slowRemaining = 0;
    g.timeScale = 1;
    if(content.evolutions[id]){
      g.sfx.play('fusionSeal');
      notices.show(localName(w,content.evolutions[id]), 'evolution', 1.6);
      w.emitEvent('milestone',localName(w,content.evolutions[id]));
    } else g.sfx.play('cardTake');
    w.commercial.track('upgrade', { ...runMetrics(content,run), characterLevel:chosenLevel, art:id });
    if(presented || content.evolutions[id]) writeCheckpoint();
  };
  const cards = choiceView(g,w,run,content,id=>applyArt(id,true));
  w.scenes.scope.use({ dispose() { ended=true; renderSnapshot = {}; g.timeScale = 1; g.follow(); } });
  view.draw(0, []);
  renderSnapshot = view.metrics();
  hud.update(0,closestBoss(run,content));
  let retryAfter=0;
  function commitResult() {
    if (performance.now()<retryAfter) return;
    if (!finish(w)) {
      if(!retryAfter) notices.show(w.text('arenaSaveFailed'), 'system', 2.5);
      retryAfter=performance.now()+1500;
      return;
    }
    settled = true;
    // The last stroke flashes in the arena, leaving the report readable immediately.
    w.act(hero, run.outcome === 'won' ? 'cheer' : 'die');
    if (!(w.settings.values.calm || g.reducedMotion)) g.flash(run.outcome === 'won' ? 0xc8ebe6 : 0x172029, .08);
    if(shouldShowFinale(run,content.boss.id)) {
      for(let i=0;i<g.ui.numChildren;i++) {
        const ui=g.ui.getChildAt(i);
        if(!permanentUi.has(ui)) ui.visible=false;
      }
      // Actual kill receipts and the result snapshot are already saved.
      // Simulated seconds no longer advance; the reveal uses wall time.
      let opening=true;
      const sky=skyFinale(g,w,run,view.ink.rows,content.rules.finale,()=>{
        opening=false;
        hero.visible=false;
        for(const node of g.scene.children)
          if(!landscape.has(node) && !(node instanceof InstancedMesh3D && view.ink.pages.has(node))) node.visible=false;
      },showResult);
      finale=wall=>{
        if(opening) view.finishImpact(wall*g.timeScale,wall);
        // The studio tour visits the scroll and spends its actual winnings after the reveal.
        const skyFrame=sky(wall * (w.autoplay ? 2 : 1));
        if(skyFrame) Object.assign(renderSnapshot,skyFrame);
      };
    } else {
      g.sfx.play('lose');
      endHold=w.autoplay ? .48 : .72;
    }
  }
  function readControls() {
    const keys = g.keys.axis();
    // The native touch stick and the gamepad left stick both feed this same normalized axis.
    const dashPressed = g.keys.pressed('shift','pad:r1') || (g.pointer.pressedButtons & 2) !== 0;
    if (!w.autoplay && dashPressed && !dashAt) {
      dashAt = dashInputTick(run, hz);
      if (!dashAt) w.ui.toast(w.text(run.dashCharges ? 'dashInFlight' : 'dashRecharging'));
    }
    if (!w.autoplay && g.keys.pressed('space','pad:a') && !run.glideActive) {
      if (run.tick < run.dashUntil) w.ui.toast(w.text('dashInFlight'));
      else if (run.tick < run.glideReadyAt) w.ui.toast(w.text('glideRecovering'));
    }
    const manual = { x: keys.x, z: keys.y, dash: false, glide: g.keys.down('space','pad:a') };

    return manual;
  }
  function advanceBattle(dt:number, realDt:number, manual:ReturnType<typeof readControls>) {
    let rate = 1;
    if (w.autoplay) {
      rate = run.tick < hz * .4 || displayTime < showUntil ? 1 : 320;
    }
    residual += (w.autoplay ? realDt : dt) * rate * hz;
    // A slow render must not schedule an even larger fast-forward batch next frame.
    // Postpone simulation ticks across frames; never advance the encounter clock without stepping.
    const fast = w.autoplay && rate > 1;
    const deadline = fast ? performance.now() + 4 : Infinity;
    if (fast) residual = Math.min(residual, rate * hz / 30);
    let steps = 0;
    const events: CombatEvent[] = [];
    while (residual >= 1 && run.outcome === 'playing') {
      manual.dash = dashAt === run.tick + 1;
      if (dashAt <= run.tick + 1) dashAt = 0;
      const input = w.autoplay ? steer(run, content) : manual;
      const batch = step(run, content, input);
      events.push(...batch);
      steps++;
      if (!fast) view.sample();
      residual -= 1;
      if (run.offers.length && w.autoplay && inspectedHand) {
        // Condense repeated choices in the preview without changing the dealt cards or costs.
        applyArt(pickArt(run,content),false);
      }
      if (run.offers.length) {
        residual = 0;
        writeCheckpoint();
        break;
      }
      if (w.autoplay && rate > 1) {
        const hold = previewHold(run, content, batch, seenWarnings);
        if (hold > 0) {
          showUntil = displayTime + hold;
          residual %= 1;
          break;
        }
      }
      if (fast && performance.now() >= deadline) break;
    }
    if (fast && steps) view.sample();

    return {fast, events};
  }
  function drawIsland(dt:number, realDt:number, focus:BossActor|undefined, shot:ReturnType<typeof conduct>) {
    // The near shore fills the frame faster than the far bank. Share that space
    // with a foreground boss while keeping the player's escape route in view.
    const offsetX = (focus?.x ?? run.x)-run.x, offsetZ = (focus?.z ?? run.z)-run.z;
    const ease = 1-Math.exp(-realDt*7);
    bossPanX += (Math.max(-3.5,Math.min(3.5,offsetX*.32))-bossPanX)*ease;
    bossPanZ += (Math.max(-1.1,Math.min(4.5,offsetZ*.49))-bossPanZ)*ease;
    anchor.x = run.x + bossPanX;
    anchor.z = run.z + bossPanZ;
    if (shot) {
      anchor.x += (shot.x - anchor.x)*shot.focus + shot.side;
      anchor.z += (shot.z - anchor.z)*shot.focus;
    }
    const fov = shoreCamera.fov + (shot?.fov ?? 0);
    if (g.camera.fov !== fov) g.camera.fov = fov;
    const sight = [];
    if (focus) {
      sight.push({point:focus,margin:2.4});
      const move = content.bossByKind[focus.kind];
      if (focus.windup && focus.bossMove) {
        if (focus.bossMove==='inkstone' || focus.bossMove==='eaveDrop') {
          sight.push({point:{x:focus.targetX,z:focus.targetZ},margin:move.radius!+1.5});
        } else {
          const fan=focus.bossMove==='inkFan'||focus.bossMove==='tileFan';
          for(let d=0;d<=move.length+1;d+=1.5) {
            sight.push({point:{x:focus.x+d*Math.sin(focus.facing),z:focus.z+d*Math.cos(focus.facing)},
              margin:1.6+(fan?d*Math.sin(move.spread!*(move.fanShots!-1)/2):(move.width??2)/2)});
          }
        }
      }
      for(const shot of run.hazards) if(shot.bossKind) sight.push({point:shot,margin:1.8});
    }
    island.update(dt, run.x, run.z, sight);
  }
  function presentImpact(events:CombatEvent[]) {
    const calm = w.settings.values.calm || g.reducedMotion;
    if (run.offers.length) {
      // Briefly ease the scene and its particles; the dealt hand freezes all combat ticks.
      const pace = w.tune<number>('choiceTimeScale');
      g.timeScale = calm ? Math.max(content.rules.calmChoiceMinimum,pace) : pace;
      g.music.intensity = content.music.battle.choiceIntensity ?? content.music.battle.intensity;
      cards.update(0);
    }
    const bossFell = events.some(e => e.kind === 'bossKill');
    if (bossFell || events.some(e => e.kind === 'eliteKill')) {
      if (!bossFell) g.sfx.play('eliteFall');
      const pace = w.tune<number>('killTimeScale');
      g.timeScale = calm ? Math.max(content.rules.calmKillMinimum,pace) : pace;
      const duration = bossFell ? w.tune<number>('bossSlowSeconds') :
        w.tune<number>('eliteSlowSeconds');
      slowRemaining = calm ? Math.min(content.rules.calmKillDuration,duration) : duration;
    }
  }
  function playFootsteps() {
    if(bell){
      const distance=Math.hypot(run.x-bell.x,run.z-bell.z);
      if(!insideBelfry && distance<3 && displayTime>=nextBell){
        g.sfx.play('templeBell');
        nextBell=displayTime+5;
      }
      insideBelfry=distance<(insideBelfry?4:3);
    }
    const movedNow = Math.hypot(run.vx, run.vz) > 1;
    if (movedNow && !run.glideActive && run.altitude === 0 && run.tick >= run.dashUntil && displayTime >= nextFoot) {
      g.sfx.play(content.map.terrain==='temple'?'snowStep':'step', { volume: .13, pitch: .94 + (run.tick % 19) / 100 });
      // The 440 ms walk cycle has two footfalls. Leave the kit gait unchanged.
      nextFoot = displayTime + (view.hasMoyuRig() ? .22 : .33);
    }
  }
  function reportBattle(events:CombatEvent[], focus:BossActor|undefined) {
    if (!moved && run.travelMeters >= content.rules.tutorial.moveMeters) {
      moved = true;
      w.commercial.track('tutorial_step', { ...runMetrics(content,run), step: 'shore_move', meters: Math.round(run.travelMeters), run: run.id });
    }
    if (!learnedBlade && run.weaponDamage > 0) {
      learnedBlade = true;
      w.commercial.track('tutorial_step', { ...runMetrics(content,run), step: content.weapons[character.weapon].behavior === 'brush' ? 'first_sweep' : 'first_weapon_hit',
        weapon: character.weapon, damage: run.weaponDamage, run: run.id });
    }
    completeTutorial(w,run);
    const earned = events.reduce((total, event) => total + (event.kind === 'inkCrystal' ? event.amount : 0), 0);
    const art = earned && events.find(e => e.chargedArt)?.chargedArt;
    if (art) {
      notices.show(w.text('overflowReward', {n: earned, art: localName(w, content.weapons[art])}), 'reward', 1.3);
      g.sfx.play('ringAwake', {volume:.65, pitch:1.35});
    }
    const firstHit = events.find(e => e.kind === 'hit');
    if (firstHit)
      w.emitEvent('hit', String(firstHit.amount), { damage: firstHit.amount });
    if (!focus && displayTime - lastTip > 3.5) {
      for (const e of events) {
        const lesson = lessons[e.kind as keyof typeof lessons];
        if (!lesson || learnedTells.has(e.kind)) continue;
        learnedTells.add(e.kind);
        lastTip = displayTime;
        notices.show(w.text(lesson), 'lesson', 1.8);
        break;
      }
    }
    for (const e of events) {
      if (e.kind === 'wave') {
        const wave = content.waves[e.id];
        w.commercial.track('wave_start', { ...runMetrics(content,run), wave: e.id + 1, seconds: wave.second });
      } else if (e.kind === 'elite') {
        w.emitEvent('milestone', content.species[e.enemy!][w.language === 'en' ? 'en' : 'zh'], { enemy: e.id });
      } else if (e.bossKind && (e.kind === 'boss' || e.kind === 'bossKill' || e.kind === 'bossPhase')) {
        w.emitEvent('milestone',localName(w,content.species[e.bossKind]),{boss:e.bossKind, moment:e.kind, tick:run.tick});
      }
    }
  }
  return (seconds:number) => {
    if (ended) return;
    const now=performance.now(), wall=Math.min(.12,(now-lastFrame)/1000);
    lastFrame=now;
    if (w.pause.paused) { dashAt = 0; return; }
    if (!Number.isFinite(seconds) || seconds <= 0)
      return;
    const dt = Math.min(.25, seconds);
    const realDt = w.autoplay ? wall : dt / Math.max(.01,g.timeScale);
    notices.update(realDt, settled || run.offers.length > 0, hud.tacticText());
    view.hideNumbers(settled || notices.active || run.offers.length > 0);
    if (!settled && run.outcome!=='playing') { commitResult(); return; }
    if (!settled && run.offers.length) {
      hud.showMovementControls();
      cards.update(realDt,w.autoplay ? pickArt(run,content) : undefined);
      dashAt = 0;
      return;
    }
    if (slowRemaining > 0) {
      slowRemaining -= realDt;
      if (slowRemaining <= 0) g.timeScale = 1;
    }
    if (settled) {
      if(finale) { finale(realDt); return; }
      // Keep the impact, ink petals and falling boss in motion while the
      // last strike is held. The finished run receives no further ticks.
      island.update(dt,run.x,run.z);
      view.draw(dt,[],realDt);
      renderSnapshot=view.metrics();
      hud.update(dt,closestBoss(run,content));
      endHold -= realDt;
      if (endHold <= 0) {
        showResult();
      }
      return;
    }
    displayTime += realDt;
    const manual = readControls();
    const { fast, events } = advanceBattle(dt,realDt,manual);
    const focus = closestBoss(run,content);
    const shot = conduct(realDt,focus,events);
    notices.update(0, run.offers.length > 0, hud.tacticText());
    view.hideNumbers(notices.active || run.offers.length > 0);
    if (w.autoplay && shot) showUntil=Math.max(showUntil,displayTime+shot.remaining);
    drawIsland(dt,realDt,focus,shot);
    view.draw(dt, fast ? previewActions(events, displayTime, nextPreview) : events, realDt);
    renderSnapshot = view.metrics();
    renderSnapshot.bossEntranceInk=shot?.ink ?? 0;
    hud.update(dt,focus);
    presentImpact(events);
    playFootsteps();
    reportBattle(events,focus);
    if (run.outcome === 'playing' && events.some(e=>e.kind==='boss' || e.kind==='bossPhase' || e.kind==='bossKill')) {
      writeCheckpoint();
      lastSave = Math.floor(run.tick / checkpointTicks);
      lastTip = displayTime;
    }
    if (run.outcome !== 'playing') {
      commitResult();
      return;
    }
    const stamp = Math.floor(run.tick / checkpointTicks);
    if (stamp !== lastSave && (!w.autoplay || displayTime >= nextTourCheckpoint)) {
      lastSave = stamp;
      nextTourCheckpoint = displayTime + 1;
      writeCheckpoint();
    }
  };
}

export function registerArena(wing: Wing) {
  let frame = (_seconds:number) => {};
  wing.scenes.register('arena', {
    label:localName(wing,session.content.map), pause:true,
    setup(g,w) { frame=enterArena(g,w); },
    update(seconds) { frame(seconds); }
  });
}
