// SPDX-License-Identifier: Apache-2.0
declare module '@egret/native-audio' {
  import type { AudioMixer, AudioBusOptions } from '@egret/engine/audio';
  import type { PortableHost } from '@egret/android-player-portable';

  export interface NativeAudioLimiter {readonly threshold:number;readonly knee:number;readonly ratio:number;readonly attack:number;readonly release:number;}

  export interface NativeAudioOptions {
    readonly buses?: readonly (string|AudioBusOptions)[];
    readonly volume?: number;
    readonly muted?: boolean;
    readonly maxVoices?: number;
    readonly maxSounds?: number;
    readonly maxDecodedBytes?: number;
    /** Optional native PCM dynamics, with the same parameter units as Web Audio. */
    readonly limiter?: boolean|Partial<NativeAudioLimiter>;
    readonly requireLimiter?:boolean;
    /** Every runtime-generated PCM cue must exactly equal one such asset range. */
    readonly ranges?: readonly {readonly path:string;readonly first:number;readonly count:number}[];
    /** Source paths that retain their original bytes but play an explicit prepared PCM16 WAV alias. */
    readonly aliases?: Readonly<Record<string,string>>;
    /** Monotonic wall seconds; default performance.now()/1000. The mixer freezes it on host suspend. */
    readonly clock?: ()=>number;
  }
  export interface NativeAudioOutput {
    /**
     * Existing core mixer. `stream` takes the path of a packaged file. `decode` takes the bytes of a packaged file, and
     * of a 16-bit PCM WAV the game made itself where `limitations.dynamicPcm` is true. `suspend` holds every voice in
     * its place where `limitations.gamePause` is true. A player without voices of version 1 plays packaged sounds alone,
     * at their own speed, keeps the pan of a voice, hears a compressed file from its beginning after a pause, and
     * suspends only with the optional host transport.
     */
    readonly mixer: AudioMixer;
    readBytes(path:string):Promise<ArrayBuffer>;
    readJson(path:string):Promise<unknown>;
    dispose():void;
    readonly limitations:Readonly<{
      limiterRequested:boolean;limiter:boolean;dynamicPcm:boolean;arbitraryCodec:false;
      dynamicPan:boolean;playbackRate:boolean;gamePause:boolean;audioClock:'frame-observed host transport';
    }>;
    snapshot():ReturnType<AudioMixer['snapshot']> & Readonly<{
      hostRefused:number;pendingVoices:number;indexedBankBytes:number;provenanceBytes:number;
    }>;
  }
  export function createNativeAudio(host:Pick<PortableHost,'signal'|'assets'|'audio'>,
    options?:NativeAudioOptions):NativeAudioOutput;
}
