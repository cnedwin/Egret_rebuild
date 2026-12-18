import type { Diagnostic } from '@egret/contracts';
import { EgretError, Scope } from '@egret/runtime';
import { observeRejectedResult } from '../internal/observeRejection.js';
import { holdIn, leave } from '../internal/scopeHold.js';
import type {
  GameClock,
  GameClockHandler,
  GameClockState,
  GameClockSubscription,
  GameClockTick
} from './gameClockTypes.js';

export interface AdmittedGameClockOptions {
  readonly maxDeltaSeconds: number;
}
export interface GameClockContext {
  assertOpen(): void;
  isEngineScope(scope: unknown): scope is Scope;
  isFrameBusy(): boolean;
  report(diagnostic: Diagnostic): void;
}
export interface GameClockOwner {
  readonly clock: GameClock;
  advance(sourceSeconds: unknown): GameClockTick | undefined;
  close(): void;
  isBusy(): boolean;
  whenIdle(): Promise<void>;
}

const MAX_SUBSCRIPTIONS = 256;
/** The fastest the clock runs against the host: a sample then makes at most about 16 ticks. */
const MAX_TIME_SCALE = 16;
const scopeState = Object.getOwnPropertyDescriptor(Scope.prototype, 'state')!.get!;

/** Admission retains only a frozen scalar, never the caller's option object. */
export function admitGameClockOptions(value: unknown): AdmittedGameClockOptions {
  let maximum: unknown;
  if (value !== undefined) {
    if (value === null || typeof value !== 'object') throw new EgretError('CLOCK_OPTIONS_INVALID');
    let isArray: boolean;
    try {
      isArray = Array.isArray(value);
    } catch (cause) {
      throw new EgretError('CLOCK_OPTIONS_INVALID', { cause });
    }
    if (isArray) throw new EgretError('CLOCK_OPTIONS_INVALID');
    try {
      maximum = (value as { readonly maxDeltaSeconds?: unknown }).maxDeltaSeconds;
    } catch (cause) {
      throw new EgretError('CLOCK_OPTIONS_INVALID', { cause });
    }
  }
  if (maximum === undefined) maximum = 0.25;
  if (typeof maximum !== 'number' || !Number.isFinite(maximum) || maximum <= 0 || maximum > 1)
    throw new EgretError('CLOCK_OPTIONS_INVALID');
  return Object.freeze({ maxDeltaSeconds: maximum });
}

interface SubscriptionRecord {
  readonly sequence: number;
  readonly slot: number;
  disposed: boolean;
  handler: GameClockHandler | undefined;
  // The scope that holds the subscription, and the subscription: both from adoption until the record is retired.
  scope: Scope | undefined;
  subscription: GameClockSubscription | undefined;
}

