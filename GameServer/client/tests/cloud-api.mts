// SPDX-License-Identifier: Apache-2.0
import type { Scope } from '@egret/engine';
import { createGameTicketProvider } from '../index.mjs';
import { createGameCloud, type GameCloudRequest, type GameSave } from '../cloud.mjs';

export async function pair(scope: Scope, primary: string, request: GameCloudRequest) {
  const url = 'https://game.example.invalid/lobby';
  const owner = scope.use(createGameCloud({ url, request }));
  const device = scope.use(createGameCloud({ url, request }));
  await owner.login(primary);
  const { linkCode } = await owner.linkDevice();
  const { deviceId, credential } = await device.claimDevice(linkCode);
  await device.login(credential);
  await owner.login(primary);
  const rows = await owner.listDevices();
  // @ts-expect-error Lists never disclose reusable credentials.
  rows[0].credential;
  // @ts-expect-error Device identifiers are strings.
  await owner.revokeDevice(42);
  await owner.revokeDevice(deviceId);
  await owner.logout();
}

export async function resume(scope: Scope, credential: string, request: GameCloudRequest) {
  const cloud = scope.use(createGameCloud({ url: 'https://game.example.invalid/lobby', request }));
  const player = await cloud.login(credential);
  // @ts-expect-error The session stays private.
  player.session;
  if (player.rooms.length) {
    const grant = await cloud.getRoomGrant(player.rooms[0].roomId);
    createGameTicketProvider({ ...grant, url: 'https://game.example.invalid/v1/session' });
    // @ts-expect-error Summaries exclude private invitation codes.
    player.rooms[0].joinCode;
  }
  const save: GameSave = await cloud.readSave(0);
  const next = await cloud.writeSave(0, save.version, { level: 2, items: ['key', null, true] });
  await cloud.deleteSave(0, next.version);
  // @ts-expect-error A version must preserve its full decimal precision.
  await cloud.writeSave(0, 1, {});
  // @ts-expect-error Only deleteSave writes a tombstone.
  await cloud.writeSave(0, save.version, null);
  // @ts-expect-error The root is an object, never an array.
  await cloud.writeSave(0, save.version, [1]);
  // @ts-expect-error A function cannot be preserved in JSON.
  await cloud.writeSave(0, save.version, { callback: () => false });
  await cloud.logout();
  return player.playerId;
}
