// SPDX-License-Identifier: Apache-2.0
/// <reference path="../../../runtime-sdk/project/android-player-project.d.ts" />
/// <reference path="../../../runtime-sdk/project/android-player-network.d.ts" />
import { createPlayerNetwork } from '@egret/native-player-network';
import type { PlayerServices } from '@egret/android-player-project';
import { createNativeGameCloud } from '../cloud-native.mjs';
import { createNativeGameTransport, createNativeGameTicketProvider } from '../native.mjs';
import { createGameClient, type GameTicketOptions } from '../index.mjs';

export function cloudNative(services: PlayerServices, url: string) {
  return createNativeGameCloud(createPlayerNetwork(services.host), { url });
}

export async function connectNative(services: PlayerServices, url: string) {
  const transport = await createNativeGameTransport(createPlayerNetwork(services.host), url);
  return createGameClient(transport);
}

export function issueNative(services: PlayerServices, options: GameTicketOptions) {
  return createNativeGameTicketProvider(createPlayerNetwork(services.host), options);
}
