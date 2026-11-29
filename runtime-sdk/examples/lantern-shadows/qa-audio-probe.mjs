// SPDX-License-Identifier: Apache-2.0
// Explicit diagnostic replacement for a disposable prepared game, never its production entry.
import {openEngineProject} from '@egret/native-engine-project';
import {Sprite} from '@egret/engine';
import {lanternProject} from './campaign.mjs';
import {openPreparedRaster} from './portable-raster.mjs';
import {createPortableLanternSound} from './portable-audio.mjs';

export async function openGame(host) {
  const raster=await openPreparedRaster(host.assets,host.signal);
  const catalog=JSON.parse(await host.assets.readText('assets/lantern-audio.json',host.signal));
  if(!host.audio||!globalThis.EgretHarmonyAudio)throw Error('QA requires native audio diagnostics');
  const voiceKinds=new Map(),played={effects:0,music:0};
  let musicStart;
  const audio=Object.freeze({
    ...host.audio,
    play(file,options){
      const id=host.audio.play(file,options);
      if(id){
        const kind=file===catalog.foley?'effects':'music';
        if(kind==='music'&&!musicStart)musicStart=globalThis.EgretHarmonyAudio.stats();
        voiceKinds.set(id,kind);played[kind]++;
      }
      return id;
    },
    stop(id){voiceKinds.delete(id);return host.audio.stop(id);}
  });
  const project={...lanternProject,async create(services){
    const game=await lanternProject.create({...services,
      createLanternSound:()=>createPortableLanternSound(audio,services.storage,catalog)});
    // Four small markers at stage bottom center, outside the original controls.
    const palette={pending:0x6b566d,armed:0x439be2,pass:0x39d17a,fail:0xe54c50};
    const items=Array.from({length:4},(_,index)=>{
      const item=services.scope.use(new Sprite());
      item.x=416+index*34;item.y=511;
      services.engine.stage.addChild(item);
      return {item,status:''};
    });
    function color(index,status) {
      const entry=items[index];
      if(entry.status===status)return;
      entry.status=status;
      entry.item.graphics.clear().beginFill(0x17100a).drawRect(0,0,28,28).endFill()
        .beginFill(palette[status]).drawRect(3,3,22,22).endFill();
    }
    for(let i=0;i<4;i++)color(i,'pending');
    let phase=0,started,reference,playedBefore,armed=false;
    const pref=key=>services.storage.getItem('lantern-'+key)==='off';
    const live=kind=>[...voiceKinds].some(([id,value])=>value===kind&&host.audio.alive(id));
    function reset(){started=reference=undefined;}
    // Observe no extra nonzero PCM over a full half-second after another
    // half-second of settling. The native callback stats, not app UI, decide.
    function silent(now,s) {
      if(started===undefined){started=now;return false;}
      if(now-started<600)return false;
      if(reference===undefined){reference={at:now,audible:s.audible,frames:s.frames};return false;}
      if(s.audible!==reference.audible){reference={at:now,audible:s.audible,frames:s.frames};return false;}
      return now-reference.at>=600&&s.frames>reference.frames&&s.ready>0;
    }
    function update(now){
      const s=globalThis.EgretHarmonyAudio.stats();
      // Limit the diagnostic's retained IDs to the current live voices.
      for(const id of voiceKinds.keys())if(!host.audio.alive(id))voiceKinds.delete(id);
      const effectsOff=pref('effects'),musicOff=pref('music');
      if(phase===0){
        if(musicStart&&played.music&&s.frames>musicStart.frames&&s.audible>musicStart.audible&&s.ready){
          color(0,'pass');color(1,'armed');phase=1;reset();
        }
      }else if(phase===1){
        if(!effectsOff||!musicOff){reset();return;}
        if(silent(now,s)){color(1,'pass');color(2,'armed');phase=2;reset();reference={at:now,audible:s.audible};}
        else if(started!==undefined&&now-started>5000)color(1,'fail');
      }else if(phase===2){
        if(effectsOff&&!musicOff&&live('music')&&!live('effects')&&s.audible>reference.audible){
          color(2,'pass');phase=3;reset();playedBefore=played.effects;
        }
      }else if(phase===3){
        if(!armed){
          if(!effectsOff||!musicOff){reset();return;}
          if(silent(now,s)){
            armed=true;reference={at:now,audible:s.audible};playedBefore=played.effects;color(3,'armed');
          }else if(started!==undefined&&now-started>5000)color(3,'fail');
          return;
        }
        if(musicOff&&!effectsOff&&played.effects>playedBefore&&s.audible>reference.audible){
          color(3,'pass');phase=4;
        }
      }
    }
    return {...game,update(elapsedMs){game.update?.(elapsedMs);update(elapsedMs);}};
  }};
  return openEngineProject(project,host,{raster});
}
