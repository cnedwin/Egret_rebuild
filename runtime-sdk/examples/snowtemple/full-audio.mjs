// SPDX-License-Identifier: Apache-2.0
// The prepared game supplies the cue selector from its authenticated original soundtrack source.
const SCORE_RETRY_DELAY = 0.5;

export async function createFullAudio(host, {SCENES={},UI={},MIN_GAP={},forEvent}={}) {
  if (host.audio && typeof forEvent!=='function') throw Error('Prepare the original SnowTemple sound palette first');
  const output=host.audio;
  const catalog=output ? JSON.parse(await host.assets.readText('audio/cues.json')) : undefined;
  const dialogueIds=new Set(['lin-opening','lin-yard','lin-wave','lin-gate','lu-meet','lu-demand','lu-rage','lu-end']);
  const channels=new Map(), tails=new Set(), voices=new Map(), lastPlayed=new Map();
  let started=false, closed=false, enabled=true, paused=false, volume=1, mood='road', spoken=0;
  let x=0,z=0,alternate=0,duckUntil=0,retryAt=Infinity;
  const now=()=>performance.now()/1000;
  function level(bus) {
    if (bus==='music') return paused ? 0.15 : spoken ? 0.14 : now()<duckUntil ? 0.19 : 0.42;
    if (bus==='ambience') return paused ? 0.065 : spoken ? 0.12 : 0.22;
    if (bus==='fx') return paused ? 0.18 : spoken ? 0.53 : 0.83;
    return bus==='menu' ? 0.64 : 0.96;
  }
  function gain(voice,factor=1) {
    const value=voice.amount*level(voice.bus)*factor;
    if (voice.last!==value) {output.gain(voice.id,value);voice.last=value;}
  }
  function update() {
    if (!output || !started || closed) return;
    const time=now();
    if (spoken && !output.alive(spoken)) spoken=0;
    for (const [id,v] of voices) {
      if (!output.alive(id)) voices.delete(id); else gain(v);
    }
    for (const [bus,v] of channels) {
      if (v.name!=='end' && !output.alive(v.id)) {
        channels.delete(bus);
        if (enabled) retryAt=Math.min(retryAt,time+SCORE_RETRY_DELAY);
      } else gain(v,Math.min(1,(time-v.since)/v.fade));
    }
    for (const v of tails) {
      const f=1-(time-v.since)/v.fade;
      if (f<=0) {output.stop(v.id);tails.delete(v);} else gain(v,f*v.from);
    }
  }
  function scenes() {
    if (!output || !started || closed || !enabled) return;
    retryAt=Infinity;
    const names=SCENES[mood];
    for (const [i,bus] of ['music','ambience'].entries()) {
      const name=names[i], old=channels.get(bus);
      if (old?.name===name) continue;
      const fade=i===0 ? 0.62 : 0.88, since=now();
      const id=output.play('audio/'+name+'.wav',{loop:name!=='end',gain:0,first:0,count:0,pan:0});
      if (!id) {retryAt=since+SCORE_RETRY_DELAY;continue;}
      if (old) {
        old.from=Math.min(1,(since-old.since)/old.fade); old.since=since;
        // Limit crossfade tails even when several scenes are selected in a single frame.
        for (const v of tails) if (v.bus===bus) {output.stop(v.id);tails.delete(v);}
        tails.add(old);
      }
      channels.set(bus,{id,name,bus,since,fade,amount:1,last:0});
    }
  }
  function stopDialogue() {if (spoken) output.stop(spoken);spoken=0;}
  function shot(name,amount,priority,event,bus) {
    if (!output || !started || !enabled || closed || (paused && bus!=='menu')) return;
    const cue=catalog.cues[name];
    if (!cue) return;
    update();
    if (voices.size>=12) {
      let victim;
      for (const v of voices.values()) if (v.priority<priority && (!victim || v.priority<victim.priority)) victim=v;
      if (!victim) return;
      output.stop(victim.id); voices.delete(victim.id);
    }
    const dx=Number.isFinite(event?.x) && Number.isFinite(event?.z) ? event.x-x : 0;
    const dz=Number.isFinite(event?.x) && Number.isFinite(event?.z) ? event.z-z : 0;
    amount*=Math.max(priority>=3 ? 0.61 : 0.25,1/Math.sqrt(1+(Math.hypot(dx,dz)/7)**2));
    const id=output.play('audio/'+cue[0]+'.wav',{first:cue[1],count:cue[2],loop:false,
      gain:amount*level(bus),pan:Math.max(-0.64,Math.min(0.64,dx/18))});
    if (!id) return;
    voices.set(id,{id,bus,amount,priority,last:amount*level(bus)});
    if (priority===3) duckUntil=Math.max(duckUntil,now()+(name==='warn-danger'?0.48:0.33));
  }
  function play(event) {
    if (!event || !enabled || !started || paused || closed || !output) return;
    if (event.type==='hit' && event.source==='fire' || event.type==='fire' && event.harm!=='hero') return;
    if (event.type==='fire' || event.type==='ignite') event={...event,type:'strike',move:{name:'fire'}};
    else if (event.type==='scorch') event={...event,type:'hurt',heavy:false};
    else if (event.type==='wave') event={...event,type:'party'};
    else if (event.type==='arrowStuck') event={...event,type:'deflect'};
    const gap=MIN_GAP[event.type]??0,time=now();
    if (time-(lastPlayed.get(event.type)??-Infinity)<gap) return;
    const cue=forEvent(event,alternate++%2?'a':'b');
    if (cue) {if (gap) lastPlayed.set(event.type,time);shot(cue[0],cue[1],cue[2]??1,event,'fx');}
  }
  function master() {if (output && !closed) output.master(enabled ? 0.87*volume : 0);}
  return {
    start(){if (!closed) {started=true;master();scenes();}},
    setMood(value){mood=value==='boss'?'boss1':Object.hasOwn(SCENES,value)?value:'road';scenes();},
    setOn(value){if (closed) return;enabled=Boolean(value);if (!enabled) stopDialogue();master();scenes();},
    setVolume(value){if (Number.isFinite(value)) {volume=Math.max(0,Math.min(1,value));master();}},
    setPaused(value){
      paused=Boolean(value);
      if (paused) stopDialogue();
      else if (retryAt!==Infinity) retryAt=0;
      update();
    },
    setListener(px,pz){if (Number.isFinite(px)&&Number.isFinite(pz)) {x=px;z=pz;}},
    play,playUi(action){if (Object.hasOwn(UI,action)) shot('ui-'+action,UI[action],4,null,'menu');},
    gong(){shot('gong',0.53,2,null,'fx');},
    update(){
      // The portable bridge reopens only after the game resume callback returns.
      if (enabled && !closed && !paused && retryAt!==Infinity && now()>=retryAt) scenes();
      update();
    },stopDialogue,
    prepareDialogue(){}, // Every approved speech clip is installed with the game.
    speak(id) {
      if (!dialogueIds.has(id)||!output||!started||!enabled||paused||closed) return false;
      stopDialogue();
      // A PCM-only native host can use the same cue with a locally prepared WAV.
      spoken=output.play(catalog.dialogueAssets?.[id]??('dialogue/'+id+'.mp3'),{loop:false,first:0,count:0,gain:level('dialogue'),pan:0});
      update(); return Boolean(spoken);
    },
    close(){if (closed) return;closed=true;stopDialogue();
      for (const v of [...voices.values(),...tails,...channels.values()]) output.stop(v.id);
      voices.clear();tails.clear();channels.clear();}
  };
}
