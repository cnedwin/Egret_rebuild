// SPDX-License-Identifier: Apache-2.0
// The pinned game's score and cue policy are retained at the portable voice
// boundary. The system mixer owns playback; no browser audio object is emulated.
const DETAIL = new Set(['tap','clap','swish','whirl','jump','land','ember']);
const INTERVAL = {
  tap:75,clap:155,swish:55,whirl:100,jump:100,land:105,ember:270,
  staff:45,uplift:60,smash:90,guard:75,parry:90,hurt:120,
  drum:120,smallGong:220,gong:850,magic:300,confirm:80,cancel:80
};
const limit = (value,min,max) => Math.min(max,Math.max(min,value));
const MASTER = 0.84;
const FADE = 900;

export function createPortableLanternSound(audio, storage, catalog) {
  if (!audio || !catalog || catalog.schemaVersion !== 1) throw Error('Lantern portable audio unavailable');
  const cues = new Map(Object.entries(catalog.cues).map(([name,rates]) => [name,{rates,next:0,last:-Infinity,voices:[]}]));
  const preference = name => { try { return storage.getItem('lantern-'+name) === 'off'; } catch {return false;} };
  const remember = (name,value) => { try {storage.setItem('lantern-'+name,value?'off':'on');} catch {} };
  let muted=preference('effects'),musicMuted=preference('music'),dim=false,court=false;
  let wanted,active,fading,closed=false,paused=false,ready=false,now=0,last,fadeAt=0,lastRetry=-Infinity;
  let mix=0.78;
  const alive=track=>track && audio.alive(track.id);
  const retire=track=>{ if(track) audio.stop(track.id); };
  const progress=()=>limit((now-fadeAt)/FADE,0,1);
  const level=()=>dim?0.23:court?0.59:0.78;
  function gain(track,value) {
    if(track.gain===undefined||Math.abs(track.gain-value)>0.0001) {
      if(audio.gain(track.id,value))track.gain=value;
    }
  }
  function updateMusic() {
    const amount=progress(), base=musicMuted?0:MASTER*mix;
    if(active && alive(active)) gain(active,base*amount);
    if(fading) {
      if(amount===1 || !alive(fading)) {retire(fading);fading=undefined;}
      else gain(fading,base*fading.weight*(1-amount));
    }
  }
  function begin() { if(!closed) ready=true; return Promise.resolve(); }
  function startMusic() {
    if(closed||paused||musicMuted||!wanted||!catalog.scores[wanted])return;
    if(active?.act===wanted&&alive(active))return;
    lastRetry=now;
    const score=catalog.scores[wanted];
    // Do not retain a third decoded music deck during rapid act changes.
    retire(fading);fading=undefined;
    const id=audio.play(score.file,{loop:true,gain:0,pan:0});
    if(!id)return;
    fading=alive(active)?{...active,weight:progress()}:undefined;
    active={id,act:wanted,seconds:score.frames/score.rate,gain:0};
    fadeAt=now;
    updateMusic();
  }
  function score(act) {
    if(closed)return;
    if(act===wanted&&active?.act===act&&alive(active))return;
    wanted=Object.hasOwn(catalog.scores,act)?act:undefined;
    if(!wanted) {
      retire(fading);
      fading=alive(active)?{...active,weight:progress()}:undefined;
      active=undefined;fadeAt=now;
      updateMusic();return;
    }
    void begin();
    startMusic();
  }
  function play(name,{volume=1,rate=1,pan=0}={}) {
    if(closed||paused||muted||![volume,rate,pan].every(Number.isFinite))return;
    if(!ready)void begin();
    const cue=cues.get(name);
    if(!cue||now-cue.last<(INTERVAL[name]??60))return;
    let total=0;
    for(const item of cues.values()) {
      item.voices=item.voices.filter(id=>audio.alive(id));
      total+=item.voices.length;
    }
    const quiet=DETAIL.has(name);
    if(total>=(quiet?4:8)||cue.voices.length>=(quiet||name==='gong'?1:2))return;
    // The portable API has no playback-rate option. Select the closest
    // pre-rendered fixed rate; the pinned campaign's rates are all included.
    const variation=cue.rates.reduce((best,item)=>Math.abs(item.rate-rate)<Math.abs(best.rate-rate)?item:best);
    const sample=variation.takes[cue.next%variation.takes.length];
    const id=audio.play(catalog.foley,{first:sample.first,count:sample.count,
      gain:MASTER*0.80*limit(volume,0,1),pan:limit(pan*0.7,-0.62,0.62)});
    if(id){cue.voices.push(id);cue.next++;cue.last=now;}
  }
  function update(elapsedMs) {
    if(closed||!Number.isFinite(elapsedMs))return;
    const dt=last===undefined?0:limit(elapsedMs-last,0,250);
    last=elapsedMs;
    if(paused)return;
    now+=dt;
    mix+=(level()-mix)*Math.min(1,dt/420);
    if(active&&!alive(active))active=undefined;
    if(wanted&&!musicMuted&&(!active||active.act!==wanted)&&now-lastRetry>=1000)startMusic();
    updateMusic();
  }
  return {
    begin,score,play,update,
    get ready(){return ready?cues.size:0;},
    dim(value){dim=Boolean(value);},
    court(value){court=Boolean(value);},
    get muted(){return muted;},
    set muted(value){
      muted=Boolean(value);remember('effects',muted);
      if(muted)for(const cue of cues.values()){for(const id of cue.voices)audio.stop(id);cue.voices=[];}
    },
    get musicMuted(){return musicMuted;},
    set musicMuted(value){
      musicMuted=Boolean(value);remember('music',musicMuted);
      if(!musicMuted)startMusic();
      updateMusic();
    },
    state(){
      return {theme:active?.act,voice:alive(active)?'active':'ended',duration:active?.seconds,
        scoreDecks:Number(Boolean(active))+Number(Boolean(fading)),
        effectsVoices:[...cues.values()].reduce((n,cue)=>n+cue.voices.filter(id=>audio.alive(id)).length,0),
        dim,court,muted,musicMuted};
    },
    pause(){paused=true;last=undefined;},
    resume(){paused=false;last=undefined;},
    close(){
      if(closed)return;closed=true;
      retire(active);retire(fading);active=fading=wanted=undefined;
      for(const cue of cues.values()){for(const id of cue.voices)audio.stop(id);cue.voices=[];}
    }
  };
}
