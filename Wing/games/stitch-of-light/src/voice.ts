import type { WingContext } from '@egret/wing/runtime';
import { rows } from './content.ts';
interface Line { id: string; zh: string; en: string }

let systemLine: SpeechSynthesisUtterance | undefined;

export function cutLine() {
  if (!systemLine) return;
  systemLine = undefined;
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

/** A supplied Wing voice takes precedence. A local OS voice can read either language offline. */
export function callLine(wing: WingContext, slot: string, packaged?: (id: string, file: string) => void): string {
  const line = rows<Line>(wing, 'voices').find(row => row.id === slot);
  if (!line) return '';
  const language = wing.language, words = line[language];
  cutLine();
  // Captions use the same row and remain available when the voice bus is silent.
  if (!wing.settings.values.voice || wing.pause.paused) return words;
  const voiceName = slot.slice('voice-'.length) + (language === 'en' ? '-en' : '');
  if (wing.say('voice-' + voiceName)) return words;
  const builtin = () => {
    const id = slot.replace('voice-','call-') + '-' + language;
    if (packaged) packaged(id,slot+'-'+language+'.wav');
    else wing.say('call-' + id.slice(5));
  };
  if (typeof speechSynthesis === 'undefined' || typeof SpeechSynthesisUtterance === 'undefined') {
    builtin();
    return words;
  }
  const available = speechSynthesis.getVoices();
  const local = available.filter(v => v.localService && v.lang.toLowerCase().startsWith(language));
  // Some browsers enumerate voices only after the first call. Avoid sending text to remote-only services.
  if (!local.length) { builtin(); return words; }
  const utterance = new SpeechSynthesisUtterance(words);
  utterance.voice = local.find(v => v.default) ?? local[0];
  utterance.lang = utterance.voice.lang;
  utterance.pitch = slot.includes('anvil') ? .77 : slot.includes('reed') ? 1.17 : 1.04;
  utterance.rate = slot.endsWith('trio') ? 1.09 : 1;
  utterance.volume = wing.settings.values.voice;
  systemLine = utterance;
  utterance.onend = () => { if (systemLine === utterance) systemLine = undefined; };
  utterance.onerror = () => {
    if (systemLine !== utterance) return;
    systemLine = undefined;
    if (wing.settings.values.voice && !wing.pause.paused && wing.language === language) builtin();
  };
  speechSynthesis.speak(utterance);
  return words;
}


export function checkVoiceVolume(volume: number, languageChanged: boolean) {
  if (systemLine && (languageChanged || volume !== systemLine.volume)) cutLine();
}
