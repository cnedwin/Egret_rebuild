// SPDX-License-Identifier: Apache-2.0
import type { CancellationSignal } from '@egret/engine';
import type { GameTicketOptions } from './index.mjs';

type CloudSignal = typeof globalThis extends { AbortController: new () => { readonly signal: infer S } }
  ? S : CancellationSignal;

/** Trusted adapter. POST the JSON body with one bearer, without redirects or ambient credentials. */
export type GameCloudRequest = (
  url: string, token: string, body: Readonly<Record<string, unknown>>, signal: CloudSignal
) => Promise<{ readonly status: number; readonly data?: unknown }>;

export interface GameCloudOptions {
  /** Trusted HTTPS lobby root, for example https://game.example.invalid/lobby. */
  readonly url: string;
  readonly request?: GameCloudRequest;
  /** Per-call deadline in milliseconds, 1–60000. Defaults to 5000. */
  readonly timeoutMs?: number;
}

export type GameSaveValue = string | number | boolean | null | readonly GameSaveValue[] | GameSaveData;
export interface GameSaveData {
  readonly [key: string]: GameSaveValue;
}

export interface GameSave {
  readonly slot: number;
  /** Decimal revision. '0' means this slot has never been written. */
  readonly version: string;
  /** Empty slots and deleted saves return null. Deletion preserves the new revision. */
  readonly data: GameSaveData | null;
}

export interface GameCloudRoom {
  readonly roomId: string;
  readonly seat: GameTicketOptions['seat'];
  readonly status: 'waiting' | 'matched';
}

export interface GameRoomGrant extends Omit<GameTicketOptions, 'url'> {
  readonly expiresAt: number;
}

export interface GameCloudDevice {
  readonly deviceId: string;
  readonly createdAt: number;
}

export interface GameCloud {
  readonly isDisposed: boolean;
  /** Replace the local session. The server controls the expiry time in Unix seconds. */
  login(credential: string): Promise<{
    readonly playerId: string; readonly expiresAt: number; readonly rooms: readonly GameCloudRoom[];
  }>;
  /** Primary login only. Transfer the temporary bearer privately to the new device. */
  linkDevice(): Promise<{ readonly linkCode: string; readonly expiresAt: number }>;
  /** Redeem once, store the credential privately and call login separately. */
  claimDevice(linkCode: string): Promise<{ readonly credential: string; readonly deviceId: string }>;
  /** Registered devices only. The reply contains no device credentials. */
  listDevices(): Promise<readonly GameCloudDevice[]>;
  revokeDevice(deviceId: string): Promise<void>;
  /** Supply this private grant to createGameTicketProvider with the trusted session endpoint. */
  getRoomGrant(roomId: string): Promise<GameRoomGrant>;
  readSave(slot: number): Promise<GameSave>;
  /** Use the last revision read. On SAVE_CONFLICT read again before deciding what to keep. */
  writeSave(slot: number, version: string, data: GameSaveData): Promise<GameSave>;
  deleteSave(slot: number, version: string): Promise<GameSave>;
  /** Forget the session immediately and request revocation when logged in. */
  logout(): Promise<void>;
  /** Stop pending calls and clear local state. Call logout first for server revocation. */
  dispose(): void;
}

export declare function createGameCloud(options: GameCloudOptions): GameCloud;
