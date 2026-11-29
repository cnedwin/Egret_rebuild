// SPDX-License-Identifier: Apache-2.0
import {createMemorySaveStorage} from '@egret/engine/kit';
import {begin,quiet,step} from './original/rules/game.mjs';
import {grade} from './original/rules/tiers.mjs';
import {captureTempleLoadout,createTempleReplay} from './original/chapter.mjs';
import {openProgress,recordClear,recordStand} from './original/progress.mjs';
import {openSave} from './original/saves.mjs';
import {DIALOGUE} from './original/dialogue.mjs';
import {createLessons} from './original/lessons.mjs';
import {createFullControls} from './full-controls.mjs';
import {fullHud} from './full-game-hud.mjs';
import {createRun,runStore} from './full-game-save.mjs';

const dt=1/60;
const lines={open:[[0.28,'lin-opening']],meet:[[0.08,'lu-meet'],[3,'lu-demand']],rage:[[0.36,'lu-rage']],end:[[0.62,'lu-end']]};
const freshSummary=()=>({time:0,parries:0,ripostes:0,falls:0,hurts:0,kills:0});
const counter={parry:'parries',riposte:'ripostes',fall:'falls',hurt:'hurts',scorch:'hurts',death:'kills'};

export function createFullGame({storage=createMemorySaveStorage(),seed}={}) {
  const {progress,save:saveProgress}=openProgress(storage);
  const preferences=openSave(storage,'snow-temple-native-settings',{defaults:()=>({sound:true,volume:0.8})});
  const settings={sound:preferences.data.sound!==false,volume:Number.isFinite(preferences.data.volume)?Math.max(0,Math.min(1,preferences.data.volume)):0.8};
  const controls=createFullControls(), checkpoints=runStore(storage);
  let saved=checkpoints.read(), screen='title', panel='', run=null, duel=false, quickMeet=false, suspended=false, loadout=null;
  let carry=0, summary=freshSummary(), pending=[], speech=null, hint=null, lesson=createLessons(), notifications=[];
  const activeGame=()=>run?.game??null;
  const ui=id=>notifications.push({type:'ui',id});
  function say(id) {
    const d=DIALOGUE[id];
    if (!d) return;
    speech={text:d.who+'　'+d.text,until:run.game.time+d.seconds+0.19};
    notifications.push({type:'voice',id});
  }
  function checkpoint() {
    if (!run || screen==='result' || run.game.over || run.game.stage==='done') return;
    const session={summary,loadout,duel,quickMeet,pending,carry,speech,hint};
    if (checkpoints.write(run,session)) saved=true;
  }
  function start(action) {
    const previous=activeGame(), rematch=action==='temple';
    if (action==='climb') { progress.tier=Math.min(progress.open,previous.tier+1); saveProgress(); }
    const mode=action==='yard'?'yard':'chapter', tier=mode==='yard'?1:(rematch?loadout.tier:progress.tier);
    const roll=seed ?? ((Math.random()*2**31)|0);
    run=createRun(roll,{mode,tier});
    if (rematch) {
      // Use the upstream doorway replay, with precisely the original earned loadout.
      const replay=createTempleReplay(loadout,roll);
      const rand=run.game.rand;
      Object.assign(run.game,replay,{rand});
    } else loadout=null;
    screen='play'; panel=''; duel=rematch; quickMeet=rematch; carry=0; pending=[]; speech=hint=null;
    summary=freshSummary(); lesson=createLessons(); controls.clear();
    ui('start');
    if (mode==='chapter' && !duel) { begin(run.game); for (const e of run.game.events) observe(e); }
    checkpoint();
  }
  function resumeSaved() {
    const next=checkpoints.read();
    if (!next) { saved=null; return; }
    ({run,loadout,duel,quickMeet=false,carry,pending,summary,speech,hint}=next);
    screen='play'; panel=''; controls.clear(); lesson=createLessons(); ui('confirm');
  }
  function result() {
    const g=run.game;
    if (g.mode==='yard') recordStand(progress,g.wave);
    else if (!duel) recordClear(progress,g.tier,grade(summary).mark);
    saveProgress(); checkpoints.remove(); saved=null;
    screen='result'; panel=''; controls.clear(); pending=[]; speech=hint=null;
    notifications.push({type:'gong'});
  }
  function observe(e) {
    const g=run.game;
    if (counter[e.type]) summary[counter[e.type]]++;
    if (e.type==='cine') {
      if (e.id==='meet' && quickMeet) { g.cine=0; quickMeet=false; }
      else {
        pending=(lines[e.id]??[]).map(([delay,id])=>({at:g.time+delay,id}));
        if (e.id==='open') pending.push({at:g.time+1.15,id:'gong'});
      }
    }
    if (e.type==='stage') {
      if (e.stage==='yard') say('lin-yard');
      if (e.stage==='gate') say('lin-gate');
      if (e.stage==='boss' && !loadout) loadout=captureTempleLoadout(g);
    }
    if (e.type==='party') say('lin-wave');
    if (e.type==='choice') { controls.clear(); ui('open'); }
    if (e.type==='boon') { controls.clear(); ui('confirm'); }
    const reminder=lesson(e,g.hero.counter>0,Boolean(hint));
    if (reminder) hint={text:reminder,until:g.time+4};
  }
  function model() {
    return fullHud({screen,panel,game:activeGame(),progress,summary,canContinue:Boolean(saved),loadout,duel,settings,
      speech:speech?.text,hint:hint?.text});
  }
  function menu(id) {
    controls.clear();
    if (id==='continue') return resumeSaved();
    if (['chapter','yard','temple','climb'].includes(id)) return start(id);
    if (id.startsWith('pick')) { controls.pick(Number(id.slice(4))); return; }
    if (id==='back') {
      if (panel) panel='';
      else if (screen==='pause') screen='play';
      ui('back'); return;
    }
    if (id==='menu') { screen='pause'; checkpoint(); ui('open'); return; }
    if (['settings','help','bag'].includes(id)) { panel=id; ui('open'); return; }
    if (id==='title') {
      checkpoint(); screen='title'; run=null; panel=''; pending=[]; speech=hint=null; ui('back'); return;
    }
    if (id==='tierUp' || id==='tierDown') {
      progress.tier=Math.max(1,Math.min(progress.open,progress.tier+(id==='tierUp'?1:-1))); saveProgress();
    }
    if (id==='sound' || id==='quieter' || id==='louder') {
      if (id==='sound') settings.sound=!settings.sound;
      else settings.volume=Math.max(0,Math.min(1,Math.round((settings.volume+(id==='louder'?0.1:-0.1))*10)/10));
      preferences.save(settings);
    }
    ui('select');
  }
  function advance() {
    if (suspended || screen!=='play' || panel) return [];
    const g=run.game;
    if (!g.choice && !g.over && g.stage!=='done') summary.time+=dt;
    carry+=g.slow>0?0.32:1;
    if (carry<1) return [];
    carry-=1;
    const input=controls.sample();
    const events=step(g,g.cine>0 && !g.choice?quiet():input,dt);
    for (const event of events) observe(event);
    if (speech && g.time>=speech.until) speech=null;
    if (hint && g.time>=hint.until) hint=null;
    while (pending.length && pending[0].at<=g.time) {
      const {id}=pending.shift();
      if (id==='gong') notifications.push({type:'gong'});
      else say(id);
    }
    if (g.over || (g.stage==='done' && g.cine<=0)) result();
    else if (events.some(e=>['party','wave','boon','stage','revive','rest'].includes(e.type) || (e.type==='cine' && e.id==='rage'))) checkpoint();
    return events;
  }
  return {get game(){return activeGame();},get screen(){return screen;},get progress(){return progress;},get summary(){return summary;},
    model,advance,touches:controls.touches,input(e){ if (!suspended) controls.pointer(e,model(),menu); },
    drainUi(){const result=notifications;notifications=[];return result;},
    pause(){ if (!suspended) { controls.clear(); checkpoint(); suspended=true; } },
    resume(){ suspended=false; }
  };
}
