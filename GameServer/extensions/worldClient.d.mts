// SPDX-License-Identifier: Apache-2.0
export type Side = 'left' | 'right' | 'thrust';
export type Point = Readonly<{ x: number; y: number }>;
export interface WorldActor {
  readonly id: number;
  /** Position in centimetres. Facing is a direction, not a distance. */
  readonly pos: Point;
  readonly facing: Point;
  readonly hp: number;
  readonly mounted: boolean;
  readonly guard: Side | null;
  readonly swing: Readonly<{ side: Side; impact: number }> | null;
  readonly readyAt: number;
}
export type ChatCommand = { op: 'say'; channel: string; text: string; guild?: string };
export type WorldCommand = ChatCommand | { op: 'move'; x: number; y: number }
  | { op: 'pursue'; target: number } | { op: 'attack'; side: Side; target: number }
  | { op: 'guard'; side: Side | null } | { op: 'respawn' };
type Actors = ReadonlyMap<number, WorldActor>;
type Message = { type: string; [key: string]: unknown };
interface Connection {
  endpoint: string;
  realm: string;
  probeIntervalMs?: number;
  onEvent?(message: Message, actors: Actors, raw: string | ArrayBuffer): void;
}
export interface WorldOptions extends Connection {
  ticket: string;
  signal?: AbortSignal;
  expectedPlayer?: number;
  compact?: boolean;
  onClose?(reason: string): void;
}
export interface ChatSession {
  readonly realm: string;
  readonly player: number;
  readonly resumed: boolean;
  readonly signal: AbortSignal;
  readonly chat: Readonly<{
    channels: readonly string[]; muted: boolean; guilds?: readonly string[]; nearbyMeters?: number;
  }>;
  send(command: ChatCommand): void;
  close(): void;
}
export interface WorldSession extends ChatSession {
  readonly tick: number;
  readonly graceSeconds: number;
  readonly autoGuard: boolean;
  readonly actors: Actors;
  readonly map: Readonly<{
    widthMeters: number; heightMeters: number; global: boolean;
    viewMeters: number | null; syncHz: number; overviewMeters: number | null;
  }>;
  /** Get the current signal again after a membership change. */
  readonly mediaSignal: AbortSignal;
  mediaRequest<K extends 'voice' | 'live'>(kind: K): { kind: K; handle: string };
  send(command: WorldCommand): void;
}
export declare function openWorld(options: WorldOptions): Promise<WorldSession>;
export declare function openChat(options: Omit<WorldOptions, 'compact'>): Promise<ChatSession>;
export interface ReconnectOptions<S extends 'world' | 'chat', T> extends Connection {
  attempts?: number;
  authTimeoutMs?: number;
  authorize(request: { realm: string; service: S; signal: AbortSignal }): Promise<string> | string;
  onReady(session: T, returning: boolean): void;
  onState?(state: 'retrying' | 'closed', reason: string): void;
}
export interface Reconnector<T> {
  readonly current: T | undefined;
  close(): void;
}
export declare function maintainWorld(options: ReconnectOptions<'world', WorldSession>
  & { service?: 'world' }): Reconnector<WorldSession>;
export declare function maintainWorld(options: ReconnectOptions<'chat', ChatSession>
  & { service: 'chat' }): Reconnector<ChatSession>;
