import { tune } from '../content.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { previewPacing, steer } from '../autoplay.ts';
import { callLine, entranceCaption, music, stageSounds } from '../audio.ts';
import { bestStarsTotal } from '../ratings.ts';
import { actOf, content, enemyOf, heroOf } from '../data.ts';
import { DT, step, type FrameEvent } from '../rules.ts';
import { LeftStage, MissingStageTexture } from './curtain-art.ts';
import { currentLevel, snapshot, startRun, state } from '../state.ts';
import { makePuppet } from './puppets.ts';
import { saveGame, setupPause } from './screens.ts';
import { lampLight, notice, page } from './chrome.ts';
import { leap, stageHud, stageInputs } from './stage-interface.ts';
import { hangStage } from './stage-world.ts';
import { trioScene } from './trio.ts';
import { drumScene } from './drum.ts';

const shownInProduction = new Set<string>();

async function openLevel(game:PlayGame,w:WingContext) {
  const level=currentLevel();
  const hud=stageHud(game,w), controls=stageInputs(game,w);
  const loadingStage=hangStage(game,w);
  const player=makePuppet(game,w,page(game),heroOf(state.heroId).slot);
  const spawn=state.player;
  player.pose({x:Math.min(spawn.x,480),y:Math.min(spawn.y,452),facing:spawn.facing,
    speed:0,verticalSpeed:0,air:false},state.elapsed,0);
  const stage=await loadingStage;
  stage.actors.addChild(player.root);
  function makeFoe(foe: (typeof state.foes)[number]) {
    const def = enemyOf(foe.kind);
    const actor = makePuppet(game,w,stage.actors,def.slot);
    w.tag(actor.root,{id:foe.id,role:'enemy',label:w.language==='en'?def.nameEn:def.nameZh});
    return actor;
  }
  const foes=new Map(state.foes.map(f=>[f.id,makeFoe(f)]));
  const bossView=await drumScene(game,w,stage);
  const shadowed=new Set<string>();
  const hero=heroOf(state.heroId);
  stage.light?.cast(hero.slot,hero.shadowWidth??player.width,player.height,
    ()=>({x:state.player.x,y:state.player.y,facing:state.player.facing,visible:!state.ultimate}),true);
  const showTrio=trioScene(game,w,stage);
  w.tag(player.root,{id:'player',role:'player',label:w.language==='zh'?hero.nameZh:hero.nameEn});

  const number=content.levels.indexOf(level)+1;
  const tutorialPending=number===1 && !state.clearedIds.includes(level.id);
  setupPause(w,game);
  music(game,state.boss?.phase===2?'boss-second':state.boss?'boss-first':actOf(level).music);
  const pace = previewPacing(shownInProduction, true);
  let playback=w.autoplay?84:1;
  const sound=stageSounds(game,()=>w.autoplay && playback>1);
  const entrance=state.elapsed===0 ? callLine(w,'voice-'+state.heroId+'-enter') : '';
  const caption=entrance ? entranceCaption(game,w,entrance) : undefined;
  game.timeScale=1;
  let accumulator=0, nextFoot=0, finishTime=-1, zoomTime=0;
  const snap=tune(w,'hitPause'), shake=tune(w,'hitShake');
  const warned=new Set<string>();
  const point=(ev:FrameEvent, lift=30)=>stage.at(ev.x,ev.y-lift);
  const puff=(ev:FrameEvent, lift:number, count:number) => {
    if(game.reducedMotion) return;
    const at=point(ev,lift);
    game.burst(at.x,at.y,{color:0xffdc98,count});
  };
  // During a compressed passage, several real blows can arrive in one rendered frame.
  // Space their labels in screen time so the next tell and the fighters remain visible.
  let lastImpactLabel=-Infinity;
  function impactLabel(...[x,y,words,color,size,rise]:[x:number,y:number,words:string,color:number,size:number,rise?:number]) {
    if(w.autoplay && playback>1) {
      const now=performance.now();
      if(now-lastImpactLabel<240)return;
      lastImpactLabel=now;
    }
    leap(game,words,x,y,color,size,rise);
  }
  // A single trailing cut of paper follows the hero's wrist. Use stage
  // coordinates after camera projection and never introduce a new hit area.
  let nextCut = 0;
  function silk(x:number,y:number,weight:number) {
    if(game.reducedMotion || w.autoplay || state.elapsed < nextCut) return;
    nextCut = state.elapsed + .06;
    const facing = state.player.facing;
    const cut = game.sprite(g => {
      for (const side of [-1,1]) {
        g.beginFill(side>0 ? 0xac281a : 0xffdf89,.88)
          .moveTo(-64,side*7).lineTo(-26,side*12).lineTo(10,0)
          .lineTo(-29,side*6).lineTo(-64,side*7).endFill();
        for (let j=0;j<3;j++) {
          const u = j*15-10, v = side*(12+4*j);
          g.beginFill(0xffedaa).moveTo(u,v).lineTo(u+7,v+side*5)
            .lineTo(u+13,v+side*5).lineTo(u,v).endFill();
        }
      }
    },page(game));
    cut.x=x; cut.y=y; cut.rotation=-18*facing;
    cut.scaleX=facing*.46;cut.scaleY=.4;
    game.tween(cut).to({scaleX:facing*weight, scaleY:weight, alpha:0,
      x:x+facing*21, y:y-7},.23,'quadOut');
    game.after(.25,()=>{ if(!cut.isDisposed) game.remove(cut); });
  }
  function feedback(ev:FrameEvent) {
    const at=point(ev);
    switch(ev.type) {
      case 'bossEntry':
        music(game,'boss-first'); sound('anchor-lit'); w.emitEvent('milestone',ev.id); break;
      case 'bossFlip':
        sound('wind');music(game,'boss-second');w.emitEvent('milestone',ev.id+'-flip');
        stage.burst(ev.x,ev.y-80,false,15);break;
      case 'bossWarning':
        sound('warning');break;
      case 'bossStrike':
        bossView?.attack();sound('heavy');stage.burst(ev.x,ev.y-18,false,6);break;
      case 'bossDeath':
        sound('shred');stage.burst(ev.x,ev.y-60,true,30);
        game.tween(stage.goal).to({rotation:9},.13,'quadOut').to({rotation:0},.27,'quadOut');
        w.emitEvent('milestone',ev.id+'-untied');break;
      case 'ultimate':
        if(caption && !caption.isDisposed) caption.visible=false;
        callLine(w,'voice-'+state.heroId+'-trio'); sound('trio');
        player.act('attack'); w.emitEvent('milestone',ev.id); break;
      case 'trioHit':
        if(ev.id===state.boss?.id)bossView?.hit();
        foes.get(ev.id)?.act('hit'); w.emitEvent('hit',ev.id);
        impactLabel(at.x,at.y-48,String(ev.amount),ev.combo===3?0xffc23d:0xfff0c4,ev.combo===3?42:31);
        stage.burst(ev.x,ev.y-37,false,8);
        sound(ev.combo===3?'finish-hit':'hit');
        if(ev.combo===3 && !game.reducedMotion){game.shake(shake,.15);game.hitStop(snap/Math.max(1,playback));}
        break;
      case 'trioShred':
        foes.get(ev.id)?.act('die'); stage.shred(ev.x,ev.y-34,ev.kind);
        sound('shred'); break;
      case 'jump':
        player.act('jump'); sound(ev.kind==='air'?'air-jump':'jump');
        stage.burst(ev.x,ev.y,false,ev.kind==='air'?14:5);
        if(ev.kind==='air') { puff(ev,0,6); silk(at.x,at.y+22,.7); }
        break;
      case 'dodge':
        player.act('dodge'); sound('dodge'); stage.burst(ev.x,ev.y-12,false,9); break;
      case 'taut':
        sound('pluck');
        if (!game.reducedMotion) game.hitStop(.055 / Math.max(1, playback));
        break;
      case 'unhook':
        stage.releaseThread(); sound('flourish');
        if (!game.reducedMotion) game.hitStop(.065 / Math.max(1, playback));
        break;
      case 'ride':
        sound('step'); w.emitEvent('milestone',ev.id); break;
      case 'secret':
        if (!state.player.liftTick) sound('secret');
        stage.burst(ev.x,ev.y-40,false,16);
        if(!w.autoplay || playback===1) notice(game,w,w.text('foundRoute'),game.safe.y+176,1.1); w.emitEvent('milestone',ev.id); break;
      case 'warning':
        sound('warning'); break;
      case 'detonate':
        foes.get(ev.id)?.act('die');
        stage.burst(ev.x,ev.y,true,24); stage.burst(ev.x,ev.y,false,14);
        sound('shred');
        if(!game.reducedMotion) game.shake(shake,.15);
        break;
      case 'shot':
        sound('light'); stage.burst(ev.x,ev.y,false,5); break;
      case 'shotBreak':
        if(ev.kind!=='range') stage.burst(ev.x,ev.y,true,6);
        break;
      case 'block':
        sound('block'); stage.burst(ev.x,ev.y-35,false,9);
        if(!game.reducedMotion) game.hitStop(snap/Math.max(1,playback));
        break;
      case 'guardBreak':
        sound('shred'); stage.burst(ev.x,ev.y-48,true,9); break;
      case 'land':
        sound('land'); stage.burst(ev.x,ev.y,false,4); break;
      case 'attack':
        player.act('attack'); sound(ev.kind); break;
      case 'foeAttack':
        foes.get(ev.id)?.act('attack'); break;
      case 'miss':
        w.emitEvent('miss',ev.kind); break;
      case 'hit': {
        if(ev.id===state.boss?.id)bossView?.hit();
        const finisher=ev.combo===content.rules.combat.comboLimit;
        const heavy=ev.kind==='heavy' || finisher;
        foes.get(ev.id)?.act('hit');
        sound(finisher?'finish-hit':'hit');
        w.emitEvent('hit',ev.id);
        impactLabel(at.x,at.y-62,String(ev.amount),heavy?0xffc23d:0xfff0c4,heavy?42:31);
        if(ev.combo>1) impactLabel(at.x+42,at.y-44,'×'+ev.combo,0xffa552,25,18);
        stage.burst(ev.x,ev.y-30,false,heavy?14:8);
        puff(ev,30,heavy?6:3);
        silk(at.x,at.y,heavy?1.38:.92);
        if(!game.reducedMotion) {
          game.hitStop(snap*(heavy?tune(w,'heavyPauseRatio'):1)/Math.max(1,playback));
          game.shake(shake*(heavy?tune(w,'heavyShakeRatio'):1),tune(w,'hitShakeSeconds'));
          stage.camera.zoomTo(tune(w,heavy?'cameraHeavyZoom':'cameraLightZoom'),tune(w,'cameraZoomIn'));
          zoomTime=tune(w,'cameraZoomHold');
        }
        break;
      }
      case 'death':
        foes.get(ev.id)?.act('die');
        stage.burst(ev.x,ev.y-28,true,22); sound('shred'); break;
      case 'hurt':
        player.act('hit'); sound('hurt');
        if(!game.reducedMotion) { game.shake(shake,tune(w,'hurtShakeSeconds')); game.hitStop(snap*tune(w,'hurtPauseRatio')/Math.max(1,playback)); }
        impactLabel(at.x,at.y-84,'−'+ev.amount,0xff7a5c,34);
        w.emitEvent('miss',ev.kind); break;
      case 'wick': {
        const loc=point(ev,0);
        sound('wick'); stage.burst(ev.x,ev.y,false,12);
        if(!game.reducedMotion) {
          const ember=game.sprite(undefined,page(game));
          ember.x=loc.x; ember.y=loc.y;
          lampLight(game,ember,0,0,46,46,.9);
          w.slot2d('wick',{layer:ember,width:30,height:36,role:'pickup',fallbackDraw(){}});
          game.tween(ember).to({...hud.lampAt(),scaleX:0.55,scaleY:0.55},0.46,'quadIn');
          game.after(0.47,()=>game.remove(ember));
        }
        const tally = w.text('hudWicks', { n: state.pickedIds.length, m: level.wicks.length });
        impactLabel(loc.x,loc.y-12,ev.amount ? '+'+ev.amount : tally,0xffe07a,28);
        w.emitEvent('milestone',ev.id); break;
      }
      case 'anchor':
        saveGame(w); w.emitEvent('milestone',ev.id);
        sound('anchor-lit'); stage.burst(ev.x,ev.y-55,false,19);
        if(!w.autoplay || playback===1) notice(game,w,w.text('anchorNotice'),game.safe.y+176,1.05); break;
      case 'win':
      case 'lose': {
        const won=ev.type==='win';
        player.act(won?'cheer':'die'); sound(won?'clear':'loss');
        if(!game.reducedMotion) game.flash(won?0xfce6a3:0x863830,0.18);
        if(won) game.tween(stage.goal).to({y:stage.goal.y-24},0.42,'quadOut');
        saveGame(w);
        w.emitEvent(won?'win':'fail',level.id);
        const stars=won ? state.lastRating?.stars ?? 0 : 0;
        const stats={level:number,levelId:level.id,hero:state.heroId,seconds:Math.round(state.elapsed),score:stars,wicks:state.pickedIds.length};
        w.commercial.track(won?'level_win':'level_lose',stats);
        if(won && state.lastRating?.gained) {
          const total=bestStarsTotal(state);
          for(const talent of content.talents) if(total>=talent.stars && total-state.lastRating.gained<talent.stars)
            w.commercial.track('talent_unlock',{...stats,talentHero:talent.heroId,talent:talent.id,stars:total});
        }
        if(won && tutorialPending) w.commercial.track('tutorial_complete',stats);
        finishTime=w.autoplay ? .08 : .75;
        break;
      }
    }
  }
  function draw(dt:number) {
    const p=state.player,t=state.elapsed;
    stage.update(dt,controls.pressingDown);
    player.pose({x:p.x,y:p.y,facing:p.facing,speed:p.vx,verticalSpeed:p.vy,air:!p.grounded,dodge:p.dodgeTime>0,lift:stage.liftPose(),
      attack:p.attack?.kind,attackTime:p.attack?.age},t,dt);
    player.root.visible=!state.ultimate;
    if(stage.thread?.attached) stage.thread.tie('threadPin' in player ? player.threadPin(stage.world) : undefined);
    const view=stage.camera.snapshot().view;
    for(const foe of state.foes) {
      let actor=foes.get(foe.id);
      if(!actor) {
        actor=makeFoe(foe);
        foes.set(foe.id,actor);
      }
      if(stage.light && !shadowed.has(foe.id)){
        const cast=stage.light.cast(enemyOf(foe.kind).slot,actor.width,actor.height,()=>({
          x:foe.x,y:foe.y+actor.shadowOffset,facing:foe.facing,visible:foe.hp>0}),true);
        shadowed.add(foe.id);actor.shadow.visible=!cast;
      }
      actor.root.visible=foe.hp>0 && foe.x>=view.x-90 && foe.x<=view.x+view.width+90;
      if(!actor.root.visible) continue;
      const attack=foe.intent==='aim'?'windup':foe.intent==='windup'||foe.intent==='strike'?foe.intent:undefined;
      actor.pose({foe,x:foe.x,y:foe.y,facing:foe.facing,speed:foe.vx,verticalSpeed:foe.vy,air:!foe.grounded,attack,
        guard:foe.intent==='guard',broken:foe.guardBroken>0,dead:foe.hp<=0},t,dt);
      if(enemyOf(foe.kind)?.behavior !== 'shield' && foe.intent==='windup' && !warned.has(foe.id)) {warned.add(foe.id);sound('warning');}
      if(foe.intent!=='windup') warned.delete(foe.id);
    }
    if(p.grounded && Math.abs(p.vx)>65 && t>nextFoot) {sound('step');nextFoot=t+0.30;}
    if(zoomTime>0 && (zoomTime-=dt)<=0) stage.camera.zoomTo(1,tune(w,'cameraZoomOut'));
    if(stage.light)player.shadow.visible=false;
    bossView?.update(dt);
    stage.light?.update(view.x,view.width);
    stage.rims(!state.ultimate);
    showTrio(dt);
    hud.update(controls.pressingDown);
  }
  draw(0);
  return (seconds:number)=>{
    if(finishTime>=0) {
      finishTime-=seconds;
      if(finishTime<=0) {finishTime=Infinity;void w.scenes.goto('result');}
      return;
    }
    controls.sample();
    // Accelerated travel may legitimately accumulate more rule ticks on slow devices.
    // The first flip, ride, dodge or trio still yields immediately to its normal-speed frame.
    accumulator=Math.min(w.autoplay ? 2 : .4,accumulator+seconds*playback);
    let simulated=0;
    while(accumulator+1e-9>=DT && state.outcome==='playing') {
      accumulator-=DT;
      simulated+=DT;
      const command=w.autoplay?steer(state,1,true,'thread'):controls.next();
      const before=state.player.energy;
      const events=step(state,command,stage.query);
      for(const ev of events) feedback(ev);
      if(before<content.rules.combat.maxEnergy && state.player.energy===content.rules.combat.maxEnergy) sound('full');
      if (w.autoplay) {
        const speed = pace(state, events), enteringCloseup = speed < playback;
        playback = speed;
        if (enteringCloseup) { accumulator = 0; break; }
      }
    }
    draw(w.autoplay?simulated:seconds);
  };
}

