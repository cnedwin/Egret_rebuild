// SPDX-License-Identifier: Apache-2.0
import { EgretError, SequencePlayer } from '@egret/runtime';
import type { Bitmap, Scope, SequenceClip, SequenceSample } from '@egret/runtime';
import type { Engine } from '../core/Engine.js';
import type { GameClockTick } from '../time/gameClockTypes.js';
import { requireSequenceControllerEngine } from '../internal/sequenceControllerFactoryState.js';
import type { SequenceControllerEnginePort, SequenceScopePort } from '../internal/sequenceControllerFactoryState.js';
import {
  assertNotCapturing,
  captureInput,
  coordinatorSize,
  deliver,
  mustQueue,
  requireCoordinator
} from './sequenceCoordinator.js';
import type { SequenceCoordinator, SequenceDelivery, SequenceDriver } from './sequenceCoordinator.js';
import { outOfView, requireCullView } from './sequenceCull.js';
import type { CullState } from './sequenceCull.js';
import { admitRate, captureOptions, captureSeek } from './sequenceInput.js';
import type { CapturedOptions, Command } from './sequenceInput.js';
import { locatePosition, planEvents } from './sequenceMath.js';
import type { CapturedSequenceMarker, PlannedSequenceEvent, SequencePosition } from './sequenceMath.js';
import type {
  SequenceController,
  SequenceControllerEvent,
  SequenceControllerOptions,
  SequenceControllerState,
  SequenceControllerStatus,
  SequenceEventSource,
  SequenceSeekRequest
} from './types.js';

const apply = Reflect.apply;
const playerApply = SequencePlayer.prototype.applyAt;
const playerDispose = SequencePlayer.prototype.dispose;
const playerConstructor = SequencePlayer;
const frameStart = SequencePlayer.frameStartSeconds;
const EMPTY_MARKERS: readonly CapturedSequenceMarker[] = Object.freeze([]);
/**
 * The part of the clip a controller plays, in clip seconds. Its plays are `duration` long; `last` is the last moment
 * inside it, which the target shows when the part ends before the clip does. `places` keeps the clip time of each
 * marker by its index, since the markers a controller keeps are timed from the start of the part.
 */
