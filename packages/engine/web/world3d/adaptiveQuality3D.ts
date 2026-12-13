// SPDX-License-Identifier: Apache-2.0
// A single foreground session owns both scene detail and automatic resolution.
// All costs are elapsed milliseconds. CPU submission is never a GPU completion.
import type { World3DQuality } from './app3D.js';

type Profile = 'desktop' | 'mobile' | 'android' | 'ios';
const levels = ['low', 'medium', 'high'] as const;

export function createAdaptiveQuality3D(
  profile: Profile,
  initial: World3DQuality = 'high',
  ceiling: World3DQuality = 'high'
) {
  const native = profile === 'android' || profile === 'ios';
  const upSeconds = profile === 'desktop' ? 8 : 10;
  const downSeconds = profile === 'desktop' ? 3 : 2;
  const maximum = levels.indexOf(ceiling);
  let explicitTarget = false,
    target = 60,
    budget = 1000 / target,
    thermal = 0,
    thermalSteps = 0;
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
  // Only a complete GPU sample can select an effects-only trial.
  let effectsLimit = 2,
    priorLimit = 2,
    postLate = 0;
  let sumUpdate = 0,
    sumSubmit = 0,
    sumGpu = 0;
  let lastMs = 0,
    lastUpdate = 0,
    lastSubmit = 0,
    lastGpu: number | null = null;
  let outcome: 'testing' | 'kept' | 'reverted' | null = null;
  let afterMs: number | null = null;

  function effects(): World3DQuality {
    return levels[Math.min(effectsLimit, index)]!;
  }
  function startTrial(): void {
    priorScale = scale;
    priorIndex = index;
    priorLimit = effectsLimit;
    baselineMs = (elapsed * 1000) / frames;
    trialSeconds = 2;
    outcome = 'testing';
    afterMs = null;
  }

  function clearWindow(): void {
    sumUpdate = sumSubmit = sumGpu = postLate = 0;
    elapsed = frames = paced = measured = updateLate = mixed = gpuLate = gpuReady = 0;
  }
  function finishTrial(keep: boolean): void {
    outcome = keep ? 'kept' : 'reverted';
    afterMs = observedFrames ? (observedSeconds * 1000) / observedFrames : null;
    if (!keep) {
      effectsLimit = priorLimit;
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
    lastMs = 0;
    outcome = null;
    afterMs = null;
    reason = 'steady';
  }

  // A change in the host's intent invalidates comparisons with the old budget.
  // Unknown and nominal readings impose the same absence of a thermal cap.
  function setNativeConditions(rate: number, pressure: number): void {
    if (!native) return;
    const heat = pressure >= 2 ? pressure : 0;
    if (rate === (explicitTarget ? target : 0) && heat === thermal) return;
    reset();
    explicitTarget = rate > 0;
    target = rate || 60;
    budget = 1000 / target;
    thermal = heat;
  }

  function recover(): void {
    if (scale < 1) scale = Math.min(1, scale + 0.1);
    else if (effectsLimit < index) effectsLimit++;
    else if (index < maximum) index++;
    else {
      reason = 'steady';
      return;
    }
    if (thermalSteps > 0) thermalSteps--;
    fast = 0;
    sinceUpgrade = 0;
    reason = 'recover';
  }

  function decide(): void {
    const fps = frames / elapsed;
    lastMs = 1000 / fps;
    lastUpdate = measured ? sumUpdate / measured : 0;
    lastSubmit = sumSubmit / frames;
    lastGpu = gpuReady ? sumGpu / gpuReady : null;
    sinceUpgrade++;
    if (cooldown > 0) cooldown--;
    if (trialCooldown > 0) trialCooldown--;
    if (thermal) {
      // A host limit is independent of capture or GPU time. Ease one tier per
      // complete window. Keep enough cool windows before ordinary recovery.
      cooldown = Math.max(cooldown, upSeconds);
      if (index > (thermal === 3 ? 0 : 1)) {
        thermalSteps++;
        index--;
        slow = fast = 0;
        reason = 'thermal';
        return;
      }
    }
    const gpuBound = gpuReady > 0 && gpuLate * 2 > gpuReady;
    const updateBound = updateLate * 2 > frames;
    const stablePacing = paced >= frames * 0.9 && fps >= 28;
    // A slow update can consume the entire budget before the first draw. A
    // confirmed, independent GPU overrun still warrants work on the scene.
    if ((updateBound && !gpuBound) || (native && !explicitTarget && stablePacing)) {
      if (trialSeconds) finishTrial(false);
      slow = 0;
      reason = updateBound ? 'update' : 'paced';
      // Neither a deliberate cap nor expensive game logic should pin a tier
      // previously lowered for heat. Only give back detail taken for heat.
      if (cooldown || !thermalSteps) fast = 0;
      else if (++fast >= upSeconds) recover();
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
    const pressure = fps < target * 0.9;
    fast = fps >= target * 0.95 && !cooldown ? fast + 1 : 0;
    if (fast >= upSeconds) {
      recover();
      return;
    }
    if (!pressure) {
      slow = 0;
      if (!trialCooldown) reason = thermal ? 'thermal' : 'steady';
      return;
    }
    // Moderate misses, mixed workloads, or an inexpensive GPU sample may
    // be unrelated to raster cost. Test a single change before committing.
    const uncertain =
      !gpuBound &&
      (fps >= target * 0.75 || stablePacing || mixed * 2 > frames || measured * 2 < frames || gpuReady > 0);
    if (reason !== 'trial' && slow && (reason === 'uncertain') !== uncertain) slow = 0;
    reason = uncertain ? 'uncertain' : gpuBound ? 'gpu' : 'draw';
    if (++slow < downSeconds) return;
    slow = 0;
    const postBound = !native && gpuBound && postLate * 2 > gpuReady;
    if (postBound && Math.min(index, effectsLimit) > 0 && !trialCooldown) {
      startTrial();
      effectsLimit = Math.min(index, effectsLimit) - 1;
      reason = 'post';
      return;
    }
    if (!uncertain && !postBound && index > 0) {
      // Preserve the severe, sustained draw-pressure path. Do not drop
      // resolution at the same time as the preset's pixel ratio changes.
      if (sinceUpgrade <= 6) cooldown = 30;
      index--;
      return;
    }
    if (trialCooldown || (native ? index === 0 : scale <= 0.6)) return;
    startTrial();
    if (native) index--;
    else scale = Math.max(0.6, Math.round((scale - 0.1) * 10) / 10);
    reason = 'trial';
  }
  function update(
    seconds: number,
    updateMs?: number,
    submitMs?: number,
    gpuMs?: number,
    postBound = false
  ): World3DQuality {
    if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 0.5) {
      reset();
      return levels[index]!;
    }
    elapsed += seconds;
    frames++;
    if (Math.abs(seconds - 1 / 30) < 0.003) paced++;
    if (updateMs !== undefined && Number.isFinite(updateMs) && updateMs >= 0) {
      sumUpdate += updateMs;
      if (submitMs !== undefined && Number.isFinite(submitMs) && submitMs >= 0) sumSubmit += submitMs;
      measured++;
      if (updateMs >= budget) updateLate++;
      if (updateMs >= budget * 0.5 && (submitMs ?? 0) < budget) mixed++;
    }
    if (gpuMs !== undefined && Number.isFinite(gpuMs) && gpuMs >= 0) {
      gpuReady++;
      sumGpu += gpuMs;
      if (gpuMs > budget) {
        gpuLate++;
        if (postBound) postLate++;
      }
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
    get effects() {
      return effects();
    },
    // Materialize a detached diagnostic only when an observer asks for it.
    get stats() {
      return !lastMs
        ? undefined
        : {
            reason,
            effects: effects(),
            frameMs: lastMs,
            updateMs: lastUpdate,
            submitMs: lastSubmit,
            gpuMs: lastGpu,
            outcome,
            beforeMs: outcome ? baselineMs : null,
            afterMs
          };
    },
    get reason() {
      return reason;
    },
    get needsGpuSample() {
      return slow > 0 || reason === 'update' || trialSeconds > 0;
    },
    setNativeConditions,
    update,
    reset
  };
}
