// SPDX-License-Identifier: Apache-2.0
import { createGameClient, type GameTicketProvider } from '../index.mjs';

export const ticket: GameTicketProvider = async signal => {
  const requestSignal: AbortSignal = signal;
  requestSignal.throwIfAborted();
  return 'fixture';
};

export function useSecureTransport(host: string) {
  return createGameClient({
    url: 'wss://' + host + '/v1/socket',
    createSocket: url => new WebSocket(url)
  });
}
