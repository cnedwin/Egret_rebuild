// SPDX-License-Identifier: Apache-2.0
// The sound of a play game: effects made in code, played once or looped, and music written in a mood and looped in
// parts whose loudness follows the intensity. Everything is played through the game's own mixer, where it has one.
import { EgretError } from '@egret/runtime';
import type { Scope } from '@egret/engine';
import { encodeWav } from '@egret/engine/kit';
import { createBrowserAudio } from '../audio.js';
import { SFX_PRESETS, isSfxRecipe, synthesizeSfx } from './playSfx.js';
import type { SfxRecipe } from './playSfx.js';
import { MUSIC_MOODS, MUSIC_PARTS, composeMusic, musicMix } from './playMusic.js';
import type { MusicMood, MusicOptions } from './playMusic.js';

const invalid = (why: string): EgretError => new EgretError('PLAY_OPTIONS_INVALID', { cause: new Error(why) });
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** A sound that goes on until it is stopped: music, an engine, the wind. Change it while it plays. */
export interface PlayLoop {
  /** 0 to 1. */
  volume: number;
  /** 1 as written, 2 an octave up, from 0.25 to 4: an engine's pitch follows its speed. */
  pitch: number;
  /** -1 the left side alone, 1 the right alone. */
  pan: number;
  /** Ends it, over `seconds` of fading, 0.1 unless given. Stopping it twice does nothing. */
  stop(seconds?: number): void;
  readonly stopped: boolean;
}
/** The music of a play game: play or stop it, and set its intensity, volume and mood. */
export interface PlayMusic {
  /**
   * Writes a piece in a mood (`'calm'`, `'mystery'`, `'tense'`, `'battle'` or `'triumph'`), or from
   * `{ mood, seed, tempo, bars }`, and loops it; a piece already playing fades out. It is heard once the page has had
   * its first key or click. A restart stops it.
   */
  play(mood?: MusicMood | MusicOptions): Promise<void>;
  /** Fades the music out over `seconds`, 1 unless given. */
  stop(seconds?: number): void;
  /**
   * 0 to 1, 0.5 unless set: how much of the piece plays. The pad of held chords always; the bass from about 0.2, the
   * drums from about 0.5, the tune from about 0.75. A change is heard over a second or so.
   */
  intensity: number;
  /** 0 to 1, 0.6 unless set; the volume and the mute of the sound effects apply too. */
  volume: number;
  readonly mood: MusicMood | undefined;
}
/** The sound effects of a play game: play or loop one by name, define new ones, and set the volume. */
export interface PlaySfx {
  /** Plays an effect by name: one of `names`. `pitch` is 1 as written, 2 an octave up. */
  play(name: string, options?: { readonly volume?: number; readonly pitch?: number; readonly pan?: number }): void;
  /**
   * Plays an effect again and again until it is stopped: `hum` and `wind` are made to be looped, and a list of tones
   * defined with `define` loops as a tune. `restart` and `dispose` stop every loop; a pause holds them.
   */
  loop(
    name: string,
    options?: { readonly volume?: number; readonly pitch?: number; readonly pan?: number; readonly fadeIn?: number }
  ): PlayLoop;
  /** Adds an effect, or replaces one. It can be played from the next update on. */
  define(name: string, recipe: SfxRecipe): void;
  /** The names that can be played. */
  readonly names: readonly string[];
  /** 0 to 1, for every effect. */
  volume: number;
  muted: boolean;
}

