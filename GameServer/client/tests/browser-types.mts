// SPDX-License-Identifier: Apache-2.0
import { createGameClient } from '../index.mjs';

export function useSecureTransport(host: string) {
  return createGameClient({
    url: 'wss://' + host + '/v1/socket',
    createSocket: url => new WebSocket(url)
  });
}
