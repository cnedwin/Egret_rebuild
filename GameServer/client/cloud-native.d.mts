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
    headers?: { authorization: string };
    signal: Signal;
  }): Promise<{ readonly status: number; readonly bytes: Uint8Array }>;
}, options: Pick<GameCloudOptions, 'url' | 'timeoutMs'>): GameCloud;

export interface AppleGameTransaction {
  readonly productID: string;
  readonly transactionID: string;
  readonly originalTransactionID: string;
  readonly expiresDate: number | null;
}
export interface AppleGameDelivery extends AppleGameTransaction {
  readonly active: boolean;
  /** True only on first confirmation. Always reconcile against the server balance. */
  readonly granted: boolean;
}
export interface AppleGameEntitlements {
  readonly environment: 'Production' | 'Sandbox';
  readonly entitlements: readonly AppleGameTransaction[];
  readonly balances: Readonly<Record<string, number>>;
}
export interface AppleGameServices {
  signIn(signal?: Signal): ReturnType<GameCloud['claimLogin']>;
  revoke(signal?: Signal): Promise<{ readonly revoked: true }>;
  account(signal?: Signal): Promise<{ readonly deletionURL: string | null }>;
  products(signal?: Signal): Promise<readonly {
    readonly productID: string;
    readonly displayName: string;
    readonly description: string;
    readonly displayPrice: string;
    readonly type: string;
  }[]>;
  purchase(productID: string, signal?: Signal): Promise<
    { readonly status: 'pending' | 'canceled' } | ({ readonly status: 'purchased' } & AppleGameDelivery)>;
  recover(signal?: Signal): Promise<readonly AppleGameDelivery[]>;
  restore(signal?: Signal): Promise<AppleGameEntitlements>;
  updates(signal?: Signal): Promise<string>;
  entitlements(signal?: Signal): Promise<AppleGameEntitlements>;
  consume(productID: string, quantity: number, requestID: string, signal?: Signal): Promise<{
    readonly productID: string; readonly spent: boolean; readonly balance: number;
  }>;
}

/** Use with an authenticated EGS lobby and the optional iOS project capabilities. */
export declare function createAppleGameCloud(services: {
  readonly network?: Parameters<typeof createNativeGameCloud>[0];
  readonly sharedGameCapabilities: readonly string[];
  readonly host: { call(action: string, input: unknown, signal?: Signal): Promise<unknown> };
}, options: Pick<GameCloudOptions, 'url' | 'timeoutMs'>): GameCloud & { readonly apple: AppleGameServices };
