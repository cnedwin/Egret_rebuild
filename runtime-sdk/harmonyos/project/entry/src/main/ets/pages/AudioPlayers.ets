// SPDX-License-Identifier: Apache-2.0
// The compressed sounds of a game, each with a player of the system. The native host asks for them frame by frame.
import fs from '@ohos.file.fs';
import media from '@ohos.multimedia.media';
import audio from '@ohos.multimedia.audio';
import deviceInfo from '@ohos.deviceInfo';
import common from '@ohos.app.ability.common';

interface AudioJob {
  op: string;
  id: number;
  resource?: string;
  bytes?: number;
  loop?: boolean;
  volumeQ16?: number;
  startMs?: number;
  rateQ16?: number;
}
interface ActiveAudio {
  id: number;
  resource: string;
  bytes: number;
  loop: boolean;
  volume: number;
  start: number;
  rate: number;
  prepared: boolean;
  seeking: boolean;
  /** What the player was asked for and has yet to answer with its state: to play, to pause or nothing. */
  asked: string;
  disposed: boolean;
  rawOpened: boolean;
  tempPath: string;
  tempFile: fs.File | undefined;
  player: media.AVPlayer | undefined;
}
/** Tells where a sound is, in seconds, and whether it moves on from there, or that it has ended. */
export interface AudioReport {
  place: (id: number, seconds: number, playing: boolean) => void;
  ended: (id: number) => void;
}

export class AudioPlayers {
  private readonly serial: number;
  private readonly context: () => common.Context | undefined;
  private readonly report: AudioReport;
  private readonly players: Map<number, ActiveAudio> = new Map<number, ActiveAudio>();
  private held: boolean = true;

