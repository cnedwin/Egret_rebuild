// SPDX-License-Identifier: Apache-2.0
/// <reference path="../../../runtime-sdk/project/android-player-project.d.ts" />
/// <reference path="../../../runtime-sdk/project/android-player-network.d.ts" />
import { createPlayerNetwork } from '@egret/native-player-network';
import type { PlayerServices } from '@egret/android-player-project';
import { createNativeGameCloud, createAppleGameCloud } from '../cloud-native.mjs';
import { createNativeGameTransport, createNativeGameTicketProvider } from '../native.mjs';
import { createGameClient, type GameTicketOptions } from '../index.mjs';

export function cloudNative(services: PlayerServices, url: string) {
  return createNativeGameCloud(createPlayerNetwork(services.host), { url });
}

export async function nativeRoom(services: PlayerServices, url: string, roomId: string, signal: AbortSignal) {
  const cloud = cloudNative(services, url);
  const details = await cloud.getRoomDetails({ roomId }, signal);
  if (details.phase === 'finished') return cloud.getRoomResult({ roomId, matchId: details.matchId }, signal);
  if (details.canCancel) return cloud.cancelMatch({ roomId }, signal);
  // @ts-expect-error Pass the signal itself, not a request options object.
  await cloud.matchRoom({ requestId: 'native' }, { signal });
}

export async function connectNative(services: PlayerServices, url: string) {
  const transport = await createNativeGameTransport(createPlayerNetwork(services.host), url, ['wss://backup.invalid/v1/socket']);
  return createGameClient(transport);
}

export function issueNative(services: PlayerServices, options: GameTicketOptions) {
  return createNativeGameTicketProvider(createPlayerNetwork(services.host), options);
}

export async function connectApple(services: PlayerServices, url: string) {
  const cloud = createAppleGameCloud({ ...services, sharedGameCapabilities: ['host.storeKit'],
    network: createPlayerNetwork(services.host) }, { url });
  const result = await cloud.apple.purchase('island.coin');
  if (result.status === 'purchased') void result.transactionID;
  // @ts-expect-error Games cannot supply another player's Apple purchase token.
  await cloud.apple.purchase('island.coin', 'other-account');
  return cloud;
}
