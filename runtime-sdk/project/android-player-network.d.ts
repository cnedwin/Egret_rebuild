// SPDX-License-Identifier: Apache-2.0
declare module '@egret/android-player-network' {
  import type { PlayerServices } from '@egret/android-player-project';

  export type PlayerHttpMethod = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'DELETE' | 'OPTIONS';

  export interface PlayerNetworkCapabilities {
    readonly httpMethods: readonly PlayerHttpMethod[];
    readonly httpHeaders: boolean;
    readonly webSocket: boolean;
    readonly webSocketRedirects: 'reject' | 'platform-default' | 'unavailable';
    readonly maxHttpBytes?: number;
    readonly maxWebSocketBytes?: number;
    readonly maxConcurrentSockets?: number;
  }

  export interface PlayerHttpOptions {
    readonly method?: PlayerHttpMethod;
    readonly bytes?: Uint8Array;
    readonly contentType?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly signal?: AbortSignal;
  }

  export interface PlayerConnectOptions {
    readonly signal?: AbortSignal;
    readonly allowText?: boolean;
  }

  export interface PlayerSocket {
    send(bytes: Uint8Array, signal?: AbortSignal): Promise<null>;
    sendText(text: string, signal?: AbortSignal): Promise<null>;
    receive(signal?: AbortSignal): Promise<
      { readonly done: true; readonly code: number } | { readonly done: false; readonly bytes: Uint8Array; readonly text?: string }
    >;
    /** Requires allowText. A binary head stays available to receive(). Compatible hosts acknowledge text on the following read. */
    receiveText(signal?: AbortSignal): Promise<
      { readonly done: true; readonly code: number } | { readonly done: false; readonly text: string }
    >;
    close(): Promise<null>;
  }

  /** Available to applications built with an explicit HTTPS and WSS origin profile. */
  export function createPlayerNetwork(host: PlayerServices['host']): {
    capabilities(signal?: AbortSignal): Promise<PlayerNetworkCapabilities>;
    request(url: string, options?: PlayerHttpOptions): Promise<{
      readonly status: number; readonly bytes: Uint8Array; readonly headers?: Readonly<Record<string, string>>
    }>;
    connect(url: string, optionsOrSignal?: AbortSignal | PlayerConnectOptions): Promise<PlayerSocket>;
  };
}

declare module '@egret/native-player-network' {
  export { createPlayerNetwork, type PlayerConnectOptions, type PlayerHttpOptions, type PlayerHttpMethod, type PlayerNetworkCapabilities, type PlayerSocket } from '@egret/android-player-network';
}
