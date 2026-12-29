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
  /** Comes when it is over, with `finished` where it came to its end. */
  readonly ended: Promise<string>;
  setVolume(volume: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
}
/** An effect that the game holds on to: one that goes round, that is stopped, or whose end something waits for. */
export interface HeldSound {
  /** Comes when it is over. True where it came to its end, and false where it was stopped or could not be played. */
  readonly ended: Promise<boolean>;
  /** Seconds into it. */
  readonly position: number;
  setVolume(volume: number): void;
  pause(): void;
  resume(): void;
  stop(): void;
}

/** Longer music than this, in seconds, is played as it is read. Shorter is decoded, and goes round without a gap. */
const LONG = 90;

const sounds = new Map<string, Promise<AudioSound | undefined>>();
/** The effects that the game holds. They follow the settings, and rest while the player is away, as the music does. */
const holding = new Set<{ mix(): void; follow(): void }>();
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
  mix = (): void => {
    music?.setVolume(loudness(level, 'music'));
    for (const one of holding) one.mix();
  },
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
    for (const one of holding) one.follow();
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
  let end!: (how: string) => void;
  const ended = new Promise<string>(resolve => (end = resolve));
  clip.onended = () => end('finished');
  clip.onerror = () => end('failed');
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
    ...{ ended, pause, resume },
    stop() {
      pause();
      end('stopped');
    }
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

/**
 * Plays an effect and gives it to whoever asked: `const rain = startSound('sfx_rain', { loop: true })`, and `rain.stop()`
 * later. One that nobody has to stop or to wait for needs no more than `playSound`.
 */
export function startSound(slot: string, { volume = 1, loop = false } = {}): HeldSound {
  let voice: Voice | undefined,
    loud = volume,
    isPaused = false,
    isOver = false,
    end!: (isWhole: boolean) => void;
  const ended = new Promise<boolean>(resolve => (end = resolve)),
    loudNow = (): number => (player?.game.sfx.muted ? 0 : loudness(loud, 'sfx')),
    own = {
      mix: (): void => voice?.setVolume(loudNow()),
      follow: (): void => (isPaused || away ? voice?.pause() : voice?.resume())
    };
  function finish(isWhole: boolean): void {
    isOver = true;
    holding.delete(own);
    end(isWhole);
  }
  async function begin(): Promise<void> {
    const file = fileOf(slot),
      sound = await soundOf(slot);
    if (isOver || player === undefined) return finish(false);
    // Before the first touch of a page it waits, and is heard after that.
    if (player.mixer === undefined) voice = file ? playElement(file, loudNow(), loop) : undefined;
    else if (sound) voice = player.mixer.play(sound, { volume: loudNow(), loop, whileSilent: 'start' });
    own.follow();
    finish((await voice?.ended) === 'finished');
  }
  holding.add(own);
  void begin().catch(() => finish(false));
  return {
    ended,
    get position() {
      return voice?.position ?? 0;
    },
    setVolume(to) {
      loud = to;
      if (!isOver) own.mix();
    },
    pause() {
      isPaused = true;
      if (!isOver) own.follow();
    },
    resume() {
      isPaused = false;
      if (!isOver) own.follow();
    },
    stop() {
      voice?.stop();
      finish(false);
    }
  };
}

/**
 * Plays a piece of music from `from` seconds into it, round and round, or once without `loop`. The one that plays already
 * goes on.
 */
export function playMusic(slot: string, volume = 1, from = 0, loop = true): void {
  level = volume;
  mix();
  if (playing === slot) return;
  stopMusic();
  playing = slot;
  start = from;
  void beginMusic(slot, ++asked, loop).catch(() => {});
}
async function beginMusic(slot: string, turn: number, loop: boolean): Promise<void> {
  const file = fileOf(slot),
    sound = await soundOf(slot, openMusic);
  // Another piece may have been asked for since, or none.
  if (!file || player === undefined || turn !== asked) return;
  const volume = loudness(level, 'music');
  music =
    player.mixer !== undefined && sound !== undefined
      ? player.mixer.playMusic(sound, { volume, offset: start % sound.duration, loop })
      : playElement(file, volume, loop, start);
  follow();
  if (loop) return;
  // What is over can be asked for again.
  await music?.ended;
  if (turn === asked) stopMusic();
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