  constructor(serial: number, context: () => common.Context | undefined, report: AudioReport) {
    this.serial = serial;
    this.context = context;
    this.report = report;
  }
  dispatch(json: string): void {
    const jobs: AudioJob[] = JSON.parse(json) as AudioJob[];
    for (const job of jobs) {
      if (job.op === 'open') {
        this.begin(job);
        continue;
      }
      const entry: ActiveAudio | undefined = this.players.get(job.id);
      if (entry === undefined) continue;
      if (job.op === 'stop') this.retire(entry, false);
      else if (job.op === 'volume') {
        entry.volume = this.level(job);
        if (entry.prepared && entry.player !== undefined) {
          try { entry.player.setVolume(entry.volume); } catch {}
        }
      } else if (job.op === 'rate') {
        entry.rate = (job.rateQ16 ?? 65536) / 65536;
        this.pace(entry);
      }
    }
  }
  /** Holds every sound in its place while the page is away, and lets them go on. */
  hold(held: boolean): void {
    this.held = held;
    for (const entry of Array.from(this.players.values())) this.steer(entry);
  }
  close(): void {
    for (const entry of Array.from(this.players.values())) this.retire(entry, false);
  }
  private level(job: AudioJob): number {
    return Math.max(0, Math.min(1, (job.volumeQ16 ?? 65535) / 65535));
  }
  private begin(job: AudioJob): void {
    if (job.resource === undefined || job.bytes === undefined || !/^asset-[a-f0-9]{64}\.data$/.test(job.resource)) return;
    const entry: ActiveAudio = {
      id: job.id,
      resource: job.resource,
      bytes: job.bytes,
      loop: job.loop === true,
      volume: this.level(job),
      start: job.startMs ?? 0,
      rate: (job.rateQ16 ?? 65536) / 65536,
      prepared: false,
      seeking: false,
      asked: '',
      disposed: false,
      rawOpened: false,
      tempPath: '',
      tempFile: undefined,
      player: undefined
    };
    this.players.set(entry.id, entry);
    this.open(entry).catch((): void => { this.retire(entry, true); });
  }
  /** Before API 20 no player takes any rate, and the sound is heard at its own. */
  private pace(entry: ActiveAudio): void {
    if (!entry.prepared || entry.player === undefined || deviceInfo.sdkApiVersion < 20) return;
    try { entry.player.setPlaybackRate(entry.rate); } catch {}
  }
  /** Brings a player to what is wanted of it: playing, or held in its place. It is asked once, and again when it has answered. */
  private steer(entry: ActiveAudio): void {
    const player: media.AVPlayer | undefined = entry.player;
    if (entry.disposed || !entry.prepared || entry.seeking || entry.asked !== '' || player === undefined) return;
    try {
      if (this.held) {
        if (player.state !== 'playing') return;
        entry.asked = 'pause';
        player.pause().catch((): void => { entry.asked = ''; });
      } else if (player.state === 'prepared' || player.state === 'paused') {
        entry.asked = 'play';
        player.play().catch((): void => { this.retire(entry, true); });
      }
    } catch { this.retire(entry, true); }
  }
  private place(entry: ActiveAudio, time: number): void {
    if (entry.disposed || entry.seeking || entry.player === undefined) return;
    try { this.report.place(entry.id, Math.max(0, time) / 1000, entry.player.state === 'playing'); } catch {}
  }
  private changed(entry: ActiveAudio, player: media.AVPlayer, state: string): void {
    if (entry.disposed) return;
    if (state === 'initialized') {
      player.prepare().catch((): void => { this.retire(entry, true); });
    } else if (state === 'prepared') {
      entry.prepared = true;
      player.loop = entry.loop;
      player.setVolume(entry.volume);
      if (entry.rate !== 1) this.pace(entry);
      if (entry.start > 0 && (player.duration <= 0 || entry.start < player.duration)) {
        entry.seeking = true;
        player.seek(entry.start);
      } else this.steer(entry);
    } else if (state === 'playing') {
      entry.asked = '';
      this.place(entry, player.currentTime);
      this.steer(entry);
    } else if (state === 'paused') {
      const asked: boolean = entry.asked === 'pause';
      entry.asked = '';
      this.place(entry, player.currentTime);
      // What the system paused, such as for a call, waits until the system lets it go on.
      if (asked) this.steer(entry);
    } else if (state === 'error' || (state === 'completed' && !entry.loop)) {
      this.retire(entry, true);
    }
  }
  private async open(entry: ActiveAudio): Promise<void> {
    const context = this.context();
    if (context === undefined) throw new Error('Egret game page has no host context');
    let source: media.AVFileDescriptor;
    if (entry.bytes <= 65536) {
      const raw = context.resourceManager.getRawFdSync(entry.resource);
      entry.rawOpened = true;
      source = { fd: raw.fd, offset: raw.offset, length: raw.length };
    } else {
      const tempPath: string = context.cacheDir + '/egret-audio-' + this.serial.toString() + '-' + entry.id.toString() + '.bin';
      const file: fs.File = fs.openSync(tempPath, fs.OpenMode.CREATE | fs.OpenMode.TRUNC | fs.OpenMode.READ_WRITE);
      entry.tempPath = tempPath;
      entry.tempFile = file;
      const prefix: string = entry.resource.slice(0, entry.resource.length - 5);
      let written: number = 0;
      let part: number = 0;
      while (written < entry.bytes) {
        const chunk: Uint8Array = await context.resourceManager.getRawFileContent(prefix + '-' + part.toString() + '.data');
        // The file is closed and gone once the sound is.
        if (entry.disposed) return;
        // ArkTS distinguishes ArrayBufferLike from the owned ArrayBuffer accepted by writeSync.
        const slice: ArrayBuffer = new ArrayBuffer(chunk.byteLength);
        new Uint8Array(slice).set(chunk);
        if (chunk.byteLength === 0 || fs.writeSync(file.fd, slice) !== chunk.byteLength) throw new Error('Incomplete audio chunk');
        written += chunk.byteLength;
        part++;
      }
      source = { fd: file.fd, offset: 0, length: written };
    }
    const player: media.AVPlayer = await media.createAVPlayer();
    if (entry.disposed) {
      player.release().catch((): void => {});
      return;
    }
    entry.player = player;
    player.on('stateChange', (state: string): void => {
      try { this.changed(entry, player, state); } catch { this.retire(entry, true); }
    });
    player.on('seekDone', (): void => {
      entry.seeking = false;
      this.steer(entry);
    });
    player.on('timeUpdate', (time: number): void => { this.place(entry, time); });
    player.on('audioInterrupt', (info: audio.InterruptEvent): void => {
      if (info.hintType === audio.InterruptHint.INTERRUPT_HINT_RESUME) this.steer(entry);
    });
    player.on('error', (): void => { this.retire(entry, true); });
    player.fdSrc = source;
  }
  private retire(entry: ActiveAudio, tell: boolean): void {
    if (entry.disposed) return;
    entry.disposed = true;
    if (this.players.get(entry.id) === entry) this.players.delete(entry.id);
    const player: media.AVPlayer | undefined = entry.player;
    entry.player = undefined;
    if (player !== undefined) {
      try {
        player.off('stateChange');
        player.off('seekDone');
        player.off('timeUpdate');
        player.off('audioInterrupt');
        player.off('error');
      } catch {}
      player.release().catch((): void => {});
    }
    if (entry.rawOpened) {
      try { this.context()?.resourceManager.closeRawFdSync(entry.resource); } catch {}
    }
    if (entry.tempFile !== undefined) {
      try { fs.closeSync(entry.tempFile); } catch {}
      try { fs.unlinkSync(entry.tempPath); } catch {}
    }
    if (!tell) return;
    try { this.report.ended(entry.id); } catch {}
  }
}