type MixerLike = ReturnType<typeof createBrowserAudio>['mixer'];
type VoiceLike = ReturnType<MixerLike['play']>;
/** A loop of `sfx.loop`. Its voice starts once its sound is made, which is at once for the effects every game has. */
class PlayingLoop implements PlayLoop {
  #voice: VoiceLike | undefined;
  #volume: number;
  #pitch: number;
  #pan: number;
  #master = 1;
  #stopped = false;
  public constructor(
    sound: Parameters<MixerLike['play']>[0] | undefined,
    mixer: MixerLike | undefined,
    volume: number,
    pitch: number,
    pan: number,
    fadeIn: number
  ) {
    this.#volume = Math.max(0, Math.min(1, volume));
    this.#pitch = Math.max(0.25, Math.min(4, pitch));
    this.#pan = Math.max(-1, Math.min(1, pan));
    if (mixer === undefined) {
      this.#stopped = true;
      return;
    }
    if (sound === undefined) return;
    try {
      this.#voice = mixer.play(sound, {
        loop: true,
        volume: 0,
        rate: this.#pitch,
        pan: this.#pan,
        whileSilent: 'start',
        ...(fadeIn > 0 ? { fadeIn: Math.min(fadeIn, 60) } : {})
      });
    } catch {
      // Sound never stops a game.
    }
  }
  /** The volume of every effect, or 0 while they are muted. */
  public heard(master: number): void {
    this.#master = master;
    this.#apply();
  }
  #apply(): void {
    try {
      this.#voice?.setVolume(this.#stopped ? 0 : this.#volume * this.#master);
    } catch {
      /* A voice that has ended takes nothing. */
    }
  }
  public get volume(): number {
    return this.#volume;
  }
  public set volume(value: number) {
    if (!finite(value)) return;
    this.#volume = Math.max(0, Math.min(1, value));
    this.#apply();
  }
  public get pitch(): number {
    return this.#pitch;
  }
  public set pitch(value: number) {
    if (!finite(value)) return;
    this.#pitch = Math.max(0.25, Math.min(4, value));
    try {
      this.#voice?.setRate(this.#pitch);
    } catch {
      /* As above. */
    }
  }
  public get pan(): number {
    return this.#pan;
  }
  public set pan(value: number) {
    if (!finite(value)) return;
    this.#pan = Math.max(-1, Math.min(1, value));
    try {
      this.#voice?.setPan(this.#pan);
    } catch {
      /* As above. */
    }
  }
  public get stopped(): boolean {
    return this.#stopped;
  }
  public stop(seconds = 0.1): void {
    if (this.#stopped) return;
    this.#stopped = true;
    try {
      this.#voice?.stop(finite(seconds) && seconds > 0 ? { fade: Math.min(seconds, 60) } : undefined);
    } catch {
      /* As above. */
    }
  }
  /** Held while the game is paused. */
  public hold(held: boolean): void {
    try {
      if (held) this.#voice?.pause();
      else this.#voice?.resume();
    } catch {
      /* As above. */
    }
  }
}

/** What a game's sound is made with. */
export interface PlayAudioContext {
  /** Whether the game has a mixer of its own; without one every call is heard as silence. */
  readonly enabled: boolean;
  readonly scope: Scope;
  readonly disposed: () => boolean;
  /** Whether the game is paused: music begun then is held until it resumes. */
  readonly paused: () => boolean;
}

/** The sound of a game, and what play does with it as the game runs. */
export interface PlayAudio {
  readonly sfx: PlaySfx;
  readonly music: PlayMusic;
  /** Whether the game has a mixer. */
  readonly mixed: boolean;
  /** Makes the effects every game has. */
  makePresets(): Promise<void[]>;
  /** Moves the music's parts towards the loudness of the intensity, over `seconds` of the wall. */
  tick(seconds: number): void;
  /** Fades the music out over `seconds`. */
  endMusic(seconds: number): void;
  /** Ends every loop, the music's included. */
  stopLoops(): void;
  /** Holds every loop while the game is paused, or lets them go on. */
  hold(held: boolean): void;
}

