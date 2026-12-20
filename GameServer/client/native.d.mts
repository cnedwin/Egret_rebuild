// SPDX-License-Identifier: Apache-2.0
import type { GameSocket, GameTicketOptions, GameTicketProvider } from './index.mjs';

/** The strict WSS subset of the public RSDK player network. */
export interface NativeGameNetwork {
  capabilities(): Promise<{ readonly webSocket: boolean; readonly webSocketRedirects: string }>;
  connect(url: string, options: { allowText: true; signal: AbortSignal }): Promise<{
    sendText(data: string, signal: AbortSignal): Promise<unknown>;
    receive(signal: AbortSignal): Promise<{ readonly done: true } | { readonly done: false; readonly text?: string }>;
    receiveText?(signal: AbortSignal): Promise<{ readonly done: true } | { readonly done: false; readonly text: string }>;
    close(): Promise<unknown>;
  }>;
}

export declare function createNativeGameTicketProvider(network: {
  request(url: string, options: { method: 'POST'; headers: { authorization: string }; signal: AbortSignal }):
    Promise<{ readonly status: number; readonly bytes: Uint8Array }>;
}, options: GameTicketOptions): GameTicketProvider;

/** The native network policy must also allow each configured WSS ingress. */
export declare function createNativeGameTransport(network: NativeGameNetwork, url: string, fallbackUrls?: readonly string[]):
  Promise<{ readonly url: string; readonly fallbackUrls?: readonly string[]; readonly createSocket: (path?: string) => GameSocket }>;