interface Span {
  readonly duration: number;
  readonly start: number;
  readonly end: number;
  readonly last: number;
  readonly ranged: boolean;
  readonly places: ReadonlyMap<number, number> | undefined;
}
/** The largest binary64 below a positive finite value. */
function justBefore(value: number): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  const high = view.getUint32(0),
    low = view.getUint32(4);
  if (low === 0) {
    view.setUint32(0, high - 1);
    view.setUint32(4, 0xffffffff);
  } else view.setUint32(4, low - 1);
  return view.getFloat64(0);
}
/** Resolve a captured range against the authenticated clip and the captured markers; refuse what does not go forward. */
function resolveSpan(
  clip: SequenceClip,
  admitted: CapturedOptions
): { readonly span: Span; readonly markers: readonly CapturedSequenceMarker[] } {
  const code = 'ANIMATION_OPTIONS_INVALID',
    whole = clip.durationSeconds,
    frames = clip.frameCount;
  const edge = (value: number | string | undefined, fallback: number, isEnd: boolean): number => {
    if (value === undefined) return fallback;
    if (typeof value === 'string') {
      const marker = admitted.markers.find(candidate => candidate.id === value);
      if (marker === undefined) throw new EgretError(code);
      return marker.timeSeconds;
    }
    // A start frame begins the part; an end frame is taken in whole, so the part ends where the next frame begins.
    if (value >= frames) throw new EgretError(code);
    return apply(frameStart, playerConstructor, [clip, isEnd ? value + 1 : value]) as number;
  };
  const range = admitted.range;
  const start = edge(range?.start, 0, false),
    end = edge(range?.end, whole, true);
  if (!(start < end)) throw new EgretError(code);
  if (start === 0 && end === whole)
    return {
      span: { duration: whole, start: 0, end: whole, last: whole, ranged: false, places: undefined },
      markers: admitted.markers
    };
  const duration = end - start;
  if (!(duration > 0)) throw new EgretError('ANIMATION_PRECISION_LIMIT');
  const markers: CapturedSequenceMarker[] = [],
    places = new Map<number, number>();
  for (const marker of admitted.markers) {
    if (marker.timeSeconds < start || marker.timeSeconds > end) continue;
    const local = marker.timeSeconds === end ? duration : marker.timeSeconds - start;
    markers.push(Object.freeze({ id: marker.id, timeSeconds: local, markerIndex: marker.markerIndex }));
    places.set(marker.markerIndex, marker.timeSeconds);
  }
  return {
    span: { duration, start, end, last: end === whole ? whole : justBefore(end), ranged: true, places },
    markers: Object.freeze(markers)
  };
}
/** Where in the clip a position of the part is; the end of the last play is the end of the part. */
function clipPosition(record: RecordState, position: SequencePosition): number {
  if (!record.span.ranged) return position.positionSeconds;
  if (position.complete || position.positionSeconds === record.duration) return record.span.end;
  if (position.positionSeconds === 0) return record.span.start;
  const at = record.span.start + position.positionSeconds;
  return at < record.span.end ? at : record.span.last;
}
/** The moment the target shows for a position: never the frame after the part. */
function sampleAt(record: RecordState, position: number): number {
  return record.span.ranged && position >= record.span.end ? record.span.last : position;
}
interface Issue {
  readonly code: string;
  readonly clockTickId: number;
  readonly cause?: unknown;
}
interface Pending {
  readonly tick: number;
  readonly command: Command;
}
interface DeliveryToken {
  active: boolean;
}
interface RecordState {
  port: SequenceControllerEnginePort | undefined;
  scope: SequenceScopePort | undefined;
  coordinator: SequenceCoordinator | undefined;
  driver: SequenceDriver | undefined;
  player: SequencePlayer | undefined;
  clip: SequenceClip | undefined;
  target: Bitmap | undefined;
  claimed: boolean;
  readonly claimToken: object;
  abort: (() => void) | undefined;
  /** The length of one play: the whole clip, or the part a range names. */
  readonly duration: number;
  readonly span: Span;
  readonly totalPlays: number | 'infinite';
  markers: readonly CapturedSequenceMarker[];
  listener: CapturedOptions['listener'];
  state: SequenceControllerState;
  elapsed: number;
  position: number;
  play: number;
  rate: number;
  baseline: number;
  lastSample: SequenceSample | undefined;
  eventCount: number;
  lastIssue: SequenceControllerStatus['lastIssue'];
  pending: Pending[];
  busy: boolean;
  revision: object;
  delivery: DeliveryToken | undefined;
  /** The state of the view culling judges against; undefined when the controller does not cull. */
  cull: CullState | undefined;
  /** Whether the last clock tick left the frame as it was because the bitmap could not be seen. */
  culled: boolean;
  /** Whether the bitmap shows a frame older than the controller's place, left so by culling. */
  stale: boolean;
}
interface StagedEvent {
  readonly event: PlannedSequenceEvent;
  readonly source: SequenceEventSource;
}
interface Candidate {
  state: SequenceControllerState;
  elapsed: number;
  position: number;
  play: number;
  rate: number;
  baseline: number;
  applyTarget: boolean;
  consumed: number;
  terminalCommand: boolean;
  readonly events: StagedEvent[];
}
function terminal(state: SequenceControllerState): boolean {
  return state === 'completed' || state === 'stopped' || state === 'faulted';
}
function codeOf(cause: unknown, fallback: string): string {
  return cause instanceof EgretError ? cause.code : fallback;
}
function remember(record: RecordState, issue: Issue): void {
  record.lastIssue = Object.freeze({ code: issue.code, clockTickId: issue.clockTickId });
}
function originalDispose(this: SequencePlayer): void {
  apply(playerDispose, this, []);
}

