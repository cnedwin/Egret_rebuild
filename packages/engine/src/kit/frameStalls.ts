// SPDX-License-Identifier: Apache-2.0
import { EgretError } from '@egret/runtime';

/** Limits for a sequence of frame callbacks. */
export interface FrameStallOptions {
  /** A non-negative monotonic clock in milliseconds, shared by frames and stages. */
  readonly now: () => number;
  /** Keep intervals strictly longer than this. Defaults to 1000 / 30. */
  readonly warnMs?: number;
  /** Count blocking intervals above this limit too. Defaults to 50, or warnMs if higher. */
  readonly blockMs?: number;
  /** Number of recent slow intervals to keep, from 1 to 1024. Defaults to 60. */
  readonly capacity?: number;
}

/** Synchronous calls under one label, in order of first use. */
export interface FrameStallStage {
  /** After 32 distinct labels in one frame, further names share a row with a null label. */
  readonly label: string | null;
  /** Time spent outside nested measurements. */
  readonly ms: number;
  readonly calls: number;
  /** Calls that threw. No exception object is retained. */
  readonly errors: number;
}

/** The interval beginning with the named callback. Its end is the start of the next callback. */
export interface FrameStallSample {
  /** One-based, including fast intervals. */
  readonly frame: number;
  readonly label: string;
  readonly intervalMs: number;
  readonly stages: readonly FrameStallStage[];
  /** Time outside measurements. Its cause is unknown. */
  readonly unattributedMs: number;
}

/** Totals over all completed intervals since reset, even after old samples have been overwritten. */
export interface FrameStallReport {
  readonly frames: number;
  readonly peakMs: number;
  /** First interval at the peak, or zero before any interval has ended. */
  readonly peakFrame: number;
  readonly warnMs: number;
  readonly blockMs: number;
  /** Intervals over warnMs, including blocks. */
  readonly warnings: number;
  readonly blocks: number;
  /** Slow intervals, oldest first. */
  readonly recent: readonly FrameStallSample[];
}

/** Frame and stage labels are strings of at most 128 UTF-16 code units. */
export interface FrameStallMonitor {
  /** Call once at the start of each frame. The first call only starts the clock. */
  frame(label?: string): void;
  /** After frame(), time the synchronous part of a call and return its result or rethrow its error. */
  measure<T>(label: string, run: () => T): T;
  /** A detached snapshot. Reading it does not close the current interval or read the clock. */
  report(): FrameStallReport;
  /** Clear history and discard the open interval. Like frame(), unavailable during a measurement. */
  reset(): void;
}

const stageLimit = 32;

type Stage = { label: string | null; ms: number; calls: number; errors: number };

// Reuse the same scratch space on fast frames. Once the ring fills, even a slow
// frame just trades places with the oldest one. Only report() copies the rows.
class Interval {
  frame = 0;
  label = '';
  intervalMs = 0;
  measured = 0;
  used = 0;
  readonly stages: Stage[] = [];

  stage(label: string): Stage {
    for (let i = 0; i < this.used; i++) {
      const row = this.stages[i];
      if (row && (row.label === label || row.label === null)) return row;
    }
    let row = this.stages[this.used];
    if (!row) {
      row = { label: null, ms: 0, calls: 0, errors: 0 };
      this.stages.push(row);
    }
    row.label = this.used < stageLimit ? label : null;
    row.ms = row.calls = row.errors = 0;
    this.used++;
    return row;
  }

  snapshot(): FrameStallSample {
    return {
      frame: this.frame,
      label: this.label,
      intervalMs: this.intervalMs,
      stages: this.stages.slice(0, this.used).map(row => ({ ...row })),
      unattributedMs: Math.max(0, this.intervalMs - this.measured)
    };
  }
}

function checkLabel(label: string): void {
  if (typeof label !== 'string' || label.length > 128) throw new EgretError('FRAME_STALL_INVALID');
}

/** Observe callback intervals and synchronous work. Neither measures delivery to a display or identifies a cause. */
export function createFrameStallMonitor(options: FrameStallOptions): FrameStallMonitor {
  if (!options) throw new EgretError('FRAME_STALL_INVALID');
  const { now, warnMs = 1000 / 30, capacity = 60 } = options;
  if (typeof now !== 'function' || !Number.isFinite(warnMs) || warnMs <= 0) throw new EgretError('FRAME_STALL_INVALID');
  const { blockMs = Math.max(50, warnMs) } = options;
  if (!Number.isFinite(blockMs) || blockMs < warnMs || !Number.isInteger(capacity) || capacity < 1 || capacity > 1024)
    throw new EgretError('FRAME_STALL_INVALID');

  const ring: Interval[] = [];
  let current = new Interval();
  let next = 0,
    frames = 0,
    peakMs = 0,
    peakFrame = 0,
    warnings = 0,
    blocks = 0;
  let start = -1,
    last = -1,
    depth = 0,
    reading = false;

  function clock(): number {
    reading = true;
    try {
      const time = now();
      if (!Number.isFinite(time) || time < 0 || time < last) throw new EgretError('FRAME_STALL_CLOCK_INVALID');
      last = time;
      return time;
    } finally {
      reading = false;
    }
  }

  function frame(label = ''): void {
    if (reading || depth) throw new EgretError('FRAME_STALL_BUSY');
    checkLabel(label);
    const time = clock();
    if (start >= 0) {
      const ms = time - start;
      frames++;
      if (ms > peakMs || frames === 1) {
        peakMs = ms;
        peakFrame = frames;
      }
      if (ms > warnMs) {
        warnings++;
        if (ms > blockMs) blocks++;
        current.intervalMs = ms;
        current.frame = frames;
        const spare = ring[next] ?? new Interval();
        ring[next] = current;
        next = (next + 1) % capacity;
        current = spare;
      }
    }
    start = time;
    current.label = label;
    current.measured = current.used = 0;
  }

  function finish(row: Stage, before: number, previous: number): void {
    depth--;
    const elapsed = clock() - before;
    // Nested calls have already added their time. Replace that part of the
    // total with the whole span and charge only the remainder to this label.
    row.ms += Math.max(0, elapsed - (current.measured - previous));
    current.measured = previous + elapsed;
  }

  function measure<T>(label: string, run: () => T): T {
    if (reading) throw new EgretError('FRAME_STALL_BUSY');
    if (start < 0) throw new EgretError('FRAME_STALL_NOT_STARTED');
    checkLabel(label);
    if (typeof run !== 'function') throw new EgretError('FRAME_STALL_INVALID');
    const before = clock();
    const previous = current.measured;
    const row = current.stage(label);
    row.calls++;
    depth++;
    let result: T;
    try {
      result = run();
    } catch (error) {
      row.errors++;
      try {
        finish(row, before, previous);
      } catch {
        // A faulty clock must not replace the game's exception.
      }
      throw error;
    }
    finish(row, before, previous);
    return result;
  }

  function report(): FrameStallReport {
    const recent = ring
      .slice(next)
      .concat(ring.slice(0, next))
      .map(interval => interval.snapshot());
    return { frames, peakMs, peakFrame, warnMs, blockMs, warnings, blocks, recent };
  }

  function reset(): void {
    if (reading || depth) throw new EgretError('FRAME_STALL_BUSY');
    current = new Interval();
    ring.length = next = frames = peakMs = peakFrame = warnings = blocks = 0;
    start = last = -1;
  }

  return { frame, measure, report, reset };
}
