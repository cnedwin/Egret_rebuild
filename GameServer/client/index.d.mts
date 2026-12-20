// SPDX-License-Identifier: Apache-2.0
import { EventDispatcher, type CancellationSignal, type EgretError, type EventType } from '@egret/engine';

// Native event slots may supply additional event fields, as on a browser WebSocket.
type SocketListener<T = object> = { handle(event: T): void }['handle'];

/** A fresh, unopened WebSocket-compatible transport. The client owns its event slots and lifetime. */
export interface GameSocket {
  readonly bufferedAmount: number;
  /** Actual socket URL when exposed by the transport. Redirects must be disabled. */
  readonly url?: string;
  onopen: SocketListener | null;
  onmessage: SocketListener<{ readonly data: unknown }> | null;
  onerror: SocketListener | null;
  onclose: SocketListener | null;
  send(data: string): void;
  close(): void;
}

export interface GameClientOptions {
  readonly url: string;
  /** Up to seven additional trusted WSS /v1/socket URLs, tried in order on transient failure. */
  readonly fallbackUrls?: readonly string[];
  /** Open only the requested URL, without following redirects. */
  readonly createSocket?: (url: string) => GameSocket;
  /** Receipt deadline per attempt. With fallback URLs, expiry also reconnects without replaying the command. Defaults to 5000 ms. */
  readonly commandTimeoutMs?: number;
  /** Total budget across all ticket requests, handshakes and backoffs. Defaults to 10000 ms. */
  readonly reconnectTimeoutMs?: number;
}

type TicketSignal = typeof globalThis extends { AbortController: new () => { readonly signal: infer S } }
  ? S : CancellationSignal;

/**
 * Called once per attempt within the overall deadline. With fallbacks enabled,
 * a custom provider may reject with code SESSION_UNAVAILABLE to retry.
 */
export type GameTicketProvider = (signal: TicketSignal) => Promise<string>;

interface RoomIdentity {
  readonly roomId: string;
  readonly game: string;
}

export interface GameTicketOptions extends RoomIdentity {
  /** Trusted HTTPS endpoint ending in /v1/session. */
  readonly url: string;
  /** Additional trusted HTTPS /v1/session URLs for joinRoom. Independent of the socket list. */
  readonly fallbackUrls?: readonly string[];
  /** The server assigns one playable seat within the selected template or a read-only spectator role. */
  readonly seat: `p${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14 | 15 | 16}` | 'spectator';
  /** Single-seat credential supplied by the authenticated business backend. */
  readonly grant: string;
}

export declare function createGameTicketProvider(options: GameTicketOptions & {
  readonly request?: (url: string, grant: string, signal: TicketSignal) => Promise<{ status: number; data?: unknown }>;
}): GameTicketProvider;

export interface JoinRoomOptions extends RoomIdentity {
  readonly ticket: string;
  readonly getTicket?: never;
}

export interface JoinRoomWithProviderOptions extends RoomIdentity {
  readonly getTicket: GameTicketProvider;
  readonly ticket?: never;
}

export type RoomState = 'connecting' | 'ready' | 'reconnecting' | 'disconnected' | 'paused' | 'disposed';

export interface RoomSnapshot {
  readonly version: 1;
  readonly type: 'view';
  readonly roomId: string;
  readonly matchId: string;
  readonly game: string;
  readonly epoch: string;
  readonly seq: string;
  readonly seat: string;
  /** Current room time on delivery. The replayed projection retains its original transition time. */
  readonly serverNowMs?: number;
  readonly connectionId?: string;
  /** Recent direction receipts retained for this connection. */
  readonly inputWindow?: number;
  /** Only the game-specific projection for this seat is available. */
  readonly view: Readonly<Record<string, unknown>>;
}

export interface RoomCommandOptions {
  /** Defaults to a server-issued connection ID plus a counter, or a random ID. Use a fresh ID for each intent. */
  readonly commandId?: string;
}

export type RoomReceipt = {
  readonly version: 1;
  readonly type: 'receipt';
  readonly commandId: string;
  readonly seq: string;
  readonly epoch: string;
} & ({ readonly accepted: true } | { readonly accepted: false; readonly error: string });

export declare const RoomEvent: {
  readonly CHANGE: EventType<RoomSnapshot>;
  readonly STATE_CHANGE: EventType<RoomState>;
  readonly RECEIPT: EventType<RoomReceipt>;
  readonly ERROR: EventType<EgretError>;
};

export declare function createGameClient(options: GameClientOptions): GameClient;

export declare class GameClient {
  constructor(options: GameClientOptions);
  readonly isDisposed: boolean;
  /** Resolves after the first authoritative view. Read room.snapshot before listening for subsequent views. */
  joinRoom(options: JoinRoomOptions | JoinRoomWithProviderOptions): Promise<GameRoom>;
  dispose(): void;
}

export declare class GameRoom extends EventDispatcher {
  private constructor();
  readonly state: RoomState;
  readonly snapshot: RoomSnapshot;
  /** Returns an authoritative receipt even when the rules reject the command. */
  sendCommand(type: string, payload?: object, options?: RoomCommandOptions): Promise<RoomReceipt>;
  /** Dribble only. Use (0, 0) to stop. Old connections cannot steer after a resume. */
  setDirection(x: -1 | 0 | 1, y: -1 | 0 | 1): Promise<RoomReceipt>;
  /** Replay the original envelope after an ambiguous failure carrying commandId. Retains the last 32. */
  retryCommand(commandId: string): Promise<RoomReceipt>;
  /** Suspend automatic retries and close the current connection on backgrounding. */
  pause(): void;
  /** Wait for an authoritative view after returning to the foreground. */
  resume(): Promise<void>;
  disconnect(): void;
  reconnect(): Promise<void>;
  dispose(): void;
}