/** Revoke first; every acquired borrow is then attempted independently. */
function retire(
  record: RecordState,
  state: 'completed' | 'stopped' | 'faulted',
  keepDelivery = false
): Issue | undefined {
  if (!keepDelivery && record.delivery !== undefined) record.delivery.active = false;
  if (terminal(record.state) && record.port === undefined) return undefined;
  record.state = state;
  const port = record.port,
    scope = record.scope,
    coordinator = record.coordinator;
  const driver = record.driver,
    player = record.player,
    target = record.target,
    abort = record.abort;
  const claimed = record.claimed;
  record.port = undefined;
  record.scope = undefined;
  record.coordinator = undefined;
  record.driver = undefined;
  record.player = undefined;
  record.clip = undefined;
  record.target = undefined;
  record.abort = undefined;
  record.claimed = false;
  record.listener = undefined;
  record.markers = EMPTY_MARKERS;
  record.pending = [];
  let first: Issue | undefined;
  for (const cleanup of [
    (): void => {
      if (abort !== undefined) scope?.remove(abort);
    },
    (): void => {
      if (claimed && target !== undefined) port?.claims.release(target, record.claimToken);
    },
    (): void => {
      if (driver !== undefined) coordinator?.remove(driver);
    },
    (): void => {
      if (player !== undefined) apply(playerDispose, player, []);
    }
  ]) {
    try {
      cleanup();
    } catch (cause) {
      first ??= { code: 'ANIMATION_CLEANUP_FAILED', clockTickId: port?.clock.tickId ?? 0, cause };
      try {
        port?.captureCleanup(cause);
      } catch {
        /* Preserve the primary transition outcome. */
      }
    }
  }
  if (first !== undefined) remember(record, first);
  return first;
}
function assertControl(record: RecordState): SequenceControllerEnginePort {
  const port = record.port;
  if (port === undefined || terminal(record.state)) throw new EgretError('ANIMATION_TERMINAL');
  assertNotCapturing(port);
  port.assertOpen();
  record.scope!.assertOpen();
  if (record.busy) throw new EgretError('ANIMATION_REENTRANT');
  return port;
}
function snapshot(record: RecordState): SequenceControllerStatus {
  return Object.freeze({
    state: record.state,
    isDisposed: terminal(record.state),
    elapsedSeconds: record.elapsed,
    positionSeconds: record.position,
    playIndex: record.play,
    rate: record.rate,
    totalPlays: record.totalPlays,
    lastSample: record.lastSample,
    pendingCommands: record.pending.length,
    committedEventCount: record.eventCount,
    lastIssue: record.lastIssue,
    culled: record.culled
  });
}
function begin(record: RecordState): Candidate {
  return {
    state: record.state,
    elapsed: record.elapsed,
    position: record.position,
    play: record.play,
    rate: record.rate,
    baseline: record.baseline,
    applyTarget: false,
    consumed: 0,
    terminalCommand: false,
    events: []
  };
}
function appendEvents(
  record: RecordState,
  candidate: Candidate,
  to: number,
  source: SequenceEventSource,
  includeStart = false,
  includeComplete = true
): void {
  const events = planEvents(
    record.duration,
    record.totalPlays,
    record.markers,
    candidate.elapsed,
    to,
    { includeStart, includeComplete },
    1024 - candidate.events.length,
    candidate.play
  );
  if (!Number.isSafeInteger(record.eventCount + candidate.events.length + events.length))
    throw new EgretError('ANIMATION_EVENT_SEQUENCE_LIMIT');
  const places = record.span.places;
  for (const event of events)
    candidate.events.push({
      // A marker of a range is told at its own place in the clip, not its place in the part.
      event:
        places === undefined || event.kind !== 'marker'
          ? event
          : Object.freeze({ ...event, positionSeconds: places.get(event.markerIndex)! }),
      source
    });
}
function move(
  record: RecordState,
  candidate: Candidate,
  to: number,
  source: SequenceEventSource,
  replay: boolean
): void {
  const position = locatePosition(record.duration, record.totalPlays, to, candidate.play);
  if (replay) appendEvents(record, candidate, to, source);
  candidate.elapsed = to;
  candidate.position = clipPosition(record, position);
  candidate.play = position.playIndex;
  candidate.applyTarget = true;
  if (position.complete) candidate.state = 'completed';
}
function settle(record: RecordState, candidate: Candidate, now: number, source: SequenceEventSource): void {
  if (now < candidate.baseline) throw new EgretError('ANIMATION_TIME_LIMIT');
  const delta = now - candidate.baseline;
  candidate.baseline = now;
  if (candidate.state !== 'running' || delta === 0) return;
  const distance = delta * candidate.rate;
  if (!Number.isFinite(distance)) throw new EgretError('ANIMATION_TIME_LIMIT');
  if (distance === 0 && candidate.rate > 0) throw new EgretError('ANIMATION_PRECISION_LIMIT');
  const end = record.totalPlays === 'infinite' ? undefined : record.duration * record.totalPlays;
  const final = end !== undefined && distance >= end - candidate.elapsed;
  const next = final ? end! : candidate.elapsed + distance;
  if (!final && distance > 0 && next <= candidate.elapsed) throw new EgretError('ANIMATION_PRECISION_LIMIT');
  move(record, candidate, next, source, true);
}
function commandCandidate(record: RecordState, candidate: Candidate, command: Command, now: number): void {
  if (terminal(candidate.state)) throw new EgretError('ANIMATION_TERMINAL');
  switch (command.kind) {
    case 'start':
      if (candidate.state !== 'idle') throw new EgretError('ANIMATION_ALREADY_STARTED');
      appendEvents(record, candidate, 0, 'start', true, false);
      candidate.elapsed = 0;
      candidate.position = record.span.start;
      candidate.play = 0;
      candidate.baseline = now;
      candidate.state = candidate.rate === 0 ? 'paused' : 'running';
      candidate.applyTarget = true;
      return;
    case 'pause':
      if (candidate.state === 'idle') throw new EgretError('ANIMATION_NOT_STARTED');
      candidate.state = 'paused';
      candidate.baseline = now;
      return;
    case 'resume':
      if (candidate.state === 'idle') throw new EgretError('ANIMATION_NOT_STARTED');
      if (candidate.state === 'running') return;
      if (candidate.rate === 0) throw new EgretError('ANIMATION_RATE_ZERO');
      candidate.state = 'running';
      candidate.baseline = now;
      return;
    case 'rate':
      candidate.rate = command.rate;
      if (candidate.state === 'running' && command.rate === 0) candidate.state = 'paused';
      candidate.baseline = now;
      return;
    case 'seek':
      if (candidate.state === 'idle') throw new EgretError('ANIMATION_NOT_STARTED');
      if (command.replay && command.time < candidate.elapsed) throw new EgretError('ANIMATION_SEEK_BACKWARDS');
      move(record, candidate, command.time, 'seek', command.replay);
      candidate.baseline = now;
      return;
  }
}
function observeRejected(result: unknown): void {
  const ignore = (): void => {};
  try {
    void apply(Promise.prototype.then, result, [undefined, ignore]);
  } catch {
    try {
      void Promise.resolve(result).then(undefined, ignore);
    } catch {
      /* Return observation cannot replace the committed callback outcome. */
    }
  }
}

