import { previewBattleClock,previewOutro } from '../autoplay.ts';
import {beginPractice} from '../campaign.ts';
import { combatSound,playEcho,riposteNotes,score } from '../audio.ts';
import { riposteCue, type RiposteCue } from '../duelGuide.ts';
import { createControls } from '../controls.ts';
import { catalog,rewardFor,sword } from '../data.ts';
import { createHud } from '../hud.ts';
import { duelPauseItems,enter, go, persist, rewardCheckpoint, rewardPauseItems, takeFirstInput, noteFirstDefense, trackBattleResult } from '../journey.ts';
import { command,shade,words,type Game,type Wing } from '../presentation.ts';
import { duelReplay, step } from '../rules.ts';
import { tune } from '../tuning.ts';
import { state } from '../state.ts';
import { setupWorld } from '../world.ts';
import {choosingDeparture,fitNativeButtons} from '../shellLayout.ts';

export function registerArena(w:Wing) {
  let tick:(dt:number)=>void=()=>{};
  w.scenes.register('arena',{label:w.text('result'),pause:true,async setup(g:Game) {
    // 结局后的独立入场沿用「试末式」，保留六枚岸印和正篇存档。
    if(state.campaignStage==='ending' && !state.practice)beginPractice(state);
    const world=setupWorld(g,w,state.bossId);
    const controls=createControls(g,w);
    const hud=createHud(g,w,state,controls);
    w.pause.enabled=true;
    const escape=(ev:KeyboardEvent)=>{if(ev.key==='Escape'&&!ev.repeat&&!w.pause.paused&&!g.asking&&!choosingDeparture(g) && w.scenes.current==='arena' && w.pause.open()){ev.preventDefault();ev.stopImmediatePropagation();}};
    if(typeof window!=='undefined')window.addEventListener('keydown',escape,true);
    enter(()=>{if(typeof window!=='undefined')window.removeEventListener('keydown',escape,true);controls.dispose();hud.dispose();world.dispose();});
    score(g,state.bossPhase===2?'flood-bgm':'duel-bgm');
    const fps=catalog.duelRules[0].fps;
    const announceResult=(won:boolean)=>{
      const key=state.practice?(won?'practiceWon':'practiceLost'):(won?'chapterWon':'chapterLost');
      w.emitEvent(won?'milestone':'fail',w.text(key));
      trackBattleResult(w,won);
      g.flash(won?0x8d7856:0x613c42,(g.reducedMotion||w.settings.values.calm)?.035:.11);
    };
    const reward=rewardCheckpoint(w,()=>{
      playEcho(g,w,rewardFor(state.bossId).echoSound);
      announceResult(true);
    });
    let dismissRetry:(()=>void)|undefined;
    const recordVictory=()=>{
      if(reward.record()){
        dismissRetry?.();
        return;
      }
      if(dismissRetry){w.ui.toast(w.text('saveFailed'));return;}
      // Hold the fallen pose. The pause menu cannot leave past the unwritten reward either: its one way back writes it.
      w.pause.items(rewardPauseItems(g,w,reward));
      const panel=shade(g,290,326,640,184,.96);
      const reason=words(g,w.text('saveFailed'),609,343,24,undefined,false,'center');
      const button=command(g,w,'retryRewardSave',706,449,380,recordVictory,'primary');
      dismissRetry=()=>{panel.visible=reason.visible=button.sprite.visible=false;};
    };
    g.timeScale=1;
    if(state.frame===0 && state.bossIndex===0) {
      w.say('voice-hero-shore');
    }
    w.pause.items(duelPauseItems(g,w));
    let leftover=0, outro=0, first=takeFirstInput();
    let released=false;
    let heldSeconds=0,previousQi=state.qi;
    const previewStep=previewBattleClock(state,{combatRate:tune(w,'previewCombatRate'),
      parryHold:tune(w,'parryHoldSeconds'),repeatHold:tune(w,'repeatParryHoldSeconds'),parrySpeed:tune(w,'parryTimeScale')});
    let lastPreviewTime=performance.now();
    const note=riposteNotes();
    let lastShown:typeof state|undefined,lastFrame=-1,counter:RiposteCue|undefined;
    const draw=(dt:number,events:ReturnType<typeof step>,shown=state)=>{
      // 慢放时多次绘制同一帧，手柄、触键、声画只共用一份试剑结果。
      if(shown!==lastShown || shown.frame!==lastFrame){
        lastShown=shown;lastFrame=shown.frame;
        counter=riposteCue(shown);
      }
      world.sync(shown,dt,events,{counter,replay:shown!==state,yaw:controls.yawOffset*Math.PI/180,
        pitch:(controls.pitch-catalog.inputFeel[0].restPitch)*Math.PI/180,compact:controls.compactLayout});
      controls.present(world.bearing,shown,counter);
      hud.update(shown,dt,events,counter,world.contact);
      if(shown===state){
        const sound=note(shown.perfectParries,shown.bossId,counter,dt);
        if(sound && w.settings.values.sfx && !g.sfx.muted)g.sfx.play(sound,{volume:shown.bossIndex===0?.86:.58});
      }
    };
    const record=w.autoplay?undefined:w.replay?.bind({
      ...duelReplay(state),stepSeconds:1/fps,
      draw:(copy,dt,events)=>draw(dt,events,copy),
      finish(){controls.reset();draw(0,[]);}
    });
    draw(0,[]);
    if(state.campaignStage==='reward')recordVictory();
    let nativeStart=g.ui.numChildren;
    tick=(dt)=>{
      if(nativeStart>=0){fitNativeButtons(g,nativeStart,false,w.ui.tokens.height.secondary);nativeStart=-1;}
      const now=performance.now();
      const previewDt=Math.min(1,(now-lastPreviewTime)/1000);
      lastPreviewTime=now;
      if(w.pause.paused||g.asking||choosingDeparture(g))return;
      if(g.keys.pressed('escape','pad:start')){w.pause.open();return;}
      const visualDt=w.autoplay?previewDt:Math.min(.15,dt/g.timeScale);
      if(state.outcome!=='playing'||state.campaignStage!=='duel') {
        draw(visualDt,[]);
        if(state.campaignStage==='reward'&&!reward.saved){
          if(g.keys.pressed('enter','pad:a'))recordVictory();
          return;
        }
        outro+=visualDt;
        const outroSeconds=w.autoplay ? previewOutro(state) : .80;
        if(outro>=outroSeconds){g.timeScale=1;go(w,state.campaignStage==='reward'?'reward':'end');}
        return;
      }
      controls.poll(visualDt);
      // 触刃后改用真实时间保持留弧。试玩加速只影响常速段。
      if(heldSeconds>0){
        heldSeconds=Math.max(0,heldSeconds-visualDt);
        if(!heldSeconds)g.timeScale=1;
      }
      const events:ReturnType<typeof step>=w.autoplay?previewStep(previewDt,first):[];
      if(w.autoplay){first=undefined;noteFirstDefense(w,events);}
      else leftover+=Math.min(dt,.25);
      while(leftover>=1/fps && state.outcome==='playing' && state.campaignStage==='duel') {
        const intent=first ?? controls.take(world.bearing*180/Math.PI);
        first=undefined;
        record?.(intent);
        const beat=step(state,intent);
        noteFirstDefense(w,beat);
        events.push(...beat);
        leftover-=1/fps;
        if(beat.some(e=>e.kind==='phaseBreak'||e.kind==='phaseRise'||e.kind==='execution'||e.kind==='executeEnd')){
          heldSeconds=0;g.timeScale=1;
          leftover=0;break;
        }
        if(beat.some(e=>e.kind==='parry')){
          heldSeconds=tune(w,'parryHoldSeconds');
          g.timeScale=tune(w,'parryTimeScale');
          leftover=0;
          break;
        }
      }
      draw(visualDt,events);
      if(previousQi<catalog.playerStats[0].qi && state.qi>=catalog.playerStats[0].qi)g.sfx.play('full');
      previousQi=state.qi;
      // A cancelled wind-up makes no swing sound. Dispatch once even when one draw spans several ticks.
      const move=sword(state.comboNode);
      const newMotion=events.some(e=>e.kind==='light'||e.kind==='heavy');
      if(newMotion||!move)released=false;
      if(move&&!released&&(move.kind==='light'||move.kind==='heavy')&&
          state.heroActionFrame>=move.windup-(move.kind==='heavy'?4:2)){
        released=true;
        g.sfx.play(move.kind,{pitch:move.id==='L2'?1.15:move.id==='L3'?.87:1});
      }
      for(const event of events) {
        const kind=event.kind;
        const sound=combatSound(event);
        if(kind==='bossStrike' && event.move==='pole-sweep' && state.firstSweepLesson){
          hud.sweepContact(events.some(e=>e.kind==='parry'));
        }
        if(sound&&kind!=='light'&&kind!=='heavy'){
          const heavy=kind==='hit'&&sword(event.move??'')?.kind==='heavy';
          const pitch=event.tap?[.85,1.16,1.32][event.tap.beat]??1:heavy?.74:event.move==='L2'?1.12:1;
          g.sfx.play(sound,{pitch});
          if(heavy)g.sfx.play('iceThump');
        }
        if(kind==='pithQi')persist(w);
        if(kind==='hit'||kind==='hurt') w.emitEvent('hit',w.text(kind==='hit'?'landed':'wounded'),{move:event.move,damage:event.amount});
        if(kind==='miss') w.emitEvent('miss',w.text('missed'));
        if(kind==='parry'){
          g.sfx.play('fracture');
          w.emitEvent('hit',w.text('parryTitle'),{move:event.move,posture:state.bossPosture});
        }
        if(kind==='execution'||kind==='executeHit'){persist(w);w.emitEvent('hit',w.text('executeCue'),{damage:event.amount??0});}
        if(kind==='ultimate')w.emitEvent('milestone',(catalog.playerMoves.find(m=>m.id==='ultimate')!)[w.language==='en'?'nameEn':'nameZh']);
        if(kind==='break')w.emitEvent('milestone',w.text('poiseBroken'));
        if(kind==='phaseBreak'||kind==='phaseRise'){
          w.emitEvent('milestone',w.text(kind==='phaseBreak'?'lakeBreak':'lakeRise'),{phase:state.bossPhase});
          if(kind==='phaseRise')score(g,'flood-bgm');
          persist(w);
        }
        if(kind==='floodHit')w.emitEvent('hit',w.text('floodImpact'),{damage:event.amount,zone:state.activeFloodZone});
        if(kind==='reward'){
          g.timeScale=1;
          recordVictory();
        }else if(kind==='win'||kind==='lose'){
          announceResult(kind==='win');
          persist(w);g.timeScale=1;
        }
      }
    };
  },update(dt){tick(dt);}});
}
