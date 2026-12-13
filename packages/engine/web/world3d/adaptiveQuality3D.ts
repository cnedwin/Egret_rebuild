// SPDX-License-Identifier: Apache-2.0
// A single foreground session owns both scene detail and automatic resolution.
// All costs are elapsed milliseconds. CPU submission is never a GPU completion.
import type { World3DQuality } from './app3D.js';

type Profile = 'desktop' | 'mobile' | 'android' | 'ios';
const levels = ['low', 'medium', 'high'] as const;
const budget = 1000 / 60;

export function createAdaptiveQuality3D(
  profile: Profile,
  initial: World3DQuality = 'high',
  ceiling: World3DQuality = 'high'
) {
  const native = profile === 'android' || profile === 'ios';
  const upSeconds = profile === 'desktop' ? 8 : 10;
  const downSeconds = profile === 'desktop' ? 3 : 2;
  const maximum = levels.indexOf(ceiling);
  let index = Math.min(maximum, levels.indexOf(initial));
  let elapsed = 0,
    frames = 0,
    paced = 0,
    slow = 0,
    fast = 0;
  let measured = 0,
    updateLate = 0,
    mixed = 0,
    gpuLate = 0,
    gpuReady = 0;
  let sinceUpgrade = Infinity,
    cooldown = 0,
    trialCooldown = 0;
  let scale = 1,
    priorScale = 1,
    priorIndex = index,
    baselineMs = 0,
    trialSeconds = 0;
  let observedSeconds = 0,
    observedFrames = 0;
  let reason = 'steady';

  function clearWindow(): void {
    elapsed = frames = paced = measured = updateLate = mixed = gpuLate = gpuReady = 0;
  }
  function finishTrial(keep: boolean): void {
    if (!keep) {
      scale = priorScale;
      index = priorIndex;
      trialCooldown = 30;
    }
    trialSeconds = observedSeconds = observedFrames = slow = fast = 0;
  }
  function reset(): void {
    if (trialSeconds) finishTrial(false);
    clearWindow();
    slow = fast = trialCooldown = 0;
    reason = 'steady';
  }

  function decide(): void {
    const fps = frames / elapsed;
    sinceUpgrade++;
    if (cooldown > 0) cooldown--;
    if (trialCooldown > 0) trialCooldown--;
    const gpuBound = gpuReady > 0 && gpuLate * 2 > gpuReady;
    const updateBound = updateLate * 2 > frames;
    const stablePacing = paced >= frames * 0.9 && fps >= 28;
    // A slow update can consume the entire budget before the first draw. A
    // confirmed, independent GPU overrun still warrants work on the scene.
    if ((updateBound && !gpuBound) || (native && stablePacing)) {
      if (trialSeconds) finishTrial(false);
      slow = fast = 0;
      reason = updateBound ? 'update' : 'paced';
      return;
    }
    if (trialSeconds) {
      observedSeconds += elapsed;
      observedFrames += frames;
      if (--trialSeconds === 0) {
        const improved = (observedSeconds * 1000) / observedFrames <= baselineMs * 0.95;
        finishTrial(improved);
        reason = improved ? 'benefit' : 'rollback';
      }
      return;
    }
    const pressure = fps < 54;
    fast = fps >= 57 && !cooldown ? fast + 1 : 0;
    if (fast >= upSeconds) {
      if (scale < 1) scale = Math.min(1, scale + 0.1);
      else if (index < maximum) index++;
      else return;
      fast = 0;
      sinceUpgrade = 0;
      reason = 'recover';
      return;
    }
    if (!pressure) {
      slow = 0;
      if (!trialCooldown) reason = 'steady';
      return;
    }
    // Moderate misses, mixed workloads, or an inexpensive GPU sample may
    // be unrelated to raster cost. Test a single change before committing.
    const uncertain =
      !gpuBound && (fps >= 45 || stablePacing || mixed * 2 > frames || measured * 2 < frames || gpuReady > 0);
    if (reason !== 'trial' && slow && (reason === 'uncertain') !== uncertain) slow = 0;
    reason = uncertain ? 'uncertain' : gpuBound ? 'gpu' : 'draw';
    if (++slow < downSeconds) return;
    slow = 0;
    if (!uncertain && index > 0) {
      // Preserve the severe, sustained draw-pressure path. Do not drop
      // resolution at the same time as the preset's pixel ratio changes.
      if (sinceUpgrade <= 6) cooldown = 30;
      index--;
      return;
    }
    if (trialCooldown || (native ? index === 0 : scale <= 0.6)) return;
    priorScale = scale;
    priorIndex = index;
    baselineMs = (elapsed * 1000) / frames;
    if (native) index--;
    else scale = Math.max(0.6, Math.round((scale - 0.1) * 10) / 10);
    trialSeconds = 2;
    reason = 'trial';
  }
  function update(seconds: number, updateMs?: number, submitMs?: number, gpuMs?: number): World3DQuality {
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 0.5) {
      reset();
      return levels[index]!;
    }
    elapsed += seconds;
    frames++;
    if (Math.abs(seconds - 1 / 30) < 0.003) paced++;
    if (updateMs !== undefined && Number.isFinite(updateMs) && updateMs >= 0) {
      measured++;
      if (updateMs >= budget) updateLate++;
      if (updateMs >= budget * 0.5 && (submitMs ?? 0) < budget) mixed++;
    }
    if (gpuMs !== undefined && Number.isFinite(gpuMs) && gpuMs >= 0) {
      gpuReady++;
      if (gpuMs > budget) gpuLate++;
    }
    if (elapsed >= 1 - 1e-6) {
      decide();
      clearWindow();
    }
    return levels[index]!;
  }
  return {
    get level() {
      return levels[index]!;
    },
    get scale() {
      return scale;
    },
    get reason() {
      return reason;
    },
    get needsGpuSample() {
      return slow > 0 || reason === 'update' || trialSeconds > 0;
    },
    update,
    reset
  };
}