/** Event delivery owns a short-lived borrow independent of the retired controller. */
function makeDelivery(
  record: RecordState,
  port: SequenceControllerEnginePort,
  scope: SequenceScopePort,
  listener: CapturedOptions['listener'],
  events: readonly SequenceControllerEvent[],
  token: DeliveryToken,
  initialIssue?: Issue
): SequenceDelivery {
  let issue = initialIssue;
  return {
    events(): void {
      if (listener === undefined) return;
      for (const event of events) {
        if (!token.active) break;
        try {
          port.assertOpen();
          scope.assertOpen();
        } catch {
          token.active = false;
          break;
        }
        try {
          const result: unknown = listener(event);
          if (result !== undefined) {
            observeRejected(result);
            issue ??= { code: 'ANIMATION_CALLBACK_RETURN_INVALID', clockTickId: event.clockTickId };
          }
        } catch (cause) {
          issue ??= { code: 'ANIMATION_CALLBACK_FAILED', clockTickId: event.clockTickId, cause };
        }
      }
    },
    diagnostics(): void {
      try {
        if (issue === undefined) return;
        remember(record, issue);
        // A prior observer can close another controller's lifetime. Keep inert
        // failure evidence, but deliver ordinary profile callbacks only while live.
        // Cleanup failures remain reportable during authoritative teardown.
        if (issue.code !== 'ANIMATION_CLEANUP_FAILED') {
          try {
            port.assertOpen();
            scope.assertOpen();
          } catch {
            return;
          }
        }
        port.report({ code: issue.code, phase: 'engine', severity: 'error', cause: issue.cause });
      } finally {
        if (record.delivery === token) record.delivery = undefined;
      }
    }
  };
}
function refusal(
  record: RecordState,
  port: SequenceControllerEnginePort,
  scope: SequenceScopePort,
  cause: unknown,
  tick: number,
  code?: string
): SequenceDelivery {
  const issue = { code: code ?? codeOf(cause, 'ANIMATION_COMMAND_INVALID'), clockTickId: tick, cause };
  remember(record, issue);
  return makeDelivery(record, port, scope, undefined, [], { active: false }, issue);
}
function bindingError(cause: unknown): boolean {
  return (
    cause instanceof EgretError &&
    [
      'SEQ_BINDING_CHANGED',
      'OBJECT_DISPOSED',
      'LEASE_RELEASED',
      'TEXTURE_DISPOSED',
      'ASSET_LEASE_RELEASED',
      'ASSET_DISPOSED',
      'BITMAP_TEXTURE_REQUIRED'
    ].includes(cause.code)
  );
}

