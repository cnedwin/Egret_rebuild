// SPDX-License-Identifier: Apache-2.0
import type { GameCloud, GameCloudOptions, GameCloudRequest } from './cloud.mjs';

/** The packaged player network enforces the allowed HTTPS origins and owns HTTP cancellation. */
export declare function createNativeGameCloud(network: {
  request(url: string, options: {
    method: 'POST';
    bytes: Uint8Array;
    contentType: 'application/json';
    headers: { authorization: string };
    signal: Parameters<GameCloudRequest>[3];
  }): Promise<{ readonly status: number; readonly bytes: Uint8Array }>;
}, options: Pick<GameCloudOptions, 'url' | 'timeoutMs'>): GameCloud;
