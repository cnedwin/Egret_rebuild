/**
 * The sounds of the game, by the names of their slots. A piece of music goes on from screen to screen until another one
 * takes its place. Volumes are those of the original, from 0 to 1, and the volumes of Wing's settings apply on top.
 *
 * The engine decodes and mixes them, as Egret 5 did on phones: an iPhone gives an `<audio>` element no volume of its own,
 * lets it begin only inside a touch, and plays it late the first time.
 */
import { createBrowserAudio, type AudioMixer, type AudioSound, type PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { readFile } from '../kit/files.ts';
import { whenAway } from './away.ts';

/** A sound that plays: a voice of the engine, or an element. */
interface Voice {
  readonly position: number;
  setVolume(volume: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
}

/** Longer music than this, in seconds, is played as it is read. Shorter is decoded, and goes round without a gap. */
const LONG = 90;

const sounds = new Map<string, Promise<AudioSound | undefined>>();
let player: { readonly game: PlayGame; readonly wing: WingContext; readonly mixer: AudioMixer | undefined } | undefined,
  music: Voice | undefined,
  playing: string | undefined,
  /** Where the music begins, and how often music was asked for: its file may take a while to come. */
  start = 0,
  asked = 0,
  level = 1,
  held = false,
  away = false;

const fileOf = (slot: string): string | null | undefined => player?.wing.asset(slot),
  loudness = (volume: number, of: 'music' | 'sfx'): number =>
    Math.max(0, Math.min(1, volume * (player?.wing.settings.values[of] ?? 0))),
  mix = (): void => music?.setVolume(loudness(level, 'music')),
  follow = (): void => (held || away ? music?.pause() : music?.resume());

export function openSound(game: PlayGame, wing: WingContext): void {
  if (player !== undefined) return;
  let mixer: AudioMixer | undefined;
  try {
    mixer = game.scope.use(createBrowserAudio({ maxSounds: 1024 })).mixer;
  } catch {
    // The mini games of Douyin have no Web Audio. Elements play the files there.
  }
  player = { game, wing, mixer };
  wing.settings.onChange(mix);
  const leave = (to: boolean) => (): void => {
    away = to;
    follow();
  };
  whenAway(game.scope, leave(true), leave(false));
}

/** Decodes a file. What takes more memory than the engine keeps for sounds is played as it is read. */
const decode = async (mixer: AudioMixer, file: string): Promise<AudioSound> =>
  mixer.decode(await readFile(file, 'arrayBuffer')).catch(() => mixer.stream(file));
async function openMusic(mixer: AudioMixer, file: string): Promise<AudioSound> {
  // In a page of a single file, the address is the whole piece.
  if (!file.startsWith('data:')) {
    const stream = await mixer.stream(file);
    if (stream.duration > LONG) return stream;
    stream.release();
  }
  return decode(mixer, file);
}
/** The sound of a slot, read once; undefined where it cannot be. One that failed is read again the next time. */
function soundOf(slot: string, read = decode): Promise<AudioSound | undefined> {
  const known = sounds.get(slot),
    file = fileOf(slot);
  if (known !== undefined || player?.mixer === undefined || !file) return known ?? Promise.resolve(undefined);
  const sound = read(player.mixer, file).catch(() => {
    sounds.delete(slot);
    return undefined;
  });
  sounds.set(slot, sound);
  return sound;
}
/** Plays a file where the engine cannot. */
function playElement(file: string, volume: number, loop: boolean, from = 0): Voice | undefined {
  if (typeof Audio === 'undefined') return undefined;
  const clip = new Audio(file),
    pause = (): void => clip.pause(),
    resume = (): void => void clip.play().catch(() => {});
  clip.loop = loop;
  clip.volume = volume;
  if (from > 0) clip.currentTime = from;
  resume();
  return {
    get position() {
      return clip.currentTime;
    },
    setVolume(to) {
      clip.volume = to;
    },
    ...{ pause, resume, stop: pause }
  };
}

/** Reads effects ahead, so that each is heard at once when it is asked for. */
export async function loadSounds(slots: readonly string[]): Promise<void> {
  await Promise.all(slots.map(slot => soundOf(slot)));
}
/** Plays an effect once. */
export function playSound(slot: string, volume = 1): void {
  const loud = loudness(volume, 'sfx'),
    file = fileOf(slot);
  if (player === undefined || !file || loud === 0 || player.game.sfx.muted) return;
  const { mixer } = player;
  if (mixer === undefined) {
    playElement(file, loud, false);
    return;
  }
  // A page may sound once it has been touched. The sound of that first touch waits for it; any before are not heard.
  const whileSilent = globalThis.navigator?.userActivation?.isActive ? 'start' : 'drop';
  void soundOf(slot)
    .then(sound => sound && mixer.play(sound, { volume: loud, whileSilent }))
    .catch(() => {});
}

/** Plays a piece of music round and round, from `from` seconds into it. The one that plays already goes on. */
export function playMusic(slot: string, volume = 1, from = 0): void {
  level = volume;
  mix();
  if (playing === slot) return;
  stopMusic();
  playing = slot;
  start = from;
  void beginMusic(slot, ++asked).catch(() => {});
}
async function beginMusic(slot: string, turn: number): Promise<void> {
  const file = fileOf(slot),
    sound = await soundOf(slot, openMusic);
  // Another piece may have been asked for since, or none.
  if (!file || player === undefined || turn !== asked) return;
  const volume = loudness(level, 'music');
  music =
    player.mixer !== undefined && sound !== undefined
      ? player.mixer.playMusic(sound, { volume, offset: start % sound.duration })
      : playElement(file, volume, true, start);
  follow();
}
export function setMusicVolume(volume: number): void {
  level = volume;
  mix();
}
export function stopMusic(): void {
  music?.stop();
  music = undefined;
  playing = undefined;
  start = 0;
  asked++;
}
/** Holds the music, or lets it go on from where it was. */
export function holdMusic(on: boolean): void {
  held = on;
  follow();
}
/** Which music is on, for the state that Wing and the tests read. */
export const musicNow = (): string | undefined => playing;
/** How many seconds into it the music is. */
export const musicTime = (): number => music?.position ?? start;
