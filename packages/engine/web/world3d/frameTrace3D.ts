// SPDX-License-Identifier: Apache-2.0
import { World3DError } from '../../rendering/world3d/core3D.js';
import type { World3DFrameMetrics } from './webGL2FrameMetrics3D.js';
import type { WebGPUFrameMetrics3D } from './webGPUFrameMetrics3D.js';

/** One observed frame. Durations are milliseconds. Unobserved fields stay absent. */
export interface FrameSample3D {
  readonly frameMs: number;
  readonly updateMs?: number;
  readonly sceneMs?: number;
  readonly overlayMs?: number;
  readonly aiMs?: number;
  readonly physicsMs?: number;
  readonly loadMs?: number;
  readonly decodeMs?: number;
  readonly uploadMs?: number;
  readonly heapBytes?: number;
  /** Sampled geometry allocation and bytes avoided through sharing, distinct from JS heap. */
  readonly geometryBytes?: number;
  readonly sharedVertexBytes?: number;
  /** Report both estimates in the same sample to measure combined region pressure. */
  readonly regionResidentBytes?: number;
  readonly regionLoadingBytes?: number;
  readonly resources?: number;
  readonly cacheHits?: number;
  readonly cacheMisses?: number;
  readonly batches?: number;
  readonly cacheMissAbsent?: number;
  readonly cacheMissTransform?: number;
  readonly cacheMissClip?: number;
  readonly cacheMissChanged?: number;
  readonly cacheMissDynamic?: number;
  readonly cacheMissBudget?: number;
  readonly rebuiltVertices?: number;
  readonly reusedBatches?: number;
}
export interface FrameTraceOptions3D {
  readonly capacity?: number;
  readonly slowMs?: number;
}
export interface FrameBudget3D {
  readonly p95Ms?: number;
  readonly p99Ms?: number;
  readonly maxMs?: number;
  readonly consecutiveSlow?: number;
  readonly peakGeometryBytes?: number;
  readonly peakRegionBytes?: number;
}
export interface FrameRecord3D extends FrameSample3D {
  readonly sequence: number;
  readonly drawCalls?: number;
  readonly triangles?: number;
  readonly cpuSubmissionMs?: number;
  /** Sum of observed passes only when all are ready. Never substitute CPU time. */
  readonly gpuMs: number | null;
  readonly gpuStatus: string;
}
export interface FrameReport3D {
  readonly frames: readonly FrameRecord3D[];
  readonly dropped: number;
  readonly slowFrames: number;
  readonly consecutiveSlow: number;
  readonly p95Ms: number | null;
  readonly p99Ms: number | null;
  readonly maxMs: number | null;
  readonly slowMs: number;
  readonly peakGeometryBytes?: number | null;
  readonly peakRegionBytes?: number | null;
  readonly exceeded: readonly (keyof FrameBudget3D)[];
  readonly pass: boolean;
}
type Metrics = World3DFrameMetrics | WebGPUFrameMetrics3D;
export interface FrameTrace3D {
  record(sample: FrameSample3D, metrics?: Metrics): void;
  report(budget?: FrameBudget3D): FrameReport3D;
  reset(): void;
}

