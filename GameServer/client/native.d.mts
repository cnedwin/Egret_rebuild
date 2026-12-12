// SPDX-License-Identifier: Apache-2.0
import type { GameSocket } from './index.mjs';

/** The strict WSS subset of the public RSDK player network. */
export interface NativeGameNetwork {
  capabilities(): Promise<{ readonly webSocket: boolean; readonly webSocketRedirects: string }>;
  connect(url: string, options: { allowText: true; signal: AbortSignal }): Promise<{
    sendText(data: string, signal: AbortSignal): Promise<unknown>;
    receive(signal: AbortSignal): Promise<{ readonly done: true } | { readonly done: false; readonly text?: string }>;
    close(): Promise<unknown>;
  }>;
}

export declare function createNativeGameTransport(network: NativeGameNetwork, url: string):
  Promise<{ readonly url: string; readonly createSocket: () => GameSocket }>;