/** Makes the sound of a game. */
export function createPlayAudio(context: PlayAudioContext): PlayAudio {
  const { enabled, scope, disposed, paused } = context;
  // Only the built-in mixer belongs to this game. Opting out also skips its browser gesture listeners.
  const mixer = enabled ? scope.use(createBrowserAudio({ limiter: true })).mixer : undefined;
  type Sound = Awaited<ReturnType<MixerLike['decode']>>;
  const sounds = new Map<string, Sound>();
  const RATE = 22050;
  const make = async (name: string, recipe: SfxRecipe): Promise<void> => {
    if (mixer === undefined) return;
    try {
      sounds.set(name, await mixer.decode(encodeWav([synthesizeSfx(recipe, RATE)], RATE)));
    } catch {
      // A page without sound still plays the game.
    }
  };
  const names = new Set(Object.keys(SFX_PRESETS));
  const loops = new Set<PlayingLoop>();
  const stopLoops = (): void => {
    for (const each of loops) each.stop(0);
    loops.clear();
  };
  let volume = 1,
    muted = false;
  const sfx: PlaySfx = {
    play(name, given = {}) {
      if (!names.has(name))
        throw new EgretError('PLAY_SFX_UNKNOWN', {
          cause: new Error(`"${String(name)}" is not one of: ${[...names].join(', ')}`)
        });
      const sound = sounds.get(name);
      if (mixer === undefined || sound === undefined || muted) return;
      const loud = Math.max(0, Math.min(1, (finite(given.volume) ? given.volume : 1) * volume)),
        rate = Math.max(0.25, Math.min(4, finite(given.pitch) ? given.pitch : 1)),
        pan = Math.max(-1, Math.min(1, finite(given.pan) ? given.pan : 0));
      try {
        mixer.play(sound, { volume: loud, rate, pan, maxInstances: 6 });
      } catch {
        // Sound never stops a game.
      }
    },
    loop(name, given = {}) {
      if (!names.has(name))
        throw new EgretError('PLAY_SFX_UNKNOWN', {
          cause: new Error(`"${String(name)}" is not one of: ${[...names].join(', ')}`)
        });
      const made = new PlayingLoop(
        sounds.get(name),
        mixer,
        finite(given.volume) ? given.volume : 1,
        finite(given.pitch) ? given.pitch : 1,
        finite(given.pan) ? given.pan : 0,
        finite(given.fadeIn) ? given.fadeIn : 0
      );
      if (mixer === undefined) return made;
      loops.add(made);
      made.heard(muted ? 0 : volume);
      return made;
    },
    define(name, recipe) {
      if (typeof name !== 'string' || name === '' || !isSfxRecipe(recipe))
        throw invalid('an effect is a name and one tone, or a list of tones, each with `from` and `seconds`');
      names.add(name);
      void make(name, recipe);
    },
    get names() {
      return [...names];
    },
    get volume() {
      return volume;
    },
    set volume(value: number) {
      if (finite(value)) volume = Math.max(0, Math.min(1, value));
      for (const each of loops) each.heard(muted ? 0 : volume);
    },
    get muted() {
      return muted;
    },
    set muted(value: boolean) {
      muted = Boolean(value);
      for (const each of loops) each.heard(muted ? 0 : volume);
    }
  };

  // Music: the parts of one piece looped together, each a loop whose loudness follows the intensity.
  let musicParts: { readonly part: (typeof MUSIC_PARTS)[number]; readonly loop: PlayingLoop; level: number }[] = [],
    musicIntensity = 0.5,
    musicVolume = 0.6,
    musicMood: MusicMood | undefined,
    musicTicket = 0;
  const musicTick = (seconds: number): void => {
    if (musicParts.length === 0) return;
    const mix = musicMix(musicIntensity),
      rate = Math.min(1, seconds / 1.5);
    for (const entry of musicParts) {
      const wanted = musicVolume * mix[entry.part];
      if (Math.abs(wanted - entry.level) < 1e-3) continue;
      entry.level += (wanted - entry.level) * rate;
      entry.loop.volume = entry.level;
    }
  };
  const endMusic = (seconds: number): void => {
    musicTicket++;
    for (const { loop } of musicParts) loop.stop(seconds);
    musicParts = [];
    musicMood = undefined;
  };
  const music: PlayMusic = {
    async play(given = 'calm') {
      const chosen: MusicOptions = typeof given === 'string' ? { mood: given } : (given ?? {});
      if (chosen === null || typeof chosen !== 'object')
        throw invalid('music.play takes a mood or { mood, seed, tempo, bars }');
      if (mixer === undefined) {
        if (!MUSIC_MOODS.includes(chosen.mood ?? 'calm'))
          throw invalid('the mood of music is one of: ' + MUSIC_MOODS.join(', '));
        return;
      }
      let piece: ReturnType<typeof composeMusic>;
      try {
        piece = composeMusic(chosen, RATE);
      } catch (cause) {
        throw invalid(cause instanceof Error ? cause.message : 'music.play takes a mood');
      }
      const ticket = ++musicTicket;
      const made = await Promise.all(
        MUSIC_PARTS.map(part => mixer.decode(encodeWav([piece.parts[part]], piece.rate)).catch(() => undefined))
      );
      // A newer piece, a stop or the end of the game came while this one was being made.
      if (ticket !== musicTicket || disposed()) return;
      for (const { loop } of musicParts) loop.stop(1.2);
      const mix = musicMix(musicIntensity);
      musicParts = MUSIC_PARTS.map((part, index) => {
        const level = musicVolume * mix[part],
          loop = new PlayingLoop(made[index], mixer, level, 1, 0, 1.2);
        loops.add(loop);
        loop.heard(muted ? 0 : volume);
        if (paused()) loop.hold(true);
        return { part, loop, level };
      });
      musicMood = piece.mood;
    },
    stop(seconds = 1) {
      endMusic(finite(seconds) && seconds >= 0 ? seconds : 1);
    },
    get intensity() {
      return musicIntensity;
    },
    set intensity(value: number) {
      if (finite(value)) musicIntensity = Math.max(0, Math.min(1, value));
    },
    get volume() {
      return musicVolume;
    },
    set volume(value: number) {
      if (finite(value)) musicVolume = Math.max(0, Math.min(1, value));
    },
    get mood() {
      return musicMood;
    }
  };
  return {
    sfx,
    music,
    mixed: mixer !== undefined,
    makePresets: () => Promise.all(Object.entries(SFX_PRESETS).map(([name, recipe]) => make(name, recipe))),
    tick: musicTick,
    endMusic,
    stopLoops,
    hold(held: boolean): void {
      for (const each of loops) each.hold(held);
    }
  };
}
