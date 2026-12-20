// SPDX-License-Identifier: Apache-2.0
type MediaKind = 'voice' | 'live';
type TrackType = 'audio' | 'video';
export interface MediaGrant {
  appId: string;
  uid: number;
  channel: string;
  kind: MediaKind;
  role: 'audience' | 'speaker' | 'host';
  token: string;
}
/** The game provides the Web SDK at runtime. Importing this module never opens a device. */
export interface WorldMediaOptions {
  sdk: {
    createClient(options: { mode: 'live'; codec: 'vp8' }): object;
    createMicrophoneAudioTrack(): Promise<object>;
    createCustomVideoTrack(options: { mediaStreamTrack: MediaStreamTrack }): object;
  };
  kind: MediaKind;
  signal?: AbortSignal;
  authorize(kind: MediaKind): Promise<MediaGrant> | MediaGrant;
  onTrack(track: { play(...args: unknown[]): void; stop(): void }, uid: number, type: TrackType): void | Promise<void>;
  onRemove?(uid: number, type: TrackType): void;
  onError(error: unknown): void;
}
export interface WorldMediaSession {
  readonly role: MediaGrant['role'];
  microphone(): Promise<void>;
  broadcast(track: MediaStreamTrack): Promise<void>;
  mute(flag?: boolean): Promise<void>;
  leave(): Promise<void>;
}
export declare function joinWorldMedia(options: WorldMediaOptions): Promise<WorldMediaSession>;