/**
 * Pure preparation precedes one original player apply and callback-free publication. `culled` is given by a clock
 * tick alone: true when the tick leaves the frame as it was because the bitmap cannot be seen. A commit that applies
 * shows the place reached, so it also shows what culling left behind.
 */
function commit(
  record: RecordState,
  candidate: Candidate,
  tick: number,
  replaced: boolean,
  culled?: boolean
): SequenceDelivery {
  const port = record.port!,
    scope = record.scope!,
    listener = record.listener;
  scope.assertOpen();
  let sample = record.lastSample;
  const applying = (candidate.applyTarget || record.stale) && culled !== true;
  if (applying) {
    try {
      sample = apply(playerApply, record.player!, [sampleAt(record, candidate.position)]) as SequenceSample;
    } catch (cause) {
      const code = bindingError(cause) ? 'ANIMATION_BINDING_INVALID' : 'ANIMATION_APPLY_FAILED';
      const issue = { code, clockTickId: tick, cause };
      retire(record, 'faulted');
      remember(record, issue);
      throw new EgretError(code, { cause });
    }
  }
  scope.assertOpen();
  const events = candidate.events.map(
    ({ event, source }, index): SequenceControllerEvent =>
      Object.freeze({ ...event, source, clockTickId: tick, sequence: record.eventCount + index + 1 })
  );
  const token: DeliveryToken = { active: true };
  record.elapsed = candidate.elapsed;
  record.position = candidate.position;
  record.play = candidate.play;
  record.rate = candidate.rate;
  record.baseline = candidate.baseline;
  record.state = candidate.state;
  record.lastSample = sample;
  if (culled === true) record.stale = record.stale || candidate.applyTarget;
  else if (applying) record.stale = false;
  if (culled !== undefined) record.culled = culled;
  record.eventCount += events.length;
  if (replaced) record.pending = [];
  else record.pending.splice(0, candidate.consumed);
  record.delivery = token;
  let issue: Issue | undefined;
  if (candidate.terminalCommand) issue = { code: 'ANIMATION_TERMINAL_COMMAND', clockTickId: tick };
  else if (replaced) issue = { code: 'ANIMATION_COMMANDS_REPLACED', clockTickId: tick };
  if (candidate.state === 'completed') {
    const cleanupIssue = retire(record, 'completed', true);
    issue ??= cleanupIssue;
  }
  return makeDelivery(record, port, scope, listener, events, token, issue);
}
function advance(record: RecordState, tick: GameClockTick): SequenceDelivery | undefined {
  if (record.port === undefined || terminal(record.state)) return undefined;
  const port = record.port,
    scope = record.scope!;
  let refusedCommand = false;
  record.busy = true;
  try {
    scope.assertOpen();
    const candidate = begin(record);
    settle(record, candidate, tick.elapsedSeconds, 'clock');
    if (candidate.state === 'completed') candidate.terminalCommand = record.pending.length > 0;
    else {
      for (const pending of record.pending) {
        if (pending.tick > tick.tickId) break;
        try {
          commandCandidate(record, candidate, pending.command, tick.elapsedSeconds);
        } catch (cause) {
          refusedCommand = true;
          throw new EgretError('ANIMATION_COMMAND_INVALID', { cause });
        }
        candidate.consumed++;
        if (terminal(candidate.state)) {
          candidate.terminalCommand = record.pending.length > candidate.consumed;
          break;
        }
      }
    }
    // Time, markers and completion move on whether or not the bitmap can be seen; only its frame waits, and the
    // last frame of a completion is always shown.
    const view = record.cull?.current;
    const culled =
      view !== undefined &&
      candidate.state !== 'completed' &&
      (candidate.applyTarget || record.stale) &&
      outOfView(record.target!, view);
    return commit(record, candidate, tick.tickId, false, culled);
  } catch (cause) {
    if (codeOf(cause, '') === 'SCOPE_CLOSED' || codeOf(cause, '') === 'ENGINE_CLOSED') {
      retire(record, 'stopped');
      return undefined;
    }
    // A started controller keeps a refused queue for a silent seek to replace. One that has not started has no
    // replacement, so the commands of the refused boundary are dropped; later ones keep their own boundary.
    if (refusedCommand && record.state === 'idle') {
      let eligible = 0;
      while (eligible < record.pending.length && record.pending[eligible]!.tick <= tick.tickId) eligible++;
      record.pending.splice(0, eligible);
    }
    return refusal(record, port, scope, cause, tick.tickId);
  } finally {
    record.busy = false;
  }
}
function execute(record: RecordState, command: Command, revision?: object): void {
  const port = assertControl(record),
    scope = record.scope!;
  record.revision = revision ?? {};
  const tick = port.clock.tickId;
  if (mustQueue(port)) {
    if (record.pending.length >= 16) throw new EgretError('ANIMATION_COMMAND_LIMIT');
    if (!Number.isSafeInteger(tick + 1)) throw new EgretError('ANIMATION_TIME_LIMIT');
    record.pending.push(Object.freeze({ tick: tick + 1, command }));
    return;
  }
  const replace = command.kind === 'seek' && !command.replay;
  if (record.pending.length !== 0 && !replace) throw new EgretError('ANIMATION_COMMANDS_PENDING');
  const replaced = replace && record.pending.length !== 0;
  record.busy = true;
  let batch: SequenceDelivery | undefined;
  try {
    const candidate = begin(record),
      now = port.clock.elapsedSeconds;
    if (command.kind === 'pause' || command.kind === 'rate') settle(record, candidate, now, 'control');
    if (candidate.state === 'completed') candidate.terminalCommand = true;
    else commandCandidate(record, candidate, command, now);
    batch = commit(record, candidate, tick, replaced);
  } catch (cause) {
    batch = refusal(record, port, scope, cause, tick);
    record.busy = false;
    deliver(port, batch);
    throw cause;
  } finally {
    record.busy = false;
  }
  deliver(port, batch);
}
function stop(record: RecordState, ownedCancellation = false): void {
  const port = record.port,
    scope = record.scope;
  if (port !== undefined && !ownedCancellation) assertNotCapturing(port);
  // A refused reentrant command cannot invalidate an otherwise prepared RESET.
  record.revision = {};
  const issue = retire(
    record,
    terminal(record.state) ? (record.state as 'completed' | 'stopped' | 'faulted') : 'stopped'
  );
  if (issue !== undefined && port !== undefined && scope !== undefined)
    deliver(port, makeDelivery(record, port, scope, undefined, [], { active: false }, issue));
}
function handleFor(record: RecordState): SequenceController {
  function receiver(value: unknown): void {
    if (value !== handle) throw new EgretError('ANIMATION_CONTROLLER_INVALID');
  }
  const handle = Object.freeze({
    profile: 'egret.sequence-control/1' as const,
    start(): void {
      receiver(this);
      execute(record, Object.freeze({ kind: 'start' }));
    },
    pause(): void {
      receiver(this);
      execute(record, Object.freeze({ kind: 'pause' }));
    },
    resume(): void {
      receiver(this);
      execute(record, Object.freeze({ kind: 'resume' }));
    },
    setRate(rate: number): void {
      receiver(this);
      const port = assertControl(record);
      execute(
        record,
        captureInput(port, (): Command => Object.freeze({ kind: 'rate', rate: admitRate(rate) }))
      );
    },
    seek(request: SequenceSeekRequest): void {
      receiver(this);
      const port = assertControl(record);
      execute(
        record,
        captureInput(port, (): Command => captureSeek(request))
      );
    },
    stop(): void {
      receiver(this);
      stop(record);
    },
    dispose(): void {
      receiver(this);
      stop(record);
    },
    getStatus(): SequenceControllerStatus {
      receiver(this);
      return snapshot(record);
    }
  }) as SequenceController;
  resetControllers.set(handle, record);
  let targets = resetTargets.get(record.target!);
  if (!targets) {
    targets = new WeakMap();
    resetTargets.set(record.target!, targets);
  }
  targets.set(handle, record.port!);
  return handle;
}