export function registerLevel(w:WingContext) {
  let frame:((seconds:number)=>void)|undefined;
  w.scenes.register('level',{
    label:w.text('onStage'),pause:true,
    async setup(game,wing) {
      frame=undefined;
      if(!state.heroId || !state.levelId || state.outcome!=='playing')
        startRun(state.heroId || content.heroes[0].id,state,currentLevel().id);
      const { signal } = wing.scenes.scope;
      const current = () => !signal.aborted && wing.scenes.current === 'level';
      try {
        const next = await openLevel(game,wing);
        if (current()) frame = next;
      } catch (error) {
        if (error instanceof LeftStage && !current()) return;
        if (!(error instanceof MissingStageTexture) &&
            !(error instanceof Error && 'code' in error && error.code === 'ASSET_LOAD_FAILED')) throw error;
        if (!current()) return;
        console.warn('[Stitch of Light] Stage artwork unavailable', error);
        // A restart during setup would join this same attempt. Return on the first step
        // so Continue can reopen the saved scene without starting or counting a new run.
        game.after(0, () => {
          if (!current()) return;
          const returning = wing.scenes.goto('title');
          const title = wing.scenes.scope;
          void returning.then(() => {
            if (title.signal.aborted || wing.scenes.current !== 'title') return;
            const saved = wing.autoplay ? null : wing.progress.load<ReturnType<typeof snapshot>>('auto')?.run;
            const retry = saved?.outcome === 'playing' && saved.heroId === state.heroId &&
              saved.levelId === state.levelId && saved.attempt === state.attempt;
            if (retry) wing.ui.toast(wing.language === 'en'
              ? 'Stage unavailable. Choose Continue to retry.' : '舞台加载失败，请选「续演」重试。');
            else wing.ui.toast(wing.language === 'en'
              ? 'Stage unavailable. Try again from the title.' : '舞台加载失败，请从标题页重试。');
          });
        });
      }
    },
    update(seconds) {frame?.(seconds);}
  });
}
