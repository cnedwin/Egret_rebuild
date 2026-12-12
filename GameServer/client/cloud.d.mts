// SPDX-License-Identifier: Apache-2.0
import type { CancellationSignal, EgretError } from '@egret/engine';
import type { GameSocket, GameTicketOptions } from './index.mjs';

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
  /** Trusted transport returning a fresh WSS socket. Only used by watchSocial. */
  readonly createSocket?: (url: string) => GameSocket;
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

export interface GameCloudAccount {
  readonly playerId: string;
  readonly expiresAt: number;
  readonly rooms: readonly GameCloudRoom[];
}

type Player = { readonly playerId: string };
type Guild = { readonly guildId: string };
type Intent = { readonly requestId: string };
type Acknowledged = Promise<{ readonly ok: true }>;
type Channel = (Player & { readonly guildId?: never }) | (Guild & { readonly playerId?: never });
type Cursor = { readonly before?: string; readonly limit?: number };
type Page = { readonly offset?: number; readonly limit?: number };
type Board = { readonly boardId: string };
type Season = Board & { readonly seasonId: string };
type Party = { readonly partyId: string };
type Queue = { readonly region?: string; readonly mode?: string };

/** Decimal IDs are ordered newest first. Supply next as before to continue. */
export interface GameCloudPage<T> {
  readonly items: readonly T[];
  readonly next: string | null;
}

export interface GameCloudFriend extends Player {
  readonly id: string;
  readonly state: 'pending' | 'received' | 'friend' | 'blocked';
}

export interface GameCloudGuild extends Guild {
  readonly id: string;
  readonly name: string;
  readonly ownerId: string;
}

export interface GameCloudMessage {
  readonly id: string;
  readonly senderId: string;
  readonly text: string;
}

export type GameCloudNotification = { readonly id: string; readonly senderId: string } & (
  | { readonly kind: 'friendRequest' | 'friendAccept' }
  | { readonly kind: 'guildRemove'; readonly guildId: string }
  | { readonly kind: 'message'; readonly messageId: string }
  | { readonly kind: 'guildMessage'; readonly messageId: string; readonly guildId: string }
);

export interface GameCloudSeason extends Season {
  /** The server checks both windows in Unix seconds, excluding the end. */
  readonly startsAt: number;
  readonly endsAt: number;
  readonly operator: 'best' | 'sum';
  readonly tournament: {
    readonly joinFrom: number; readonly joinUntil: number;
    readonly capacity: number; readonly maxAttempts: number;
  } | null;
  readonly closed: boolean;
  readonly participants: number;
}

export interface GameCloudRank extends Player {
  readonly score: number;
  readonly attempts: number;
  readonly rank: number;
}

export interface GameCloudLeaderboard {
  readonly season: GameCloudSeason;
  readonly records: readonly GameCloudRank[];
  /** The current player's rank, including when outside this page. */
  readonly mine: GameCloudRank | null;
  readonly joined: boolean;
  readonly total: number;
}

export type GameCloudParty = Party & {
  readonly size: number; readonly expiresAt: number; readonly leader: boolean;
} & (
  | { readonly status: 'forming'; readonly leader: true; readonly code: string }
  | { readonly status: 'forming'; readonly leader: false }
  | ({ readonly status: 'queued' } & Queue)
  | {
    readonly status: 'matched';
    readonly roomId: string;
    readonly room: { readonly playerCount: number; readonly minPlayers: number; readonly teamCount: 2 };
    readonly seat: Exclude<GameTicketOptions['seat'], 'spectator'>;
  }
);

type PartyResult = GameCloudParty | (Party & { readonly status: 'closed' });

export interface GameSocialUpdate extends GameCloudPage<GameCloudNotification> {
  /** Re-read any visible chat using messages(). Results can repeat across refreshes. */
  readonly reason: 'ready' | 'changed' | 'resumed';
}

export interface GameSocialSubscription {
  readonly isDisposed: boolean;
  dispose(): void;
}

export interface GameCloud {
  readonly isDisposed: boolean;
  /** Replace the local session. The server controls the expiry time in Unix seconds. */
  login(credential: string): Promise<GameCloudAccount>;
  /** Redeem a one-time lowercase hexadecimal login code and replace the local session. */
  claimLogin(loginCode: string): Promise<GameCloudAccount>;
  friendRequest(input: Player): Acknowledged;
  friendAccept(input: Player): Acknowledged;
  friendRemove(input: Player): Acknowledged;
  blockPlayer(input: Player): Acknowledged;
  unblockPlayer(input: Player): Acknowledged;
  friends(input: Cursor): Promise<GameCloudPage<GameCloudFriend>>;
  createGuild(input: Intent & { readonly name: string }): Promise<Guild>;
  joinGuild(input: Guild): Acknowledged;
  leaveGuild(input: Guild): Acknowledged;
  removeGuildMember(input: Guild & Player): Acknowledged;
  guilds(input: Cursor): Promise<GameCloudPage<GameCloudGuild>>;
  guildMembers(input: Guild & Cursor): Promise<GameCloudPage<Player & { readonly id: string }>>;
  sendMessage(input: Intent & Channel & { readonly text: string }): Promise<{ readonly id: string }>;
  messages(input: Channel & Cursor): Promise<GameCloudPage<GameCloudMessage>>;
  /** One live subscription per client. Gets a fresh authorized inbox after each reconnect. */
  watchSocial(options: {
    readonly onChange: (update: GameSocialUpdate) => void;
    readonly onError?: (error: EgretError) => void;
  }): GameSocialSubscription;
  inbox(input: Cursor): Promise<GameCloudPage<GameCloudNotification>>;
  readNotification(input: { readonly id: string }): Acknowledged;
  seasons(input: Board & Page): Promise<{ readonly seasons: readonly GameCloudSeason[]; readonly total: number }>;
  leaderboard(input: Season & Page): Promise<GameCloudLeaderboard>;
  joinTournament(input: Season): Promise<Season & { readonly joined: true }>;
  /** Each party change takes a new request ID. Reuse it only to retry the same change. */
  createParty(input: Intent): Promise<PartyResult>;
  joinParty(input: Intent & { readonly code: string }): Promise<PartyResult>;
  partyStatus(input: Partial<Party>): Promise<GameCloudParty | { readonly status: 'idle' }>;
  matchParty(input: Intent & Party & Queue): Promise<PartyResult>;
  cancelParty(input: Intent & Party): Promise<PartyResult>;
  leaveParty(input: Intent & Party): Promise<Party & { readonly status: 'left' }>;
  disbandParty(input: Intent & Party): Promise<Party & { readonly status: 'disbanded' }>;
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