const resetControllers = new WeakMap<object, RecordState>();
// Neither a terminal handle nor this registry retains its former Bitmap borrow.
const resetTargets = new WeakMap<Bitmap, WeakMap<object, SequenceControllerEnginePort>>();
function requireResetRecord(value: unknown, port: SequenceControllerEnginePort, bitmap: Bitmap): RecordState {
  const record = resetControllers.get(value as object);
  if (!record || resetTargets.get(bitmap)?.get(value as object) !== port)
    throw new EgretError('SEQUENCE_RESET_INITIAL_INVALID');
  return record;
}
/** Optional assembly only: authenticate the exact Engine, original controller and Bitmap. */
export function requireResetController(
  value: unknown,
  port: SequenceControllerEnginePort,
  bitmap: Bitmap
): () => object {
  const record = requireResetRecord(value, port, bitmap);
  return (): object => record.revision;
}
/** Optional assembly only: the replacement pause of this running controller would meet its queued commands. */
export function sequenceCommandsWaiting(value: unknown, port: SequenceControllerEnginePort, bitmap: Bitmap): boolean {
  const record = requireResetRecord(value, port, bitmap);
  return record.state === 'running' && record.pending.length !== 0;
}

/** Reserve the replacement pause revision before synchronous event delivery can reenter the slot. */
export function pauseSequenceForReplacement(
  value: SequenceController,
  port: SequenceControllerEnginePort,
  bitmap: Bitmap,
  revision: object
): void {
  execute(requireResetRecord(value, port, bitmap), { kind: 'pause' }, revision);
}

