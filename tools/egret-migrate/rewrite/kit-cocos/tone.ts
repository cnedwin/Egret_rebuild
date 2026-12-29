// Sounds that the code makes itself out of waves, as a game of Cocos Creator does with an `AudioContext`. The same calls
// draw such a sound once into memory. From then on it is played like a file, with the volume of the settings, and nothing
// of it is heard while the player is away:
//
//   addSound('coin', drawSound(0.16, to => blip(to, 880, 0.07)));
//   playSound('coin');
//
// `to` stands for the context of the original, and its time is 0. `src/app/sound.ts` has the other two.
import { encodeWav } from '@egret/2d';

const RATE = 44100;

/**
 * Has `draw` make a sound that begins at 0 and lasts so many seconds, and gives it as a file. Music that is made note by
 * note is one sound too: draw one round of it for `playMusic`. The mini games have no such context, and are silent.
 */
export async function drawSound(seconds: number, draw: (to: OfflineAudioContext) => void): Promise<string> {
  const to = new OfflineAudioContext(1, Math.max(1, Math.ceil(seconds * RATE)), RATE);
  draw(to);
  const drawn = await to.startRendering(),
    bytes = encodeWav([drawn.getChannelData(0)], RATE);
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte);
  return `data:audio/wav;base64,${btoa(text)}`;
}
