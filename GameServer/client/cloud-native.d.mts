// SPDX-License-Identifier: Apache-2.0
import type { GameCloud, GameCloudOptions, GameCloudRequest } from './cloud.mjs';

type Signal = Parameters<GameCloudRequest>[3];

/** The packaged player network enforces the allowed HTTPS origins and owns HTTP cancellation. */
export declare function createNativeGameCloud(network: {
  /** Live subscriptions require a redirect-free packaged WSS transport. */
  capabilities?(signal?: Signal): Promise<{ readonly webSocket: boolean; readonly webSocketRedirects: string }>;
  connect?(url: string, options: { allowText: true; signal: Signal }): Promise<{
    sendText(data: string, signal: Signal): Promise<unknown>;
    receive(signal: Signal): Promise<{ readonly done: true } | { readonly done: false; readonly text?: string }>;
    receiveText?(signal: Signal): Promise<{ readonly done: true } | { readonly done: false; readonly text: string }>;
    close(): Promise<unknown>;
  }>;
  request(url: string, options: {
    method: 'POST';
    bytes: Uint8Array;
    contentType: 'application/json';
    headers: { authorization: string };
    signal: Signal;
  }): Promise<{ readonly status: number; readonly bytes: Uint8Array }>;
}, options: Pick<GameCloudOptions, 'url' | 'timeoutMs'>): GameCloud;