function requirePreserveRecord(
  value: SequenceController,
  port: SequenceControllerEnginePort,
  bitmap: Bitmap
): RecordState {
  const record = requireResetRecord(value, port, bitmap);
  // A controller that plays a range is not carried over: its time means a place in that part alone.
  if ((record.state !== 'running' && record.state !== 'paused') || record.pending.length !== 0 || record.span.ranged) {
    throw new EgretError('SEQUENCE_RESET_PRESERVE_STATE');
  }
  assertControl(record);
  return record;
}
export function requireSequencePreserveSource(
  value: SequenceController,
  port: SequenceControllerEnginePort,
  bitmap: Bitmap
): {
  clip: SequenceClip;
  totalPlays: number | 'infinite';
  markers: readonly { readonly id: string; readonly timeSeconds: number; readonly markerIndex: number }[];
} {
  const record = requirePreserveRecord(value, port, bitmap);
  return { clip: record.clip!, totalPlays: record.totalPlays, markers: record.markers };
}

/** Stage an event-free successor at the paused source position. The slot has checked both timelines. */
export function stageSequencePreserve(
  port: SequenceControllerEnginePort,
  from: SequenceController,
  fromBitmap: Bitmap,
  to: SequenceController,
  toBitmap: Bitmap,
  running: boolean
): () => void {
  const source = requirePreserveRecord(from, port, fromBitmap),
    next = requireResetRecord(to, port, toBitmap);
  assertControl(next);
  if (source.state !== 'paused' || next.state !== 'idle' || source.totalPlays !== next.totalPlays) {
    throw new EgretError('SEQUENCE_RESET_PRESERVE_STATE');
  }
  const candidate = begin(next);
  candidate.elapsed = source.elapsed;
  candidate.position = source.position;
  candidate.play = source.play;
  candidate.rate = source.rate;
  candidate.state = 'paused';
  candidate.applyTarget = true;
  candidate.baseline = port.clock.elapsedSeconds;
  commit(next, candidate, port.clock.tickId, false).diagnostics();
  next.eventCount = source.eventCount;
  next.listener = source.listener;
  // The final window can span clock ticks. Rebase only when the subtree publishes.
  return (): void => {
    next.baseline = port.clock.elapsedSeconds;
    next.state = running ? 'running' : 'paused';
  };
}

