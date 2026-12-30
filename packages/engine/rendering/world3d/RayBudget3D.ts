// SPDX-License-Identifier: Apache-2.0
// The host supplies capabilities and measured costs. No timers, hardware probes or graphics device are needed here.
import { requireFinite3D, requirePositive3D, World3DError } from './core3D.js';

/** Highest to lowest ray workload. Raster uses no rays. */
export type RayTier3D = 'high' | 'medium' | 'low' | 'raster';

/** Initial limits and the time allowed for the ray work alone. */
export interface RayBudgetOptions3D {
  /** True when the host can actually trace rays for this effect. */
  readonly available: boolean;
  /** Dedicated video memory in MiB. Missing or zero starts at low when tracing is available. */
  readonly dedicatedMiB?: number;
  /** An application can lower the hardware ceiling, never raise it. */
  readonly maxTier?: RayTier3D;
  /** Positive millisecond budget. Defaults to 3. */
  readonly budgetMs?: number;
}

/** A one-way budget for one effect. Create a new one when the device or workload changes. */
export interface RayBudget3D {
  readonly tier: RayTier3D;
  readonly samples: 0 | 4 | 8 | 16;
  readonly width: number;
  /** Why this tier was selected: unavailable, unknown-memory, memory, max-tier, budget or failed. */
  readonly reason: string;
  /** Record one completed measurement in milliseconds. Returns true only on a tier change. */
  record(costMs: number): boolean;
  /** Stop tracing immediately after a failure. An already terminal choice retains its reason. */
  fail(): void;
}

const tiers = ['high', 'medium', 'low', 'raster'] as const;
const samples = [16, 8, 4, 0] as const;
const widths = [512, 384, 256, 0] as const;
const windowSize = 60;
const tolerated = windowSize - Math.ceil(windowSize * 0.95);
const invalid = (field: string) => new World3DError('WORLD3D_INPUT_INVALID', 'ray budget ' + field);

/**
 * Start at most at high for 12 GiB or more, medium for 8 GiB or more, otherwise low.
 * Two consecutive, non-overlapping windows of 60 measurements over budget at P95 lower one tier.
 * Each tier starts with a fresh window. A cheaper frame or a quiet scene never promotes the effect.
 */
export function createRayBudget3D(options: RayBudgetOptions3D): RayBudget3D {
  if (!options || typeof options.available !== 'boolean') throw invalid('availability');
  const { available, dedicatedMiB = 0, maxTier = 'high', budgetMs = 3 } = options;
  if (requireFinite3D(dedicatedMiB, 'dedicated MiB') < 0) throw invalid('dedicated MiB');
  requirePositive3D(budgetMs, 'ray budget in milliseconds');
  const ceiling = tiers.indexOf(maxTier);
  if (ceiling < 0) throw invalid('maximum tier');
  const hardware = dedicatedMiB >= 12288 ? 0 : dedicatedMiB >= 8192 ? 1 : 2;
  const raster = tiers.length - 1;
  let level = available ? Math.max(hardware, ceiling) : raster;
  let reason = !available
    ? 'unavailable'
    : ceiling > hardware
      ? 'max-tier'
      : dedicatedMiB
        ? 'memory'
        : 'unknown-memory';
  let count = 0,
    over = 0,
    slowWindows = 0;
  const budget: RayBudget3D = {
    get tier() {
      return tiers[level]!;
    },
    get samples() {
      return samples[level]!;
    },
    get width() {
      return widths[level]!;
    },
    get reason() {
      return reason;
    },
    record(costMs) {
      if (requireFinite3D(costMs, 'ray cost in milliseconds') < 0) throw invalid('negative cost');
      if (level === raster) return false;
      // The nearest-rank P95 is the 57th smallest of 60 costs. It exceeds the limit exactly when
      // at least four measurements exceed it. Count those instead of allocating and sorting a sample array.
      if (costMs > budgetMs) over++;
      if (++count < windowSize) return false;
      slowWindows = over > tolerated ? slowWindows + 1 : 0;
      count = over = 0;
      if (slowWindows < 2) return false;
      slowWindows = 0;
      level++;
      reason = 'budget';
      return true;
    },
    fail() {
      if (level === raster) return;
      level = raster;
      reason = 'failed';
    }
  };
  return Object.freeze(budget);
}