/** Private owner; public facades supply observation and receiver-checked service. */
export function createGameClockOwner(context: GameClockContext, options: AdmittedGameClockOptions): GameClockOwner {
  let state: GameClockState = 'running';
  let elapsedSeconds = 0;
  let tickId = 0;
  // The monotonic source floor survives pauses; the running anchor excludes gaps.
  let acceptedSource: number | undefined;
  let anchor: number | undefined;
  let timeScale = 1;
  // Scaled game time too small to move elapsedSeconds, kept for a later sample so that none is lost.
  let carried = 0;
  let nextSequence = 1;
  let liveCount = 0;
  let busy = false;
  let idle: Promise<void> | undefined;
  let releaseIdle: (() => void) | undefined;
  // Slots retain only live registrations, and a Scope holds a subscription only until it is retired.
  const slots: (SubscriptionRecord | undefined)[] = new Array<SubscriptionRecord | undefined>(MAX_SUBSCRIPTIONS).fill(
    undefined
  );

  function retire(record: SubscriptionRecord): void {
    if (record.disposed) return;
    record.disposed = true;
    record.handler = undefined;
    // The subscription is terminal from here: its scope stops holding it, and remains its owner.
    const scope = record.scope,
      subscription = record.subscription;
    record.scope = undefined;
    record.subscription = undefined;
    if (scope !== undefined && subscription !== undefined) leave(scope, subscription);
    if (slots[record.slot] === record) {
      slots[record.slot] = undefined;
      liveCount--;
    }
  }

  function assertClock(receiver: unknown): void {
    if (receiver !== clock) throw new EgretError('CLOCK_INVALID');
  }

  const clock = Object.freeze({
    get state(): GameClockState {
      assertClock(this);
      return state;
    },
    get elapsedSeconds(): number {
      assertClock(this);
      return elapsedSeconds;
    },
    get tickId(): number {
      assertClock(this);
      return tickId;
    },
    get maxDeltaSeconds(): number {
      assertClock(this);
      return options.maxDeltaSeconds;
    },
    get timeScale(): number {
      assertClock(this);
      return timeScale;
    },
    onTick(scope: Scope, handler: GameClockHandler): GameClockSubscription {
      assertClock(this);
      context.assertOpen();
      if (!context.isEngineScope(scope)) throw new EgretError('CLOCK_SCOPE_INVALID');
      if (Reflect.apply(scopeState, scope, []) !== 'open') throw new EgretError('SCOPE_CLOSED');
      if (typeof handler !== 'function') throw new EgretError('CLOCK_HANDLER_INVALID');
      if (liveCount >= MAX_SUBSCRIPTIONS) throw new EgretError('CLOCK_CALLBACK_LIMIT');
      if (!Number.isSafeInteger(nextSequence) || nextSequence <= 0)
        throw new EgretError('CLOCK_SUBSCRIPTION_ID_EXHAUSTED');
      const slot = slots.indexOf(undefined);
      const record: SubscriptionRecord = {
        sequence: nextSequence,
        slot,
        disposed: false,
        handler,
        scope: undefined,
        subscription: undefined
      };
      const subscription = Object.freeze({
        get isDisposed(): boolean {
          if (this !== subscription) throw new EgretError('CLOCK_SUBSCRIPTION_INVALID');
          return record.disposed;
        },
        dispose(): void {
          if (this !== subscription) throw new EgretError('CLOCK_SUBSCRIPTION_INVALID');
          retire(record);
        }
      }) as GameClockSubscription;
      try {
        holdIn(scope, subscription);
      } catch (cause) {
        retire(record);
        throw cause;
      }
      // No caller operation runs between intrinsic adoption and slot publication.
      record.scope = scope;
      record.subscription = subscription;
      slots[slot] = record;
      liveCount++;
      nextSequence++;
      return subscription;
    },
    pause(): void {
      assertClock(this);
      context.assertOpen();
      state = 'paused';
    },
    resume(): void {
      assertClock(this);
      context.assertOpen();
      if (busy) throw new EgretError('CLOCK_REENTRANT');
      // Only an actual paused-to-running transition discards the old anchor.
      if (state === 'paused') {
        state = 'running';
        anchor = undefined;
      }
    },
    setTimeScale(scale: number): void {
      assertClock(this);
      context.assertOpen();
      // No coercion: only a primitive number in range is read.
      if (typeof scale !== 'number' || !Number.isFinite(scale) || scale < 0 || scale > MAX_TIME_SCALE)
        throw new EgretError('CLOCK_TIME_SCALE_INVALID');
      // A change inside a tick applies from the next sample; the ticks of the current one were planned already.
      timeScale = scale === 0 ? 0 : scale;
    }
  }) as GameClock;

  return Object.freeze({
    clock,
    advance(sourceSeconds: unknown): GameClockTick | undefined {
      context.assertOpen();
      if (busy || context.isFrameBusy()) throw new EgretError('CLOCK_REENTRANT');
      if (typeof sourceSeconds !== 'number' || !Number.isFinite(sourceSeconds) || sourceSeconds < 0)
        throw new EgretError('CLOCK_SOURCE_INVALID');
      const source = sourceSeconds === 0 ? 0 : sourceSeconds;
      if (acceptedSource !== undefined && source < acceptedSource) throw new EgretError('CLOCK_SOURCE_BACKWARDS');
      // Paused, initial, resumed and equal samples dispatch no gameplay tick.
      if (state === 'paused') {
        acceptedSource = source;
        return undefined;
      }
      if (anchor === undefined) {
        acceptedSource = source;
        anchor = source;
        return undefined;
      }
      if (source === acceptedSource) return undefined;
      const sourceDelta = source - anchor;
      // Refused samples cannot advance the accepted floor, anchor or game time. The limit is the host's own step.
      if (sourceDelta > options.maxDeltaSeconds) throw new EgretError('CLOCK_DELTA_LIMIT');
      // At a scale of 1 with nothing kept this is the host's step exactly, as it was before scaling.
      const owed = carried + sourceDelta * timeScale;
      const target = elapsedSeconds + owed;
      if (!Number.isFinite(target)) throw new EgretError('CLOCK_TIME_RANGE');
      if (target <= elapsedSeconds) {
        // Held at 0, or too little to move game time: the sample is taken and its game time waits for a later one.
        acceptedSource = source;
        anchor = source;
        carried = owed;
        return undefined;
      }
      // A game step longer than the longest tick is given as the fewest equal ticks no longer than it.
      const count = owed > options.maxDeltaSeconds ? Math.ceil(owed / options.maxDeltaSeconds) : 1;
      const lastTickId = tickId + count;
      if (!Number.isSafeInteger(lastTickId) || lastTickId <= 0) throw new EgretError('CLOCK_TICK_ID_EXHAUSTED');
      const share = count === 1 ? owed : owed / count;
      const start = elapsedSeconds;
      const ends: number[] = [];
      for (let index = 1; index <= count; index++) {
        const end = index === count ? target : start + share * index;
        if (end <= (index === 1 ? start : ends[index - 2]!)) throw new EgretError('CLOCK_TIME_RANGE');
        ends.push(end);
      }
      idle = new Promise<void>(resolve => {
        releaseIdle = resolve;
      });
      busy = true;
      // Commit the sample before callbacks: failure never rolls back time or replays candidates.
      acceptedSource = source;
      anchor = source;
      carried = 0;
      let tick: GameClockTick | undefined;
      const candidates: SubscriptionRecord[] = [];
      try {
        for (const end of ends) {
          // A pause or close in an earlier tick of this sample ends it; the ticks still to come are not given.
          if (state !== 'running') break;
          const next: GameClockTick = Object.freeze({ tickId: tickId + 1, elapsedSeconds: end, deltaSeconds: share });
          // Snapshot identities, not slot numbers: reuse cannot substitute a new handler.
          candidates.length = 0;
          for (const record of slots) if (record !== undefined) candidates.push(record);
          candidates.sort((a, b) => a.sequence - b.sequence);
          // Each tick commits its own time before its callbacks.
          elapsedSeconds = end;
          tickId = next.tickId;
          tick = next;
          for (const candidate of candidates) {
            if (state !== 'running') break;
            const handler = candidate.handler;
            if (candidate.disposed || handler === undefined) continue;
            try {
              const result: unknown = handler(next);
              if (result !== undefined) {
                observeRejectedResult(result);
                throw new EgretError('CLOCK_CALLBACK_RETURN_INVALID');
              }
            } catch (cause) {
              context.report({ code: 'CLOCK_CALLBACK_FAILED', phase: 'engine', severity: 'error', cause });
              throw new EgretError('CLOCK_CALLBACK_FAILED', { cause });
            }
          }
        }
        return tick;
      } finally {
        candidates.length = 0;
        busy = false;
        // Engine cleanup waits for this synchronous callback barrier, not its return.
        const release = releaseIdle;
        releaseIdle = undefined;
        idle = undefined;
        release?.();
      }
    },
    close(): void {
      if (state === 'closed') return;
      // Retire callbacks immediately; the Engine owns subsequent Scope/host cleanup.
      state = 'closed';
      for (const record of slots) if (record !== undefined) retire(record);
    },
    isBusy(): boolean {
      return busy;
    },
    whenIdle(): Promise<void> {
      return idle ?? Promise.resolve();
    }
  });
}