const fields = [
  'frameMs',
  'updateMs',
  'sceneMs',
  'overlayMs',
  'aiMs',
  'physicsMs',
  'loadMs',
  'decodeMs',
  'uploadMs',
  'heapBytes',
  'resources',
  'cacheHits',
  'cacheMisses',
  'batches',
  'cacheMissAbsent',
  'cacheMissTransform',
  'cacheMissClip',
  'cacheMissChanged',
  'cacheMissDynamic',
  'cacheMissBudget',
  'rebuiltVertices',
  'reusedBatches'
] as const;
const memoryFields = ['geometryBytes', 'sharedVertexBytes', 'regionResidentBytes', 'regionLoadingBytes'] as const;
const checks = ['p95Ms', 'p99Ms', 'maxMs', 'consecutiveSlow', 'peakGeometryBytes', 'peakRegionBytes'] as const;
function byteCount(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'frame bytes');
  return value;
}
function valid(value: number): number {
  if (!Number.isFinite(value) || value < 0) throw new World3DError('WORLD3D_INPUT_INVALID', 'frame trace sample');
  return value;
}
function resolveFrame(sequence: number, sample: FrameSample3D, metrics?: Metrics): FrameRecord3D {
  if (!metrics) return { ...sample, sequence, gpuMs: null, gpuStatus: 'not-measured' };
  const { drawCalls, triangles, cpuSubmissionMs } = metrics;
  const passes = 'allPasses' in metrics ? (metrics.allPasses ?? metrics.passes) : metrics.passes;
  const common = { ...sample, sequence, drawCalls, triangles, cpuSubmissionMs };
  let ms = 0;
  for (const pass of passes) {
    const timing = pass.gpuTime;
    if (timing.status !== 'ready') return { ...common, gpuMs: null, gpuStatus: timing.status };
    ms += timing.milliseconds;
  }
  return passes.length
    ? { ...common, gpuMs: ms, gpuStatus: 'ready' }
    : { ...common, gpuMs: null, gpuStatus: 'no-passes' };
}
/** Keep a fixed-size window. Pass queries are read on demand, without blocking the frame loop. */
export function createFrameTrace3D(options: FrameTraceOptions3D = {}): FrameTrace3D {
  const capacity = options.capacity ?? 600;
  const slowMs = valid(options.slowMs ?? 1000 / 30);
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 16384 || slowMs === 0)
    throw new World3DError('WORLD3D_INPUT_INVALID', 'frame trace settings');
  const ring: { sample: FrameSample3D; metrics: Metrics | undefined }[] = [];
  let count = 0;
  return {
    record(sample, metrics) {
      const copy = { frameMs: valid(sample.frameMs) };
      for (const key of fields) {
        const value = sample[key];
        if (value !== undefined) (copy as Record<string, number>)[key] = valid(value);
      }
      for (const key of memoryFields) {
        const value = sample[key];
        if (value !== undefined) (copy as Record<string, number>)[key] = byteCount(value);
      }
      const { regionResidentBytes, regionLoadingBytes }: FrameSample3D = copy;
      if (regionResidentBytes !== undefined && regionLoadingBytes !== undefined)
        byteCount(regionResidentBytes + regionLoadingBytes);
      ring[count % capacity] = { sample: copy, metrics };
      count++;
    },
    report(budget = {}) {
      if (
        !budget ||
        typeof budget !== 'object' ||
        Array.isArray(budget) ||
        Object.keys(budget).some(k => !(checks as readonly string[]).includes(k))
      )
        throw new World3DError('WORLD3D_INPUT_INVALID', 'unknown frame budget');
      const frames: FrameRecord3D[] = [];
      const times: number[] = [];
      let peakGeometryBytes: number | null = null,
        peakRegionBytes: number | null = null;
      let slowFrames = 0,
        consecutiveSlow = 0,
        run = 0;
      const dropped = count - ring.length;
      for (let i = dropped; i < count; i++) {
        const { sample, metrics } = ring[i % capacity]!;
        frames.push(resolveFrame(i, sample, metrics));
        times.push(sample.frameMs);
        const { geometryBytes, regionResidentBytes, regionLoadingBytes } = sample;
        if (geometryBytes !== undefined) peakGeometryBytes = Math.max(peakGeometryBytes ?? 0, geometryBytes);
        if (regionResidentBytes !== undefined && regionLoadingBytes !== undefined)
          peakRegionBytes = Math.max(peakRegionBytes ?? 0, regionResidentBytes + regionLoadingBytes);
        if (sample.frameMs > slowMs) {
          slowFrames++;
          run++;
          consecutiveSlow = Math.max(consecutiveSlow, run);
        } else run = 0;
      }
      times.sort((a, b) => a - b);
      const percentile = (p: number) => times[Math.ceil(times.length * p) - 1] ?? null;
      const stats = {
        p95Ms: percentile(0.95),
        p99Ms: percentile(0.99),
        maxMs: percentile(1),
        consecutiveSlow,
        peakGeometryBytes,
        peakRegionBytes
      };
      const exceeded = checks.filter(k => {
        const limit = budget[k];
        if (limit === undefined) return false;
        if (k === 'peakRegionBytes' || k === 'peakGeometryBytes') byteCount(limit);
        else valid(limit);
        if (k === 'consecutiveSlow' && !Number.isSafeInteger(limit))
          throw new World3DError('WORLD3D_INPUT_INVALID', 'frame count');
        const value = stats[k];
        return value === null || value > limit;
      });
      return { ...stats, frames, dropped, slowFrames, slowMs, exceeded, pass: frames.length > 0 && !exceeded.length };
    },
    reset() {
      ring.length = 0;
      count = 0;
    }
  };
}
