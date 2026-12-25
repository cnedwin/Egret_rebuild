import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { Resident } from '../data.ts';
import { fit, room } from './room.ts';
import { box, label } from './widgets.ts';

/** Prefer a replacement recording; offer local speech in the selected language over the bundled Mandarin rendering. */
export function sayLine(wing:WingContext,id:string,line:{zh:string;en:string},voice:Resident['voice']):void {
  const volume=wing.settings.values.voice;
  if(!volume)return;
  const speech=typeof window==='undefined'?undefined:window.speechSynthesis;
  speech?.cancel();
  const voiceKey=id.slice('voice-'.length);
  const playRecording=()=>wing.say('voice-'+voiceKey);
  const asset=wing.asset(id);
  const bundled=asset?.split(/[?#]/)[0].endsWith('/'+id+'.wav');
  if(asset&&!bundled&&playRecording())return;
  const lineVoice=speech?.getVoices().find(v=>v.localService&&v.lang.toLowerCase().startsWith(wing.language));
  if(!lineVoice||typeof SpeechSynthesisUtterance==='undefined'){
    playRecording();
    return;
  }
  const phrase=new SpeechSynthesisUtterance(line[wing.language]);
  phrase.voice=lineVoice;phrase.lang=lineVoice.lang;phrase.volume=volume;
  phrase.pitch=voice.pitch;
  phrase.rate=voice.rate;
  speech.speak(phrase);
}

// The long English greetings share the same strip as the street sign.
const captions=new WeakMap<PlayGame,Sprite>();
export function showingGreeting(game:PlayGame) {
  const caption=captions.get(game);
  return !!caption && !caption.isDisposed && caption.parent===game.ui;
}

export function greet(game:PlayGame,wing:WingContext,person:Resident,x:number):void {
  const previous=captions.get(game);
  if(previous && showingGreeting(game))game.remove(previous);
  const layer=game.sprite(undefined,game.ui);
  captions.set(game,layer);
  const words=person[wing.language]+' · '+person.voice[wing.language];
  const width=Math.min(418,wing.language==='zh'?words.length*14+25:words.length*7.4+25);
  const left=Math.max(9,Math.min(441-width,x-width/2));
  // Under the resource bar, or lower where a long phone leaves the bar high above the street.
  fit(game,layer,()=>{layer.y=room.drop-room.top>90?room.drop+36:room.top+66;});
  box(game,layer,left+width/2,0,width,27,7,0x364942,0xebbd76);
  const caption=label(game,layer,words,left+width/2,0,13,0xffedc6,{align:'center',bold:true});
  if(caption.width>width-14)caption.scaleX=(width-14)/caption.width;
  layer.alpha=0;
  game.tween(layer).to({alpha:1},.14,'quadOut').wait(2.65)
    .to({alpha:0},.24,'quadOut').call(()=>{if(captions.get(game)===layer)captions.delete(game);if(!layer.isDisposed)game.remove(layer);});
  sayLine(wing,person.voice.id,person.voice,person.voice);
}
