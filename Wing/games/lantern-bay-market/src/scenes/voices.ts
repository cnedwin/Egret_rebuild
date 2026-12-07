import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { Resident } from '../data.ts';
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

export function greet(game:PlayGame,wing:WingContext,person:Resident,x:number):void {
  const layer=game.sprite(undefined,game.ui);
  const words=person[wing.language]+' · '+person.voice[wing.language];
  const width=Math.min(418,wing.language==='zh'?words.length*14+25:words.length*7.4+25);
  const left=Math.max(9,Math.min(441-width,x-width/2));
  const cy=64;
  box(game,layer,left+width/2,cy,width,27,7,0x364942,0xebbd76);
  const caption=label(game,layer,words,left+width/2,cy,13,0xffedc6,{align:'center',bold:true});
  if(caption.width>width-14)caption.scaleX=(width-14)/caption.width;
  layer.alpha=0;
  game.tween(layer).to({alpha:1},.14,'quadOut').wait(2.65)
    .to({alpha:0},.24,'quadOut').call(()=>{if(!layer.isDisposed)game.remove(layer);});
  sayLine(wing,person.voice.id,person.voice,person.voice);
}
