// SPDX-License-Identifier: Apache-2.0
import { createEngine } from '@egret/engine';
import { createPortableWorld3D } from '@egret/native-world3d';
import { createFullGame } from './full-game.mjs';
import { createFullAudio } from './full-audio.mjs';
import { createFullView } from './full-view.mjs';
import { createFullHud } from './full-hud.mjs';

export async function openGame(host) {
  return openFullScene(host,createFullGame({storage:host.storage}),await createFullAudio(host));
}

// Both the packaged game and simulator acceptance use the same input, rendering and audio
// lifecycle. The controller owns the original simulation clock and all gameplay changes.
export async function openFullScene(host,campaign,audio) {
  let engine,scope,hud,view,previousFrame,lastGame,lastTime;
  let mood,enabled,volume,paused=false,closed=false,quiet;
  function syncAudio(model,events) {
    if(model.settings.sound!==enabled){enabled=model.settings.sound;audio.setOn(enabled);}
    if(model.settings.volume!==volume){volume=model.settings.volume;audio.setVolume(volume);}
    if(model.mood!==mood){mood=model.mood;audio.setMood(mood);}
    const hold=paused||model.screen==='pause'||Boolean(model.audioPaused);
    if(hold!==quiet){quiet=hold;audio.setPaused(hold);}
    const hero=campaign.game?.hero;
    if(hero)audio.setListener(hero.x,hero.z);
    for(const event of events) audio.play(event);
    for(const event of campaign.drainUi()) {
      if(event.type==='voice')audio.speak(event.id);
      else if(event.type==='gong')audio.gong();
      else if(event.type==='ui')audio.playUi(event.id);
    }
    audio.update();
  }
  async function close() {
    if(closed)return {releases:0};
    closed=true;
    try { campaign.pause(); } finally {
      try { audio.close(); } finally {
        try { view?.close(); } finally {
          try { scope?.dispose(); } finally { await engine?.dispose(); }
        }
      }
    }
    return {releases:1};
  }
  try {
    engine=await createEngine({host});scope=engine.createScope();
    hud=await createFullHud(engine,scope,host);
    view=await createFullView(host,event=>audio.play(event));
    const world3D=createPortableWorld3D(()=>({scene:view.scene,camera:view.camera}),
      {skinning:true,residentGeometry:true,streamGeometry:true});
    const pages=Object.freeze([...hud.pages,...view.pages]);
    syncAudio(campaign.model(),[]);audio.start();
    return {width:768,height:432,pages,world3D,
      input(event){if(!paused&&!closed){hud.pointer(event,campaign.model());campaign.input(event);}},
      pause(){if(!paused&&!closed){paused=true;hud.clearTouches();campaign.pause();audio.setPaused(true);quiet=true;}},
      resume(){if(paused&&!closed){paused=false;previousFrame=undefined;campaign.resume();syncAudio(campaign.model(),[]);}},
      capture(frame) {
        const events=previousFrame!==undefined&&previousFrame!==frame&&!paused?campaign.advance():[];
        previousFrame=frame;
        const game=campaign.game,model=campaign.model();
        if(lastGame!==game||lastTime!==game?.time||events.length) {
          view.update(game,events); lastGame=game;lastTime=game?.time;
        }
        hud.paint(model,game);syncAudio(model,events);
        return engine.captureSharedFrame({width:768,height:432,clearAlpha:0,outputAlpha:'premultiplied'});
      },
      close};
  } catch(error) { await close(); throw error; }
}