/** Opt-in sequence controls share Engine ownership but never create a second timer. */
export function createSequenceController(
  engine: Engine,
  scope: Scope,
  bitmap: Bitmap,
  clip: SequenceClip,
  options: SequenceControllerOptions
): SequenceController {
  const port = requireSequenceControllerEngine(engine);
  const owned = port.scope(scope);
  assertNotCapturing(port);
  if (coordinatorSize(port) >= 256) throw new EgretError('ANIMATION_CONTROLLER_LIMIT');
  if (port.claims.size >= 256) throw new EgretError('ANIMATION_LIMIT');
  let player: SequencePlayer | undefined, coordinator: SequenceCoordinator | undefined, record: RecordState | undefined;
  try {
    // Original constructor authenticates Bitmap/clip before reading clip dimensions.
    player = new playerConstructor(bitmap, clip, 'once');
    Object.defineProperty(player, 'dispose', { value: originalDispose, writable: false, configurable: false });
    const admitted = captureInput(port, (): CapturedOptions => captureOptions(options, clip.durationSeconds));
    // The original constructor authenticated the clip, so its frozen counts are its own.
    const { span, markers } = resolveSpan(clip, admitted);
    owned.assertOpen();
    if (port.claims.has(bitmap)) throw new EgretError('ANIMATION_TARGET_BUSY');
    coordinator = requireCoordinator(port);
    record = {
      port,
      scope: owned,
      coordinator,
      driver: undefined,
      player,
      clip,
      target: bitmap,
      claimed: false,
      claimToken: {},
      abort: undefined,
      duration: span.duration,
      span,
      totalPlays: admitted.totalPlays,
      markers,
      listener: admitted.listener,
      state: 'idle',
      elapsed: 0,
      position: span.start,
      play: 0,
      rate: admitted.rate,
      baseline: port.clock.elapsedSeconds,
      lastSample: undefined,
      eventCount: 0,
      lastIssue: undefined,
      pending: [],
      busy: false,
      revision: {},
      delivery: undefined,
      cull: admitted.cull === undefined ? undefined : requireCullView(admitted.cull),
      culled: false,
      stale: false
    };
    player = undefined;
    const current = record;
    const handle = handleFor(current);
    const driver: SequenceDriver = {
      advance: (tick): SequenceDelivery | undefined => advance(current, tick),
      stop: (): void => stop(current, true)
    };
    current.driver = driver;
    owned.use(current.player!);
    owned.use(handle);
    current.abort = (): void => stop(current, true);
    owned.add(current.abort);
    owned.assertOpen();
    port.claims.acquire(bitmap, current.claimToken);
    current.claimed = true;
    coordinator.add(driver);
    return handle;
  } catch (cause) {
    if (record !== undefined) retire(record, 'stopped');
    else if (player !== undefined) {
      try {
        apply(playerDispose, player, []);
      } catch (cleanupCause) {
        port.captureCleanup(cleanupCause);
      }
    }
    try {
      coordinator?.discardIfEmpty();
    } catch (cleanupCause) {
      port.captureCleanup(cleanupCause);
    }
    throw cause;
  }
}
